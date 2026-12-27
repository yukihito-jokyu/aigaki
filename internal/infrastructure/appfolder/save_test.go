package appfolder_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"testing/iotest"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

type writing struct {
	*appfolder.Folder
	before     func(session.Snapshot) error
	mu         sync.Mutex
	copies     sync.RWMutex
	stopped    bool
	copying    func(session.Snapshot) error
	removing   error
	copied     []int
	active     int
	overlapped bool
	written    map[document.FileID][]int
}

func (w *writing) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	id := version.Document.ID()
	w.mu.Lock()
	w.active++
	w.overlapped = w.overlapped || w.active > 1
	before := w.before
	w.written[id] = append(w.written[id], version.Revision)
	w.mu.Unlock()
	defer func() {
		w.mu.Lock()
		w.active--
		w.mu.Unlock()
	}()
	if before != nil {
		if err := before(version); err != nil {
			return workspace.Body{}, err
		}
	}
	return w.Folder.Save(version, images)
}

func (w *writing) SaveCopy(name workspace.CopyName, version session.Snapshot, images map[document.AssetID][]byte, at time.Time) error {
	w.copies.RLock()
	defer w.copies.RUnlock()
	if w.stopped {
		return errStopped
	}
	w.mu.Lock()
	copying := w.copying
	w.copied = append(w.copied, version.Revision)
	w.mu.Unlock()
	if copying != nil {
		if err := copying(version); err != nil {
			return err
		}
	}
	return w.Folder.SaveCopy(name, version, images, at)
}

func (w *writing) RemoveCopy(name workspace.CopyName) error {
	w.copies.RLock()
	defer w.copies.RUnlock()
	w.mu.Lock()
	removing := w.removing
	w.mu.Unlock()
	if w.stopped {
		removing = errStopped
	}
	if removing != nil {
		return removing
	}
	return w.Folder.RemoveCopy(name)
}

var errStopped = errors.New("アプリを止めた")

func (w *writing) stop() {
	w.copies.Lock()
	defer w.copies.Unlock()
	w.stopped = true
}

func (w *writing) intercept(before func(session.Snapshot) error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.before = before
}

func (w *writing) revisions(t *testing.T, id document.FileID) []int {
	t.Helper()
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.overlapped {
		t.Error("本体を 2 件同時に書いた")
	}
	return slices.Clone(w.written[id])
}

type autosaved struct {
	app
	writing *writing
	changed chan struct{}
}

func startSaving(t *testing.T, path string) autosaved {
	t.Helper()
	storage := must[*appfolder.Folder](t)(appfolder.Open(path))
	a := autosaved{writing: &writing{Folder: storage, written: map[document.FileID][]int{}}, changed: make(chan struct{}, 1)}
	var w *workspace.Workspace
	files := session.New(func(c session.Change) {
		w.AutoSave(c.FileID)
		select {
		case a.changed <- struct{}{}:
		default:
		}
	})
	w = must[*workspace.Workspace](t)(workspace.Open(a.writing, files))
	a.app = app{w, files, storage, path}
	t.Cleanup(func() {
		a.writing.stop()
		w.List()
		storage.Close()
	})
	return a
}

func (a autosaved) save(t *testing.T, id document.FileID) session.Save {
	t.Helper()
	files, _ := a.session.Saves()
	i := slices.IndexFunc(files, func(f session.Save) bool { return f.Document.ID() == id })
	if i < 0 {
		t.Fatalf("%q が開かれていない", id)
	}
	return files[i]
}

func (a autosaved) until(t *testing.T, id document.FileID, what string, reached func(session.Save) bool) session.Save {
	t.Helper()
	timeout := time.After(20 * time.Second)
	for {
		if save := a.save(t, id); reached(save) {
			return save
		}
		select {
		case <-a.changed:
		case <-timeout:
			t.Fatalf("%sにならない: %+v", what, a.save(t, id))
		}
	}
}

func saved(s session.Save) bool { return s.State == session.Idle && s.Saved == s.Revision }
func failed(s session.Save) bool {
	return s.State == session.Failed && (s.Copied == s.Revision || s.CopyFailure != nil)
}

