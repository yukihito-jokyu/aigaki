package screen_test

import (
	"errors"
	"maps"
	"reflect"
	"slices"
	"strings"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func TestComponentEditsAreUndoneOnce(t *testing.T) {
	files, documents := openContents(t, everyKind())
	parent := document.ElementID("nested")
	x, own := 33.0, map[document.TextRole]string{"text": "ログイン"}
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
		{"個別の文字の変更", func(revision int) (int, error) {
			return documents.ChangeElements("file", revision, changes{"group": {X: &x, Texts: own}, "placed": {Texts: map[document.TextRole]string{"text": "登録"}}}, nil)
		}, func(now document.Contents) bool {
			return now.Elements["group"].X == x && reflect.DeepEqual(now.Elements["group"].Content, document.Instance{Component: "card", Texts: own}) && now.Elements["placed"].Content.(document.Instance).Texts["text"] == "登録"
		}},
		{"連動の解除", func(revision int) (int, error) {
			return documents.DetachInstances("file", revision, ids{"group", "placed"}, map[document.ElementID]map[document.ElementID]screen.Size{"group": {"text": {Width: 64, Height: 25}}, "placed": {"text": {Width: 32, Height: 26}}})
		}, func(now document.Contents) bool {
			group, placed := now.Elements["group"].Children, now.Elements["placed"].Children
			if len(group) != 1 || len(placed) != 1 || !slices.Equal(now.Elements["root"].Children, ids{"text"}) {
				return false
			}
			first, second := now.Elements[group[0]], now.Elements[placed[0]]
			return first.Content.(document.Text).Text == "ログイン" && first.Width == 64 && first.Height == 25 && second.Content.(document.Text).Text == "登録" && second.Width == 32 && second.Height == 26
		}},
		{"使わなくなった原本の削除", func(revision int) (int, error) {
			return documents.DeleteComponent("file", revision, "card")
		}, func(now document.Contents) bool {
			_, component := now.Components["card"]
			_, root := now.Elements["root"]
			_, text := now.Elements["text"]
			return !component && !root && !text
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

func TestOwnTextsAreDeletedOnlyWhenAllowed(t *testing.T) {
	files, documents := openContents(t, everyKind())
	must[int](t)(documents.RegisterComponent("file", 0, "group", "card", "root", "カード"))
	before := must[session.Snapshot](t)(files.Apply("file", 1, document.ChangeTexts{ID: "group", Texts: map[document.TextRole]string{"text": "ログイン"}}))
	if _, err := documents.DeleteElements("file", 2, ids{"text"}, nil, false); !errors.Is(err, document.ErrReference) || !reflect.DeepEqual(contentsOf(t, files), before.Document.Contents()) {
		t.Errorf("許しのない削除 = %v, 文書 = %+v", err, contentsOf(t, files))
	}
	revision := must[int](t)(documents.DeleteElements("file", 2, ids{"text"}, nil, true))
	after := contentsOf(t, files)
	if _, left := after.Elements["text"]; left || !reflect.DeepEqual(after.Elements["group"].Content, document.Instance{Component: "card"}) {
		t.Errorf("許しのある削除の後 = %+v", after.Elements)
	}
	must[screen.Step](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, before.Document.Contents()) {
		t.Errorf("1 回取り消した後 = %+v, want %+v", got, before.Document.Contents())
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
		"原本の一番外側へ部品を置く": {func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "original", Instance: &screen.NewInstance{Component: "button"}})
		}, document.ErrStructure},
		"もうない部品を置く": {func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Instance: &screen.NewInstance{Component: "none"}})
		}, document.ErrReference},
		"古い番号で解除する": {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 0, ids{"button"}, nil) }, session.ErrRevisionConflict},
		"グループも解除する": {func(d *screen.Documents) (int, error) {
			return d.DetachInstances("file", 1, ids{"button", "group"}, nil)
		}, document.ErrType},
		"原本にない文字を変える": {func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"button": {Texts: map[document.TextRole]string{"none": "a"}}}, nil)
		}, document.ErrReference},
		"文字の要素に個別の文字を送る": {func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"text": {Texts: map[document.TextRole]string{"text": "a"}}}, nil)
		}, document.ErrType},
		"使用中の原本を削除する":  {func(d *screen.Documents) (int, error) { return d.DeleteComponent("file", 1, "button") }, document.ErrReference},
		"古い番号で原本を削除する": {func(d *screen.Documents) (int, error) { return d.DeleteComponent("file", 0, "button") }, session.ErrRevisionConflict},
		"もうない部品を解除する":  {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 1, ids{"none"}, nil) }, document.ErrNotFound},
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

