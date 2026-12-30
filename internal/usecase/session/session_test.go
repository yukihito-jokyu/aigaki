package session_test

import (
	"errors"
	"math"
	"reflect"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func named(name string) document.Attributes {
	return document.Attributes{Name: name, Content: document.Rectangle{}}
}

func contents(id document.FileID) document.Contents {
	return document.Contents{
		ID:       id,
		Settings: document.Settings{Name: string(id), Mode: document.Light, PageOrder: []document.PageID{"page"}},
		Pages:    map[document.PageID]document.Page{"page": {Children: []document.ElementID{"shape"}}},
		Elements: map[document.ElementID]document.Element{"shape": {Attributes: named("0")}},

		Components: map[document.ComponentID]document.Component{},
		Colors:     map[document.VariableID]document.Variable[document.Color]{},
		Numbers:    map[document.VariableID]document.Variable[float64]{},
		Assets:     map[document.AssetID]document.Asset{},
	}
}

func rename(name string) document.Operation {
	return document.UpdateElement{ID: "shape", Attributes: named(name)}
}

func create(id document.ElementID) document.Operation {
	return document.CreateElement{ID: id, Parent: document.InPage("page"), Attributes: named(string(id))}
}

type recorder struct {
	*session.Session
	changes []session.Change
}

func start(t *testing.T, files ...document.FileID) *recorder {
	t.Helper()
	r := &recorder{}
	r.Session = session.New(func(c session.Change) { r.changes = append(r.changes, c) })
	for _, id := range files {
		if _, err := r.Open(contents(id), 0); err != nil {
			t.Fatal(err)
		}
	}
	return r
}

type state struct {
	contents document.Contents
	revision int
	notified int
}

func (r *recorder) state(t *testing.T, id document.FileID) state {
	t.Helper()
	got, err := r.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return state{got.Document.Contents(), got.Revision, len(r.changes)}
}

func must(t *testing.T) func(session.Snapshot, error) session.Snapshot {
	return func(got session.Snapshot, err error) session.Snapshot {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
}

func closes(t *testing.T, s *session.Session, id document.FileID) (reopen func()) {
	t.Helper()
	reopen, err := s.Close(id)
	if err != nil {
		t.Fatal(err)
	}
	return reopen
}

func saveAndClose(t *testing.T, s *session.Session, id document.FileID) session.Snapshot {
	t.Helper()
	if _, _, err := s.StartSave(id, true); err != nil {
		t.Fatal(err)
	}
	s.FinishSave(id, true, nil)
	closed := must(t)(s.Get(id))
	closes(t, s, id)
	return closed
}

func name(s session.Snapshot) string {
	return s.Document.Contents().Elements["shape"].Name
}

func TestApplyAdvancesOnlyTheChangedFile(t *testing.T) {
	s := start(t, "a", "b")
	before := s.List()

	got := must(t)(s.Apply("b", 0, rename("1"), create("new")))

	if got.Revision != 1 || name(got) != "1" {
		t.Errorf("Apply() = 番号 %d、内容 %q", got.Revision, name(got))
	}
	if name(before[1]) != "0" || before[1].Revision != 0 {
		t.Error("変更の前に受け取った文書が変わった")
	}
	after := s.List()
	if len(after) != 2 || after[0].Document.ID() != "a" || after[0].Revision != 0 || name(after[0]) != "0" || after[1].Document.ID() != "b" || after[1].Revision != 1 || name(after[1]) != "1" {
		t.Errorf("List() = %+v", after)
	}
	if want := []session.Change{{FileID: "b", Revision: 1, Sequence: 1}}; !slices.Equal(s.changes, want) {
		t.Errorf("通知 = %v, want %v", s.changes, want)
	}
}

func TestFailuresChangeNothing(t *testing.T) {
	s := start(t, "a")
	must(t)(s.Apply("a", 0, rename("1"), create("back")))
	must(t)(s.Apply("a", 1, rename("2")))
	must(t)(s.Undo("a", 2))
	before := s.state(t, "a")

	attempts := map[string]struct {
		run  func() (session.Snapshot, error)
		want error
	}{
		"3 件のうち 1 件の失敗": {func() (session.Snapshot, error) {
			return s.Apply("a", 3, rename("途中"), document.DeleteElements{IDs: []document.ElementID{"missing"}}, create("new"))
		}, document.ErrNotFound},
		"古い番号の変更": {func() (session.Snapshot, error) { return s.Apply("a", 2, rename("古い")) }, session.ErrRevisionConflict},
		"古い番号の作成": {func() (session.Snapshot, error) { return s.Apply("a", 2, create("new")) }, session.ErrRevisionConflict},
		"古い番号の削除": {func() (session.Snapshot, error) {
			return s.Apply("a", 2, document.DeleteElements{IDs: []document.ElementID{"shape"}})
		}, session.ErrRevisionConflict},
		"古い番号の移動": {func() (session.Snapshot, error) {
			return s.Apply("a", 2, document.MoveElements{IDs: []document.ElementID{"shape"}, Parent: document.InPage("page"), Index: 0})
		}, session.ErrRevisionConflict},
		"古い番号の複製": {func() (session.Snapshot, error) {
			return s.Apply("a", 2, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"shape": "copy"}})
		}, session.ErrRevisionConflict},
		"先の番号の変更":    {func() (session.Snapshot, error) { return s.Apply("a", 4, rename("先")) }, session.ErrRevisionConflict},
		"古い番号の取り消し":  {func() (session.Snapshot, error) { return s.Undo("a", 2) }, session.ErrRevisionConflict},
		"古い番号のやり直し":  {func() (session.Snapshot, error) { return s.Redo("a", 2) }, session.ErrRevisionConflict},
		"開いていないファイル": {func() (session.Snapshot, error) { return s.Apply("x", 0, rename("1")) }, session.ErrNotOpen},
	}
	for name, attempt := range attempts {
		if _, err := attempt.run(); !errors.Is(err, attempt.want) {
			t.Errorf("%s: %v, want %v", name, err, attempt.want)
		}
		if got := s.state(t, "a"); !reflect.DeepEqual(got, before) {
			t.Errorf("%s: %+v, want %+v", name, got, before)
		}
	}

	if got := must(t)(s.Redo("a", 3)); name(got) != "2" {
		t.Errorf("失敗の後のやり直し = %q, want 2", name(got))
	}
	must(t)(s.Undo("a", 4))
	if got := must(t)(s.Undo("a", 5)); name(got) != "0" {
		t.Errorf("失敗の後の取り消し = %q, want 0", name(got))
	}
}