func (a app) edit(t testing.TB, id document.FileID, name string) session.Snapshot {
	t.Helper()
	for {
		now := must[session.Snapshot](t)(a.session.Get(id))
		var element document.ElementID
		var attributes document.Attributes
		for element = range now.Document.Contents().Elements {
			attributes = now.Document.Contents().Elements[element].Attributes
		}
		attributes.Name = name
		next, err := a.session.Apply(id, now.Revision, document.UpdateElement{ID: element, Attributes: attributes})
		if !errors.Is(err, session.ErrRevisionConflict) {
			check(t, err)
			return next
		}
	}
}

func (a autosaved) imported(t *testing.T, id document.FileID) document.FileID {
	t.Helper()
	must[document.FileID](t)(a.Import(outside(t, id), ""))
	must[session.Snapshot](t)(a.OpenFile(id))
	return id
}

func elementName(version session.Snapshot) string {
	return version.Document.Contents().Elements["photo"].Name
}

func within(t *testing.T, what string, run func()) {
	t.Helper()
	done := make(chan struct{})
	go func() {
		defer close(done)
		run()
	}()
	select {
	case <-done:
	case <-time.After(20 * time.Second):
		t.Fatalf("%sが終わらない", what)
	}
}

func (w *writing) hold(t *testing.T) (started chan session.Snapshot, release func()) {
	started = make(chan session.Snapshot, 100)
	held := make(chan struct{})
	release = sync.OnceFunc(func() { close(held) })
	t.Cleanup(release)
	w.intercept(func(version session.Snapshot) error {
		started <- version
		<-held
		return nil
	})
	return started, release
}

func TestEveryCommittedChangeIsSavedWithoutAsking(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	for i, change := range []struct {
		name string
		run  func(revision int) (session.Snapshot, error)
		want string
	}{
		{"変更", func(int) (session.Snapshot, error) { return a.edit(t, id, "変えた写真"), nil }, "変えた写真"},
		{"取り消し", func(revision int) (session.Snapshot, error) { return a.session.Undo(id, revision) }, "写真"},
		{"やり直し", func(revision int) (session.Snapshot, error) { return a.session.Redo(id, revision) }, "変えた写真"},
	} {
		must[session.Snapshot](t)(change.run(i))
		a.until(t, id, change.name+"の保存済み", saved)
		if body := read(t, a.body(id)); body.Revision != i+1 || elementName(body) != change.want {
			t.Errorf("%sの後の本体 = %d %q, want %d %q", change.name, body.Revision, elementName(body), i+1, change.want)
		}
	}
	a.matchesBodies(t)

	last := a.edit(t, id, "閉じる直前の変更")
	check(t, a.CloseFile(id))
	check(t, a.storage.Close())
	a = startSaving(t, a.path)
	opened := must[session.Snapshot](t)(a.OpenFile(id))
	if !reflect.DeepEqual(opened.Document.Contents(), last.Document.Contents()) {
		t.Errorf("開き直した内容 = %+v, want %+v", opened.Document.Contents(), last.Document.Contents())
	}
	holds(t, a.body(id), last.Document.Contents())
}

func TestEditingContinuesWhileSaving(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	started, release := a.writing.hold(t)
	a.edit(t, id, "1")
	<-started
	within(t, "保存中の変更", func() {
		for _, name := range []string{"2", "3", "4", "5"} {
			a.edit(t, id, name)
		}
	})
	if save := a.save(t, id); save.State != session.Saving || save.Revision != 5 || save.Saved != 0 {
		t.Errorf("保存中の状態 = %+v", save)
	}
	asked := make(chan error)
	go func() { asked <- a.Save(id) }()
	select {
	case <-started:
		t.Error("1 件目を書き終わる前に、2 件目を書き始めた")
	case <-time.After(100 * time.Millisecond):
	}
	release()
	check(t, <-asked)
	a.until(t, id, "保存済み", saved)
	if got := a.writing.revisions(t, id); !slices.Equal(got, []int{0, 1, 5}) {
		t.Errorf("書いた番号 = %v, want 取り込みの 0、保存中だった 1、最新の 5", got)
	}
	if body := read(t, a.body(id)); elementName(body) != "5" {
		t.Errorf("本体の内容 = %q", elementName(body))
	}
}

