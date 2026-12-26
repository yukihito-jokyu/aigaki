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

func must[T any](t *testing.T) func(T, error) T {
	return func(value T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
}

func openContents(t *testing.T, contents document.Contents) (*session.Session, *screen.Documents) {
	t.Helper()
	files := session.New(func(session.Change) {})
	must[session.Snapshot](t)(files.Open(contents, 0))
	return files, screen.NewDocuments(files, nil, nil)
}

func openPage(t *testing.T, elements map[document.ElementID]document.Element, children ...document.ElementID) (*session.Session, *screen.Documents) {
	t.Helper()
	return openContents(t, document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light, PageOrder: []document.PageID{"page"}},
		Pages:    map[document.PageID]document.Page{"page": {Children: children}},
		Elements: elements,
	})
}

func contentsOf(t *testing.T, files *session.Session) document.Contents {
	t.Helper()
	return must[session.Snapshot](t)(files.Get("file")).Document.Contents()
}

func TestNewFrameIsPlacedInFrontAndUndoneOnce(t *testing.T) {
	old := map[document.ElementID]document.Element{"old": {Attributes: document.Attributes{Content: document.Frame{}}}}
	files, documents := openPage(t, old, "old")
	revision := must[int](t)(documents.CreateFrame("file", 0, screen.NewFrame{ID: "new", Page: "page", Name: "画面1", X: -10, Y: 20, Width: 390, Height: 844}))
	if revision != 1 {
		t.Errorf("変更番号 = %d, want 1", revision)
	}

	white := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255})
	want := document.Attributes{Name: "画面1", X: -10, Y: 20, Width: 390, Height: 844, Content: document.Frame{Fill: &white}}
	placed := contentsOf(t, files)
	if got := placed.Elements["new"].Attributes; !reflect.DeepEqual(got, want) {
		t.Errorf("置いたフレーム = %+v, want %+v", got, want)
	}
	if got := placed.Pages["page"].Children; !slices.Equal(got, []document.ElementID{"old", "new"}) {
		t.Errorf("重なりの順 = %v。新しいフレームが一番手前にない", got)
	}

	if _, err := documents.Undo("file", revision); err != nil {
		t.Fatal(err)
	}
	if got := contentsOf(t, files).Elements; !reflect.DeepEqual(got, old) {
		t.Errorf("1 回取り消した後の要素 = %+v, want %+v", got, old)
	}
}

type (
	ids     = []document.ElementID
	changes = map[document.ElementID]screen.ElementChange
	copies  = map[document.ElementID]document.ElementID
)

var red = document.Direct(document.Color{R: 255, A: 128})

func goTo(frame document.ElementID) document.Action {
	return document.GoTo{Frame: frame, Transition: document.Transition{Effect: document.Instant}}
}

func everyKind() document.Contents {
	accent := document.FromVariable[document.Color]("accent")
	place := func(x, y float64, content document.Content, click document.Action) document.Attributes {
		return document.Attributes{Name: "前", X: x, Y: y, Width: 100, Height: 50, Click: click, Content: content}
	}
	return document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light, PageOrder: []document.PageID{"page", "other"}},
		Pages: map[document.PageID]document.Page{
			"page":  {Children: ids{"screen", "detail", "front"}},
			"other": {Children: ids{"far"}},
		},
		Elements: map[document.ElementID]document.Element{
			"screen":   {Attributes: place(-100, 200, document.Frame{Fill: &red}, nil), Children: ids{"linked", "group", "nested"}},
			"linked":   {Attributes: place(8, 9, document.Rectangle{Fill: &red, CornerRadius: document.Direct(4.0)}, goTo("detail"))},
			"group":    {Attributes: place(10, 20, document.Group{}, nil), Children: ids{"text"}},
			"text":     {Attributes: place(1, 2, document.Text{Text: "注文", Color: red, FontSize: document.Direct(16.0)}, nil)},
			"nested":   {Attributes: place(30, 40, document.Frame{}, nil), Children: ids{"photo"}},
			"photo":    {Attributes: place(3, 4, document.Image{Asset: "photo"}, nil)},
			"detail":   {Attributes: place(0, 0, document.Frame{Mode: document.Dark, Fill: &accent}, goTo("screen")), Children: ids{"button"}},
			"button":   {Attributes: place(5, 6, document.Instance{Component: "button"}, nil)},
			"front":    {Attributes: place(0.5, 0.25, document.Rectangle{}, nil)},
			"far":      {Attributes: place(7, 7, document.Rectangle{}, nil)},
			"original": {Attributes: place(0, 0, document.Rectangle{}, nil)},
		},
		Components: map[document.ComponentID]document.Component{"button": {Variants: []document.Variant{{Root: "original"}}}},
		Colors:     map[document.VariableID]document.Variable[document.Color]{"accent": {}},
		Numbers:    map[document.VariableID]document.Variable[float64]{},
		Assets:     map[document.AssetID]document.Asset{"photo": {Type: document.PNG, Width: 1, Height: 1}},
	}
}

