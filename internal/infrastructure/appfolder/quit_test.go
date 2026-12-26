package appfolder_test

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

const quitOtherID document.FileID = "OTHERAAAAAAAAAAAAAAAAAAAAA"

func noSpace(session.Snapshot) error { return syscall.ENOSPC }

func (a autosaved) shown(t *testing.T, id document.FileID) screen.Save {
	t.Helper()
	files := screen.NewDocuments(a.session, a.Workspace, nil).Saves().Files
	i := slices.IndexFunc(files, func(f screen.Save) bool { return f.Document.ID == id })
	if i < 0 {
		t.Fatalf("%q が画面に渡されていない", id)
	}
	return files[i]
}

func (a autosaved) keepEditing(t *testing.T) {
	t.Helper()
	within(t, "編集に戻る処理", func() { a.screen().KeepEditing(outsideID) })
}

func (a autosaved) askToQuit() (saveAll func() bool) {
	quit := a.AskToQuit()
	return func() bool { return a.Workspace.SaveAll(quit) }
}

func (a autosaved) SaveAll() bool { return a.askToQuit()() }

func (a autosaved) canQuit(limit time.Duration) bool {
	for start := time.Now(); time.Since(start) < limit; {
		if a.AllSaved() {
			return true
		}
		time.Sleep(10 * time.Millisecond)
	}
	return false
}

func TestOnlyQuittingMarksTheFailure(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	failOtherwise := func(when string, want bool) {
		t.Helper()
		for _, other := range []struct {
			name string
			fail func()
		}{
			{"自動保存", func() {
				edited := a.edit(t, id, when)
				a.until(t, id, "自動保存の失敗", func(s session.Save) bool {
					return failed(s) && slices.Contains(a.writing.revisions(t, id), edited.Revision)
				})
			}},
			{"⌘S", func() { refuses(t, "⌘S", a.Save(id), syscall.ENOSPC) }},
			{"別名で保存", func() {
				_, err := a.SaveAs(id, when)
				refuses(t, "別名で保存", err, syscall.ENOSPC)
			}},
			{"名前の変更", func() { refuses(t, "名前の変更", a.RenameFile(id, when), syscall.ENOSPC) }},
			{"閉じる処理", func() { refuses(t, "閉じる処理", a.CloseFile(id), syscall.ENOSPC) }},
		} {
			other.fail()
			if save := a.shown(t, id); save.State != "failed" || save.StoppedQuit != want {
				t.Errorf("%s、%sに失敗した状態 = %+v, want 終了を止めた印が %t", when, other.name, save, want)
			}
		}
	}
	quit := func(when string) {
		t.Helper()
		before := a.shown(t, id).Alert
		if a.SaveAll() {
			t.Fatalf("%s、保存できないのに終了できると答えた", when)
		}
		if save := a.shown(t, id); !save.StoppedQuit || save.Alert <= before {
			t.Errorf("%s、終了に失敗した状態 = %+v, want 終了を止めた印があり、%d より新しい番号で知らせる", when, save, before)
		}
	}

	a.writing.intercept(noSpace)
	failOtherwise("終了を選ぶ前", false)
	quit("初めて終了を選んだとき")
	failOtherwise("終了を選んだ後", true)

	_, before := a.session.Saves()
	a.keepEditing(t)
	if _, after := a.session.Saves(); a.shown(t, id).StoppedQuit || after <= before {
		t.Errorf("編集に戻った後の状態 = %+v, 通し番号 %d の後に %d", a.shown(t, id), before, after)
	}
	failOtherwise("編集に戻った後", false)
	quit("もう一度終了を選んだとき")

	a.writing.intercept(nil)
	check(t, a.Save(id))
	if save := a.shown(t, id); save.StoppedQuit {
		t.Errorf("保存できた後の状態 = %+v", save)
	}
	a.writing.intercept(noSpace)
	failOtherwise("保存できた後", false)
}

