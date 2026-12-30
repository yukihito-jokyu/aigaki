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
	"testing/synctest"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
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
	within(t, "編集に戻る処理", func() { a.screen().KeepEditing() })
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

func startWithoutAutoSave(t *testing.T) autosaved {
	t.Helper()
	storage := &writing{written: map[document.FileID][]int{}}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { storage.Folder = f; return storage })
	return autosaved{app: a, writing: storage}
}

func TestQuittingAfterSavingLeavesNoCopy(t *testing.T) {
	for _, c := range []struct {
		name     string
		slow     time.Duration
		removing error
		left     int
	}{
		{"コピーを書き終えている", 0, nil, 0},
		{"コピーを書いている途中である", 100 * time.Millisecond, nil, 0},
		{"コピーを消せない", 0, syscall.EACCES, 1},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := startWithoutAutoSave(t)
			id := a.imported(t, outsideID)
			copying := make(chan struct{})
			a.writing.refuseCopies(func(session.Snapshot) error { close(copying); time.Sleep(c.slow); return nil }, c.removing)
			a.edit(t, id, "コピーに入る編集")
			if a.AllSaved() {
				t.Error("保存もコピーもしていない編集があるのに、すぐに終了できると答えた")
			}
			copied := make(chan struct{})
			go func() { defer close(copied); a.tick() }()
			<-copying
			if c.slow == 0 {
				<-copied
			}
			a.edit(t, id, "続きの編集")
			check(t, a.Save(id))

			if a.AllSaved() {
				t.Error("コピーが残っているのに、すぐに終了できると答えた")
			}
			if !a.SaveAll() || !a.AllSaved() {
				t.Error("終了のための保存が終わっても、終了できない")
			}
			if copies := a.copies(t); len(copies) != c.left {
				t.Errorf("保存して終了した後に残ったコピー = %d 件, want %d 件", len(copies), c.left)
			}
			if a = a.crash(t); len(a.Unsaved()) != c.left {
				t.Errorf("保存して終了した次の起動の提案 = %+v, want %d 件", a.Unsaved(), c.left)
			}
		})
	}
}

func TestCopyThatCannotBeRemovedHidesNothingFromQuitting(t *testing.T) {
	a := startWithoutAutoSave(t)
	id := a.imported(t, outsideID)
	quits := func(when string) {
		t.Helper()
		if a.AllSaved() {
			t.Errorf("%s、すぐに終了できると答えた", when)
		}
		if !a.SaveAll() || !a.AllSaved() {
			t.Fatalf("%s、保存しても終了できない", when)
		}
	}
	a.edit(t, id, "消せないコピーに入る編集")
	a.tick()
	check(t, a.Save(id))
	a.writing.refuseCopies(nil, syscall.EACCES)
	quits("消せないコピーが残っているとき")

	a.edit(t, id, "消せないコピーの後の編集")
	if a.AllSaved() {
		t.Error("消せないコピーがあるだけで、保存していない編集を捨てて終了できると答えた")
	}
	a.tick()
	a.writing.refuseCopies(nil, nil)
	check(t, a.Save(id))
	quits("消せなかったコピーを書き直した後に、消せるようになったとき")
	if copies := a.copies(t); len(copies) != 0 {
		t.Errorf("書き直したコピーを消せるのに残った: %d 件", len(copies))
	}

	a.edit(t, id, "閉じる前の編集")
	a.tick()
	check(t, a.CloseFile(id))
	quits("閉じたファイルのコピーが残っているとき")
	if copies := a.copies(t); len(copies) != 0 {
		t.Errorf("閉じたファイルのコピーが残った: %d 件", len(copies))
	}
}

func TestAskingToQuitDoesNotWaitForTheCopy(t *testing.T) {
	a := startWithoutAutoSave(t)
	id := a.imported(t, outsideID)
	copying, held, copied := make(chan struct{}), make(chan struct{}), make(chan struct{})
	t.Cleanup(func() { close(held); <-copied })
	a.writing.refuseCopies(func(session.Snapshot) error { close(copying); <-held; return nil }, nil)
	a.edit(t, id, "コピーに入る編集")
	go func() { defer close(copied); a.tick() }()
	<-copying
	within(t, "コピーを書いている途中の、終了できるかの確認", func() {
		if a.AllSaved() {
			t.Error("コピーを書いている途中に、終了できると答えた")
		}
	})
}

