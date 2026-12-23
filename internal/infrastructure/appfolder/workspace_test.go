package appfolder_test

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func TestCreatedFileIsSavedWithoutAskingWhere(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "名称未設定"))
	other := must[document.FileID](t)(a.CreateFile(signup, "名称未設定"))
	if id == other {
		t.Error("2 つの新規ファイルが同じ識別子になった")
	}
	version := read(t, a.body(id))
	contents := version.Document.Contents()
	if contents.ID != id || contents.Settings.Name != "名称未設定" || len(contents.Pages) != 1 || contents.Pages[contents.Settings.PageOrder[0]].Name != "ページ1" {
		t.Errorf("新規ファイルの中身 = %+v", contents)
	}
	if file := a.file(t, id); file.Folder != signup {
		t.Errorf("新規ファイルの置き先 = %q, want %q", file.Folder, signup)
	}
	a = a.restart(t)
	a.matchesBodies(t)
	if file := a.file(t, id); file.Folder != signup || file.Name != "名称未設定" {
		t.Errorf("起動し直した後の一覧 = %+v", file)
	}
}

func TestRenamingAndMovingKeepTheID(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	want := read(t, a.body(id)).Document.Contents()
	want.Settings.Name = "注文画面"

	check(t, a.RenameFile(id, "注文画面"))
	check(t, a.MoveFile(id, checkout))
	same := func(a app) {
		t.Helper()
		files := a.list(t).Files
		if len(files) != 1 || files[0].ID != id || files[0].Name != "注文画面" || files[0].Folder != checkout {
			t.Errorf("名前の変更と移動の後の一覧 = %+v", files)
		}
		holds(t, a.body(id), want)
	}
	same(a)
	same(a.restart(t))
}

func TestRenamingAdvancesTheRevision(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "前"))
	check(t, a.RenameFile(id, "後"))
	if got := read(t, a.body(id)).Revision; got != 1 {
		t.Errorf("閉じたファイルの名前を変えた後の番号 = %d, want 1", got)
	}

	const last = 1<<53 - 2
	contents := read(t, a.body(id)).Document.Contents()
	write(t, a.body(id), contents, last)
	refuses(t, "番号が上限のファイルの名前の変更", a.RenameFile(id, "上限の先"), session.ErrRevision)
	if version := read(t, a.body(id)); version.Revision != last || version.Document.Name() != "後" {
		t.Errorf("拒んだ変更の後の本体 = %d %q", version.Revision, version.Document.Name())
	}
}

func TestRenamingAnOpenFileIsAnEdit(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	a.open(t, id)
	edited := must[session.Snapshot](t)(a.session.Apply(id, 0, document.DeleteElement{ID: "photo"}))

	check(t, a.RenameFile(id, "後"))
	now := must[session.Snapshot](t)(a.session.Get(id))
	if now.Document.Name() != "後" || now.Revision != edited.Revision+1 {
		t.Errorf("編集中の文書 = %d %q", now.Revision, now.Document.Name())
	}
	holds(t, a.body(id), now.Document.Contents())
	a.matchesBodies(t)

	undone := must[session.Snapshot](t)(a.session.Undo(id, now.Revision))
	if undone.Document.Name() != "旅のしおり" || len(undone.Document.Contents().Elements) != 0 {
		t.Errorf("取り消した後 = %+v", undone.Document.Contents())
	}
}