func TestCreateUpdateAndDeleteAreUndoneAndRedone(t *testing.T) {
	s := start(t, "a")
	versions := []document.Contents{contents("a")}
	for i, operation := range []document.Operation{create("new"), rename("1"), document.DeleteElements{IDs: []document.ElementID{"shape"}}} {
		versions = append(versions, must(t)(s.Apply("a", i, operation)).Document.Contents())
	}
	for i := 1; i < len(versions); i++ {
		if reflect.DeepEqual(versions[i-1], versions[i]) {
			t.Fatalf("%d 件目の変更で、文書が変わっていない", i)
		}
	}

	revision := 3
	expect := func(got session.Snapshot, want document.Contents) {
		t.Helper()
		revision++
		if got.Revision != revision || !reflect.DeepEqual(got.Document.Contents(), want) {
			t.Errorf("番号 %d、内容 %+v, want 番号 %d、内容 %+v", got.Revision, got.Document.Contents(), revision, want)
		}
	}
	for i := 2; i >= 0; i-- {
		expect(must(t)(s.Undo("a", revision)), versions[i])
	}
	if _, err := s.Undo("a", revision); !errors.Is(err, session.ErrNothingToUndo) {
		t.Errorf("最初まで戻した後の Undo() = %v", err)
	}
	for i := 1; i <= 3; i++ {
		expect(must(t)(s.Redo("a", revision)), versions[i])
	}
	if _, err := s.Redo("a", revision); !errors.Is(err, session.ErrNothingToRedo) {
		t.Errorf("最後までやり直した後の Redo() = %v", err)
	}
	for i, change := range s.changes {
		if want := (session.Change{FileID: "a", Revision: i + 1, Sequence: i + 1}); change != want {
			t.Errorf("%d 件目の通知 = %v", i+1, change)
		}
	}
	if len(s.changes) != revision {
		t.Errorf("通知は %d 件, want %d", len(s.changes), revision)
	}
}

