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

func TestComponentEditsAreUndoneOnce(t *testing.T) {
	files, documents := openContents(t, everyKind())
	parent := document.ElementID("nested")
	for _, c := range []struct {
		name string
		run  func(revision int) (int, error)
		want func(document.Contents) bool
	}{
		{"登録", func(revision int) (int, error) {
			return documents.RegisterComponent("file", revision, "group", "card", "root", "カード")
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Elements["group"].Content, document.Instance{Component: "card"}) && slices.Equal(now.Elements["root"].Children, ids{"text"})
		}},
		{"配置", func(revision int) (int, error) {
			return documents.CreateElement("file", revision, screen.NewElement{ID: "placed", Page: "page", Parent: &parent, Name: "カード", Instance: &screen.NewInstance{Component: "card"}})
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Elements["placed"].Content, document.Instance{Component: "card"}) && slices.Equal(now.Elements[parent].Children, ids{"photo", "placed"})
		}},
		{"連動の解除", func(revision int) (int, error) {
			return documents.DetachInstances("file", revision, ids{"group", "placed"})
		}, func(now document.Contents) bool {
			return len(now.Elements["group"].Children) == 1 && len(now.Elements["placed"].Children) == 1 && slices.Equal(now.Elements["root"].Children, ids{"text"})
		}},
	} {
		before := must[session.Snapshot](t)(files.Get("file"))
		revision := must[int](t)(c.run(before.Revision))
		after := contentsOf(t, files)
		if !c.want(after) {
			t.Errorf("%sの後 = %+v", c.name, after.Elements)
		}
		undone := must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before.Document.Contents()) {
			t.Errorf("%sを 1 回取り消した後 = %+v, want %+v", c.name, got, before.Document.Contents())
		}
		must[screen.Step](t)(documents.Redo("file", undone.Revision))
	}
}

func TestRefusedComponentEditsChangeNothing(t *testing.T) {
	contents := everyKind()
	nested := contents.Elements["nested"]
	nested.Content = document.Group{}
	nested.Children = ids{"photo", "button"}
	contents.Elements["nested"] = nested
	detail := contents.Elements["detail"]
	detail.Children = nil
	contents.Elements["detail"] = detail
	inner := contents.Elements["part"]
	inner.Content = document.Group{}
	contents.Elements["part"] = inner
	for name, c := range map[string]struct {
		run  func(*screen.Documents) (int, error)
		want error
	}{
		"古い番号で登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 0, "group", "card", "root", "カード")
		}, session.ErrRevisionConflict},
		"共通部品を含むグループを登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 1, "nested", "card", "root", "カード")
		}, document.ErrStructure},
		"原本の中のグループを登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 1, "part", "card", "root", "カード")
		}, document.ErrStructure},
		"もうないグループを登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 1, "none", "card", "root", "カード")
		}, document.ErrNotFound},
		"原本の中へ部品を置く": {func(d *screen.Documents) (int, error) {
			into := document.ElementID("part")
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Parent: &into, Instance: &screen.NewInstance{Component: "button"}})
		}, document.ErrStructure},
		"もうない部品を置く": {func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Instance: &screen.NewInstance{Component: "none"}})
		}, document.ErrReference},
		"古い番号で解除する":   {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 0, ids{"button"}) }, session.ErrRevisionConflict},
		"グループも解除する":   {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 1, ids{"button", "group"}) }, document.ErrType},
		"もうない部品を解除する": {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 1, ids{"none"}) }, document.ErrNotFound},
	} {
		files, documents := openContents(t, contents)
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
		if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 1 || !reflect.DeepEqual(after.Document.Contents(), before) {
			t.Errorf("%s: 断ったのに、番号 %d の %+v になった", name, after.Revision, after.Document.Contents())
		}
	}
}
