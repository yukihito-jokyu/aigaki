package screen_test

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func openPages(t *testing.T, names ...string) (*session.Session, *screen.Documents) {
	t.Helper()
	contents := document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light},
		Pages:    map[document.PageID]document.Page{},
		Elements: map[document.ElementID]document.Element{},
	}
	for _, name := range names {
		page, frame := document.PageID(name), document.ElementID(name+"の画面")
		contents.Settings.PageOrder = append(contents.Settings.PageOrder, page)
		contents.Pages[page] = document.Page{Name: name, Children: []document.ElementID{frame}}
		contents.Elements[frame] = document.Element{Attributes: document.Attributes{Name: string(frame), Content: document.Frame{}}}
	}
	files := session.New(func(session.Change) {})
	must[session.Snapshot](t)(files.Open(contents, 0))
	return files, screen.NewDocuments(files, nil, nil)
}

func shownNames(t *testing.T, documents *screen.Documents) (names []string) {
	t.Helper()
	for _, page := range must[screen.ContentsSnapshot](t)(documents.Get("file")).Document.Pages {
		names = append(names, page.Name)
	}
	return names
}

func TestEachPageEditIsUndoneOnce(t *testing.T) {
	for _, c := range []struct {
		edit string
		run  func(*screen.Documents) (int, error)
		want []string
	}{
		{"追加", func(d *screen.Documents) (int, error) { return d.CreatePage("file", 0, "new") }, []string{"甲", "乙", "丙", "ページ1"}},
		{"名前の変更", func(d *screen.Documents) (int, error) { return d.RenamePage("file", 0, "乙", "丁") }, []string{"甲", "丁", "丙"}},
		{"上への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "乙", -1) }, []string{"乙", "甲", "丙"}},
		{"下への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "乙", 1) }, []string{"甲", "丙", "乙"}},
		{"末尾への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "甲", 2) }, []string{"乙", "丙", "甲"}},
		{"先頭への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "丙", -2) }, []string{"丙", "甲", "乙"}},
		{"複製", func(d *screen.Documents) (int, error) { return d.DuplicatePage("file", 0, "乙", "copy") }, []string{"甲", "乙", "乙 コピー", "丙"}},
		{"削除", func(d *screen.Documents) (int, error) { return d.DeletePage("file", 0, "乙") }, []string{"甲", "丙"}},
	} {
		files, documents := openPages(t, "甲", "乙", "丙")
		original := contentsOf(t, files)
		revision := must[int](t)(c.run(documents))
		if got := shownNames(t, documents); revision != 1 || !slices.Equal(got, c.want) {
			t.Errorf("%sの後 = 番号 %d の %v, want 番号 1 の %v", c.edit, revision, got, c.want)
		}
		must[int](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, original) {
			t.Errorf("%sを 1 回取り消した後 = %+v, want %+v", c.edit, got, original)
		}
	}
}

func TestNewPagesTakeTheSmallestUnusedName(t *testing.T) {
	_, documents := openPages(t, "ページ1", "ページ3", "一覧")
	revision := 0
	for _, id := range []document.PageID{"a", "b"} {
		revision = must[int](t)(documents.CreatePage("file", revision, id))
	}
	for _, id := range []document.PageID{"c", "d"} {
		revision = must[int](t)(documents.DuplicatePage("file", revision, "一覧", id))
	}
	if got, want := shownNames(t, documents), []string{"ページ1", "ページ3", "一覧", "一覧 コピー2", "一覧 コピー", "ページ2", "ページ4"}; !slices.Equal(got, want) {
		t.Errorf("続けて追加し、続けて複製した後 = %v, want %v", got, want)
	}
}

func TestRefusedPageEditChangesNothing(t *testing.T) {
	for _, c := range []struct {
		reason string
		run    func(*screen.Documents) (int, error)
	}{
		{"追加", func(d *screen.Documents) (int, error) { return d.CreatePage("file", 0, "new") }},
		{"名前の変更", func(d *screen.Documents) (int, error) { return d.RenamePage("file", 0, "甲", "丁") }},
		{"移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "甲", 1) }},
		{"複製", func(d *screen.Documents) (int, error) { return d.DuplicatePage("file", 0, "甲", "copy") }},
		{"削除", func(d *screen.Documents) (int, error) { return d.DeletePage("file", 0, "甲") }},
	} {
		files, documents := openPages(t, "甲", "乙")
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, session.ErrRevisionConflict) {
			t.Errorf("古い番号での%s: %v, want %v", c.reason, err, session.ErrRevisionConflict)
		}
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
			t.Errorf("古い番号での%sを断ったのに、%+v になった", c.reason, got)
		}
	}
}
