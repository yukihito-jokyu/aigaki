package appfolder_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"syscall"
	"testing"
	"testing/synctest"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func (a app) copies(t testing.TB) []workspace.Copy {
	t.Helper()
	return slices.DeleteFunc(must[[]workspace.Copy](t)(a.storage.Copies()), func(c workspace.Copy) bool { return c.Failure != nil })
}

func (a app) tick() {
	ticks := make(chan time.Time, 1)
	ticks <- time.Now()
	close(ticks)
	a.KeepCopies(ticks)
}

func (a autosaved) crash(t *testing.T) autosaved {
	t.Helper()
	a.writing.stop()
	check(t, a.storage.Close())
	return startSaving(t, a.path)
}

func (a autosaved) failToSave(t *testing.T, id document.FileID, name string) session.Snapshot {
	t.Helper()
	a.writing.intercept(noSpace)
	last := a.edit(t, id, name)
	a.until(t, id, "保存に失敗してコピーを試した状態", failed)
	return last
}

func (w *writing) triedCopies() []int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.Clone(w.copied)
}

func (w *writing) refuseCopies(copying func(session.Snapshot) error, removing error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.copying, w.removing = copying, removing
}

func (a autosaved) editDuringSaveAs(t *testing.T) (last session.Snapshot, copied document.FileID) {
	t.Helper()
	a.failToSave(t, outsideID, "別名で保存する前の編集")
	started, release := a.writing.hold(t)
	moved := make(chan session.Snapshot)
	go func() {
		version, _ := a.SaveAs(outsideID, "別名")
		moved <- version
	}()
	<-started
	last = a.edit(t, outsideID, "別名で保存する間の編集")
	a.tick()
	a.writing.refuseCopies(noSpace, nil)
	a.writing.intercept(noSpace)
	release()
	copied = (<-moved).Document.ID()
	a.until(t, copied, "保存にもコピーにも失敗した状態", failed)
	a.tick()
	return last, copied
}

func TestEveryUnsavedEditIsCopiedWithin30Seconds(t *testing.T) {
	const limit, length = 30 * time.Second, 95
	for _, c := range []struct {
		name  string
		slow  time.Duration
		edits int
		saves func(second int) bool
	}{
		{"保存できないまま編集を続ける", 0, length, func(int) bool { return false }},
		{"途中の版だけを保存できる", 0, length, func(second int) bool { return second == 3 || second == 17 }},
		{"コピーを書くのに 15 秒かかる", 15 * time.Second, length, func(int) bool { return false }},
		{"コピーを書く間の編集を最後に、編集をやめる", 15 * time.Second, 13, func(int) bool { return false }},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				storage := &writing{written: map[document.FileID][]int{}, copying: func(session.Snapshot) error { time.Sleep(c.slow); return nil }}
				a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { storage.Folder = f; return storage })
				must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
				must[session.Snapshot](t)(a.OpenFile(outsideID))

				ticks, stop := make(chan time.Time, 1), make(chan struct{})
				go a.KeepCopies(ticks)
				go func() {
					defer close(ticks)
					ticker := time.NewTicker(workspace.CopyInterval)
					defer ticker.Stop()
					for {
						select {
						case now := <-ticker.C:
							select {
							case ticks <- now:
							default:
							}
						case <-stop:
							return
						}
					}
				}()

				defer func() {
					close(stop)
					time.Sleep(time.Minute)
					check(t, a.storage.Close())
				}()

				var edited []time.Time
				for second := range length {
					if second < c.edits {
						edited = append(edited, time.Now())
						a.edit(t, outsideID, fmt.Sprint(second))
					}
					if c.saves(second) {
						check(t, a.Save(outsideID))
						a.edit(t, outsideID, "保存の後の編集")
						edited = append(edited, time.Now())
					}
					time.Sleep(time.Second)
					synctest.Wait()

					kept := read(t, a.body(outsideID)).Revision
					for _, copied := range a.copies(t) {
						kept = max(kept, copied.Revision)
					}
					if kept < len(edited) {
						if waited := time.Since(edited[kept]); waited >= limit {
							t.Fatalf("%d 秒後: %d 番の編集が、%v たっても本体にもコピーにもない", second, kept+1, waited)
						}
					}
				}
			})
		})
	}
}

