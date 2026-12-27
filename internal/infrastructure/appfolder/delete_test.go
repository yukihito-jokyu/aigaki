package appfolder_test

import (
	"bytes"
	"errors"
	"io/fs"
	"os"
	"reflect"
	"slices"
	"strconv"
	"sync"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func (a app) putBack(t *testing.T, id document.FileID) {
	t.Helper()
	check(t, os.Rename(a.trashed(id), a.body(id)))
}

func (a app) hasNoFile(t *testing.T, when string) {
	t.Helper()
	if files := a.list(t).Files; len(files) != 0 {
		t.Errorf("%sの一覧 = %+v", when, files)
	}
	if _, err := os.Lstat(a.body(outsideID)); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("%sの本体 = %v", when, err)
	}
}

func TestDeletedFileReturnsFromTheTrash(t *testing.T) {
	a := start(t, t.TempDir())
	_, checkout := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), checkout))
	listed, content := a.file(t, id), bytesOf(t, a.body(id))
	permission := allowing(codex, id, access.Editable)
	check(t, a.storage.SetPermission(permission))

	check(t, a.DeleteFile(id, func(id document.FileID) error {
		if state := must[workspace.Index](t)(a.storage.Index()).Files[0].State; state != workspace.Missing {
			t.Errorf("ゴミ箱に移すときの索引 = %q。ここで止まると、本体がないのに一覧に残る", state)
		}
		return a.trash(id)
	}))
	a.hasNoFile(t, "削除した後")
	if !bytes.Equal(bytesOf(t, a.trashed(id)), content) {
		t.Error("ゴミ箱に移した本体の中身が変わった")
	}
	refuses(t, "削除したファイルの削除", a.DeleteFile(id, a.trash), workspace.ErrNotFound)
	a = a.restart(t)
	a.hasNoFile(t, "起動し直した後")

	a.putBack(t, id)
	a = a.restart(t)
	if got := a.file(t, id); got != listed || got.Folder != checkout {
		t.Errorf("戻した後の一覧 = %+v, want %+v", got, listed)
	}
	if !bytes.Equal(bytesOf(t, a.body(id)), content) {
		t.Error("戻した本体の中身が変わった")
	}
	if got := must[[]access.Permission](t)(a.storage.Permissions()); !slices.Equal(got, []access.Permission{permission}) {
		t.Errorf("戻した後の許可 = %v, want %v", got, permission)
	}
}

func TestUnsavedEditsGoToTheTrash(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	a.writing.intercept(noSpace)
	a.edit(t, id, "書けない編集")
	first := a.until(t, id, "保存失敗", failed)
	err := a.DeleteFile(id, func(document.FileID) error {
		t.Error("編集を書けないのに、ゴミ箱に移した")
		return nil
	})
	refuses(t, "編集を書けない削除", err, session.ErrUnsaved)
	refuses(t, "編集を書けない削除の理由", err, syscall.ENOSPC)
	if again := a.save(t, id); again.Alert <= first.Alert || a.file(t, id).State != workspace.Present {
		t.Errorf("編集を書けない削除の後 = %+v, want 一覧と編集に残り、もう一度知らせる", again)
	}

	var last session.Snapshot
	once := sync.OnceFunc(func() { last = a.edit(t, id, "本体を書く間の編集") })
	a.writing.intercept(func(session.Snapshot) error { once(); return nil })
	check(t, a.DeleteFile(id, a.trash))
	a.hasNoFile(t, "削除した後")
	holds(t, a.trashed(id), last.Document.Contents())
	if _, err := a.session.Get(id); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("削除したファイルの Get() = %v", err)
	}
}

func TestDeletionStoppedByTheIndexGivesItsOwnReason(t *testing.T) {
	faults := &faulty{called: map[string]bool{}}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { faults.Folder = f; return faults })
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	a.open(t, id)
	a.edit(t, id, "編集")
	faults.during = sync.OnceFunc(func() { a.edit(t, id, "本体を書く間の編集") })
	faults.calls, faults.failing = nil, 2
	err := a.DeleteFile(id, func(document.FileID) error {
		t.Error("最後の編集を書く前に、ゴミ箱に移した")
		return nil
	})
	if save, _ := a.session.Saves(); faults.calls[1] != "Record" || save[0].Alert != 0 {
		t.Fatalf("索引だけを書けない保存 = %q, %+v", faults.calls, save[0])
	}
	if !errors.Is(err, syscall.ENOSPC) || errors.Is(err, session.ErrUnsaved) {
		t.Errorf("保存失敗の画面が出ないときの失敗 = %v, want 索引を書けない理由だけ", err)
	}
}