func TestEditingAgainWhileTheCopyIsWrittenStopsQuitting(t *testing.T) {
	a := startWithoutAutoSave(t)
	id := a.imported(t, outsideID)
	copying, held := make(chan struct{}), make(chan struct{})
	a.writing.refuseCopies(func(session.Snapshot) error { close(copying); <-held; return nil }, nil)
	a.edit(t, id, "コピーに入る編集")
	go a.tick()
	<-copying
	started, release := a.writing.hold(t)
	saveAll, quits := a.askToQuit(), make(chan bool)
	go func() { quits <- saveAll() }()
	<-started
	release()
	a.list(t)
	a.keepEditing(t)
	close(held)
	if <-quits {
		t.Error("コピーを書き終わるのを待つ間に編集へ戻ったのに、終了できると答えた")
	}
	if !a.SaveAll() || !a.AllSaved() {
		t.Error("編集へ戻った後に、もう一度選んだ終了ができない")
	}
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

func TestQuittingConfirmsTheValueBeingTyped(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	documents := a.screen()
	never := func() { t.Error("確定前の値がないのに、確定を頼んだ") }
	if !a.canQuit(5*time.Second) || !a.ConfirmDraft(never) {
		t.Error("確定前の値も未保存の変更もないのに、終了できない")
	}

	documents.SetDraft("held")
	if a.canQuit(300 * time.Millisecond) {
		t.Error("確定前の値があるのに、すぐに終了できると答えた")
	}
	var typed session.Snapshot
	confirm := func() {
		typed = a.edit(t, id, "確定した値")
		documents.SetDraft("none")
	}
	confirmed := a.ConfirmDraft(confirm)
	if typed.Revision == 0 {
		t.Fatal("終了の前に、画面に確定を頼まなかった")
	}
	if !confirmed || !a.SaveAll() || !a.canQuit(5*time.Second) {
		t.Error("値を確定して保存したのに、終了できない")
	}
	holds(t, a.body(id), typed.Document.Contents())
}

func TestRefusedValueStopsQuitting(t *testing.T) {
	a := startSaving(t, t.TempDir())
	documents := a.screen()
	refuse := func() { documents.SetDraft("refused") }
	for range 2 {
		documents.SetDraft("held")
		documents.SetDraft("held")
		if a.ConfirmDraft(refuse) {
			t.Error("値を断られたのに、終了できると答えた")
		}
		if !a.AllSaved() || !a.ConfirmDraft(refuse) {
			t.Error("断られた後にもう一度選んだ終了が、できないと答えた")
		}
	}
	documents.SetDraft("held")
	if !a.ConfirmDraft(func() { documents.SetDraft("none") }) {
		t.Error("前の値を断られた後に、次の値を確定できても、終了できないと答えた")
	}
}

var switchingFiles = map[string]func(*screen.Documents, document.FileID) (document.FileID, error){
	"別名で保存":     func(d *screen.Documents, id document.FileID) (document.FileID, error) { return d.SaveAs(id, "別名") },
	"別のファイルを開く": func(d *screen.Documents, id document.FileID) (document.FileID, error) { return id, d.CloseOthers("") },
}

func TestSwitchingFilesWaitsForTheValueBeingConfirmed(t *testing.T) {
	for name, change := range switchingFiles {
		t.Run(name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			id := a.imported(t, outsideID)
			documents := a.screen()
			documents.SetDraft("held")
			edited := make(chan struct{})
			go func() {
				defer close(edited)
				time.Sleep(100 * time.Millisecond)
				a.edit(t, id, "確定した値")
				documents.SetDraft("none")
			}()
			to, err := change(documents, id)
			<-edited
			check(t, err)
			file, err := a.ReadFile(to)
			check(t, err)
			var names []string
			for _, element := range file.Document.Contents().Elements {
				names = append(names, element.Name)
			}
			if !slices.Contains(names, "確定した値") {
				t.Error("確定している途中の値が、保存したファイルにない")
			}
		})
	}
}

func TestFilesAreNotSwitchedUntilTheValueIsConfirmed(t *testing.T) {
	for name, change := range switchingFiles {
		t.Run(name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			id := a.imported(t, outsideID)
			documents := a.screen()
			stays := func(when string, err error) {
				t.Helper()
				refuses(t, when, err, workspace.ErrDraft)
				if got := string(screen.MarshalError(err)); got != `"draft"` {
					t.Errorf("%sときの理由 = %s", when, got)
				}
				if open := a.session.List(); len(open) != 1 || open[0].Document.ID() != id {
					t.Errorf("%sとき、元のファイルが開いたままでない", when)
				}
			}
			synctest.Test(t, func(t *testing.T) {
				documents.SetDraft("held")
				began := time.Now()
				_, err := change(documents, id)
				stays("2 秒待っても値が届かない", err)
				if waited := time.Since(began); waited != 2*time.Second {
					t.Errorf("%v 待って断った, want 2 秒", waited)
				}
				if a.AllSaved() {
					t.Error("値がまだ届いていないのに、終了できると答えた")
				}
				go func() {
					time.Sleep(time.Second)
					documents.SetDraft("refused")
				}()
				_, err = change(documents, id)
				stays("値が断られた", err)
			})
			a.edit(t, id, "遅れて届いた値")
			if _, err := change(documents, id); err != nil {
				t.Errorf("値が届いた後も、切り替えられない: %v", err)
			}
		})
	}
}

func TestQuittingWaitsTwoSecondsForTheScreen(t *testing.T) {
	a := startSaving(t, t.TempDir())
	synctest.Test(t, func(t *testing.T) {
		a.SetDraft(workspace.HeldDraft)
		began := time.Now()
		ok := a.ConfirmDraft(func() {})
		if waited := time.Since(began); !ok || waited != 2*time.Second {
			t.Errorf("画面が答えないとき、%v 待って %t と答えた, want 2 秒待って true", waited, ok)
		}
		if !a.AllSaved() {
			t.Error("画面が答えないまま待ち終えても、終了できない")
		}
	})
}
