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
		{"List()", documents.List(), `[{"document":{"id":"a","name":"A"},"revision":0},{"document":{"id":"b","name":"B"},"revision":1}]`},
		{"Get()", file, `{"document":{"id":"b","name":"B"},"revision":1}`},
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