func TestSaveAsEditsTheCopyAndKeepsTheOriginal(t *testing.T) {
	for _, c := range []struct {
		name   string
		open   bool
		broken bool
	}{{"開いている", true, false}, {"開いていない", false, false}, {"開いていて、本体の画像でない中身が壊れている", true, true}} {
		t.Run(c.name, func(t *testing.T) {
			a := start(t, t.TempDir())
			signup, _ := a.folders(t)
			id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
			want := read(t, a.body(id)).Document.Contents()
			if c.open {
				a.open(t, id)
				unsaved := want.Elements["photo"].Attributes
				unsaved.Name = "未保存の編集"
				must[session.Snapshot](t)(a.session.Apply(id, 0, document.UpdateElement{ID: "photo", Attributes: unsaved}))
				want = must[session.Snapshot](t)(a.session.Get(id)).Document.Contents()
			}
			if c.broken {
				damage(t, a.body(id), func(b []byte) []byte {
					r := must[*zip.Reader](t)(zip.NewReader(bytes.NewReader(b), int64(len(b))))
					for _, f := range r.File {
						if f.Name == "document.json" {
							b[must[int64](t)(f.DataOffset())+4] ^= 0xff
						}
					}
					return b
				})
				if _, err := designfile.Read(a.body(id)); err == nil {
					t.Fatal("本体が壊れていない")
				}
			}
			before := bytesOf(t, a.body(id))

			copied := must[session.Snapshot](t)(a.SaveAs(id, "別名"))
			as := copied.Document.ID()
			if as == id || !document.IsGenerated(as) {
				t.Fatalf("別名保存した識別子 = %q", as)
			}
			want.ID, want.Settings.Name = as, "別名"
			holds(t, a.body(as), want)
			if editing := a.session.List(); len(editing) != 1 || !reflect.DeepEqual(editing[0].Document.Contents(), want) {
				t.Errorf("別名保存の後に編集中のファイル = %+v", editing)
			}
			if file := a.file(t, as); file.Folder != signup || file.Name != "別名" {
				t.Errorf("別名保存したファイルの一覧 = %+v", file)
			}
			check(t, a.RenameFile(as, "さらに編集"))
			if !bytes.Equal(bytesOf(t, a.body(id)), before) {
				t.Error("元のファイルが変わった")
			}
		})
	}
}

type editing struct {
	*appfolder.Folder
	edit func()
}

func (e *editing) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	body, err := e.Folder.Save(version, images)
	if edit := e.edit; edit != nil {
		e.edit = nil
		edit()
	}
	return body, err
}

func TestEditDuringSaveAsMovesToTheCopy(t *testing.T) {
	slow := &editing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { slow.Folder = f; return slow })
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "元"))
	a.open(t, id)
	page := a.session.List()[0].Document.Contents().Settings.PageOrder[0]
	slow.edit = func() {
		must[session.Snapshot](t)(a.session.Apply(id, 0, document.CreateElement{ID: "途中", Parent: document.InPage(page), Attributes: document.Attributes{Content: document.Group{}}}))
	}
	copied := must[session.Snapshot](t)(a.SaveAs(id, "別名"))
	if len(copied.Document.Contents().Elements) != 1 {
		t.Error("別名保存の途中の編集が、編集中のファイルから消えた")
	}
	holds(t, a.body(copied.Document.ID()), copied.Document.Contents())
	if files := a.list(t).Files; len(files) != 2 {
		t.Errorf("別名保存の後の一覧 = %+v", files)
	}
}

func TestClosingDuringSaveAsOpensTheCopy(t *testing.T) {
	for _, c := range []struct {
		name string
		late func(edit, closing func()) (first, second func())
		kept bool
	}{
		{"写した後に、編集して閉じる", func(edit, closing func()) (first, second func()) { return func() { edit(); closing() }, nil }, false},
		{"写した後に編集し、写し直した後に閉じる", func(edit, closing func()) (first, second func()) { return edit, closing }, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			slow := &editing{}
			a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { slow.Folder = f; return slow })
			signup, _ := a.folders(t)
			id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
			opened := a.open(t, id)
			page := opened.Document.Contents().Settings.PageOrder[0]
			add := func(element document.ElementID) {
				t.Helper()
				now := must[session.Snapshot](t)(a.session.Get(id))
				must[session.Snapshot](t)(a.session.Apply(id, now.Revision, document.CreateElement{ID: element, Parent: document.InPage(page), Attributes: document.Attributes{Content: document.Group{}}}))
			}
			add("未保存")
			before := bytesOf(t, a.body(id))
			var closed session.Snapshot
			first, second := c.late(func() { add("写した後") }, func() { closed = must[session.Snapshot](t)(a.session.Close(id)) })
			slow.edit = func() { slow.edit = second; first() }

			copied := must[session.Snapshot](t)(a.SaveAs(id, "別名"))
			elements := copied.Document.Contents().Elements
			if _, found := elements["未保存"]; !found {
				t.Error("閉じる前の未保存の編集が、コピーから消えた")
			}
			if _, found := elements["写した後"]; found != c.kept {
				t.Errorf("写した後の編集がコピーにあるか = %t, want %t", found, c.kept)
			}
			if _, found := closed.Document.Contents().Elements["写した後"]; !found {
				t.Error("写した後の編集が、閉じた側に返っていない")
			}
			holds(t, a.body(copied.Document.ID()), copied.Document.Contents())
			if editing := a.session.List(); len(editing) != 1 || editing[0].Document.ID() != copied.Document.ID() {
				t.Errorf("別名保存の後に編集中のファイル = %+v", editing)
			}
			if files := a.list(t).Files; len(files) != 2 || !bytes.Equal(bytesOf(t, a.body(id)), before) {
				t.Errorf("元のファイルが変わったか、一覧が違う: %+v", files)
			}
		})
	}
}