func TestChangeMadeWhileQuittingAlsoStopsIt(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id, other := a.imported(t, outsideID), a.imported(t, quitOtherID)
	a.edit(t, other, "保存できた編集")
	last := a.until(t, other, "保存済み", saved)
	a.writing.intercept(noSpace)
	a.edit(t, id, "終了の前の編集")
	a.until(t, id, "保存失敗", failed)
	a.writing.intercept(func(version session.Snapshot) error {
		if version.Document.ID() == other {
			return syscall.ENOSPC
		}
		must[session.Snapshot](t)(a.session.Undo(other, last.Revision))
		return nil
	})
	if a.SaveAll() {
		t.Fatal("終了の途中に取り消した変更を保存できないのに、終了できると答えた")
	}
	if save := a.shown(t, other); !save.StoppedQuit {
		t.Errorf("終了の途中に取り消したファイルの状態 = %+v, want 終了を止めた印", save)
	}
}

func TestFailureStopsQuittingOnlyOnceItIsKnown(t *testing.T) {
	for _, keep := range []bool{false, true} {
		t.Run(fmt.Sprintf("途中で編集に戻る=%t", keep), func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			ids := []document.FileID{a.imported(t, outsideID), a.imported(t, quitOtherID)}
			a.writing.intercept(noSpace)
			for _, id := range ids {
				a.edit(t, id, "失敗する編集")
				a.until(t, id, "保存失敗", failed)
			}
			a.writing.intercept(func(version session.Snapshot) error {
				if save := a.shown(t, version.Document.ID()); save.StoppedQuit {
					t.Errorf("再保存の失敗が決まる前の状態 = %+v", save)
				}
				if keep && version.Document.ID() == ids[0] {
					a.keepEditing(t)
				}
				return syscall.ENOSPC
			})
			a.SaveAll()
			for _, id := range ids {
				if save := a.shown(t, id); save.StoppedQuit == keep {
					t.Errorf("再保存が失敗した後の状態 = %+v, want 終了を止めた印が %t", save, !keep)
				}
			}
		})
	}
}

func TestReturningToEditingCancelsEveryEarlierQuit(t *testing.T) {
	for at, when := range []string{"1 つ目を書く途中", "最後を書く途中"} {
		t.Run(when, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			ids := []document.FileID{a.imported(t, outsideID), a.imported(t, quitOtherID)}
			a.writing.intercept(noSpace)
			for _, id := range ids {
				a.edit(t, id, "失敗する編集")
				a.until(t, id, "保存失敗", failed)
			}
			waiting := a.shown(t, ids[1])
			first, second := a.askToQuit(), a.askToQuit()
			a.writing.intercept(func(version session.Snapshot) error {
				if version.Document.ID() == ids[at] {
					a.keepEditing(t)
				}
				return nil
			})
			if first() {
				t.Error("書いている途中で編集に戻ったのに、終了できると答えた")
			}
			a.writing.intercept(noSpace)
			if second() {
				t.Error("編集に戻る前に続けて選んだ終了が、できると答えた")
			}
			if save := a.shown(t, ids[1]); at == 0 && save != waiting {
				t.Errorf("編集に戻った後の、まだ書いていなかったファイルの状態 = %+v, want %+v", save, waiting)
			}
			a.writing.intercept(nil)
			if !a.SaveAll() {
				t.Error("編集に戻った後に選んだ終了が、できないと答えた")
			}
		})
	}
}