func checkEdit(t *testing.T, name string, run func(*screen.Documents) (int, error), change func(map[document.ElementID]document.Element, map[document.PageID]document.Page)) {
	t.Helper()
	files, documents := openContents(t, everyKind())
	revision := must[int](t)(run(documents))
	want := everyKind()
	change(want.Elements, want.Pages)
	if got := contentsOf(t, files); revision != 1 || !reflect.DeepEqual(got, want) {
		t.Errorf("%s: 番号 %d の %+v, want 番号 1 の %+v", name, revision, got, want)
	}
	undone := must[int](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, everyKind()) {
		t.Errorf("%s: 1 回取り消した後が %+v, want %+v", name, got, everyKind())
	}
	must[int](t)(documents.Redo("file", undone))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, want) {
		t.Errorf("%s: やり直した後が %+v, want %+v", name, got, want)
	}
}

func TestChangeKeepsEverythingElse(t *testing.T) {
	name, x, y, width, height := "後", -1.5, 0.0, 0.0, 12.5
	fill := document.Direct(document.Color{R: 5, G: 6, B: 7, A: 8})
	color := &screen.Color{R: 5, G: 6, B: 7, A: 8}
	for _, c := range []struct {
		item    string
		changes changes
		want    map[document.ElementID]func(*document.Attributes)
	}{
		{"名前", changes{"screen": {Name: &name}}, map[document.ElementID]func(*document.Attributes){"screen": func(a *document.Attributes) { a.Name = "後" }}},
		{"X", changes{"text": {X: &x}}, map[document.ElementID]func(*document.Attributes){"text": func(a *document.Attributes) { a.X = -1.5 }}},
		{"Y", changes{"button": {Y: &y}}, map[document.ElementID]func(*document.Attributes){"button": func(a *document.Attributes) { a.Y = 0 }}},
		{"幅", changes{"detail": {Width: &width}}, map[document.ElementID]func(*document.Attributes){"detail": func(a *document.Attributes) { a.Width = 0 }}},
		{"高さ", changes{"photo": {Height: &height}}, map[document.ElementID]func(*document.Attributes){"photo": func(a *document.Attributes) { a.Height = 12.5 }}},
		{"親と子を含む複数の X", changes{"screen": {X: &x}, "linked": {X: &x}, "far": {X: &x}}, map[document.ElementID]func(*document.Attributes){
			"screen": func(a *document.Attributes) { a.X = -1.5 },
			"linked": func(a *document.Attributes) { a.X = -1.5 },
			"far":    func(a *document.Attributes) { a.X = -1.5 },
		}},
		{"フレームと長方形の塗り", changes{"detail": {Fill: color}, "linked": {Fill: color}, "front": {Fill: color}}, map[document.ElementID]func(*document.Attributes){
			"detail": func(a *document.Attributes) { a.Content = document.Frame{Mode: document.Dark, Fill: &fill} },
			"linked": func(a *document.Attributes) {
				a.Content = document.Rectangle{Fill: &fill, CornerRadius: document.Direct(4.0)}
			},
			"front": func(a *document.Attributes) { a.Content = document.Rectangle{Fill: &fill} },
		}},
	} {
		checkEdit(t, c.item,
			func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 0, c.changes) },
			func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
				for id, change := range c.want {
					row := elements[id]
					change(&row.Attributes)
					elements[id] = row
				}
			})
	}
}