type changing struct {
	*appfolder.Folder
	change func()
}

func (c *changing) LoadOutside(path string) (session.Snapshot, workspace.Images, io.Closer, error) {
	version, images, source, err := c.Folder.LoadOutside(path)
	c.change()
	return version, images, source, err
}

func TestImportReadsOneVersion(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(source string, other []byte) error
		want   error
	}{
		{"別のファイルに置き換わる", func(source string, other []byte) error {
			replacement := source + ".新しい"
			return errors.Join(os.WriteFile(replacement, other, 0o600), os.Rename(replacement, source))
		}, nil},
		{"同じファイルに上書きされる", func(source string, other []byte) error { return os.WriteFile(source, other, 0o600) }, zip.ErrChecksum},
	} {
		t.Run(c.name, func(t *testing.T) {
			source := outside(t, outsideID)
			slow := &changing{change: func() { check(t, c.change(source, withOtherPhoto(t, source))) }}
			a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { slow.Folder = f; return slow })
			signup, _ := a.folders(t)
			id, err := a.Import(source, signup)
			refuses(t, "読む途中で変わったファイルの取り込み", err, c.want)
			if err == nil {
				holds(t, a.body(id), design(id, "旅のしおり"))
			} else if files := a.list(t).Files; len(files) != 0 {
				t.Errorf("失敗した取り込みが一覧に出た: %+v", files)
			}
		})
	}
}

func withOtherPhoto(t *testing.T, path string) []byte {
	t.Helper()
	other := bytes.ToLower(photo)
	sum := func(b []byte) []byte { return binary.LittleEndian.AppendUint32(nil, crc32.ChecksumIEEE(b)) }
	changed := bytes.ReplaceAll(bytes.ReplaceAll(bytesOf(t, path), photo, other), sum(photo), sum(other))
	copied := filepath.Join(t.TempDir(), "別の版.aigaki")
	check(t, os.WriteFile(copied, changed, 0o600))
	read(t, copied)
	if content := must[[]byte](t)(designfile.ReadImage(copied, "photo", document.PNG)); !bytes.Equal(content, other) {
		t.Fatal("別の版の画像が変わっていない")
	}
	return changed
}

func TestImportedDuplicateBecomesAnotherFile(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	source := outside(t, outsideID)
	original := bytesOf(t, source)
	first := must[document.FileID](t)(a.Import(source, signup))
	if first != outsideID || a.file(t, first).Name != "旅のしおり" {
		t.Errorf("重ならない取り込み = %+v", a.file(t, first))
	}

	duplicate := func(what string, body bool) {
		t.Helper()
		var before []byte
		if body {
			before = bytesOf(t, a.body(outsideID))
		}
		id := must[document.FileID](t)(a.Import(source, checkout))
		if id == outsideID || !document.IsGenerated(id) {
			t.Fatalf("%sの取り込みの識別子 = %q", what, id)
		}
		if file := a.file(t, id); file.Name != "旅のしおり コピー" || file.Folder != checkout {
			t.Errorf("%sの取り込みの一覧 = %+v", what, file)
		}
		want := design(id, "旅のしおり コピー")
		holds(t, a.body(id), want)
		if body && !bytes.Equal(bytesOf(t, a.body(outsideID)), before) {
			t.Errorf("%sの取り込みで、前からあるファイルが変わった", what)
		}
	}
	duplicate("2 度目", true)
	check(t, os.Rename(a.body(outsideID), filepath.Join(t.TempDir(), "外した本体")))
	a = a.restart(t)
	duplicate("本体がなくなった識別子", false)

	a = start(t, t.TempDir())
	signup, checkout = a.folders(t)
	write(t, a.body(outsideID), design(outsideID, "索引にない本体"), 3)
	duplicate("索引にない本体と重なる識別子", true)
	if !bytes.Equal(bytesOf(t, source), original) {
		t.Error("取り込みの元のファイルが変わった")
	}
}