func TestLeavingWaitsForTheSave(t *testing.T) {
	const otherID document.FileID = "OTHERAAAAAAAAAAAAAAAAAAAAA"
	for _, leave := range []struct {
		name   string
		closes bool
		run    func(t *testing.T, a autosaved)
	}{
		{"閉じる", true, func(t *testing.T, a autosaved) { check(t, a.CloseFile(outsideID)) }},
		{"別のファイルを開く", true, func(t *testing.T, a autosaved) {
			check(t, a.CloseFile(outsideID))
			must[session.Snapshot](t)(a.OpenFile(otherID))
		}},
		{"終了する", false, func(t *testing.T, a autosaved) {
			for !a.AllSaved() {
				if !a.SaveAll() {
					t.Error("SaveAll() が失敗を返した")
					return
				}
			}
		}},
	} {
		t.Run(leave.name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			must[document.FileID](t)(a.Import(outside(t, otherID), ""))
			id := a.imported(t, outsideID)
			within(t, "保存済みのファイルを離れる処理", func() { leave.run(t, a) })
			if got := a.writing.revisions(t, id); !slices.Equal(got, []int{0}) {
				t.Errorf("保存済みのファイルを離れるときに書いた番号 = %v", got)
			}
			if _, err := a.session.Get(id); leave.closes != errors.Is(err, session.ErrNotOpen) {
				t.Errorf("離れた後の Get() = %v", err)
			}

			a = startSaving(t, t.TempDir())
			must[document.FileID](t)(a.Import(outside(t, otherID), ""))
			a.imported(t, outsideID)
			started, release := a.writing.hold(t)
			a.edit(t, id, "1")
			<-started
			left := make(chan struct{})
			go func() {
				defer close(left)
				leave.run(t, a)
			}()
			select {
			case <-left:
				t.Error("保存が終わる前に離れた")
			case <-time.After(100 * time.Millisecond):
			}
			last := a.edit(t, id, "保存を待つ間の変更")
			release()
			within(t, "保存を待って離れる処理", func() { <-left })
			holds(t, a.body(id), last.Document.Contents())
		})
	}
}

func TestQuittingWaitsForOtherWrites(t *testing.T) {
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	if !a.canQuit(5 * time.Second) {
		t.Error("保存済みなのに、終了できないと答えた")
	}
	a.writing.intercept(func(session.Snapshot) error {
		within(t, "書いている途中の AllSaved()", func() {
			if a.AllSaved() {
				t.Error("別のファイルを作っている途中で、終了できると答えた")
			}
		})
		return nil
	})
	must[document.FileID](t)(a.CreateFile("", "作っている途中のファイル"))
}

func TestClosingRetriesAFailedSave(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	a.writing.intercept(noSpace)
	last := a.edit(t, id, "失敗した編集")
	a.until(t, id, "保存失敗", failed)
	a.writing.intercept(nil)
	check(t, a.CloseFile(id))
	holds(t, a.body(id), last.Document.Contents())
}

func TestChangeMadeWhileClosingIsSaved(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	a.writing.intercept(noSpace)
	a.edit(t, id, "閉じる前の変更")
	a.until(t, id, "保存失敗", failed)
	var last session.Snapshot
	a.writing.intercept(func(version session.Snapshot) error {
		if version.Revision < 3 {
			last = a.edit(t, id, fmt.Sprintf("%d を書く間の変更", version.Revision))
		}
		return nil
	})
	within(t, "閉じる処理", func() { check(t, a.CloseFile(id)) })
	holds(t, a.body(id), last.Document.Contents())
}