func TestFailedDeletionKeepsTheFileOpen(t *testing.T) {
	for failing := 1; ; failing++ {
		faults := &faulty{called: map[string]bool{}}
		a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { faults.Folder = f; return faults })
		signup, _ := a.folders(t)
		id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
		a.open(t, id)
		edited := a.edit(t, id, "編集")
		check(t, a.Save(id))
		listed := a.file(t, id)

		faults.calls, faults.failing = nil, failing
		err := a.DeleteFile(id, func(id document.FileID) error {
			return faults.try("ゴミ箱", func() error { return a.trash(id) })
		})
		faults.failing = 0
		if len(faults.calls) < failing {
			check(t, err)
			return
		}
		what := faults.calls[failing-1] + " が失敗した削除"
		refuses(t, what, err, syscall.ENOSPC)
		if got := a.file(t, id); got != listed {
			t.Errorf("%sの後の一覧 = %+v, want %+v", what, got, listed)
		}
		if _, err := a.session.Undo(id, edited.Revision); err != nil {
			t.Errorf("%sの後の取り消し = %v", what, err)
		}
		holds(t, a.body(id), edited.Document.Contents())
	}
}

func TestNothingWritesADeletedFile(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	type result struct {
		name      string
		err, want error
	}
	runs := []struct {
		name string
		run  func() error
		want error
	}{
		{"保存", func() error { return a.Save(id) }, session.ErrNotOpen},
		{"閉じる処理", func() error { return a.CloseFile(id) }, session.ErrNotOpen},
		{"開く処理", func() error { _, err := a.OpenFile(id); return err }, workspace.ErrNotFound},
		{"名前の変更", func() error { return a.RenameFile(id, "後") }, workspace.ErrNotFound},
		{"別名保存", func() error { _, err := a.SaveAs(id, "別名"); return err }, workspace.ErrNotFound},
	}
	finished := make(chan result, len(runs))
	check(t, a.DeleteFile(id, func(id document.FileID) error {
		for _, r := range runs {
			go func() { finished <- result{r.name, r.run(), r.want} }()
		}
		_, err := a.session.Apply(id, 0, document.RenameFile{Name: "削除の途中の編集"})
		refuses(t, "削除の途中の編集", err, session.ErrNotOpen)
		a.AutoSave(id)
		select {
		case r := <-finished:
			t.Errorf("削除が終わる前に、%sが終わった", r.name)
			finished <- r
		case <-time.After(100 * time.Millisecond):
		}
		return a.trash(id)
	}))
	within(t, "削除を待っていた処理", func() {
		for range runs {
			r := <-finished
			refuses(t, "削除したファイルの"+r.name, r.err, r.want)
		}
	})
	time.Sleep(100 * time.Millisecond)
	a.hasNoFile(t, "待っていた処理の後")
	a.matchesBodies(t)
}

func TestFileWithoutABodyLeavesTheList(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	check(t, os.Remove(a.body(id)))
	check(t, a.DeleteFile(id, func(document.FileID) error {
		t.Error("ない本体をゴミ箱に移そうとした")
		return nil
	}))
	a.hasNoFile(t, "本体のないファイルを削除した後")
}