func TestMoveAddsTheSameDistanceOnceToEachElement(t *testing.T) {
	for _, c := range []struct {
		name            string
		elements, moved ids
	}{
		{"親が違う要素", ids{"front", "photo", "linked"}, ids{"front", "photo", "linked"}},
		{"親と、子と、孫", ids{"photo", "nested", "screen"}, ids{"screen"}},
		{"グループを挟んだ祖先", ids{"text", "screen", "button"}, ids{"screen", "button"}},
		{"もうない要素", ids{"none", "front"}, ids{"front"}},
	} {
		checkEdit(t, c.name,
			func(d *screen.Documents) (int, error) { return d.MoveElements("file", 0, c.elements, -20, 7, nil) },
			func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
				for _, id := range c.moved {
					row := elements[id]
					row.X -= 20
					row.Y += 7
					elements[id] = row
				}
			})
	}
}

func TestMoveLeavesNoCalculationError(t *testing.T) {
	files, documents := openPage(t, map[document.ElementID]document.Element{
		"shape": {Attributes: document.Attributes{X: 10.1, Y: 10.1, Content: document.Rectangle{CornerRadius: document.Direct(0.0)}}},
	}, "shape")
	must[int](t)(documents.MoveElements("file", 0, []document.ElementID{"shape"}, 35.2, 35.2, nil))
	if got := contentsOf(t, files).Elements["shape"]; got.X != 45.3 || got.Y != 45.3 {
		t.Errorf("動かした位置 = %v, %v, want 45.3, 45.3", got.X, got.Y)
	}
}

func TestMoveKeepsTheDirectionThatDidNotMove(t *testing.T) {
	files, documents := openPage(t, map[document.ElementID]document.Element{
		"shape": {Attributes: document.Attributes{X: 0.1234567, Y: 0.7654321, Content: document.Rectangle{CornerRadius: document.Direct(0.0)}}},
	}, "shape")
	revision := must[int](t)(documents.MoveElements("file", 0, []document.ElementID{"shape"}, 20, 0, nil))
	if got := contentsOf(t, files).Elements["shape"]; got.X != 20.123457 || got.Y != 0.7654321 {
		t.Errorf("横に動かした位置 = %v, %v, want 20.123457, 0.7654321", got.X, got.Y)
	}
	if again := must[int](t)(documents.MoveElements("file", revision, []document.ElementID{"shape"}, 0, 0, nil)); again != revision {
		t.Errorf("動かしていないのに、番号が %d から %d になった", revision, again)
	}
}

type reparenting struct {
	name      string
	elements  ids
	into      copies
	children  map[document.ElementID]ids
	page      ids
	positions map[document.ElementID][2]float64
}