func TestFailedSaveKeepsTheBodyAndCanBeSavedAs(t *testing.T) {
	for _, failure := range []struct {
		name  string
		photo bool
		cause func(path string) error
		undo  func(path string) error
	}{
		{"本体を置き換えられない", true,
			func(path string) error { return syscall.Chflags(path, 2) },
			func(path string) error { return syscall.Chflags(path, 0) }},
		{"本体を読めない", false,
			func(path string) error { return os.Chmod(path, 0) },
			func(path string) error { return os.Chmod(path, 0o600) }},
		{"本体の manifest.json が壊れている", false,
			func(path string) error {
				return replaceIn(path, `"formatVersion":2`, `"formatVersion":x`)
			}, nil},
		{"本体が別のファイルになっている", false, func(path string) error {
			other := design("OTHERAAAAAAAAAAAAAAAAAAAAA", "別のファイル")
			clear(other.Assets)
			other.Elements["photo"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}}
			doc, err := document.New(other)
			return errors.Join(err, os.Remove(path), designfile.Write(path, session.Snapshot{Document: doc}, nil))
		}, nil},
	} {
		t.Run(failure.name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			contents := design(outsideID, "旅のしおり")
			if !failure.photo {
				clear(contents.Assets)
				contents.Elements["photo"] = document.Element{Attributes: document.Attributes{Name: "写真", Content: document.Group{}}}
			}
			source := t.TempDir() + "/持ち込み.aigaki"
			write(t, source, contents, 7)
			id := must[document.FileID](t)(a.Import(source, ""))
			must[session.Snapshot](t)(a.OpenFile(id))
			check(t, failure.cause(a.body(id)))
			if failure.undo != nil {
				t.Cleanup(func() { failure.undo(a.body(id)) })
			}
			before, unreadable := os.ReadFile(a.body(id))

			edited := a.edit(t, id, "失敗した編集")
			first := a.until(t, id, "保存失敗", failed)
			if first.Alert == 0 || first.Revision != edited.Revision || first.Saved != 0 {
				t.Errorf("失敗した後の状態 = %+v", first)
			}
			if a.canQuit(300*time.Millisecond) || a.SaveAll() {
				t.Error("保存に失敗したまま終了できる")
			}
			if err := a.CloseFile(id); err == nil {
				t.Error("保存に失敗したまま閉じた")
			}
			if again := a.save(t, id); again.Alert <= first.Alert {
				t.Errorf("終了と閉じる処理の失敗を知らせていない: %d の後に %d", first.Alert, again.Alert)
			}
			if after, err := os.ReadFile(a.body(id)); !bytes.Equal(after, before) || (err == nil) != (unreadable == nil) {
				t.Error("失敗した保存が、直前の本体を変えた")
			}

			copied := must[document.FileID](t)(screen.NewDocuments(a.session, a.Workspace, nil).SaveAs(id, "別名"))
			want := edited.Document.Contents()
			want.ID, want.Settings.Name = copied, "別名"
			holds(t, a.body(copied), want)
			if editing := a.session.List(); len(editing) != 1 || editing[0].Document.ID() != copied || !saved(a.save(t, copied)) {
				t.Errorf("別名で保存した後に編集中のファイル = %+v", editing)
			}
			if after, _ := os.ReadFile(a.body(id)); !bytes.Equal(after, before) {
				t.Error("別名での保存が、元の本体を変えた")
			}
			check(t, a.CloseFile(copied))
			if failure.undo != nil {
				check(t, failure.undo(a.body(id)))
				contents.DropUnusedAssets()
				if reopened := must[session.Snapshot](t)(a.OpenFile(id)); !reflect.DeepEqual(reopened.Document.Contents(), contents) {
					t.Errorf("別名で保存した後に、元のファイルを開き直した内容 = %+v, want %+v", reopened.Document.Contents(), contents)
				}
			}
		})
	}
}

func TestSaveAsRefusesToDropUnreadableImages(t *testing.T) {
	for _, broken := range []struct {
		name  string
		cause func(path string, content []byte) error
		want  error
	}{
		{"本体を開けない", func(path string, _ []byte) error { return os.Chmod(path, 0) }, os.ErrPermission},
		{"画像の CRC が合わない", func(path string, content []byte) error {
			return os.WriteFile(path, bytes.Replace(content, picture("photo"), otherEnd(picture("photo")), 1), 0o600)
		}, zip.ErrChecksum},
	} {
		t.Run(broken.name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			id := a.imported(t, outsideID)
			before := bytesOf(t, a.body(id))
			check(t, broken.cause(a.body(id), before))
			t.Cleanup(func() { os.Chmod(a.body(id), 0o600) })
			last := a.edit(t, id, "失敗した編集")
			a.until(t, id, "保存失敗", failed)
			_, err := a.SaveAs(id, "別名")
			refuses(t, "画像を読めない別名保存", err, broken.want)
			if editing := a.session.List(); len(editing) != 1 || !reflect.DeepEqual(editing[0].Document.Contents(), last.Document.Contents()) {
				t.Errorf("画像を読めない別名保存の後に編集中のファイル = %+v", editing)
			}
			check(t, os.Chmod(a.body(id), 0o600))
			check(t, os.WriteFile(a.body(id), before, 0o600))
			check(t, a.Save(id))
			holds(t, a.body(id), last.Document.Contents())
		})
	}
}

func replaceIn(path, from, to string) error {
	content, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	changed, err := repack(content, from, to)
	return errors.Join(err, os.WriteFile(path, changed, 0o600))
}