func besideOriginal() document.Contents {
	from := everyKind()
	from.Pages = map[document.PageID]document.Page{}
	kinds := maps.Clone(from.Elements)
	for _, id := range []document.ElementID{"button", "original", "part"} {
		delete(kinds, id)
	}
	detail := kinds["detail"]
	detail.Content, detail.Children = document.Frame{Layout: &document.Layout{Direction: document.Vertical}}, ids{"row", "last"}
	kinds["detail"] = detail
	kinds["row"], kinds["last"] = kinds["front"], kinds["front"]
	top := ids{"screen", "detail", "front", "logo", "far"}
	from.Elements = map[document.ElementID]document.Element{}
	for _, prefix := range []document.ElementID{"p-", "o-"} {
		named := func(children ids) (to ids) {
			for _, id := range children {
				to = append(to, prefix+id)
			}
			return to
		}
		for id, row := range kinds {
			if link, ok := row.Click.(document.GoTo); ok {
				link.Frame = prefix + link.Frame
				row.Click = link
			}
			row.Children = named(row.Children)
			from.Elements[prefix+id] = row
		}
		if prefix == "p-" {
			from.Pages["p-top"] = document.Page{Children: named(top)}
		} else {
			from.Elements["o-top"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: named(top)}
		}
	}
	from.Settings.PageOrder = []document.PageID{"p-top"}
	from.Components = map[document.ComponentID]document.Component{"card": {Name: "カード", Variants: []document.Variant{{Root: "o-top"}}}}
	return from
}

type branch struct {
	id string
	document.Attributes
	children []branch
}

func branches(from document.Contents, prefix string, children ids) (found []branch) {
	for _, id := range children {
		row := from.Elements[id]
		name, ok := strings.CutPrefix(string(id), prefix)
		if !ok {
			name = "新しい識別子"
		}
		if link, linked := row.Click.(document.GoTo); linked {
			link.Frame = document.ElementID(strings.TrimPrefix(string(link.Frame), prefix))
			row.Click = link
		}
		found = append(found, branch{name, row.Attributes, branches(from, prefix, row.Children)})
	}
	return found
}