func TestElementsLeavingAFrameComeToTheFront(t *testing.T) {
	checkReparenting(t, []reparenting{
		{"フレームの直下", ids{"linked"}, copies{"linked": ""},
			map[document.ElementID]ids{"screen": {"group", "nested"}}, ids{"screen", "detail", "front", "linked"},
			map[document.ElementID][2]float64{"linked": {-91.5, 216}}},
		{"グループの最後の 1 つ", ids{"text"}, copies{"text": ""},
			map[document.ElementID]ids{"group": nil}, ids{"screen", "detail", "front", "text"},
			map[document.ElementID][2]float64{"text": {-88.5, 229}}},
		{"内側のフレームから、外側のフレームへ", ids{"photo"}, copies{"photo": "screen"},
			map[document.ElementID]ids{"nested": nil, "screen": {"linked", "group", "nested", "photo"}}, ids{"screen", "detail", "front"},
			map[document.ElementID][2]float64{"photo": {33.5, 51}}},
		{"内側のフレームから、ページへ", ids{"photo"}, copies{"photo": ""},
			map[document.ElementID]ids{"nested": nil}, ids{"screen", "detail", "front", "photo"},
			map[document.ElementID][2]float64{"photo": {-66.5, 251}}},
		{"同じフレームから出る、親が違う要素", ids{"text", "linked"}, copies{"linked": "", "text": ""},
			map[document.ElementID]ids{"screen": {"group", "nested"}, "group": nil}, ids{"screen", "detail", "front", "linked", "text"},
			map[document.ElementID][2]float64{"linked": {-91.5, 216}, "text": {-88.5, 229}}},
		{"親が違う複数の要素", ids{"front", "button", "photo", "text", "linked"}, copies{"linked": "", "text": "", "photo": "screen", "button": ""},
			map[document.ElementID]ids{"screen": {"group", "nested", "photo"}, "group": nil, "nested": nil, "detail": nil}, ids{"screen", "detail", "front", "linked", "text", "button"},
			map[document.ElementID][2]float64{"linked": {-91.5, 216}, "text": {-88.5, 229}, "photo": {33.5, 51}, "button": {5.5, 13}, "front": {1, 7.25}}},
	})
}

func TestElementsEnteringAnotherElementComeToTheFront(t *testing.T) {
	checkReparenting(t, []reparenting{
		{"ページから、入れ子のフレームへ", ids{"front"}, copies{"front": "nested"},
			map[document.ElementID]ids{"nested": {"photo", "front"}}, ids{"screen", "detail"},
			map[document.ElementID][2]float64{"front": {71, -232.75}}},
		{"別のフレームのグループから", ids{"text"}, copies{"text": "detail"},
			map[document.ElementID]ids{"group": nil, "detail": {"button", "text"}}, ids{"screen", "detail", "front"},
			map[document.ElementID][2]float64{"text": {-88.5, 229}}},
		{"フレームを、別のフレームへ", ids{"detail"}, copies{"detail": "nested"},
			map[document.ElementID]ids{"nested": {"photo", "detail"}}, ids{"screen", "front"},
			map[document.ElementID][2]float64{"detail": {70.5, -233}}},
		{"ページから、長方形へ", ids{"front"}, copies{"front": "linked"},
			map[document.ElementID]ids{"linked": {"front"}}, ids{"screen", "detail"},
			map[document.ElementID][2]float64{"front": {93, -201.75}}},
		{"長方形を、長方形へ", ids{"linked"}, copies{"linked": "front"},
			map[document.ElementID]ids{"screen": {"group", "nested"}, "front": {"linked"}}, ids{"screen", "detail", "front"},
			map[document.ElementID][2]float64{"linked": {-92, 215.75}}},
		{"入る要素と、出る要素", ids{"front", "linked", "photo"}, copies{"front": "nested", "linked": "nested", "photo": ""},
			map[document.ElementID]ids{"screen": {"group", "nested"}, "nested": {"linked", "front"}}, ids{"screen", "detail", "photo"},
			map[document.ElementID][2]float64{"front": {71, -232.75}, "linked": {-21.5, -24}, "photo": {-66.5, 251}}},
	})
}

func TestOnlyFramesAndRectanglesTakeMovedElements(t *testing.T) {
	for into, want := range map[document.ElementID]error{
		"detail": nil,
		"linked": nil,
		"group":  document.ErrNotFound,
		"text":   document.ErrNotFound,
		"photo":  document.ErrNotFound,
		"button": document.ErrNotFound,
	} {
		_, documents := openContents(t, everyKind())
		if _, err := documents.MoveElements("file", 0, ids{"front"}, 1, 1, copies{"front": into}); !errors.Is(err, want) {
			t.Errorf("%s へ移した結果 = %v, want %v", into, err, want)
		}
	}
}