func TestCopyAndSaveDoNotWaitForEachOther(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	started, release := a.writing.hold(t)
	a.edit(t, id, "書き終わらない版")
	<-started
	last := a.edit(t, id, "最新の版")
	within(t, "本体を書いている途中のコピー", a.tick)
	if copies := a.copies(t); len(copies) != 1 || !reflect.DeepEqual(copies[0].Document.Contents(), last.Document.Contents()) {
		t.Errorf("本体を書いている途中のコピー = %+v, want %d 番の版", copies, last.Revision)
	}
	release()
	a.until(t, id, "保存済み", saved)

	copying, held := make(chan struct{}), make(chan struct{})
	t.Cleanup(func() { close(held) })
	a.writing.refuseCopies(func(session.Snapshot) error { close(copying); <-held; return nil }, nil)
	a.writing.intercept(noSpace)
	a.edit(t, id, "コピーを書く間の失敗")
	<-copying
	a.writing.intercept(nil)
	within(t, "コピーを書いている途中の編集と保存", func() {
		last = a.edit(t, id, "コピーを書く間の編集")
		check(t, a.Save(id))
		if a.AllSaved() {
			t.Error("コピーを書いている途中に、終了できると答えた")
		}
	})
	holds(t, a.body(id), last.Document.Contents())
}

func TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	at := func(want string) screen.Save {
		t.Helper()
		save := a.shown(t, id)
		if got := fmt.Sprintf("コピー=%t 失敗=%t", save.CopiedAt > 0, save.CopyFailed); got != want {
			t.Errorf("画面に渡す状態 = %s, want %s", got, want)
		}
		return save
	}

	started := time.Now().UnixMilli()
	a.failToSave(t, id, "1")
	if save := at("コピー=true 失敗=false"); save.CopiedAt < started || save.CopiedAt > time.Now().UnixMilli() {
		t.Errorf("コピーの日時 = %d, want %d 以後", save.CopiedAt, started)
	}
	a.tick()

	a.writing.refuseCopies(noSpace, nil)
	_, before := a.session.Saves()
	a.edit(t, id, "2")
	a.until(t, id, "コピーの失敗", func(s session.Save) bool { return s.CopyFailure != nil })
	at("コピー=true 失敗=true")
	if _, after := a.session.Saves(); after <= before+3 {
		t.Errorf("コピーに失敗した後の通し番号 = %d, want 編集と保存の失敗の後にも進む（前は %d）", after, before)
	}
	time.Sleep(200 * time.Millisecond)
	if tried := a.writing.triedCopies(); !slices.Equal(tried, []int{1, 2}) {
		t.Errorf("コピーを試した番号 = %v, want [1 2]。10 秒ごとか、失敗の通知のたびに、同じ版を書いている", tried)
	}

	a.writing.refuseCopies(nil, nil)
	a.tick()
	at("コピー=true 失敗=false")
	a.writing.intercept(nil)
	check(t, a.Save(id))
	a.writing.refuseCopies(noSpace, nil)
	a.failToSave(t, id, "コピーも作れない編集")
	at("コピー=false 失敗=true")
}

func TestAutoSaveCopiesOnlyFailedFiles(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	started, release := a.writing.hold(t)
	a.edit(t, id, "保存できる編集")
	<-started
	a.edit(t, id, "次に保存する編集")
	started, finish := a.writing.hold(t)
	release()
	<-started
	time.Sleep(200 * time.Millisecond)
	if save := a.save(t, id); save.Saved != 1 || save.State != session.Saving {
		t.Fatalf("保存の状態 = %s、保存済み %d 番, want 2 番を保存している途中", save.State, save.Saved)
	}
	if tried := a.writing.triedCopies(); len(tried) != 0 {
		t.Errorf("保存に失敗していないのに、自動保存の後にコピーを書いた番号 = %v", tried)
	}
	finish()
	a.until(t, id, "保存済み", saved)
}