func TestBatchIsUndoneAtOnce(t *testing.T) {
	s := start(t, "a")
	must(t)(s.Apply("a", 0, create("new"), rename("1"), document.DuplicateElements{As: map[document.ElementID]document.ElementID{"new": "copy"}}))

	if got := must(t)(s.Undo("a", 1)); !reflect.DeepEqual(got.Document.Contents(), contents("a")) {
		t.Errorf("Undo() = %+v", got.Document.Contents())
	}
}

func TestNewChangeDiscardsRedo(t *testing.T) {
	s := start(t, "a")
	must(t)(s.Apply("a", 0, rename("1")))
	must(t)(s.Undo("a", 1))
	must(t)(s.Apply("a", 2, rename("2")))

	if _, err := s.Redo("a", 3); !errors.Is(err, session.ErrNothingToRedo) {
		t.Errorf("Redo() = %v", err)
	}
	if got := must(t)(s.Undo("a", 3)); name(got) != "0" {
		t.Errorf("Undo() = %q, want 0", name(got))
	}
}

func TestChangeWithoutEffectLeavesHistoryAlone(t *testing.T) {
	s := start(t, "a")
	must(t)(s.Apply("a", 0, rename("1")))
	must(t)(s.Undo("a", 1))
	before := s.state(t, "a")

	must(t)(s.Apply("a", 2, rename("0"), create("new"), document.DeleteElements{IDs: []document.ElementID{"new"}}))
	must(t)(s.Apply("a", 2))

	if got := s.state(t, "a"); !reflect.DeepEqual(got, before) {
		t.Errorf("%+v, want %+v", got, before)
	}
	if got := must(t)(s.Redo("a", 2)); name(got) != "1" {
		t.Errorf("Redo() = %q, want 1", name(got))
	}
}

func TestHistoryLastsUntilTheFileIsClosed(t *testing.T) {
	s := start(t, "a", "b")
	must(t)(s.Apply("a", 0, rename("1")))
	must(t)(s.Apply("a", 1, rename("2")))
	must(t)(s.Undo("a", 2))
	must(t)(s.Apply("b", 0, rename("1")))
	saveAndClose(t, s.Session, "b")
	if _, err := s.Open(contents("a"), 0); !errors.Is(err, session.ErrAlreadyOpen) {
		t.Errorf("開いているファイルの Open() = %v", err)
	}
	must(t)(s.Redo("a", 3))
	if got := must(t)(s.Undo("a", 4)); name(got) != "1" {
		t.Errorf("開いている間の Undo() = %q, want 1", name(got))
	}

	closed := saveAndClose(t, s.Session, "a")
	if _, err := s.Get("a"); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("閉じた後の Get() = %v", err)
	}
	opened := must(t)(s.Open(closed.Document.Contents(), closed.Revision))
	before := s.state(t, "a")
	if before.revision != opened.Revision || before.contents.Elements["shape"].Name != "1" {
		t.Errorf("開き直した文書 = %+v", before)
	}
	if _, err := s.Undo("a", opened.Revision); !errors.Is(err, session.ErrNothingToUndo) {
		t.Errorf("開き直した後の Undo() = %v", err)
	}
	if _, err := s.Redo("a", opened.Revision); !errors.Is(err, session.ErrNothingToRedo) {
		t.Errorf("開き直した後の Redo() = %v", err)
	}
	if got := s.state(t, "a"); !reflect.DeepEqual(got, before) {
		t.Errorf("%+v, want %+v", got, before)
	}
}