func checkReparenting(t *testing.T, cases []reparenting) {
	t.Helper()
	for _, c := range cases {
		checkEdit(t, c.name,
			func(d *screen.Documents) (int, error) { return d.MoveElements("file", 0, c.elements, 0.5, 7, c.into) },
			func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
				for id, at := range c.positions {
					row := elements[id]
					row.X, row.Y = at[0], at[1]
					elements[id] = row
				}
				for id, children := range c.children {
					row := elements[id]
					row.Children = children
					elements[id] = row
				}
				pages["page"] = document.Page{Children: c.page}
			})
	}
}

func TestArrangedElementsLeaveTheirFramesInOneChange(t *testing.T) {
	outside, inOuter := document.ElementID(""), document.ElementID("screen")
	placed := func(x, y float64, into *document.ElementID) screen.ElementChange {
		return screen.ElementChange{X: &x, Y: &y, Into: into}
	}
	positions := map[document.ElementID][2]float64{"linked": {500.25, 209}, "text": {500.25, 222}, "button": {500.25, 6}, "photo": {80, 44.5}, "front": {500.25, 0.25}}
	checkEdit(t, "揃えて外へ出る要素",
		func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{
				"button": placed(500.25, 6, &outside), "text": placed(500.25, 222, &outside), "linked": placed(500.25, 209, &outside),
				"photo": placed(80, 44.5, &inOuter), "front": placed(500.25, 0.25, nil),
			})
		},
		func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
			for id, at := range positions {
				row := elements[id]
				row.X, row.Y = at[0], at[1]
				elements[id] = row
			}
			for id, children := range map[document.ElementID]ids{"screen": {"group", "nested", "photo"}, "group": nil, "nested": nil, "detail": nil} {
				row := elements[id]
				row.Children = children
				elements[id] = row
			}
			pages["page"] = document.Page{Children: ids{"screen", "detail", "front", "linked", "text", "button"}}
		})
}

func TestElementLeavesAFrameAtTheGuideInOneChange(t *testing.T) {
	at := func(x, y float64, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{X: x, Y: y, Content: content}, Children: children}
	}
	files, documents := openPage(t, map[document.ElementID]document.Element{
		"screen": at(20.1, 20.2, document.Frame{}, "mover"),
		"mover":  at(10.1, 10.1, document.Rectangle{CornerRadius: document.Direct(0.0)}),
	}, "screen")
	before := contentsOf(t, files)

	revision := must[int](t)(documents.MoveElements("file", 0, ids{"mover"}, 770.2, 35.2, copies{"mover": ""}))
	got := contentsOf(t, files)
	if row := got.Elements["mover"]; row.X != 800.4 || row.Y != 65.5 || !slices.Equal(got.Pages["page"].Children, ids{"screen", "mover"}) {
		t.Errorf("位置 = %v, %v、ページの子 = %v, want 800.4, 65.5, [screen mover]", row.X, row.Y, got.Pages["page"].Children)
	}
	must[int](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
		t.Errorf("1 回取り消した後が %+v, want %+v", got, before)
	}
}

func TestFrameKeepsItsIncomingLinksWhenItLeaves(t *testing.T) {
	contents := everyKind()
	row := contents.Elements["front"]
	row.Click = goTo("nested")
	contents.Elements["front"] = row
	files, documents := openContents(t, contents)

	must[int](t)(documents.MoveElements("file", 0, ids{"nested"}, 500, 0, copies{"nested": ""}))

	got := contentsOf(t, files)
	if want := (ids{"screen", "detail", "front", "nested"}); !slices.Equal(got.Pages["page"].Children, want) || !reflect.DeepEqual(got.Elements["front"], row) {
		t.Errorf("ページの子 = %v, want %v。遷移を持つ要素 = %+v, want %+v", got.Pages["page"].Children, want, got.Elements["front"], row)
	}
}