func TestCopyIsRemovedOnceTheEditsAreSaved(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	a.failToSave(t, id, "失敗した編集")
	if len(a.copies(t)) != 1 {
		t.Fatalf("保存に失敗した後のコピー = %d 件, want 1 件", len(a.copies(t)))
	}
	a.tick()
	if len(a.copies(t)) != 1 {
		t.Errorf("本体にない編集のコピーを消した: 残り %d 件", len(a.copies(t)))
	}
	a.writing.intercept(nil)
	check(t, a.Save(id))
	a.tick()
	if copies := a.copies(t); len(copies) != 0 {
		t.Errorf("保存できた後に残ったコピー = %d 件", len(copies))
	}

	for _, name := range []string{"消せないコピーに入る編集", "同じコピーに書き直す編集"} {
		a.writing.refuseCopies(nil, syscall.EACCES)
		a.failToSave(t, id, name)
		a.writing.intercept(nil)
		check(t, a.Save(id))
		a.tick()
		if copies := a.copies(t); len(copies) != 1 {
			t.Errorf("保存できたが消せないコピー = %d 件, want 同じ起動の間は 1 件のまま", len(copies))
		}
		a.writing.refuseCopies(nil, nil)
	}
	a.tick()
	if copies := a.copies(t); len(copies) != 0 {
		t.Errorf("消せるようになった後に残ったコピー = %d 件", len(copies))
	}

	a.failToSave(t, id, "別名で保存する編集")
	a.writing.intercept(nil)
	must[session.Snapshot](t)(a.SaveAs(id, "別名"))
	a.tick()
	if copies := a.copies(t); len(copies) != 0 {
		t.Errorf("別名で保存した後に残った、元のファイルのコピー = %d 件", len(copies))
	}

	must[session.Snapshot](t)(a.OpenFile(id))
	_, copied := a.editDuringSaveAs(t)
	a.writing.refuseCopies(nil, nil)
	a.tick()
	a.tick()
	if copies := a.copies(t); len(copies) != 1 || copies[0].File != copied {
		t.Errorf("別名で保存する間の編集を、新しいファイルのコピーに書けた後のコピー = %+v, want %q の 1 件", copies, copied)
	}
}