func TestCopiedElementsStayInTheFile(t *testing.T) {
	s := start(t, "a", "b")
	remembered := func(id document.FileID, revision int, copy bool) int {
		t.Helper()
		found, err := s.Remember(id, revision, func(now document.Document, before document.Copied) document.Copied {
			if copy {
				return now.Copy([]document.ElementID{"shape"}, nil)
			}
			return before
		})
		if err != nil {
			t.Fatal(err)
		}
		return len(found.Roots)
	}
	remembered("a", 0, true)
	must(t)(s.Apply("a", 0, rename("1")))
	if a, b := remembered("a", 1, false), remembered("b", 0, false); a != 1 || b != 0 || len(s.changes) != 1 {
		t.Errorf("コピーした要素 = %d 個と、別のファイルに %d 個、通知 %d 件, want 1 個と 0 個、1 件", a, b, len(s.changes))
	}
	must(t)(s.Switch("a", 1, contents("c")))
	if c := remembered("c", 0, false); c != 0 {
		t.Errorf("別名で保存したファイルに、コピーした要素が %d 個残った", c)
	}
}

func TestReopenedFileContinuesWhereItWasClosed(t *testing.T) {
	s := start(t, "a", "b")
	must(t)(s.Apply("a", 0, rename("1")))
	must(t)(s.Apply("a", 1, rename("2")))
	must(t)(s.Undo("a", 2))
	s.StartSave("a", true)
	s.FinishSave("a", true, nil)
	before := s.state(t, "a")

	reopen := closes(t, s.Session, "a")
	if _, err := s.Apply("a", 3, rename("閉じている間")); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("閉じている間の Apply() = %v", err)
	}
	reopen()
	if got := s.state(t, "a"); !reflect.DeepEqual(got, before) {
		t.Errorf("元に戻したファイル = %+v, want %+v", got, before)
	}
	if got := must(t)(s.Redo("a", 3)); name(got) != "2" {
		t.Errorf("元に戻した後の Redo() = %q, want 2", name(got))
	}
	must(t)(s.Undo("a", 4))
	if got := must(t)(s.Undo("a", 5)); name(got) != name(must(t)(s.Get("b"))) {
		t.Errorf("元に戻した後の Undo() = %q", name(got))
	}
}

func TestReopenedFileReturnsToItsPlace(t *testing.T) {
	s := start(t, "a", "b", "c")
	before := s.List()
	for _, id := range []document.FileID{"a", "b", "c"} {
		closes(t, s.Session, id)()
		if got := s.List(); !reflect.DeepEqual(got, before) {
			t.Errorf("%s を閉じて元に戻した後の並び = %+v, want %+v", id, got, before)
		}
	}
	reopen := closes(t, s.Session, "c")
	closes(t, s.Session, "a")
	reopen()
	if got := s.List(); !reflect.DeepEqual(got, before[1:]) {
		t.Errorf("ほかのファイルも閉じた後に元に戻した並び = %+v, want %+v", got, before[1:])
	}
}

func explainReusedRevision(t *testing.T) {
	if t.Failed() {
		t.Log("直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。close は、出した番号の次を unissued に残す。open は、ファイルに書かれた番号と unissued の大きいほうから始める。残さないと、閉じる前の番号が別の中身を指し、古い変更が新しい編集を消す。")
	}
}