func TestSaveRequestRetriesAFailure(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	a.writing.intercept(func(session.Snapshot) error { return syscall.ENOSPC })
	last := a.edit(t, id, "空きがない間の編集")
	a.until(t, id, "保存失敗", failed)
	refuses(t, "空きがないときのもう一度保存", a.Save(id), syscall.ENOSPC)

	a.writing.intercept(nil)
	check(t, a.Save(id))
	if save := a.save(t, id); !saved(save) || save.Alert != 0 {
		t.Errorf("もう一度保存した後の状態 = %+v", save)
	}
	holds(t, a.body(id), last.Document.Contents())
	written := len(a.writing.revisions(t, id))
	check(t, a.Save(id))
	if got := a.writing.revisions(t, id); len(got) != written {
		t.Errorf("保存済みのファイルをもう一度書いた: %v", got)
	}
}

type interrupted struct {
	*appfolder.Folder
	writing func() error
}

func (i *interrupted) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	return i.Folder.Save(version, func(id document.AssetID) (io.ReadCloser, error) {
		if id != "added" {
			return images(id)
		}
		if i.writing != nil {
			if err := i.writing(); err != nil {
				return io.NopCloser(iotest.ErrReader(err)), nil
			}
		}
		return io.NopCloser(bytes.NewReader(picture(id))), nil
	})
}

func appendToUnfinished(documents string, content []byte) error {
	found, err := filepath.Glob(filepath.Join(documents, ".aigaki-*"))
	if err != nil || len(found) != 1 {
		return fmt.Errorf("書きかけのファイル = %q, %v", found, err)
	}
	f, err := os.OpenFile(found[0], os.O_WRONLY, 0)
	if err != nil {
		return err
	}
	_, err = f.WriteAt(content, 1<<20)
	return errors.Join(err, f.Close())
}

func TestUndoAndRedoAreSavedAfterEveryFailure(t *testing.T) {
	contents := func(name string) document.Contents {
		contents := design(outsideID, "旅のしおり")
		contents.Assets["added"] = contents.Assets["photo"]
		element := contents.Elements["photo"]
		element.Name = name
		contents.Elements["photo"] = element
		return contents
	}
	nothing := func(string) error { return nil }
	for _, failure := range []struct {
		step, reason  string
		whileWriting  bool
		cause, repair func(body string) error
		replaced      bool
	}{
		{"本体を開く", "保存先を確かめられません", false,
			func(body string) error { return os.Chmod(body, 0) },
			func(body string) error { return os.Chmod(body, 0o600) }, false},
		{"一時ファイルを作る", ".tmp-", false,
			func(body string) error { return os.Chmod(filepath.Dir(body), 0o500) },
			func(body string) error { return os.Chmod(filepath.Dir(body), 0o700) }, false},
		{"一時ファイルに書く", "no space left on device", true,
			func(string) error { return syscall.ENOSPC }, nothing, false},
		{"一時ファイルを読み直す", "書いた内容を確かめられません", true,
			func(body string) error { return appendToUnfinished(filepath.Dir(body), []byte("ZIP ではない")) }, nothing, false},
		{"読み直した内容を比べる", "保存する文書と違います", true,
			func(body string) error {
				old, err := os.ReadFile(body)
				return errors.Join(err, appendToUnfinished(filepath.Dir(body), old))
			}, nothing, false},
		{"拡張属性を写す", "拡張属性を引き継げません", false,
			func(body string) error {
				return errors.Join(
					exec.Command("xattr", "-w", "aigaki.test", "値", body).Run(),
					exec.Command("chmod", "+a", "everyone deny writeextattr,file_inherit", filepath.Dir(body)).Run(),
				)
			},
			func(body string) error { return exec.Command("chmod", "-N", filepath.Dir(body)).Run() }, false},
		{"本体が同じファイルかを確かめる", "保存の途中で保存先が変わりました", true,
			func(body string) error { return os.Rename(body, body+".移した") },
			func(body string) error { return os.Rename(body+".移した", body) }, false},
		{"本体を置き換える", "rename ", false,
			func(body string) error { return syscall.Chflags(body, 2) },
			func(body string) error { return syscall.Chflags(body, 0) }, false},
		{"置き換えの後に、同期するフォルダを開く", "documents: permission denied", true,
			func(body string) error { return os.Chmod(filepath.Dir(body), 0o300) },
			func(body string) error { return os.Chmod(filepath.Dir(body), 0o700) }, true},
	} {
		for _, last := range []string{"取り消し", "やり直し"} {
			t.Run(failure.step+"/"+last, func(t *testing.T) {
				storage := &interrupted{}
				a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { storage.Folder = f; return storage })
				id := must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
				before, after := contents("写真"), contents("変更")
				now := must[session.Snapshot](t)(a.session.Open(before, 0))
				now = must[session.Snapshot](t)(a.session.Apply(id, now.Revision, document.UpdateElement{ID: "photo", Attributes: after.Elements["photo"].Attributes}))

				body := a.body(id)
				t.Cleanup(func() { failure.repair(body) })
				if failure.whileWriting {
					storage.writing = func() error { return failure.cause(body) }
				} else {
					check(t, failure.cause(body))
				}
				err := a.Save(id)
				if err == nil || !strings.Contains(err.Error(), failure.reason) {
					t.Fatalf("%s段階で失敗させた保存 = %v, want 「%s」を含むエラー", failure.step, err, failure.reason)
				}
				if failure.replaced {
					refuses(t, failure.step+"段階で失敗させた保存", err, os.ErrPermission)
				}
				storage.writing = nil
				check(t, failure.repair(body))
				if replaced := read(t, body).Revision == now.Revision; replaced != failure.replaced {
					t.Fatalf("失敗した保存が本体を置き換えたか = %v, want %v", replaced, failure.replaced)
				}

				defer func() {
					if t.Failed() {
						t.Log("直し方: 本体に入っている版を、最後に成功した保存から決めない。置き換えの後に失敗すると、本体はもう新しい版になっている。本体から写してよい項目は、internal/infrastructure/designfile/write.go の archive.holds のように、保存のたびに本体の中身と比べて決める。")
					}
				}()
				now, want := must[session.Snapshot](t)(a.session.Undo(id, now.Revision)), before
				if last == "やり直し" {
					now, want = must[session.Snapshot](t)(a.session.Redo(id, now.Revision)), after
				}
				check(t, a.CloseFile(id))
				holds(t, body, want)
				reopened := must[session.Snapshot](t)(a.OpenFile(id))
				want.DropUnusedAssets()
				if !reflect.DeepEqual(reopened.Document.Contents(), want) {
					t.Errorf("開き直した内容が違う\n got %+v\nwant %+v", reopened.Document.Contents(), want)
				}
			})
		}
	}
}