func TestOnlyEditsMissingFromTheBodyAreOffered(t *testing.T) {
	keepCopy := errors.New("コピーを消せない")
	recovery := func(a autosaved) string { return filepath.Join(a.path, "recovery") }
	copies := func(a autosaved) string { return filepath.Join(recovery(a), string(outsideID)) }
	onlyCopy := func(a autosaved) string {
		return filepath.Join(copies(a), must[[]os.DirEntry](t)(os.ReadDir(copies(a)))[0].Name())
	}
	body := func(a autosaved) string { return a.body(outsideID) }
	later := func(edits int, path func(a autosaved) string, duringStart os.FileMode) func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
		return func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			last := a.failToSave(t, outsideID, "復元したい編集")
			check(t, os.Chmod(path(a), duringStart))
			a = a.crash(t)
			check(t, os.Chmod(path(a), 0o700))
			must[session.Snapshot](t)(a.OpenFile(outsideID))
			for i := range edits {
				a.edit(t, outsideID, fmt.Sprint("元のファイルの編集 ", i))
				a.until(t, outsideID, "保存済み", saved)
			}
			if body := read(t, a.body(outsideID)); body.Revision != edits {
				t.Fatalf("元のファイルの番号 = %d, want %d", body.Revision, edits)
			}
			return a, &last
		}
	}
	for _, c := range []struct {
		name string
		run  func(t *testing.T, a autosaved) (autosaved, *session.Snapshot)
	}{
		{"保存に失敗したまま止まる", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			last := a.failToSave(t, outsideID, "失敗した編集")
			return a, &last
		}},
		{"同じ内容を保存できた後、コピーを消す前に止まる", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			a.failToSave(t, outsideID, "失敗した編集")
			a.writing.refuseCopies(nil, keepCopy)
			a.writing.intercept(nil)
			check(t, a.Save(outsideID))
			return a, nil
		}},
		{"続きの編集まで保存できた後、コピーを消す前に止まる", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			copied := a.failToSave(t, outsideID, "失敗した編集")
			a.writing.refuseCopies(noSpace, keepCopy)
			a.writing.intercept(nil)
			a.edit(t, outsideID, "続きの編集")
			a.until(t, outsideID, "保存済み", saved)
			return a, &copied
		}},
		{"コピーより古い版だけを保存できて止まる", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			started, release := a.writing.hold(t)
			a.edit(t, outsideID, "保存できる編集")
			<-started
			last := a.edit(t, outsideID, "保存できない編集")
			a.tick()
			a.writing.intercept(noSpace)
			release()
			a.until(t, outsideID, "保存失敗", failed)
			if body := read(t, a.body(outsideID)); body.Revision != 1 {
				t.Fatalf("本体の番号 = %d, want 1", body.Revision)
			}
			return a, &last
		}},
		{"「あとで」の後に、同じ番号の別の内容を保存する", later(1, body, 0o600)},
		{"「あとで」の後に、コピーより大きい番号を保存する", later(3, body, 0o600)},
		{"起動のときに本体を読めず、その後に、コピーより大きい番号を保存する", later(3, body, 0)},
		{"起動のときにコピーを読めず、その後に、コピーより大きい番号を保存する", later(3, onlyCopy, 0)},
		{"起動のときにコピーのフォルダを調べられず、その後に、コピーより大きい番号を保存する", later(3, recovery, 0)},
		{"起動のときにファイルごとのフォルダを調べられず、その後に、コピーより大きい番号を保存する", later(3, copies, 0)},
		{"起動のときにファイルごとのフォルダに書けず、その後に、コピーより大きい番号を保存する", later(3, copies, 0o500)},
		{"前の版のアプリが、名前に印を付けたコピーが残っている", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			last := a.failToSave(t, outsideID, "復元したい編集")
			path := onlyCopy(a)
			check(t, os.Rename(path, strings.TrimSuffix(path, ".aigaki")+".kept.aigaki"))
			return a, &last
		}},
		{"「保存せずに終了」を選ぶ", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			a.failToSave(t, outsideID, "捨てる編集")
			a.screen().Discard([]document.FileID{outsideID})
			return a, nil
		}},
		{"「保存せずに終了」を選んだが、コピーを消せない", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			last := a.failToSave(t, outsideID, "捨てる編集")
			a.writing.refuseCopies(nil, keepCopy)
			a.screen().Discard([]document.FileID{outsideID})
			return a, &last
		}},
		{"前のコピーの後に、コピーを書けなくなって止まる", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			copied := a.failToSave(t, outsideID, "コピーに入った編集")
			a.writing.refuseCopies(noSpace, nil)
			a.edit(t, outsideID, "コピーに入らない編集")
			a.until(t, outsideID, "コピーの失敗", func(s session.Save) bool { return s.CopyFailure != nil })
			return a, &copied
		}},
		{"コピーを書いている途中に「保存せずに終了」を選ぶ", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			copying := make(chan struct{})
			a.writing.refuseCopies(func(session.Snapshot) error {
				close(copying)
				time.Sleep(100 * time.Millisecond)
				return nil
			}, nil)
			a.writing.intercept(noSpace)
			a.edit(t, outsideID, "捨てる編集")
			<-copying
			a.screen().Discard([]document.FileID{outsideID})
			return a, nil
		}},
		{"保存に失敗したファイルを、別名で保存する", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			a.failToSave(t, outsideID, "別名で保存する編集")
			a.writing.intercept(nil)
			must[session.Snapshot](t)(a.SaveAs(outsideID, "別名"))
			a.tick()
			return a, nil
		}},
		{"別名で保存する間の編集を、新しいファイルの本体にもコピーにも書けない", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			last, _ := a.editDuringSaveAs(t)
			return a, &last
		}},
		{"別名で保存する間の編集をどこにも書けないまま、「保存せずに終了」を選ぶ", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			_, copied := a.editDuringSaveAs(t)
			a.screen().Discard([]document.FileID{copied})
			return a, nil
		}},
		{"ほかのファイルのコピーを書けないまま、「保存せずに終了」を選ぶ", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			a.failToSave(t, outsideID, "捨てる編集")
			a.writing.intercept(nil)
			a.imported(t, quitOtherID)
			a.writing.refuseCopies(noSpace, nil)
			a.failToSave(t, quitOtherID, "コピーを書けない編集")
			a.screen().Discard([]document.FileID{outsideID})
			return a, nil
		}},
		{"前の起動のコピーと同じ内容を、保存し直す", func(t *testing.T, a autosaved) (autosaved, *session.Snapshot) {
			a.failToSave(t, outsideID, "同じ編集")
			a = a.crash(t)
			must[session.Snapshot](t)(a.OpenFile(outsideID))
			a.edit(t, outsideID, "違う編集")
			a.edit(t, outsideID, "同じ編集")
			a.until(t, outsideID, "保存済み", saved)
			return a, nil
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			a.imported(t, outsideID)
			a, want := c.run(t, a)
			for range 2 {
				a = a.crash(t)
				offered := a.Unsaved()
				if want == nil {
					if len(offered) != 0 || len(a.copies(t)) != 0 {
						t.Errorf("提案した復元 = %+v, 残ったコピー = %d 件, want どちらもない", offered, len(a.copies(t)))
					}
					continue
				}
				if len(offered) != 1 {
					t.Fatalf("提案した復元 = %+v, want 1 件", offered)
				}
				restored := read(t, a.body(must[document.FileID](t)(a.recoverAgain(t, offered[0].ID)))).Document.Contents()
				if got, want := restored.Elements, want.Document.Contents().Elements; !reflect.DeepEqual(got, want) {
					t.Errorf("復元した内容 = %+v, want %+v", got, want)
				}
			}
		})
	}
}