func TestChangesMadeBeforeClosingAreRefusedAfterReopening(t *testing.T) {
	defer explainReusedRevision(t)
	other := contents("a")
	other.Elements["shape"] = document.Element{Attributes: named("差し替えた内容")}
	tests := map[string]struct {
		saved    func(closed session.Snapshot) document.Contents
		revision int
	}{
		"古い内容に戻った":       {func(session.Snapshot) document.Contents { return contents("a") }, 0},
		"閉じたときの内容のまま":    {func(closed session.Snapshot) document.Contents { return closed.Document.Contents() }, 1},
		"同じ番号の別の内容に変わった": {func(session.Snapshot) document.Contents { return other }, 1},
		"先の番号の別の内容に変わった": {func(session.Snapshot) document.Contents { return other }, 7},
	}
	for title, test := range tests {
		t.Run(title, func(t *testing.T) {
			s := start(t, "a")
			seen := []session.Snapshot{must(t)(s.Get("a")), must(t)(s.Apply("a", 0, rename("閉じる前の編集")))}
			for range 2 {
				saved := test.saved(saveAndClose(t, s.Session, "a"))
				opened := must(t)(s.Open(saved, test.revision))
				if got := must(t)(s.Get("a")); got.Revision != opened.Revision || opened.Revision < test.revision || !reflect.DeepEqual(got.Document.Contents(), saved) {
					t.Errorf("Open() = 番号 %d、Get() = 番号 %d、内容 %q", opened.Revision, got.Revision, name(got))
				}
				edited := must(t)(s.Apply("a", opened.Revision, rename("開き直した後の編集")))
				for _, old := range seen {
					if _, err := s.Apply("a", old.Revision, rename("古い変更")); !errors.Is(err, session.ErrRevisionConflict) {
						t.Errorf("閉じる前の番号 %d の変更 = %v", old.Revision, err)
					}
				}
				if got := must(t)(s.Get("a")); name(got) != "開き直した後の編集" {
					t.Errorf("開き直した後の内容 = %q", name(got))
				}
				seen = append(seen, opened, edited)
			}
		})
	}
}

func TestChangesMadeBeforeLeavingUnsavedAreRefusedAfterReopening(t *testing.T) {
	defer explainReusedRevision(t)
	for title, leave := range map[string]func(*session.Session) error{
		"保存せずに終了": func(s *session.Session) error {
			_, _, err := s.StartSave("a", true)
			s.FinishSave("a", true, errors.ErrUnsupported)
			s.Discard([]document.FileID{"a"})
			return err
		},
		"別名で保存": func(s *session.Session) error {
			_, err := s.Switch("a", 1, contents("b"))
			return err
		},
	} {
		t.Run(title, func(t *testing.T) {
			s := start(t, "a")
			must(t)(s.Apply("a", 0, rename("保存していない編集")))
			if err := leave(s.Session); err != nil {
				t.Fatal(err)
			}
			must(t)(s.Open(contents("a"), 0))
			for old := range 2 {
				if _, err := s.Apply("a", old, rename("古い変更")); !errors.Is(err, session.ErrRevisionConflict) {
					t.Errorf("開き直す前の番号 %d の変更 = %v", old, err)
				}
			}
		})
	}
}

func TestReplacedFileOpensWithAnotherRevision(t *testing.T) {
	s := start(t, "a")
	saveAndClose(t, s.Session, "a")
	replaced := contents("a")
	replaced.Elements["shape"] = document.Element{Attributes: named("差し替えた内容")}
	must(t)(s.Open(replaced, 0))

	if _, err := s.Apply("a", 0, rename("古い変更")); !errors.Is(err, session.ErrRevisionConflict) {
		t.Errorf("差し替える前の番号の変更 = %v", err)
	}
}

func TestClosingOneFileLeavesOtherRevisionsAlone(t *testing.T) {
	s := start(t, "a")
	must(t)(s.Apply("a", 0, rename("1")))
	saveAndClose(t, s.Session, "a")

	if got := must(t)(s.Open(contents("b"), 0)); got.Revision != 0 {
		t.Errorf("ほかのファイルを閉じた後の Open() = 番号 %d, want 0", got.Revision)
	}
}