func TestForeignIdentifiersNeverNameFiles(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	for _, id := range []document.FileID{"../../外", "/絶対", ".", "untitled", document.FileID(strings.ToLower(string(outsideID))), document.FileID(strings.Repeat("A", 300)), "が", "か\u3099"} {
		got := must[document.FileID](t)(a.Import(outside(t, id), signup))
		if got == id || !document.IsGenerated(got) {
			t.Errorf("%q の取り込みの識別子 = %q", id, got)
			continue
		}
		if name := a.file(t, got).Name; name != "旅のしおり" {
			t.Errorf("%q の取り込みの名前 = %q", id, name)
		}
	}
	a.matchesBodies(t)
}

func TestImportReadsLinksAndRefusesWhatCannotBeRead(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	source := outside(t, outsideID)
	in := func(name string) string { return filepath.Join(filepath.Dir(source), name) }

	check(t, os.Symlink(in("ない.aigaki"), in("切れたリンク")))
	check(t, syscall.Mkfifo(in("パイプ"), 0o600))
	check(t, os.WriteFile(in("壊れている"), bytesOf(t, source)[:300], 0o600))
	check(t, os.WriteFile(in("読めない"), bytesOf(t, source), 0))
	check(t, os.WriteFile(in("新しい版"), nextVersion(t, source), 0o600))
	for name, want := range map[string]error{
		"ない": os.ErrNotExist, "切れたリンク": os.ErrNotExist, "パイプ": appfolder.ErrNotRegular, ".": appfolder.ErrNotRegular,
		"壊れている": zip.ErrFormat, "読めない": os.ErrPermission, "新しい版": designfile.ErrVersion,
	} {
		_, err := a.Import(in(name), signup)
		refuses(t, name+"ファイルの取り込み", err, want)
	}
	_, err := a.Import(source, "ない")
	refuses(t, "ないフォルダへの取り込み", err, workspace.ErrNotFound)
	if files := a.list(t).Files; len(files) != 0 {
		t.Errorf("失敗した取り込みが一覧に残った: %+v", files)
	}
	a.matchesBodies(t)

	check(t, os.Symlink(source, in("リンク")))
	id := must[document.FileID](t)(a.Import(in("リンク"), signup))
	holds(t, a.body(id), design(id, "旅のしおり"))
	if info := must[os.FileInfo](t)(os.Lstat(in("リンク"))); info.Mode().Type() != os.ModeSymlink {
		t.Error("取り込みの元のリンクが変わった")
	}
}

func nextVersion(t *testing.T, path string) []byte {
	t.Helper()
	from := must[*zip.ReadCloser](t)(zip.OpenReader(path))
	defer from.Close()
	var to bytes.Buffer
	w := zip.NewWriter(&to)
	for _, f := range from.File {
		content := must[[]byte](t)(fs.ReadFile(from, f.Name))
		entry := must[io.Writer](t)(w.CreateHeader(&zip.FileHeader{Name: f.Name, Method: f.Method}))
		must[int](t)(entry.Write(bytes.Replace(content, []byte(`"formatVersion":1`), []byte(`"formatVersion":2`), 1)))
	}
	check(t, w.Close())
	return to.Bytes()
}

type failing struct {
	*appfolder.Folder
	err    error
	record error
}

func (f *failing) Record(state workspace.State, bodies ...workspace.Body) error {
	if f.record != nil {
		return f.record
	}
	return f.Folder.Record(state, bodies...)
}

func (f *failing) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	if f.err != nil {
		return workspace.Body{}, f.err
	}
	return f.Folder.Save(version, images)
}