func (a autosaved) recoverAgain(t *testing.T, id workspace.CopyID) (document.FileID, error) {
	t.Helper()
	a.writing.refuseCopies(nil, errors.New("次の起動でも提案させる"))
	defer a.writing.refuseCopies(nil, nil)
	return a.Recover(id)
}

func TestLaterFailureKeepsTheDeferredCopy(t *testing.T) {
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	names := []string{"あとで復元する編集", "次の起動で失敗した編集"}
	for _, name := range names {
		a.failToSave(t, outsideID, name)
		a = a.crash(t)
		must[session.Snapshot](t)(a.OpenFile(outsideID))
	}
	a = a.crash(t)
	var offered []string
	for _, copied := range a.Unsaved() {
		offered = append(offered, elementName(read(t, a.body(must[document.FileID](t)(a.Recover(copied.ID))))))
	}
	slices.Sort(offered)
	if !slices.Equal(offered, names) {
		t.Errorf("復元できた編集 = %q, want %q", offered, names)
	}
}

func TestRestoredEditsBecomeAnotherFile(t *testing.T) {
	a := startSaving(t, t.TempDir())
	signup, checkout := a.folders(t)
	must[document.FileID](t)(a.Import(outside(t, outsideID), checkout))
	must[session.Snapshot](t)(a.OpenFile(outsideID))
	a.failToSave(t, outsideID, "失敗した編集")
	refuses(t, "名前の変更", a.RenameFile(outsideID, "未保存の名前"), syscall.ENOSPC)
	last := a.until(t, outsideID, "保存失敗", failed)
	original, listed := bytesOf(t, a.body(outsideID)), a.file(t, outsideID)

	a = a.crash(t)
	offered := a.screen().Unsaved()
	if len(offered) != 1 {
		t.Fatalf("提案した復元 = %+v, want 1 件", offered)
	}
	want := screen.Unsaved{ID: offered[0].ID, Name: "旅のしおり", RestoredName: "旅のしおり 復旧", SavedAt: listed.SavedAt.UnixMilli(), CopiedAt: last.CopiedAt.UnixMilli()}
	if offered[0] != want {
		t.Errorf("提案した復元 = %+v, want %+v", offered[0], want)
	}
	id := must[document.FileID](t)(a.screen().Recover(offered[0].ID))
	contents := last.Document.Contents()
	contents.ID, contents.Settings.Name = id, "旅のしおり 復旧"
	holds(t, a.body(id), contents)
	if restored := a.file(t, id); id == outsideID || restored.Folder != checkout || restored.Folder == signup || restored.Name != "旅のしおり 復旧" {
		t.Errorf("復元したファイル = %+v, want フォルダ %q の「旅のしおり 復旧」", restored, checkout)
	}
	if !bytes.Equal(bytesOf(t, a.body(outsideID)), original) || a.file(t, outsideID) != listed {
		t.Error("復元したら、元のファイルが変わった")
	}
	must[session.Snapshot](t)(a.OpenFile(outsideID))
	check(t, a.screen().OpenFile(id))
	check(t, a.screen().CloseOthers(id))
	a.screen().Show(id)
	if current, err := a.CurrentFile(); err != nil || current != id || len(a.session.List()) != 1 {
		t.Errorf("復元して開いた後の、現在のファイル = %q, %v, 開いているファイル = %d 件, want %q だけ", current, err, len(a.session.List()), id)
	}
	if left := a.Unsaved(); len(left) != 0 || len(a.copies(t)) != 0 {
		t.Errorf("復元した後に残った提案 = %+v, コピー = %d 件", left, len(a.copies(t)))
	}
	if a = a.crash(t); len(a.Unsaved()) != 0 {
		t.Errorf("復元した次の起動の提案 = %+v", a.Unsaved())
	}
}

