package appfolder_test

import (
	"bytes"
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

func TestOnlyQuittingMarksTheFailure(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	failOtherwise := func(when string, want int) (last screen.Save) {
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
			if last = a.shown(t, id); last.State != "failed" || last.Quit != want {
				t.Errorf("%s、%sに失敗した状態 = %+v, want 終了の番号が %d", when, other.name, last, want)
			}
		}
		return last
	}
	quit := func(when string, after int) screen.Save {
		t.Helper()
		if a.SaveAll() {
			t.Fatalf("%s、保存できないのに終了できると答えた", when)
		}
		save := a.shown(t, id)
		if save.Quit <= after || save.Alert <= save.Quit {
			t.Errorf("%s、終了に失敗した状態 = %+v, want %d < 終了の番号 < 知らせる番号", when, save, after)
		}
		return save
	}

	a.writing.intercept(noSpace)
	last := failOtherwise("終了を選ぶ前", 0)
	first := quit("初めて終了を選んだとき", last.Alert)
	last = failOtherwise("終了を選んだ後", first.Quit)
	quit("もう一度終了を選んだとき", last.Alert)

	a.writing.intercept(nil)
	check(t, a.Save(id))
	if save := a.shown(t, id); save.Quit != 0 {
		t.Errorf("保存できた後の状態 = %+v", save)
	}
	a.writing.intercept(noSpace)
	failOtherwise("保存できた後", 0)
}

func TestQuittingMarksEveryFileBeforeReporting(t *testing.T) {
	a := startSaving(t, t.TempDir())
	ids := []document.FileID{a.imported(t, outsideID), a.imported(t, quitOtherID)}
	a.writing.intercept(noSpace)
	for _, id := range ids {
		a.edit(t, id, "失敗する編集")
		a.until(t, id, "保存失敗", failed)
	}
	a.SaveAll()
	first, second := a.shown(t, ids[0]), a.shown(t, ids[1])
	if max(first.Quit, second.Quit) >= min(first.Alert, second.Alert) {
		t.Errorf("1 つ目の失敗を知らせた後に、終了の番号を付けた: %+v %+v", first, second)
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
	if a.SaveAll() || a.AllSaved() {
		t.Error("保存できないまま、終了できると答えた")
	}
	check(t, os.Chmod(documents, 0o700))
	screen.NewDocuments(a.session, a.Workspace, nil).Discard(ids)
	if !a.AllSaved() {
		t.Error("保存せずに終了を選んだのに、終了できないと答えた")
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
	if a.AllSaved() {
		t.Error("画面に出していないファイルが未保存なのに、終了できると答えた")
	}
	a.writing.intercept(nil)
	if !a.SaveAll() || !a.AllSaved() {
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
				if !a.AllSaved() {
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