func TestOnlyEmptyPlacesAreDeleted(t *testing.T) {
	broken := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { broken.Folder = f; return broken })
	signup, checkout := a.folders(t)
	shop := a.list(t).Projects[0].ID
	inner := must[workspace.FolderID](t)(a.CreateFolder(shop, signup, "中"))
	personal := must[workspace.ProjectID](t)(a.CreateProject("個人サイト"))
	top := must[workspace.FolderID](t)(a.CreateFolder(personal, "", "トップ"))
	must[workspace.ProjectID](t)(a.CreateProject("残る空のプロジェクト"))
	kept := a.file(t, must[document.FileID](t)(a.CreateFile(top, "残るファイル")))
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), checkout))
	broken.err = syscall.ENOSPC
	if _, err := a.CreateFile(checkout, "書きかけ"); err == nil {
		t.Fatal("書きかけの行を用意できない")
	}

	before := a.list(t)
	refuses(t, "中にフォルダがあるフォルダの削除", a.DeleteFolder(signup), workspace.ErrNotEmpty)
	refuses(t, "中にファイルがあるフォルダの削除", a.DeleteFolder(checkout), workspace.ErrNotEmpty)
	refuses(t, "中にフォルダがあるプロジェクトの削除", a.DeleteProject(shop), workspace.ErrNotEmpty)
	refuses(t, "ないフォルダの削除", a.DeleteFolder("ない"), workspace.ErrNotFound)
	refuses(t, "ないプロジェクトの削除", a.DeleteProject("ない"), workspace.ErrNotFound)
	if after := a.list(t); !reflect.DeepEqual(after, before) {
		t.Errorf("断った削除の後の一覧 = %+v, want %+v", after, before)
	}

	check(t, a.DeleteFile(id, a.trash))
	want := before
	want.Files = []workspace.File{kept}
	remains := func(when string, gone ...workspace.FolderID) {
		t.Helper()
		want.Folders = slices.DeleteFunc(want.Folders, func(f workspace.Folder) bool { return slices.Contains(gone, f.ID) })
		if got := a.list(t); !reflect.DeepEqual(got, want) {
			t.Errorf("%sの一覧 = %+v, want %+v", when, got, want)
		}
	}
	for _, folder := range []workspace.FolderID{checkout, inner} {
		check(t, a.DeleteFolder(folder))
		remains("空のフォルダを削除した後", folder)
	}
	a = a.restart(t)
	remains("起動し直した後")
	check(t, a.DeleteFolder(signup))
	check(t, a.DeleteProject(shop))
	a = a.restart(t)
	want.Projects = want.Projects[1:]
	remains("空のプロジェクトを削除した後", signup)
}

func TestFileReturnedWithoutItsFolderGoesToTheFirst(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), checkout))
	check(t, a.DeleteFile(id, a.trash))
	check(t, a.DeleteFolder(checkout))
	if again := must[document.FileID](t)(a.Import(outside(t, outsideID), signup)); again == id {
		t.Error("フォルダも削除した後の取り込みが、削除したファイルの識別子を使い直した")
	}
	a.putBack(t, id)
	if file := a.restart(t).file(t, id); file.Folder != signup || file.Name != "旅のしおり" {
		t.Errorf("フォルダを削除した後に戻したファイル = %+v, want 最初のフォルダ %q", file, signup)
	}
}

func TestPlaceNamesLastAfterRestart(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	must[workspace.ProjectID](t)(a.CreateProject("個人サイト"))
	want := a.list(t)
	shop := want.Projects[0].ID
	want.Projects[0].Name, want.Folders[0].Name = "お店", "登録"

	check(t, a.RenameProject(shop, "お店"))
	check(t, a.RenameFolder(signup, "登録"))
	refuses(t, "空白だけのプロジェクトの名前", a.RenameProject(shop, " "), workspace.ErrName)
	refuses(t, "空白だけのフォルダの名前", a.RenameFolder(checkout, " "), workspace.ErrName)
	refuses(t, "ないプロジェクトの名前の変更", a.RenameProject("ない", "後"), workspace.ErrNotFound)
	refuses(t, "ないフォルダの名前の変更", a.RenameFolder("ない", "後"), workspace.ErrNotFound)
	if got := a.restart(t).list(t); !reflect.DeepEqual(got, want) {
		t.Errorf("起動し直した後の一覧 = %+v, want %+v", got, want)
	}
}

type fakeMac struct {
	screen.Mac
	trash func(document.FileID) error
}

func (m fakeMac) Trash(id document.FileID) error { return m.trash(id) }

func TestScreenReceivesWhyNothingWasDeleted(t *testing.T) {
	a := startSaving(t, t.TempDir())
	signup, _ := a.folders(t)
	shop := a.list(t).Projects[0].ID
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	documents := screen.NewDocuments(a.session, a.Workspace, fakeMac{trash: func(document.FileID) error { return fs.ErrPermission }})
	want := func(what, reason string, err error) {
		t.Helper()
		if err == nil {
			t.Errorf("%sが成功した", what)
		} else if got := string(screen.MarshalError(err)); got != strconv.Quote(reason) {
			t.Errorf("%sの理由 = %s, want %q", what, got, reason)
		}
	}
	want("ファイルのあるフォルダの削除", "notEmpty", documents.DeleteFolder(signup))
	want("フォルダのあるプロジェクトの削除", "notEmpty", documents.DeleteProject(shop))
	want("ゴミ箱に移せない削除", "permission", documents.DeleteFile(id))
	check(t, documents.OpenFile(id))
	a.writing.intercept(noSpace)
	a.edit(t, id, "書けない編集")
	want("編集を書けない削除", "unsaved", documents.DeleteFile(id))
}