func TestRestoredFileIsListedAfterItsFolderIsDeleted(t *testing.T) {
	a := startSaving(t, t.TempDir())
	signup, checkout := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(checkout, "画面"))
	opened := must[session.Snapshot](t)(a.OpenFile(id))
	a.writing.intercept(noSpace)
	must[session.Snapshot](t)(a.session.Apply(id, opened.Revision, document.RenameFile{Name: "失敗した名前"}))
	a.until(t, id, "保存失敗", failed)

	a = a.crash(t)
	check(t, a.DeleteFile(id, a.trash))
	check(t, a.DeleteFolder(checkout))
	a = a.crash(t)
	offered := a.Unsaved()
	if len(offered) != 1 || offered[0].Name != "画面" {
		t.Fatalf("「あとで」を選んでから削除したファイルの提案 = %+v, want 「画面」", offered)
	}
	if restored := a.file(t, must[document.FileID](t)(a.Recover(offered[0].ID))); restored.Folder != signup {
		t.Errorf("元のフォルダも削除した後に復元したファイル = %+v, want 最初のフォルダ %q", restored, signup)
	}
}

func TestFailedRecoveryCanBeRetried(t *testing.T) {
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	a.failToSave(t, outsideID, "失敗した編集")
	a = a.crash(t)
	offered := a.Unsaved()
	a.writing.intercept(noSpace)
	_, err := a.Recover(offered[0].ID)
	refuses(t, "空きがないときの復元", err, syscall.ENOSPC)
	if left := a.Unsaved(); !slices.Equal(left, offered) || len(a.copies(t)) != 1 {
		t.Errorf("復元に失敗した後の提案 = %+v, コピー = %d 件, want %+v", left, len(a.copies(t)), offered)
	}
	a.writing.intercept(nil)
	must[document.FileID](t)(a.Recover(offered[0].ID))
	_, err = a.Recover(offered[0].ID)
	refuses(t, "復元し終えたコピーの復元", err, workspace.ErrNotFound)
}

func withComponents(t *testing.T, body []byte, components string) []byte {
	t.Helper()
	var to bytes.Buffer
	w := zip.NewWriter(&to)
	for _, f := range must[*zip.Reader](t)(zip.NewReader(bytes.NewReader(body), int64(len(body)))).File {
		if f.Name != "components.json" {
			check(t, w.Copy(f))
			continue
		}
		entry := must[io.Writer](t)(w.CreateHeader(&zip.FileHeader{Name: f.Name, Method: f.Method}))
		must[int](t)(io.WriteString(entry, components))
	}
	check(t, w.Close())
	return to.Bytes()
}