func TestFailedImportCanBeRepeated(t *testing.T) {
	full := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { full.Folder = f; return full })
	signup, checkout := a.folders(t)
	source := outside(t, outsideID)
	full.err = syscall.ENOSPC
	_, err := a.Import(source, signup)
	refuses(t, "空きがないときの取り込み", err, syscall.ENOSPC)
	if files := a.list(t).Files; len(files) != 0 {
		t.Errorf("失敗した取り込みが一覧に出た: %+v", files)
	}
	full.err = nil
	id := must[document.FileID](t)(a.Import(source, checkout))
	if file := a.file(t, id); id != outsideID || file.Name != "旅のしおり" || file.Folder != checkout {
		t.Errorf("もう一度取り込んだ結果 = %+v", file)
	}
}

func TestFailuresKeepTheEditedFile(t *testing.T) {
	full := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { full.Folder = f; return full })
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "元"))
	a.open(t, id)
	before := bytesOf(t, a.body(id))

	full.record = syscall.ENOSPC
	_, err := a.SaveAs(id, "別名")
	refuses(t, "索引を書けない別名保存", err, syscall.ENOSPC)
	if editing := a.session.List(); len(editing) != 1 || editing[0].Document.ID() != id {
		t.Errorf("失敗した別名保存の後に編集中のファイル = %+v", editing)
	}
	full.record, full.err = nil, syscall.ENOSPC
	refuses(t, "本体を書けない名前の変更", a.RenameFile(id, "後"), syscall.ENOSPC)
	if now := must[session.Snapshot](t)(a.session.Get(id)); now.Document.Name() != "後" || now.Revision != 1 {
		t.Errorf("本体を書けなかった後の編集中の文書 = %d %q", now.Revision, now.Document.Name())
	}
	if name := a.file(t, id).Name; name != "元" || !bytes.Equal(bytesOf(t, a.body(id)), before) {
		t.Errorf("本体を書けなかった後の一覧の名前 = %q", name)
	}

	a = a.restart(t)
	a.matchesBodies(t)
	if files := a.list(t).Files; len(files) != 2 || files[1].Name != "別名" || files[1].Folder != signup {
		t.Errorf("起動し直した後の一覧 = %+v", files)
	}
}

func TestMovesStayInTheProjectAndMakeNoCycle(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	shop := a.list(t).Projects[0].ID
	inner := must[workspace.FolderID](t)(a.CreateFolder(shop, signup, "中"))
	deep := must[workspace.FolderID](t)(a.CreateFolder(shop, inner, "奥"))
	personal := must[workspace.ProjectID](t)(a.CreateProject("個人サイト"))
	top := must[workspace.FolderID](t)(a.CreateFolder(personal, "", "トップ"))
	id := must[document.FileID](t)(a.CreateFile(inner, "商品画面"))
	before := a.list(t)

	refuses(t, "自分の中への移動", a.MoveFolder(signup, signup), workspace.ErrCycle)
	refuses(t, "子孫の中への移動", a.MoveFolder(signup, deep), workspace.ErrCycle)
	refuses(t, "ほかのプロジェクトへのフォルダの移動", a.MoveFolder(signup, top), workspace.ErrOtherProject)
	refuses(t, "ほかのプロジェクトへのファイルの移動", a.MoveFile(id, top), workspace.ErrOtherProject)
	refuses(t, "ないフォルダへのファイルの移動", a.MoveFile(id, "ない"), workspace.ErrNotFound)
	refuses(t, "ないフォルダへのフォルダの移動", a.MoveFolder(signup, "ない"), workspace.ErrNotFound)
	refuses(t, "ないファイルの移動", a.MoveFile("ない", signup), workspace.ErrNotFound)
	_, err := a.CreateFolder(personal, signup, "名前")
	refuses(t, "ほかのプロジェクトのフォルダの中でのフォルダの作成", err, workspace.ErrOtherProject)
	_, err = a.CreateFolder("ない", "", "名前")
	refuses(t, "ないプロジェクトでのフォルダの作成", err, workspace.ErrNotFound)
	_, err = a.CreateFile("ない", "名前")
	refuses(t, "ないフォルダでのファイルの作成", err, workspace.ErrNotFound)
	if after := a.list(t); !reflect.DeepEqual(after, before) {
		t.Errorf("拒んだ操作で一覧が変わった\n got %+v\nwant %+v", after, before)
	}

	check(t, a.MoveFolder(inner, checkout))
	a = a.restart(t)
	parents := map[workspace.FolderID]workspace.FolderID{}
	for _, folder := range a.list(t).Folders {
		parents[folder.ID] = folder.Parent
	}
	want := map[workspace.FolderID]workspace.FolderID{signup: "", checkout: "", inner: checkout, deep: inner, top: ""}
	if !reflect.DeepEqual(parents, want) {
		t.Errorf("移動の後の親 = %v, want %v", parents, want)
	}
	if file := a.file(t, id); file.Folder != inner {
		t.Errorf("フォルダを移した後のファイルの置き先 = %q", file.Folder)
	}
	check(t, a.MoveFolder(inner, ""))
	for _, folder := range a.list(t).Folders {
		if folder.ID == inner && (folder.Parent != "" || folder.Project != shop) {
			t.Errorf("いちばん上に戻したフォルダ = %+v", folder)
		}
	}
}

