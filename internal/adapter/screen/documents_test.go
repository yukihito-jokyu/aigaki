package screen_test

import (
	"encoding/json"
	"errors"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func TestScreenReceivesDocumentsAndChangesAsJSON(t *testing.T) {
	var change screen.Change
	files := session.New(func(c session.Change) { change = screen.Change(c) })
	for _, file := range []struct {
		id   document.FileID
		name string
	}{{"a", "A"}, {"b", "B"}} {
		_, err := files.Open(document.Contents{
			ID:       file.id,
			Settings: document.Settings{Name: file.name, Mode: document.Light, PageOrder: []document.PageID{"page"}},
			Pages:    map[document.PageID]document.Page{"page": {}},
		}, 0)
		if err != nil {
			t.Fatal(err)
		}
	}
	_, err := files.Apply("b", 0, document.CreateElement{
		ID:         "shape",
		Parent:     document.InPage("page"),
		Attributes: document.Attributes{Content: document.Rectangle{}},
	})
	if err != nil {
		t.Fatal(err)
	}
	documents := screen.NewDocuments(files, nil)
	file, err := documents.Get("b")
	if err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		name  string
		value any
		want  string
	}{
		{"List()", documents.List(), `[{"document":{"id":"a","name":"A"},"revision":0},{"document":{"id":"b","name":"B"},"revision":1}]`},
		{"Get()", file, `{"document":{"id":"b","name":"B"},"revision":1}`},
		{"通知", change, `{"fileId":"b","revision":1,"sequence":1}`},
		{"Saves()", documents.Saves(), `{"files":[{"document":{"id":"a","name":"A"},"revision":0,"saved":0,"state":"idle","alert":0,"quit":0},{"document":{"id":"b","name":"B"},"revision":1,"saved":0,"state":"idle","alert":0,"quit":0}],"sequence":1}`},
	} {
		if got, err := json.Marshal(c.value); err != nil || string(got) != c.want {
			t.Errorf("%s = %s, %v, want %s", c.name, got, err, c.want)
		}
	}
	if _, err := documents.Get("x"); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("開いていないファイルの Get() = %v", err)
	}
}

func TestScreenUndoesOnlyWhatItShows(t *testing.T) {
	files := session.New(func(session.Change) {})
	contents := document.Contents{
		ID:       "a",
		Settings: document.Settings{Name: "0", Mode: document.Light, PageOrder: []document.PageID{"page"}},
		Pages:    map[document.PageID]document.Page{"page": {}},
	}
	if _, err := files.Open(contents, 0); err != nil {
		t.Fatal(err)
	}
	documents := screen.NewDocuments(files, nil)
	for i, step := range []struct {
		name string
		run  func() error
		want string
		err  error
	}{
		{"変更", func() error { _, err := files.Apply("a", 0, document.RenameFile{Name: "1"}); return err }, "1", nil},
		{"取り消し", func() error { return documents.Undo("a", 1) }, "0", nil},
		{"やり直し", func() error { return documents.Redo("a", 2) }, "1", nil},
		{"古い番号の取り消し", func() error { return documents.Undo("a", 2) }, "1", session.ErrRevisionConflict},
		{"古い番号のやり直し", func() error { return documents.Redo("a", 2) }, "1", session.ErrRevisionConflict},
	} {
		if err := step.run(); !errors.Is(err, step.err) {
			t.Errorf("%d 番目の%s = %v, want %v", i, step.name, err, step.err)
		}
		if shown, err := documents.Get("a"); err != nil || shown.Document.Name != step.want {
			t.Errorf("%d 番目の%sの後の名前 = %q, %v, want %q", i, step.name, shown.Document.Name, err, step.want)
		}
	}
}