func TestFailureWhileRenamingIsAlwaysReported(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	a.writing.intercept(func(session.Snapshot) error { return syscall.ENOSPC })
	a.edit(t, id, "失敗する編集")
	first := a.until(t, id, "保存失敗", failed)
	refuses(t, "本体を書けない名前の変更", a.RenameFile(id, "後"), syscall.ENOSPC)
	if again := a.save(t, id); again.Alert <= first.Alert {
		t.Errorf("名前の変更の失敗を知らせていない: %d の後に %d", first.Alert, again.Alert)
	}
}

func TestOpeningWaitsForTheRename(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := must[document.FileID](t)(a.CreateFile("", "前"))
	opened := make(chan session.Snapshot, 1)
	a.writing.intercept(func(session.Snapshot) error {
		go func() {
			version, _ := a.OpenFile(id)
			opened <- version
		}()
		select {
		case version := <-opened:
			t.Error("名前を変えている途中のファイルを開いた")
			opened <- version
		case <-time.After(100 * time.Millisecond):
		}
		return nil
	})
	check(t, a.RenameFile(id, "後"))
	if version := <-opened; version.Document.Name() != "後" {
		t.Errorf("名前の変更を待って開いた名前 = %q", version.Document.Name())
	}
}

func TestOneFailureDoesNotStopOtherFiles(t *testing.T) {
	const otherID document.FileID = "OTHERAAAAAAAAAAAAAAAAAAAAA"
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	a.imported(t, otherID)
	a.writing.intercept(func(session.Snapshot) error { return syscall.ENOSPC })
	a.edit(t, outsideID, "失敗する編集")
	last := a.edit(t, otherID, "保存できる編集")
	a.until(t, outsideID, "保存失敗", failed)
	a.until(t, otherID, "保存失敗", failed)
	a.writing.intercept(func(version session.Snapshot) error {
		if version.Document.ID() == outsideID {
			return syscall.ENOSPC
		}
		return nil
	})
	if a.SaveAll() {
		t.Error("1 つが失敗したのに、すべて保存できたと答えた")
	}
	if !saved(a.save(t, otherID)) || !failed(a.save(t, outsideID)) {
		t.Errorf("SaveAll() の後の状態 = %+v %+v", a.save(t, outsideID), a.save(t, otherID))
	}
	holds(t, a.body(otherID), last.Document.Contents())
}