func TestDamagedCopyStopsNothingElse(t *testing.T) {
	const otherID document.FileID = "OTHERAAAAAAAAAAAAAAAAAAAAA"
	prepared := startSaving(t, t.TempDir())
	prepared.imported(t, outsideID)
	prepared.imported(t, otherID)
	prepared.failToSave(t, outsideID, "失敗した編集")
	prepared.failToSave(t, otherID, "失敗した編集")
	prepared.writing.stop()
	check(t, prepared.storage.Close())
	for _, c := range []struct {
		name   string
		damage func(t *testing.T, path string)
	}{
		{"空である", func(t *testing.T, path string) { check(t, os.Truncate(path, 0)) }},
		{"途中までしかない", func(t *testing.T, path string) { check(t, os.Truncate(path, int64(len(bytesOf(t, path))/2))) }},
		{"最後の 1 バイトがない", func(t *testing.T, path string) { check(t, os.Truncate(path, int64(len(bytesOf(t, path))-1))) }},
		{"中身が化けている", func(t *testing.T, path string) {
			damage(t, path, func(b []byte) []byte { b[60] ^= 1; return b })
		}},
		{"別のファイルのものである", func(t *testing.T, path string) {
			others := must[[]string](t)(filepath.Glob(filepath.Join(filepath.Dir(filepath.Dir(path)), string(otherID), "*")))
			check(t, os.WriteFile(path, bytesOf(t, others[0]), 0o600))
		}},
		{"前の形の部品がある", func(t *testing.T, path string) {
			damage(t, path, func(b []byte) []byte {
				return withComponents(t, b, `{"button":{"name":"ボタン","axes":[],"variants":[{"choice":[],"root":{"id":"normal","name":"","x":0,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"group":{},"children":[]}}]}}`)
			})
		}},
		{"読む権限がない", func(t *testing.T, path string) { check(t, os.Chmod(path, 0)) }},
	} {
		t.Run(c.name, func(t *testing.T) {
			folder := t.TempDir()
			check(t, os.CopyFS(folder, os.DirFS(prepared.path)))
			copies := filepath.Join(folder, "recovery", string(outsideID))
			path := must[[]string](t)(filepath.Glob(filepath.Join(copies, "*")))[0]
			c.damage(t, path)
			unfinished := filepath.Join(copies, filepath.Base(unfinished("")))
			check(t, os.WriteFile(unfinished, nil, 0o600))

			a := startSaving(t, folder)
			if offered := a.Unsaved(); len(offered) != 1 || offered[0].Name != a.file(t, otherID).Name || a.copies(t)[0].File != otherID {
				t.Fatalf("提案した復元 = %+v, want 壊れていない 1 件だけ", offered)
			}
			must[document.FileID](t)(a.Recover(a.Unsaved()[0].ID))
			must[session.Snapshot](t)(a.OpenFile(outsideID))
			if left := must[[]os.DirEntry](t)(os.ReadDir(copies)); len(left) != 1 {
				t.Errorf("壊れたコピーと一緒に残ったファイル = %v, want 壊れたコピーだけ", left)
			}
			if _, err := os.Lstat(unfinished); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("書きかけの一時ファイルが残った: %v", err)
			}
		})
	}
	t.Run("ファイルごとのフォルダを読めない", func(t *testing.T) {
		folder := t.TempDir()
		check(t, os.CopyFS(folder, os.DirFS(prepared.path)))
		copies := filepath.Join(folder, "recovery", string(outsideID))
		check(t, os.Chmod(copies, 0))
		t.Cleanup(func() { os.Chmod(copies, 0o700) })
		a := startSaving(t, folder)
		if offered := a.Unsaved(); len(offered) != 1 {
			t.Errorf("提案した復元 = %+v, want 読めるフォルダの 1 件だけ", offered)
		}
		check(t, os.Chmod(copies, 0o700))
		if a = a.crash(t); len(a.Unsaved()) != 2 {
			t.Errorf("フォルダを読めるようになった次の起動の提案 = %+v, want 2 件", a.Unsaved())
		}
	})
}