func TestNotificationFromBeforeClosingFindsNoOlderDocument(t *testing.T) {
	sending, release := make(chan struct{}), make(chan struct{})
	var received []session.Change
	var s *session.Session
	s = session.New(func(c session.Change) {
		if c.FileID == "b" {
			close(sending)
			<-release
			return
		}
		received = append(received, c)
		if got, err := s.Get(c.FileID); err != nil || got.Revision < c.Revision {
			t.Errorf("通知 %d の中の Get() = 番号 %d, %v", c.Revision, got.Revision, err)
		}
	})
	must(t)(s.Open(contents("a"), 0))
	must(t)(s.Open(contents("b"), 0))
	done := make(chan error)
	go func() {
		_, err := s.Apply("b", 0, rename("1"))
		done <- err
	}()
	<-sending
	must(t)(s.Apply("a", 0, rename("1")))
	saveAndClose(t, s, "a")
	must(t)(s.Open(contents("a"), 0))
	close(release)
	if err := <-done; err != nil {
		t.Fatal(err)
	}

	if want := []session.Change{{FileID: "a", Revision: 1, Sequence: 2}, {FileID: "a", Revision: 1, Sequence: 3}, {FileID: "a", Revision: 1, Sequence: 4}}; !slices.Equal(received, want) {
		t.Errorf("通知 = %v, want %v", received, want)
	}
}

func TestBrokenDocumentIsNotOpened(t *testing.T) {
	s := start(t)
	broken := contents("a")
	delete(broken.Elements, "shape")
	if _, err := s.Open(broken, 0); !errors.Is(err, document.ErrReference) {
		t.Errorf("Open() = %v", err)
	}
	if got := s.List(); len(got) != 0 {
		t.Errorf("List() = %+v", got)
	}
}

func TestRevisionsOutsideTheRangeAreNotOpened(t *testing.T) {
	const largest = 1<<53 - 1
	for _, revision := range []int{-1, math.MinInt, largest, math.MaxInt - 1, math.MaxInt} {
		s := start(t)
		if _, err := s.Open(contents("a"), revision); !errors.Is(err, session.ErrRevision) {
			t.Errorf("番号 %d の Open() = %v", revision, err)
		}
		if files := s.List(); len(files) != 0 {
			t.Errorf("番号 %d のファイルが開いた: %+v", revision, files)
		}
	}
}

func TestRevisionsStopWhereFilesCanStillBeOpened(t *testing.T) {
	const last = 1<<53 - 2
	s := start(t)
	must(t)(s.Open(contents("a"), last-3))
	must(t)(s.Apply("a", last-3, rename("1")))
	must(t)(s.Apply("a", last-2, rename("2")))
	edited := must(t)(s.Undo("a", last-1))
	if edited.Revision != last || name(edited) != "1" {
		t.Fatalf("番号 %d、内容 %q, want 番号 %d、内容 1", edited.Revision, name(edited), last)
	}
	before := s.state(t, "a")

	change := func() (session.Snapshot, error) { return s.Apply("a", last, rename("3")) }
	undo := func() (session.Snapshot, error) { return s.Undo("a", last) }
	redo := func() (session.Snapshot, error) { return s.Redo("a", last) }
	for i, attempt := range []func() (session.Snapshot, error){undo, undo, redo, redo, change, redo} {
		if _, err := attempt(); !errors.Is(err, session.ErrRevision) {
			t.Errorf("最後の番号からの %d 回目の試行 = %v", i+1, err)
		}
		if got := s.state(t, "a"); !reflect.DeepEqual(got, before) {
			t.Errorf("%d 回目の失敗の後 = %+v, want %+v", i+1, got, before)
		}
	}
	must(t)(s.Apply("a", last, rename("1")))
	if got := s.state(t, "a"); !reflect.DeepEqual(got, before) {
		t.Errorf("中身が変わらない変更の後 = %+v, want %+v", got, before)
	}

	closed := saveAndClose(t, s.Session, "a")
	if _, err := s.Open(closed.Document.Contents(), closed.Revision); !errors.Is(err, session.ErrRevision) {
		t.Errorf("次の番号がないファイルを、閉じて開き直した = %v", err)
	}
	restarted := start(t)
	if got := must(t)(restarted.Open(closed.Document.Contents(), closed.Revision)); got.Revision != last {
		t.Errorf("起動し直して開いた番号 = %d, want %d", got.Revision, last)
	}
}