func TestDuplicateIsPlacedInFrontOfTheOriginal(t *testing.T) {
	files, documents := openContents(t, everyKind())
	revision := must[int](t)(documents.DuplicateElements("file", 0, copies{"screen": "screen2", "detail": "detail2", "linked": "linked2", "far": "far2", "none": "none2"}, 16, 16))

	got, original := contentsOf(t, files), everyKind()
	if want := (ids{"screen", "screen2", "detail", "detail2", "front"}); !slices.Equal(got.Pages["page"].Children, want) {
		t.Errorf("重なりの順 = %v, want %v", got.Pages["page"].Children, want)
	}
	if want := (ids{"far", "far2"}); !slices.Equal(got.Pages["other"].Children, want) {
		t.Errorf("ほかのページの重なりの順 = %v, want %v", got.Pages["other"].Children, want)
	}
	if want := len(original.Elements) + 6 + 2 + 1; len(got.Elements) != want {
		t.Errorf("要素は %d 個, want %d 個。親と一緒に選んだ子が、二重に複製された", len(got.Elements), want)
	}
	shifted := func(id document.ElementID) document.Attributes {
		to := original.Elements[id].Attributes
		to.X += 16
		to.Y += 16
		return to
	}
	detail := shifted("detail")
	detail.Click = goTo("screen2")
	if !reflect.DeepEqual(got.Elements["detail2"].Attributes, detail) || !reflect.DeepEqual(got.Elements["screen2"].Attributes, shifted("screen")) {
		t.Errorf("複製 = %+v と %+v", got.Elements["screen2"], got.Elements["detail2"])
	}
	inside := original.Elements["linked"].Attributes
	inside.Click = goTo("detail2")
	if linked := got.Elements[got.Elements["screen2"].Children[0]].Attributes; !reflect.DeepEqual(linked, inside) {
		t.Errorf("複製の中の要素 = %+v, want %+v", linked, inside)
	}

	again := must[int](t)(documents.DuplicateElements("file", revision, copies{"far2": "far3"}, 16, 16))
	if row := contentsOf(t, files).Elements["far3"]; row.X != 39 || row.Y != 39 {
		t.Errorf("続けて複製した位置 = %v, %v, want 39, 39", row.X, row.Y)
	}
	must[int](t)(documents.Undo("file", must[int](t)(documents.Undo("file", again))))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, original) {
		t.Errorf("2 回取り消した後 = %+v, want %+v", got, original)
	}
}

func TestDeleteRemovesElementsWithTheirLinks(t *testing.T) {
	for _, c := range []struct {
		name              string
		elements, removed ids
		page              ids
	}{
		{"行き先が先", ids{"detail", "screen"}, ids{"screen", "linked", "group", "text", "nested", "photo", "detail", "button"}, ids{"front"}},
		{"行き先が後", ids{"screen", "detail", "photo"}, ids{"screen", "linked", "group", "text", "nested", "photo", "detail", "button"}, ids{"front"}},
		{"もうない要素", ids{"none", "front"}, ids{"front"}, ids{"screen", "detail"}},
	} {
		checkEdit(t, c.name,
			func(d *screen.Documents) (int, error) { return d.DeleteElements("file", 0, c.elements) },
			func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
				for _, id := range c.removed {
					delete(elements, id)
				}
				pages["page"] = document.Page{Children: c.page}
			})
	}
}

func TestNothingLeftToEditIsNotAChange(t *testing.T) {
	files, documents := openContents(t, everyKind())
	for name, run := range map[string]func() (int, error){
		"移動": func() (int, error) {
			return documents.MoveElements("file", 0, ids{"none"}, 1, 1, copies{"none": "screen"})
		},
		"複製": func() (int, error) { return documents.DuplicateElements("file", 0, copies{"none": "new"}, 16, 16) },
		"削除": func() (int, error) { return documents.DeleteElements("file", 0, ids{"none"}) },
	} {
		if revision, err := run(); revision != 0 || err != nil {
			t.Errorf("もうない要素の%s = %d, %v, want 0, nil", name, revision, err)
		}
	}
	if got := contentsOf(t, files); !reflect.DeepEqual(got, everyKind()) {
		t.Errorf("文書 = %+v", got)
	}
}