func TestCopyWithoutItsBody(t *testing.T) {
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	plain := must[document.FileID](t)(a.CreateFile("", "画像のないファイル"))
	must[session.Snapshot](t)(a.OpenFile(plain))
	a.failToSave(t, outsideID, "画像のあるファイルの編集")
	now := must[session.Snapshot](t)(a.session.Get(plain))
	must[session.Snapshot](t)(a.session.Apply(plain, now.Revision, document.RenameFile{Name: "画像のないファイルの編集"}))
	a.until(t, plain, "保存失敗", failed)
	a.writing.stop()
	check(t, a.storage.Close())
	for _, id := range []document.FileID{outsideID, plain} {
		check(t, os.Remove(a.body(id)))
	}

	a = startSaving(t, a.path)
	offered := a.Unsaved()
	if len(offered) != 1 || offered[0].Name != "画像のないファイル" || offered[0].SavedAt.IsZero() {
		t.Fatalf("提案した復元 = %+v, want 「画像のないファイル」だけ", offered)
	}
	if copies := a.copies(t); len(copies) != 2 {
		t.Errorf("残ったコピー = %d 件, want 2 件", len(copies))
	}
	id := must[document.FileID](t)(a.Recover(offered[0].ID))
	if name := read(t, a.body(id)).Document.Name(); name != "画像のないファイル 復旧" {
		t.Errorf("復元したファイルの名前 = %q", name)
	}
}

func TestStartGoesOnWhenCopiesCannotBeHandled(t *testing.T) {
	prepared := startSaving(t, t.TempDir())
	prepared.imported(t, outsideID)
	prepared.failToSave(t, outsideID, "失敗した編集")
	prepared.writing.stop()
	check(t, prepared.storage.Close())
	startFailing := func(failing int) (app, []string) {
		folder := t.TempDir()
		check(t, os.CopyFS(folder, os.DirFS(prepared.path)))
		faults := &faulty{called: map[string]bool{}, failing: failing}
		a := startWith(t, folder, func(f *appfolder.Folder) workspace.Storage { faults.Folder = f; return faults })
		return a, slices.Clone(faults.calls)
	}
	_, calls := startFailing(0)
	for _, call := range []string{"Copies", "Load"} {
		at := slices.Index(calls, call) + 1
		if at == 0 {
			t.Fatalf("起動の呼び出し = %v, want %s がある", calls, call)
		}
		a, _ := startFailing(at)
		if offered := a.Unsaved(); len(offered) != 0 {
			t.Errorf("%s が失敗した起動の提案 = %+v, want 0 件", call, offered)
		}
		if again := a.restart(t); len(again.Unsaved()) != 1 {
			t.Errorf("%s が失敗した次の起動の提案 = %+v, want 1 件", call, again.Unsaved())
		}
	}
}

func TestKilledAfterTheCopy(t *testing.T) {
	const name = "強制終了の前の編集"
	if folder := os.Getenv(childFolder); folder != "" {
		a := startSaving(t, folder)
		must[session.Snapshot](t)(a.OpenFile(outsideID))
		a.failToSave(t, outsideID, name)
		fmt.Println("止まった")
		time.Sleep(time.Minute)
	}
	a := start(t, t.TempDir())
	must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
	original := bytesOf(t, a.body(outsideID))
	check(t, a.storage.Close())
	command, lines := startChild(t, t.Name(), a.path)
	waitFor(t, lines, "止まった")
	kill(t, command)

	a = start(t, a.path)
	offered := a.Unsaved()
	if len(offered) != 1 {
		t.Fatalf("強制終了の後の提案 = %+v, want 1 件", offered)
	}
	id := must[document.FileID](t)(a.Recover(offered[0].ID))
	if got := elementName(read(t, a.body(id))); got != name {
		t.Errorf("復元したファイルの編集 = %q, want %q", got, name)
	}
	if !bytes.Equal(bytesOf(t, a.body(outsideID)), original) || strings.Contains(string(original), name) {
		t.Error("元のファイルが変わった")
	}
}