func TestNotifiedCodeCanReadAndChangeFiles(t *testing.T) {
	var s *session.Session
	var seen []int
	s = session.New(func(c session.Change) {
		seen = append(seen, c.Revision)
		got, err := s.Get(c.FileID)
		if err != nil || got.Revision < c.Revision || len(s.List()) != 1 {
			t.Errorf("通知 %d の中の Get() = 番号 %d, %v", c.Revision, got.Revision, err)
		}
		if c.Revision < 3 {
			if _, err := s.Apply(c.FileID, got.Revision, rename(strconv.Itoa(got.Revision+1))); err != nil {
				t.Errorf("通知の中の Apply() = %v", err)
			}
		}
	})
	must(t)(s.Open(contents("a"), 0))

	done := make(chan error)
	go func() {
		_, err := s.Apply("a", 0, rename("1"))
		done <- err
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("通知の中の呼び出しで止まった")
	}

	if !slices.Equal(seen, []int{1, 2, 3}) {
		t.Errorf("通知の番号 = %v", seen)
	}
}

func TestConcurrentChangesAreAppliedInOrder(t *testing.T) {
	const writers, each = 8, 40
	s := start(t, "a")

	finished := make(chan struct{})
	var readers, group sync.WaitGroup
	readers.Go(func() {
		last := 0
		for {
			got, err := s.Get("a")
			if err != nil || got.Revision < last || len(got.Document.Contents().Elements) != got.Revision+1 {
				t.Errorf("番号 %d の次に、番号 %d と合わない文書を読んだ: %v", last, got.Revision, err)
				return
			}
			last = got.Revision
			select {
			case <-finished:
				return
			default:
			}
		}
	})
	for writer := range writers {
		group.Go(func() {
			for i := range each {
				for {
					got, err := s.Get("a")
					if err == nil {
						_, err = s.Apply("a", got.Revision, create(document.ElementID(strconv.Itoa(writer)+"-"+strconv.Itoa(i))))
					}
					if err == nil {
						break
					}
					if !errors.Is(err, session.ErrRevisionConflict) {
						t.Error(err)
						return
					}
				}
			}
		})
	}
	group.Wait()
	close(finished)
	readers.Wait()

	got := s.state(t, "a")
	if got.revision != writers*each || len(got.contents.Elements) != writers*each+1 {
		t.Errorf("番号 %d、要素 %d 個", got.revision, len(got.contents.Elements))
	}
	if len(s.changes) != writers*each {
		t.Fatalf("通知は %d 件, want %d", len(s.changes), writers*each)
	}
	for i, change := range s.changes {
		if change.Revision != i+1 {
			t.Fatalf("%d 件目の通知の番号 = %d", i+1, change.Revision)
		}
	}
}

type progress struct {
	state           session.SaveState
	revision, saved int
	alert           bool
}

func (r *recorder) progress(t *testing.T) progress {
	t.Helper()
	files, sequence := r.Saves()
	if len(files) != 1 || sequence != len(r.changes) || sequence > 0 && r.changes[sequence-1].Sequence != sequence {
		t.Fatalf("Saves() = %+v, 通し番号 %d、通知 %v", files, sequence, r.changes)
	}
	return progress{files[0].State, files[0].Revision, files[0].Saved, files[0].Alert != 0}
}