func TestSavesNeverGoBack(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	var group sync.WaitGroup
	for _, run := range []func(i int){
		func(i int) { a.edit(t, id, numbered(i)) },
		func(i int) { a.edit(t, id, "別の"+numbered(i)) },
		func(i int) { check(t, a.RenameFile(id, numbered(i))) },
		func(int) { check(t, a.Save(id)) },
		func(int) { a.SaveAll() },
	} {
		group.Go(func() {
			for i := range 5 {
				run(i)
			}
		})
	}
	within(t, "同時の変更と保存", group.Wait)
	a.until(t, id, "保存済み", saved)
	written := a.writing.revisions(t, id)
	if !slices.IsSorted(written) || len(slices.Compact(slices.Clone(written))) != len(written) {
		t.Errorf("書いた番号が、増える順になっていない: %v", written)
	}
	holds(t, a.body(id), must[session.Snapshot](t)(a.session.Get(id)).Document.Contents())
	a.matchesBodies(t)
}

func TestClosingWaitsForSaveAs(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	closed := make(chan error, 1)
	a.writing.intercept(func(version session.Snapshot) error {
		if version.Document.ID() != id && len(closed) == 0 && version.Document.Contents().Elements["photo"].Name == "写真" {
			go func() { closed <- a.CloseFile(id) }()
			time.Sleep(50 * time.Millisecond)
			a.edit(t, id, "写した後の編集")
		}
		return nil
	})
	copied := must[session.Snapshot](t)(a.SaveAs(id, "別名"))
	refuses(t, "別名保存を待ってから閉じる処理", <-closed, session.ErrNotOpen)
	if elementName(copied) != "写した後の編集" {
		t.Errorf("別名保存の途中の編集 = %q", elementName(copied))
	}
	a.until(t, copied.Document.ID(), "別名で保存したファイルの保存済み", saved)
	holds(t, a.body(copied.Document.ID()), copied.Document.Contents())
	if editing := a.session.List(); len(editing) != 1 || editing[0].Document.ID() != copied.Document.ID() {
		t.Errorf("別名保存の後に編集中のファイル = %+v", editing)
	}
}

func TestSavedBodyCountsEvenIfTheIndexFails(t *testing.T) {
	broken := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { broken.Folder = f; return broken })
	id := must[document.FileID](t)(a.CreateFile("", "元"))
	opened := must[session.Snapshot](t)(a.OpenFile(id))
	must[session.Snapshot](t)(a.session.Apply(id, opened.Revision, document.RenameFile{Name: "後"}))
	broken.record = syscall.ENOSPC
	refuses(t, "索引を書けない保存", a.Save(id), syscall.ENOSPC)
	if files, _ := a.session.Saves(); !saved(files[0]) {
		t.Errorf("本体を書けた後の状態 = %+v", files[0])
	}
	broken.record = nil
	a = a.restart(t)
	if name := a.file(t, id).Name; name != "後" {
		t.Errorf("起動し直した後の一覧の名前 = %q", name)
	}
	a.matchesBodies(t)
}

func TestOpeningRefusesWhatCannotBeRead(t *testing.T) {
	a := start(t, t.TempDir())
	_, err := a.OpenFile("ない")
	refuses(t, "ないファイルを開く処理", err, workspace.ErrNotFound)
	id := must[document.FileID](t)(a.CreateFile("", "壊れるファイル"))
	damage(t, a.body(id), func(b []byte) []byte { return b[:len(b)/2] })
	if _, err := a.OpenFile(id); err == nil || strings.Contains(err.Error(), "見つかりません") {
		t.Errorf("壊れたファイルを開く処理 = %v", err)
	}
	if files := a.session.List(); len(files) != 0 {
		t.Errorf("開けなかった後に編集中のファイル = %+v", files)
	}
}

func TestFileMayBeCreatedWithoutAFolder(t *testing.T) {
	a := start(t, t.TempDir())
	id := must[document.FileID](t)(a.CreateFile("", "無題"))
	a = a.restart(t)
	if file := a.file(t, id); file.Folder != "" || file.Name != "無題" {
		t.Errorf("置き先のない新規ファイルの一覧 = %+v", file)
	}
}