func TestOriginalsAreEditedLikePages(t *testing.T) {
	x := 77.0
	white := &screen.Value[screen.Color]{Direct: &screen.Color{R: 255, G: 255, B: 255, A: 255}}
	size := screen.Value[float64]{Direct: &x}
	line := &screen.Line{Stroke: screen.Stroke{Color: *white, Width: 1}, Opacity: 100}
	text := screen.Text{Text: "新しい文字", Color: *white, FontSize: size}
	none := document.ElementID("")
	type side struct {
		documents *screen.Documents
		revision  int
		top       document.PageID
		of        func(document.ElementID) document.ElementID
	}
	create := func(parent document.ElementID, look screen.NewElement) func(side) (int, error) {
		return func(s side) (int, error) {
			look.ID, look.Page, look.Name = s.of("new"), s.top, "新しい要素"
			if look.Parent = nil; parent != "" {
				holder := s.of(parent)
				look.Parent = &holder
			}
			return s.documents.CreateElement("file", s.revision, look)
		}
	}
	for _, c := range []struct {
		name string
		run  func(side) (int, error)
	}{
		{"フレームの作成", create("", screen.NewElement{X: 5, Width: 40, Frame: &screen.Frame{Fill: white}})},
		{"長方形の作成", create("", screen.NewElement{Rectangle: &screen.Rectangle{Fill: white, Opacity: 100, CornerRadius: size}})},
		{"楕円の作成", create("", screen.NewElement{Ellipse: &screen.Ellipse{Fill: white, Opacity: 100}})},
		{"線の作成", create("", screen.NewElement{Line: line})},
		{"多角形の作成", create("", screen.NewElement{Polygon: &screen.Polygon{Fill: white, Opacity: 100, Sides: 5}})},
		{"パスの作成", create("", screen.NewElement{Path: &screen.Path{Fill: white, Opacity: 100, PathShape: screen.PathShape{Points: make([]screen.Vertex, 2)}}})},
		{"フレームの中への作成", create("nested", screen.NewElement{Rectangle: &screen.Rectangle{Opacity: 100, CornerRadius: size}})},
		{"文字の作成", func(s side) (int, error) {
			return s.documents.CreateText("file", s.revision, screen.NewText{ID: s.of("new"), Page: s.top, Name: "文字", X: 3, Text: text})
		}},
		{"画像の配置", func(s side) (int, error) {
			placed, err := s.documents.PlaceImages("file", s.revision, []screen.SeenImage{{Asset: "photo", File: "写真.png"}}, screen.ImagePlace{Page: s.top, X: 9, Y: 9}, nil)
			return placed.Revision, err
		}},
		{"設定の変更", func(s side) (int, error) {
			return s.documents.ChangeElements("file", s.revision, changes{s.of("photo"): {X: &x}, s.of("front"): {X: &x}}, nil)
		}},
		{"大きさを変えて、フレームの外へ出す", func(s side) (int, error) {
			return s.documents.ChangeElements("file", s.revision, changes{s.of("photo"): {Width: &x, Into: &none}}, nil)
		}},
		{"移動", func(s side) (int, error) {
			return s.documents.MoveElements("file", s.revision, ids{s.of("front"), s.of("text")}, 3, 4, nil, nil)
		}},
		{"フレームの外への移動", func(s side) (int, error) {
			return s.documents.MoveElements("file", s.revision, ids{s.of("photo")}, 3, 4, map[document.ElementID]document.ElementID{s.of("photo"): ""}, nil)
		}},
		{"フレームの中への移動", func(s side) (int, error) {
			return s.documents.MoveElements("file", s.revision, ids{s.of("front")}, 3, 4, map[document.ElementID]document.ElementID{s.of("front"): s.of("nested")}, nil)
		}},
		{"一覧の一番外側への移動", func(s side) (int, error) {
			before := s.of("front")
			return s.documents.PlaceElements("file", s.revision, ids{s.of("photo")}, screen.Place{Page: s.top, Before: &before}, map[document.ElementID]screen.Shift{s.of("photo"): {X: 2}}, nil)
		}},
		{"一覧のフレームの中への移動", func(s side) (int, error) {
			parent := s.of("detail")
			return s.documents.PlaceElements("file", s.revision, ids{s.of("logo")}, screen.Place{Page: s.top, Parent: &parent}, nil, nil)
		}},
		{"順番", func(s side) (int, error) {
			return s.documents.StepElements("file", s.revision, ids{s.of("front")}, true)
		}},
		{"グループ", func(s side) (int, error) {
			return s.documents.GroupElements("file", s.revision, ids{s.of("front"), s.of("photo")}, s.of("new"), "グループ1", nil)
		}},
		{"グループの解除", func(s side) (int, error) {
			return s.documents.UngroupElements("file", s.revision, ids{s.of("group")}, nil)
		}},
		{"複製", func(s side) (int, error) {
			return s.documents.DuplicateElements("file", s.revision, map[document.ElementID]document.ElementID{s.of("screen"): s.of("new")}, 16, 16)
		}},
		{"削除", func(s side) (int, error) {
			return s.documents.DeleteElements("file", s.revision, ids{s.of("screen"), s.of("detail"), s.of("logo")}, nil, false)
		}},
		{"隠す", func(s side) (int, error) {
			return s.documents.HideElements("file", s.revision, ids{s.of("front"), s.of("text")}, true, nil)
		}},
		{"ロック", func(s side) (int, error) {
			return s.documents.LockElements("file", s.revision, ids{s.of("front"), s.of("text")}, true)
		}},
	} {
		files, documents := openContents(t, besideOriginal())
		sideOf := func(prefix document.ElementID, revision int) side {
			return side{documents, revision, document.PageID(prefix + "top"), func(id document.ElementID) document.ElementID { return prefix + id }}
		}
		revision := must[int](t)(c.run(sideOf("p-", 0)))
		before := contentsOf(t, files)
		revision = must[int](t)(c.run(sideOf("o-", revision)))
		after := contentsOf(t, files)
		page, original := branches(after, "p-", after.Pages["p-top"].Children), branches(after, "o-", after.Elements["o-top"].Children)
		if !reflect.DeepEqual(original, page) {
			t.Errorf("%s: 原本 =\n%+v\nページ =\n%+v", c.name, original, page)
		}
		if was := besideOriginal(); reflect.DeepEqual(original, branches(was, "o-", was.Elements["o-top"].Children)) {
			t.Errorf("%s: 原本が変わらない", c.name)
		}
		must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
			t.Errorf("%s: 1 回取り消した後 = %+v, want %+v", c.name, got, before)
		}
	}
}