func TestSavedRevisionTrailsTheCommittedOne(t *testing.T) {
	s := start(t)
	must(t)(s.Open(contents("a"), 41))
	expect := func(when string, want progress) {
		t.Helper()
		if got := s.progress(t); got != want {
			t.Errorf("%s = %+v, want %+v", when, got, want)
		}
	}
	begin := func(want int) {
		t.Helper()
		version, due, err := s.StartSave("a", false)
		if err != nil || !due || version.Revision != want || name(version) != strconv.Itoa(want) {
			t.Fatalf("StartSave() = 番号 %d、内容 %q、%t、%v", version.Revision, name(version), due, err)
		}
	}

	expect("開いた直後", progress{session.Idle, 41, 41, false})
	must(t)(s.Apply("a", 41, rename("42")))
	expect("42 を確定した後", progress{session.Idle, 42, 41, false})
	begin(42)
	expect("42 の保存中", progress{session.Saving, 42, 41, false})
	must(t)(s.Apply("a", 42, rename("43")))
	expect("42 の保存中に 43 を確定した後", progress{session.Saving, 43, 41, false})
	s.FinishSave("a", false, nil)
	expect("42 の保存が終わった後", progress{session.Idle, 43, 42, false})
	if _, err := s.Close("a"); !errors.Is(err, session.ErrUnsaved) {
		t.Errorf("未保存のファイルの Close() = %v", err)
	}
	begin(43)
	s.FinishSave("a", false, errors.ErrUnsupported)
	expect("43 の保存に失敗した後", progress{session.Failed, 43, 42, true})
	if _, err := s.Close("a"); !errors.Is(err, session.ErrUnsaved) {
		t.Errorf("保存に失敗したファイルの Close() = %v", err)
	}
	must(t)(s.Undo("a", 43))
	expect("失敗の後に取り消した後", progress{session.Failed, 44, 42, true})
	if _, due, err := s.StartSave("a", false); err != nil || !due {
		t.Fatalf("取り消した後の StartSave() = %t, %v", due, err)
	}
	s.FinishSave("a", false, nil)
	expect("44 の保存が終わった後", progress{session.Idle, 44, 44, false})
	for _, asked := range []bool{false, true} {
		if _, due, err := s.StartSave("a", asked); err != nil || due {
			t.Errorf("保存済みのファイルの StartSave(%t) = %t, %v", asked, due, err)
		}
	}
	closes(t, s.Session, "a")
}

func TestFailedSaveWaitsForAChangeOrARequest(t *testing.T) {
	s := start(t, "a")
	fail := func(asked bool) int {
		t.Helper()
		if _, due, err := s.StartSave("a", asked); err != nil || !due {
			t.Fatalf("StartSave(%t) = %t, %v", asked, due, err)
		}
		s.FinishSave("a", asked, errors.ErrUnsupported)
		files, _ := s.Saves()
		return files[0].Alert
	}
	must(t)(s.Apply("a", 0, rename("1")))
	first := fail(false)
	if first == 0 {
		t.Error("最初の失敗を知らせていない")
	}
	if _, due, _ := s.StartSave("a", false); due {
		t.Error("同じ番号の失敗した保存を、頼まれずにやり直した")
	}
	must(t)(s.Apply("a", 1, rename("2")))
	if again := fail(false); again != first {
		t.Errorf("続けて失敗した自動保存を、もう一度知らせた: %d の後に %d", first, again)
	}
	asked := fail(true)
	if asked <= first {
		t.Errorf("頼まれた保存の失敗を知らせていない: %d の後に %d", first, asked)
	}
	if again := fail(true); again <= asked {
		t.Errorf("2 度目に頼まれた保存の失敗を知らせていない: %d の後に %d", asked, again)
	}
}

func TestSwitchingFilesIsNotified(t *testing.T) {
	s := start(t, "a")
	must(t)(s.Apply("a", 0, rename("1")))
	must(t)(s.Switch("a", 1, contents("b")))
	if want := (session.Change{FileID: "b", Sequence: 2}); len(s.changes) != 2 || s.changes[1] != want {
		t.Errorf("通知 = %+v, want 最後が %+v", s.changes, want)
	}
	if got := s.progress(t); got != (progress{session.Idle, 0, 0, false}) {
		t.Errorf("切り替えた後 = %+v", got)
	}
}