func TestNamesMayRepeatButNotBeBlank(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	shop := a.list(t).Projects[0].ID
	const odd = "a/b:c\n\x00'\"%"
	id := must[document.FileID](t)(a.CreateFile(signup, odd))
	must[document.FileID](t)(a.CreateFile(signup, odd))
	must[workspace.FolderID](t)(a.CreateFolder(shop, "", odd))
	must[workspace.FolderID](t)(a.CreateFolder(shop, "", odd))
	must[workspace.ProjectID](t)(a.CreateProject(odd))
	a = a.restart(t)
	index := a.list(t)
	if len(index.Files) != 2 || index.Files[0].Name != odd || len(index.Folders) != 4 || index.Folders[3].Name != odd || index.Projects[1].Name != odd {
		t.Errorf("同じ名前を付けた一覧 = %+v", index)
	}
	for _, name := range []string{"", " \t\n　", "\xff"} {
		_, project := a.CreateProject(name)
		_, folder := a.CreateFolder(shop, "", name)
		_, file := a.CreateFile(signup, name)
		_, copied := a.SaveAs(id, name)
		for what, err := range map[string]error{"プロジェクト": project, "フォルダ": folder, "ファイル": file, "別名保存": copied, "名前の変更": a.RenameFile(id, name)} {
			refuses(t, fmt.Sprintf("%sの名前 %q", what, name), err, workspace.ErrName)
		}
	}
	blank := filepath.Join(t.TempDir(), "空白.aigaki")
	write(t, blank, design(outsideID, " \t\n　"), 0)
	_, err := a.Import(blank, signup)
	refuses(t, "空白だけの名前のファイルの取り込み", err, workspace.ErrName)
	if after := a.list(t); !reflect.DeepEqual(after, index) {
		t.Errorf("拒んだ名前で一覧が変わった: %+v", after)
	}
}

type listing struct {
	*appfolder.Folder
	saving func()
	listed chan struct{}
}

func (l *listing) Index() (workspace.Index, error) {
	select {
	case l.listed <- struct{}{}:
	default:
	}
	return l.Folder.Index()
}

func (l *listing) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	l.saving()
	return l.Folder.Save(version, images)
}

func TestListWaitsForTheChange(t *testing.T) {
	during := &listing{listed: make(chan struct{})}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { during.Folder = f; return during })
	signup, _ := a.folders(t)
	done := make(chan workspace.Index)
	during.saving = func() {
		go func() {
			index, _ := a.List()
			done <- index
		}()
		select {
		case <-during.listed:
			t.Error("ファイルを作っている途中で、一覧を読んだ")
		case <-time.After(100 * time.Millisecond):
		}
	}
	must[document.FileID](t)(a.CreateFile(signup, "新規"))
	if index := <-done; len(index.Files) != 1 {
		t.Errorf("待った後の一覧 = %+v", index)
	}
}

func TestFolderPathMayHoldAnyCharacter(t *testing.T) {
	a := start(t, filepath.Join(t.TempDir(), "保存 先?a=b#c%41&d"))
	a.folders(t)
	if folders := a.restart(t).list(t).Folders; len(folders) != 2 {
		t.Errorf("起動し直した後のフォルダ = %+v", folders)
	}
	if _, err := os.Stat(filepath.Join(a.path, "catalog.sqlite")); err != nil {
		t.Error(err)
	}
}
