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
	files := session.New(func(c session.Change) { change = screen.Change(c) },
		document.Document{ID: "a", Name: "A"}, document.Document{ID: "b", Name: "B"})
	err := files.Commit("b", func(doc document.Document) (document.Document, error) {
		doc.Name = "B2"
		return doc, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	documents := screen.NewDocuments(files)
	file, err := documents.Get("b")
	if err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		name  string
		value any
		want  string
	}{
		{"List()", documents.List(), `[{"document":{"id":"a","name":"A"},"revision":0},{"document":{"id":"b","name":"B2"},"revision":1}]`},
		{"Get()", file, `{"document":{"id":"b","name":"B2"},"revision":1}`},
		{"通知", change, `{"fileId":"b","revision":1}`},
	} {
		if got, err := json.Marshal(c.value); err != nil || string(got) != c.want {
			t.Errorf("%s = %s, %v, want %s", c.name, got, err, c.want)
		}
	}
	if _, err := documents.Get("x"); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("開いていないファイルの Get() = %v", err)
	}
}