func TestQuittingWithoutSavingKeepsTheBodies(t *testing.T) {
	a := startSaving(t, t.TempDir())
	ids := []document.FileID{a.imported(t, outsideID), a.imported(t, quitOtherID)}
	untouched := must[document.FileID](t)(a.CreateFile("", "保存済みのファイル"))
	must[session.Snapshot](t)(a.OpenFile(untouched))
	kept := map[document.FileID]session.Snapshot{untouched: must[session.Snapshot](t)(a.session.Get(untouched))}
	for _, id := range ids {
		kept[id] = a.edit(t, id, "保存できた編集")
		a.until(t, id, "保存済み", saved)
	}
	bodies := map[document.FileID][]byte{}
	for id := range kept {
		bodies[id] = must[[]byte](t)(os.ReadFile(a.body(id)))
	}

	documents := filepath.Dir(a.body(outsideID))
	t.Cleanup(func() { os.Chmod(documents, 0o700) })
	check(t, os.Chmod(documents, 0o500))
	for _, id := range ids {
		a.edit(t, id, "失われる編集")
		a.until(t, id, "保存失敗", failed)
	}
	if a.SaveAll() || a.canQuit(300*time.Millisecond) {
		t.Error("保存できないまま、終了できると答えた")
	}
	check(t, os.Chmod(documents, 0o700))
	screen.NewDocuments(a.session, a.Workspace, nil).Discard(ids)
	if !a.canQuit(5 * time.Second) {
		t.Error("保存せずに終了を選んだのに、終了できないと答えた")
	}
	for _, id := range ids {
		if reopened := must[session.Snapshot](t)(a.OpenFile(id)); !reflect.DeepEqual(reopened.Document.Contents(), kept[id].Document.Contents()) {
			t.Errorf("保存せずに終了を選んだ直後に開き直した内容 = %+v, want %+v", reopened.Document.Contents(), kept[id].Document.Contents())
		}
	}

	check(t, a.storage.Close())
	for id, before := range bodies {
		if after := must[[]byte](t)(os.ReadFile(a.body(id))); !bytes.Equal(after, before) {
			t.Errorf("保存せずに終了を選んだら、%s の本体が変わった", id)
		}
	}
	a = startSaving(t, a.path)
	for id, want := range kept {
		if reopened := must[session.Snapshot](t)(a.OpenFile(id)); !reflect.DeepEqual(reopened.Document.Contents(), want.Document.Contents()) {
			t.Errorf("開き直した内容 = %+v, want %+v", reopened.Document.Contents(), want.Document.Contents())
		}
	}
}

func TestQuittingWithoutSavingKeepsFilesNotShown(t *testing.T) {
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	a.imported(t, quitOtherID)
	a.writing.intercept(noSpace)
	a.edit(t, outsideID, "失われる編集")
	last := a.edit(t, quitOtherID, "画面に出していない編集")
	a.until(t, outsideID, "保存失敗", failed)
	a.until(t, quitOtherID, "保存失敗", failed)
	screen.NewDocuments(a.session, a.Workspace, nil).Discard([]document.FileID{outsideID})
	if a.canQuit(300 * time.Millisecond) {
		t.Error("画面に出していないファイルが未保存なのに、終了できると答えた")
	}
	a.writing.intercept(nil)
	if !a.SaveAll() || !a.canQuit(5*time.Second) {
		t.Error("残りのファイルを保存しても、終了できない")
	}
	holds(t, a.body(quitOtherID), last.Document.Contents())
}

func TestQuittingWithoutSavingWaitsForTheRetry(t *testing.T) {
	for _, retry := range []struct {
		name  string
		saves bool
	}{{"成功", true}, {"失敗", false}} {
		t.Run(retry.name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			id := a.imported(t, outsideID)
			a.writing.intercept(noSpace)
			a.edit(t, id, "失敗した編集")
			a.until(t, id, "保存失敗", failed)

			discarded := make(chan struct{})
			var last session.Snapshot
			a.writing.intercept(func(version session.Snapshot) error {
				a.writing.intercept(nil)
				go func() {
					defer close(discarded)
					screen.NewDocuments(a.session, a.Workspace, nil).Discard([]document.FileID{id})
				}()
				time.Sleep(50 * time.Millisecond)
				if !retry.saves {
					return syscall.ENOSPC
				}
				last = a.edit(t, id, "書く間に確定した編集")
				return nil
			})
			err := a.Save(id)
			within(t, "保存せずに終了を選んだ処理", func() { <-discarded })
			if !retry.saves {
				refuses(t, "書いている途中の保存", err, syscall.ENOSPC)
				if !a.canQuit(5 * time.Second) {
					t.Error("書き終わるのを待たずに捨てようとして、未保存のファイルが残った")
				}
				return
			}
			check(t, err)
			a.until(t, id, "書く間に確定した編集の保存済み", saved)
			holds(t, a.body(id), last.Document.Contents())
		})
	}
}