func TestRefusedEditChangesNothing(t *testing.T) {
	lock := func(contents document.Contents, id document.ElementID) document.Contents {
		row := contents.Elements[id]
		row.Locked = true
		contents.Elements[id] = row
		return contents
	}
	name, negative := "後", -1.0
	rename := func(id document.ElementID) changes { return changes{"front": {Name: &name}, id: {Name: &name}} }
	for _, c := range []struct {
		reason string
		run    func(*screen.Documents) (int, error)
		want   error
	}{
		{"古い番号で変える", func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 0, rename("far")) }, session.ErrRevisionConflict},
		{"古い番号で置く", func(d *screen.Documents) (int, error) {
			return d.CreateFrame("file", 0, screen.NewFrame{ID: "new", Page: "page"})
		}, session.ErrRevisionConflict},
		{"古い番号で動かす", func(d *screen.Documents) (int, error) { return d.MoveElements("file", 0, ids{"far"}, 1, 1, nil) }, session.ErrRevisionConflict},
		{"古い番号で複製する", func(d *screen.Documents) (int, error) {
			return d.DuplicateElements("file", 0, copies{"far": "new"}, 1, 1)
		}, session.ErrRevisionConflict},
		{"古い番号で削除する", func(d *screen.Documents) (int, error) { return d.DeleteElements("file", 0, ids{"far"}) }, session.ErrRevisionConflict},
		{"ロック中の親の中を変える", func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 1, rename("photo")) }, document.ErrLocked},
		{"ロック中の要素も動かす", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "nested"}, 1, 1, nil)
		}, document.ErrLocked},
		{"ロック中のフレームから外へ出す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"linked", "photo"}, 1, 1, copies{"linked": "", "photo": "screen"})
		}, document.ErrLocked},
		{"もうないフレームへ移す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "linked"}, 1, 1, copies{"linked": "none"})
		}, document.ErrNotFound},
		{"共通部品の原本へ移す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "linked"}, 1, 1, copies{"linked": "original"})
		}, document.ErrNotFound},
		{"ほかのページのフレームへ移す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"front", "far"}, 1, 1, copies{"far": "detail"})
		}, document.ErrNotFound},
		{"ロック中のフレームへ入れる", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "front"}, 1, 1, copies{"front": "nested"})
		}, document.ErrLocked},
		{"フレームを、自分の中へ入れる", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "detail"}, 1, 1, copies{"detail": "detail"})
		}, document.ErrStructure},
		{"フレームを、自分の中のフレームへ入れる", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"screen", "detail"}, 1, 1, copies{"screen": "detail", "detail": "screen"})
		}, document.ErrStructure},
		{"ロック中の親の中で複製する", func(d *screen.Documents) (int, error) {
			return d.DuplicateElements("file", 1, copies{"far": "new", "photo": "new2"}, 1, 1)
		}, document.ErrLocked},
		{"ロック中の子孫も削除する", func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 1, ids{"far", "screen", "detail"})
		}, document.ErrLocked},
		{"残る要素の行き先を削除する", func(d *screen.Documents) (int, error) { return d.DeleteElements("file", 1, ids{"far", "detail"}) }, document.ErrReference},
		{"塗りのない種類に塗りを付ける", func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"text": {Fill: &screen.Color{}}})
		}, document.ErrType},
		{"要素がない", func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 1, rename("none")) }, document.ErrNotFound},
		{"大きさが負である", func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"far": {Width: &negative}})
		}, document.ErrValue},
		{"ファイルを開いていない", func(d *screen.Documents) (int, error) { return d.ChangeElements("closed", 1, rename("far")) }, session.ErrNotOpen},
	} {
		files, documents := openContents(t, lock(everyKind(), "nested"))
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", c.reason, err, c.want)
		}
		if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 1 || !reflect.DeepEqual(after.Document.Contents(), before) {
			t.Errorf("%s: 断ったのに、番号 %d の %+v になった", c.reason, after.Revision, after.Document.Contents())
		}
	}
}
