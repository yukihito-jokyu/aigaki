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
	revision := must[int](t)(documents.CreateElement("file", 0, screen.NewElement{
		ID: "new", Page: "page", Name: "画面1", X: -10, Y: 20, Width: 390, Height: 844,
		Frame: &screen.Frame{Mode: "dark", Fill: &screen.Value[screen.Color]{Direct: &screen.Color{R: 255, G: 255, B: 255, A: 255}}},
	}))
	if revision != 1 {
		t.Errorf("変更番号 = %d, want 1", revision)
	}

	white := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255})
	want := document.Attributes{Name: "画面1", X: -10, Y: 20, Width: 390, Height: 844, Content: document.Frame{Mode: document.Dark, Fill: &white}}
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

func TestNewShapesKeepTheirLookAndEnterTheirParent(t *testing.T) {
	accent, radius := document.VariableID("accent"), 4.0
	shown := &screen.Value[screen.Color]{Direct: &screen.Color{R: 255, A: 128}}
	line := &screen.Stroke{Color: screen.Value[screen.Color]{Variable: &accent}, Width: 2.5}
	drawn := &document.Stroke{Color: document.FromVariable[document.Color]("accent"), Width: 2.5}
	for _, c := range []struct {
		name  string
		shape screen.NewElement
		want  document.Content
	}{
		{"長方形", screen.NewElement{Rectangle: &screen.Rectangle{Fill: shown, Stroke: line, Opacity: 50, CornerRadius: screen.Value[float64]{Direct: &radius}}}, document.Rectangle{Fill: &red, Stroke: drawn, Opacity: 50, CornerRadius: document.Direct(4.0)}},
		{"塗りも線もない長方形", screen.NewElement{Rectangle: &screen.Rectangle{Opacity: 100, CornerRadius: screen.Value[float64]{Direct: &radius}}}, document.Rectangle{Opacity: 100, CornerRadius: document.Direct(4.0)}},
		{"楕円", screen.NewElement{Ellipse: &screen.Ellipse{Fill: shown, Stroke: line, Opacity: 50}}, document.Ellipse{Fill: &red, Stroke: drawn, Opacity: 50}},
		{"直線", screen.NewElement{Line: &screen.Line{Stroke: *line, Opacity: 50, Rising: true}}, document.Line{Stroke: *drawn, Opacity: 50, Rising: true}},
		{"多角形", screen.NewElement{Polygon: &screen.Polygon{Fill: shown, Stroke: line, Opacity: 50, Sides: 7}}, document.Polygon{Fill: &red, Stroke: drawn, Opacity: 50, Sides: 7}},
		{"共通部品", screen.NewElement{Instance: &screen.NewInstance{Component: "button"}}, document.Instance{Component: "button"}},
		{"パス", screen.NewElement{Path: &screen.Path{Fill: shown, Stroke: line, Opacity: 50, PathShape: sentShape}}, document.Path{Fill: &red, Stroke: drawn, Opacity: 50, Points: curved, Closed: true}},
	} {
		c.shape.ID, c.shape.Page, c.shape.Name, c.shape.X, c.shape.Y, c.shape.Width, c.shape.Height = "new", "page", "図形1", -1, 2, 30, 0
		want := document.Element{Attributes: document.Attributes{Name: "図形1", X: -1, Y: 2, Width: 30, Content: c.want}}
		run := func(d *screen.Documents) (int, error) { return d.CreateElement("file", 0, c.shape) }
		checkEdit(t, "ページに置く"+c.name, run, func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
			elements["new"] = want
			pages["page"] = document.Page{Children: append(slices.Clone(pages["page"].Children), "new")}
		})
		parent := document.ElementID("nested")
		c.shape.Parent = &parent
		checkEdit(t, "フレームに置く"+c.name, run, func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
			elements["new"] = want
			nested := elements["nested"]
			nested.Children = ids{"photo", "new"}
			elements["nested"] = nested
		})
	}
}

type (
	ids     = []document.ElementID
	changes = map[document.ElementID]screen.ElementChange
	copies  = map[document.ElementID]document.ElementID
)

var red = document.Direct(document.Color{R: 255, A: 128})

var (
	curved    = []document.Vertex{{X: 1, Y: -2, Smooth: true}, {X: 3, Before: &document.Point{X: 4.5}, After: &document.Point{Y: 6}}}
	sentShape = screen.PathShape{Points: []screen.Vertex{{X: 1, Y: -2, Smooth: true}, {X: 3, Before: &screen.Point{X: 4.5}, After: &screen.Point{Y: 6}}}, Closed: true}
)

func goTo(frame document.ElementID) document.Action {
	return document.GoTo{Frame: frame, Transition: document.Transition{Effect: document.Instant}}
}

func ring(fill *document.Value[document.Color], stroke *document.Stroke, opacity float64) document.Combined {
	square := document.Source{Name: "元", Width: 10, Height: 10, Shape: document.Rectangle{Fill: &red, Opacity: 100}}
	return document.Combined{Fill: fill, Stroke: stroke, Opacity: opacity, Outline: [][]document.Vertex{make([]document.Vertex, 3)}, Drawn: document.Size{Width: 10, Height: 10}, Back: square, Front: square}
}

func everyKind() document.Contents {
	accent := document.FromVariable[document.Color]("accent")
	bound := document.Stroke{Color: accent, Width: 1}
	place := func(x, y float64, content document.Content, click document.Action) document.Attributes {
		return document.Attributes{Name: "前", X: x, Y: y, Width: 100, Height: 50, Click: click, Content: content}
	}
	return document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light, PageOrder: []document.PageID{"page", "other", "parts"}},
		Pages: map[document.PageID]document.Page{
			"page":  {Children: ids{"screen", "detail", "front"}},
			"other": {Children: ids{"far", "logo", "ring"}},
			"parts": {Children: ids{"original"}},
		},
		Elements: map[document.ElementID]document.Element{
			"screen":   {Attributes: place(-100, 200, document.Frame{Fill: &red}, nil), Children: ids{"linked", "group", "nested", "circle", "rule", "star"}},
			"circle":   {Attributes: place(11, 12, document.Ellipse{Fill: &red, Opacity: 100}, nil)},
			"rule":     {Attributes: place(13, 14, document.Line{Stroke: bound, Opacity: 100}, nil)},
			"star":     {Attributes: place(15, 16, document.Polygon{Stroke: &bound, Opacity: 100, Sides: 5}, nil)},
			"logo":     {Attributes: place(17, 18, document.Path{Stroke: &bound, Opacity: 100, Points: make([]document.Vertex, 2)}, nil)},
			"ring":     {Attributes: place(19, 20, ring(nil, &bound, 100), nil)},
			"linked":   {Attributes: place(8, 9, document.Rectangle{Fill: &red, Stroke: &bound, Opacity: 60, CornerRadius: document.Direct(4.0)}, goTo("detail"))},
			"group":    {Attributes: place(10, 20, document.Group{}, nil), Children: ids{"text"}},
			"text":     {Attributes: place(1, 2, document.Text{Text: "注文", Color: red, FontSize: document.Direct(16.0)}, nil)},
			"nested":   {Attributes: place(30, 40, document.Frame{}, nil), Children: ids{"photo"}},
			"photo":    {Attributes: place(3, 4, document.Image{Asset: "photo"}, nil)},
			"detail":   {Attributes: place(0, 0, document.Frame{Mode: document.Dark, Fill: &accent}, goTo("screen")), Children: ids{"button"}},
			"button":   {Attributes: place(5, 6, document.Instance{Component: "button"}, nil)},
			"front":    {Attributes: place(0.5, 0.25, document.Rectangle{}, nil)},
			"far":      {Attributes: place(7, 7, document.Rectangle{}, nil)},
			"original": {Attributes: document.Attributes{Name: "ボタン", Content: document.Group{}}, Children: ids{"part"}},
			"part":     {Attributes: place(0, 0, document.Rectangle{}, nil)},
		},
		Components: map[document.ComponentID]document.Component{"button": {Variants: []document.Variant{{Root: "original"}}}},
		Colors:     map[document.VariableID]document.Variable[document.Color]{"accent": {}},
		Numbers:    map[document.VariableID]document.Variable[float64]{},
		Assets:     map[document.AssetID]document.Asset{"photo": {Type: document.PNG, Width: 1, Height: 1}},
	}
}

func checkEdit(t *testing.T, name string, run func(*screen.Documents) (int, error), change func(map[document.ElementID]document.Element, map[document.PageID]document.Page)) {
	t.Helper()
	checkEditOf(t, name, everyKind, run, func(want document.Contents) { change(want.Elements, want.Pages) })
}

func checkEditOf(t *testing.T, name string, before func() document.Contents, run func(*screen.Documents) (int, error), change func(document.Contents)) {
	t.Helper()
	files, documents := openContents(t, before())
	revision := must[int](t)(run(documents))
	want := before()
	change(want)
	if got := contentsOf(t, files); revision != 1 || !reflect.DeepEqual(got, want) {
		t.Errorf("%s: 番号 %d の %+v, want 番号 1 の %+v", name, revision, got, want)
	}
	undone := must[screen.Step](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, before()) {
		t.Errorf("%s: 1 回取り消した後が %+v, want %+v", name, got, before())
	}
	must[screen.Step](t)(documents.Redo("file", undone.Revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, want) {
		t.Errorf("%s: やり直した後が %+v, want %+v", name, got, want)
	}
}

func TestChangeKeepsEverythingElse(t *testing.T) {
	name, x, y, width, height := "後", -1.5, 0.0, 0.0, 12.5
	sides, rising := 8, true
	added := &screen.Stroke{Color: screen.Value[screen.Color]{Direct: &screen.Color{R: 255, A: 128}}, Width: 2}
	fill := document.Direct(document.Color{R: 5, G: 6, B: 7, A: 8})
	bound := document.Stroke{Color: document.FromVariable[document.Color]("accent"), Width: 1}
	color := &screen.Value[screen.Color]{Direct: &screen.Color{R: 5, G: 6, B: 7, A: 8}}
	length := direct(12.5)
	lineHeight, right, auto := document.Direct(12.5), "right", true
	texts := func(change func(*document.Text)) map[document.ElementID]func(*document.Attributes) {
		return map[document.ElementID]func(*document.Attributes){"text": func(a *document.Attributes) {
			text := a.Content.(document.Text)
			change(&text)
			a.Content = text
		}}
	}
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
		{"ページの中の要素と、共通部品の原本", changes{"far": {Width: &height}, "part": {Width: &height}}, map[document.ElementID]func(*document.Attributes){
			"far":  func(a *document.Attributes) { a.Width = 12.5 },
			"part": func(a *document.Attributes) { a.Width = 12.5 },
		}},
		{"フレームと長方形の塗り", changes{"detail": {Fill: color}, "linked": {Fill: color}, "front": {Fill: color}}, map[document.ElementID]func(*document.Attributes){
			"detail": func(a *document.Attributes) { a.Content = document.Frame{Mode: document.Dark, Fill: &fill} },
			"linked": func(a *document.Attributes) {
				a.Content = document.Rectangle{Fill: &fill, Stroke: &bound, Opacity: 60, CornerRadius: document.Direct(4.0)}
			},
			"front": func(a *document.Attributes) { a.Content = document.Rectangle{Fill: &fill} },
		}},
		{"楕円、多角形、パス、合わせた形の塗り", changes{"circle": {Fill: color}, "star": {Fill: color}, "logo": {Fill: color}, "ring": {Fill: color}}, map[document.ElementID]func(*document.Attributes){
			"ring":   func(a *document.Attributes) { a.Content = ring(&fill, &bound, 100) },
			"circle": func(a *document.Attributes) { a.Content = document.Ellipse{Fill: &fill, Opacity: 100} },
			"star": func(a *document.Attributes) {
				a.Content = document.Polygon{Fill: &fill, Stroke: &bound, Opacity: 100, Sides: 5}
			},
			"logo": func(a *document.Attributes) {
				a.Content = document.Path{Fill: &fill, Stroke: &bound, Opacity: 100, Points: make([]document.Vertex, 2)}
			},
		}},
		{"塗りを外す", changes{"linked": {NoFill: true}, "circle": {NoFill: true}, "star": {NoFill: true}}, map[document.ElementID]func(*document.Attributes){
			"linked": func(a *document.Attributes) {
				a.Content = document.Rectangle{Stroke: &bound, Opacity: 60, CornerRadius: document.Direct(4.0)}
			},
			"circle": func(a *document.Attributes) { a.Content = document.Ellipse{Opacity: 100} },
			"star":   func(*document.Attributes) {},
		}},
		{"線がなければ付け、あれば残す", changes{"front": {AddStroke: added, StrokeWidth: &height}, "circle": {AddStroke: added, StrokeColor: color}, "star": {AddStroke: added}, "rule": {AddStroke: added}}, map[document.ElementID]func(*document.Attributes){
			"front": func(a *document.Attributes) {
				a.Content = document.Rectangle{Stroke: &document.Stroke{Color: red, Width: 12.5}}
			},
			"circle": func(a *document.Attributes) {
				a.Content = document.Ellipse{Fill: &red, Stroke: &document.Stroke{Color: fill, Width: 2}, Opacity: 100}
			},
			"star": func(*document.Attributes) {},
			"rule": func(*document.Attributes) {},
		}},
		{"線の太さだけ", changes{"linked": {StrokeWidth: &height}, "rule": {StrokeWidth: &height}}, map[document.ElementID]func(*document.Attributes){
			"linked": func(a *document.Attributes) {
				a.Content = document.Rectangle{Fill: &red, Stroke: &document.Stroke{Color: bound.Color, Width: 12.5}, Opacity: 60, CornerRadius: document.Direct(4.0)}
			},
			"rule": func(a *document.Attributes) {
				a.Content = document.Line{Stroke: document.Stroke{Color: bound.Color, Width: 12.5}, Opacity: 100}
			},
		}},
		{"線の色だけ", changes{"star": {StrokeColor: color}, "logo": {StrokeColor: color}, "ring": {StrokeColor: color}}, map[document.ElementID]func(*document.Attributes){
			"ring": func(a *document.Attributes) { a.Content = ring(nil, &document.Stroke{Color: fill, Width: 1}, 100) },
			"star": func(a *document.Attributes) {
				a.Content = document.Polygon{Stroke: &document.Stroke{Color: fill, Width: 1}, Opacity: 100, Sides: 5}
			},
			"logo": func(a *document.Attributes) {
				a.Content = document.Path{Stroke: &document.Stroke{Color: fill, Width: 1}, Opacity: 100, Points: make([]document.Vertex, 2)}
			},
		}},
		{"線を外す", changes{"linked": {NoStroke: true}, "star": {NoStroke: true}, "circle": {NoStroke: true}, "logo": {NoStroke: true}, "ring": {NoStroke: true}}, map[document.ElementID]func(*document.Attributes){
			"ring": func(a *document.Attributes) { a.Content = ring(nil, nil, 100) },
			"linked": func(a *document.Attributes) {
				a.Content = document.Rectangle{Fill: &red, Opacity: 60, CornerRadius: document.Direct(4.0)}
			},
			"star": func(a *document.Attributes) { a.Content = document.Polygon{Opacity: 100, Sides: 5} },
			"logo": func(a *document.Attributes) {
				a.Content = document.Path{Opacity: 100, Points: make([]document.Vertex, 2)}
			},
			"circle": func(*document.Attributes) {},
		}},
		{"不透明度", changes{"linked": {Opacity: &height}, "circle": {Opacity: &height}, "rule": {Opacity: &height}, "star": {Opacity: &height}, "logo": {Opacity: &height}, "ring": {Opacity: &height}}, map[document.ElementID]func(*document.Attributes){
			"ring": func(a *document.Attributes) { a.Content = ring(nil, &bound, 12.5) },
			"linked": func(a *document.Attributes) {
				a.Content = document.Rectangle{Fill: &red, Stroke: &bound, Opacity: 12.5, CornerRadius: document.Direct(4.0)}
			},
			"circle": func(a *document.Attributes) { a.Content = document.Ellipse{Fill: &red, Opacity: 12.5} },
			"rule":   func(a *document.Attributes) { a.Content = document.Line{Stroke: bound, Opacity: 12.5} },
			"star":   func(a *document.Attributes) { a.Content = document.Polygon{Stroke: &bound, Opacity: 12.5, Sides: 5} },
			"logo": func(a *document.Attributes) {
				a.Content = document.Path{Stroke: &bound, Opacity: 12.5, Points: make([]document.Vertex, 2)}
			},
		}},
		{"角丸", changes{"linked": {CornerRadius: &length}}, map[document.ElementID]func(*document.Attributes){"linked": func(a *document.Attributes) {
			a.Content = document.Rectangle{Fill: &red, Stroke: &bound, Opacity: 60, CornerRadius: document.Direct(12.5)}
		}}},
		{"角の数", changes{"star": {Sides: &sides}}, map[document.ElementID]func(*document.Attributes){"star": func(a *document.Attributes) { a.Content = document.Polygon{Stroke: &bound, Opacity: 100, Sides: 8} }}},
		{"直線の向き", changes{"rule": {Rising: &rising}}, map[document.ElementID]func(*document.Attributes){"rule": func(a *document.Attributes) { a.Content = document.Line{Stroke: bound, Opacity: 100, Rising: true} }}},
		{"パスの点と枠", changes{"logo": {X: &x, Width: &height, Path: &sentShape}}, map[document.ElementID]func(*document.Attributes){"logo": func(a *document.Attributes) {
			a.X, a.Width = -1.5, 12.5
			a.Content = document.Path{Stroke: &bound, Opacity: 100, Points: curved, Closed: true}
		}}},
		{"パスを開く", changes{"logo": {Path: &screen.PathShape{Points: sentShape.Points}}}, map[document.ElementID]func(*document.Attributes){"logo": func(a *document.Attributes) {
			a.Content = document.Path{Stroke: &bound, Opacity: 100, Points: curved}
		}}},
		{"文字の色", changes{"text": {Fill: color}}, texts(func(text *document.Text) { text.Color = fill })},
		{"文字の内容", changes{"text": {Text: &name}}, texts(func(text *document.Text) { text.Text = "後" })},
		{"文字の書体", changes{"text": {Font: &name}}, texts(func(text *document.Text) { text.Font = "後" })},
		{"文字の大きさ", changes{"text": {FontSize: &length}}, texts(func(text *document.Text) { text.FontSize = document.Direct(12.5) })},
		{"文字の行間", changes{"text": {LineHeight: &height}}, texts(func(text *document.Text) { text.LineHeight = &lineHeight })},
		{"文字の揃え", changes{"text": {Align: &right}}, texts(func(text *document.Text) { text.Align = document.AlignRight })},
		{"文字の幅の種類", changes{"text": {AutoWidth: &auto}}, texts(func(text *document.Text) { text.AutoWidth = true })},
	} {
		checkEdit(t, c.item,
			func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 0, c.changes, nil) },
			func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
				for id, change := range c.want {
					row := elements[id]
					change(&row.Attributes)
					elements[id] = row
				}
			})
	}
}

func TestNewTextKeepsItsSettingsAndEntersItsParent(t *testing.T) {
	size, screenID := 28.0, document.ElementID("screen")
	settings := screen.Text{
		Text: "うつわの店", Color: screen.Value[screen.Color]{Direct: &screen.Color{R: 1, A: 255}}, FontSize: screen.Value[float64]{Direct: &size},
		Font: "HiraginoSans-W6", LineHeight: &screen.Value[float64]{Direct: &size}, Align: "center", AutoWidth: true,
	}
	lineHeight := document.Direct(28.0)
	want := document.Attributes{Name: "文字1", X: 1, Y: 2, Width: 140, Height: 28, Content: document.Text{
		Text: "うつわの店", Color: document.Direct(document.Color{R: 1, A: 255}), FontSize: document.Direct(28.0),
		Font: "HiraginoSans-W6", LineHeight: &lineHeight, Align: document.AlignCenter, AutoWidth: true,
	}}
	for _, c := range []struct {
		place  string
		parent *document.ElementID
	}{{"ページ", nil}, {"フレーム", &screenID}} {
		checkEdit(t, c.place,
			func(d *screen.Documents) (int, error) {
				return d.CreateText("file", 0, screen.NewText{ID: "new", Page: "page", Parent: c.parent, Name: "文字1", X: 1, Y: 2, Width: 140, Height: 28, Text: settings})
			},
			func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
				elements["new"] = document.Element{Attributes: want}
				if c.parent == nil {
					page := pages["page"]
					page.Children = append(page.Children, "new")
					pages["page"] = page
					return
				}
				row := elements["screen"]
				row.Children = append(row.Children, "new")
				elements["screen"] = row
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
			func(d *screen.Documents) (int, error) { return d.MoveElements("file", 0, c.elements, -20, 7, nil, nil) },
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
	must[int](t)(documents.MoveElements("file", 0, []document.ElementID{"shape"}, 35.2, 35.2, nil, nil))
	if got := contentsOf(t, files).Elements["shape"]; got.X != 45.3 || got.Y != 45.3 {
		t.Errorf("動かした位置 = %v, %v, want 45.3, 45.3", got.X, got.Y)
	}
}

func TestMoveKeepsTheDirectionThatDidNotMove(t *testing.T) {
	files, documents := openPage(t, map[document.ElementID]document.Element{
		"shape": {Attributes: document.Attributes{X: 0.1234567, Y: 0.7654321, Content: document.Rectangle{CornerRadius: document.Direct(0.0)}}},
	}, "shape")
	revision := must[int](t)(documents.MoveElements("file", 0, []document.ElementID{"shape"}, 20, 0, nil, nil))
	if got := contentsOf(t, files).Elements["shape"]; got.X != 20.123457 || got.Y != 0.7654321 {
		t.Errorf("横に動かした位置 = %v, %v, want 20.123457, 0.7654321", got.X, got.Y)
	}
	if again := must[int](t)(documents.MoveElements("file", revision, []document.ElementID{"shape"}, 0, 0, nil, nil)); again != revision {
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
			map[document.ElementID]ids{"screen": {"group", "nested", "circle", "rule", "star"}}, ids{"screen", "detail", "front", "linked"},
			map[document.ElementID][2]float64{"linked": {-91.5, 216}}},
		{"グループの最後の 1 つ", ids{"text"}, copies{"text": ""},
			map[document.ElementID]ids{"group": nil}, ids{"screen", "detail", "front", "text"},
			map[document.ElementID][2]float64{"text": {-88.5, 229}}},
		{"図形と直線", ids{"star", "circle", "rule"}, copies{"circle": "", "rule": "", "star": ""},
			map[document.ElementID]ids{"screen": {"linked", "group", "nested"}}, ids{"screen", "detail", "front", "circle", "rule", "star"},
			map[document.ElementID][2]float64{"circle": {-88.5, 219}, "rule": {-86.5, 221}, "star": {-84.5, 223}}},
		{"内側のフレームから、外側のフレームへ", ids{"photo"}, copies{"photo": "screen"},
			map[document.ElementID]ids{"nested": nil, "screen": {"linked", "group", "nested", "circle", "rule", "star", "photo"}}, ids{"screen", "detail", "front"},
			map[document.ElementID][2]float64{"photo": {33.5, 51}}},
		{"内側のフレームから、ページへ", ids{"photo"}, copies{"photo": ""},
			map[document.ElementID]ids{"nested": nil}, ids{"screen", "detail", "front", "photo"},
			map[document.ElementID][2]float64{"photo": {-66.5, 251}}},
		{"同じフレームから出る、親が違う要素", ids{"text", "linked"}, copies{"linked": "", "text": ""},
			map[document.ElementID]ids{"screen": {"group", "nested", "circle", "rule", "star"}, "group": nil}, ids{"screen", "detail", "front", "linked", "text"},
			map[document.ElementID][2]float64{"linked": {-91.5, 216}, "text": {-88.5, 229}}},
		{"出る要素と、初めからその親にいて、手前に置き直す要素", ids{"photo", "circle"}, copies{"photo": "screen", "circle": "screen"},
			map[document.ElementID]ids{"screen": {"linked", "group", "nested", "rule", "star", "photo", "circle"}, "nested": nil}, ids{"screen", "detail", "front"},
			map[document.ElementID][2]float64{"photo": {33.5, 51}, "circle": {11.5, 19}}},
		{"親が違う複数の要素", ids{"front", "button", "photo", "text", "linked"}, copies{"linked": "", "text": "", "photo": "screen", "button": ""},
			map[document.ElementID]ids{"screen": {"group", "nested", "circle", "rule", "star", "photo"}, "group": nil, "nested": nil, "detail": nil}, ids{"screen", "detail", "front", "linked", "text", "button"},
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
			map[document.ElementID]ids{"screen": {"group", "nested", "circle", "rule", "star"}, "front": {"linked"}}, ids{"screen", "detail", "front"},
			map[document.ElementID][2]float64{"linked": {-92, 215.75}}},
		{"入る要素と、出る要素", ids{"front", "linked", "photo"}, copies{"front": "nested", "linked": "nested", "photo": ""},
			map[document.ElementID]ids{"screen": {"group", "nested", "circle", "rule", "star"}, "nested": {"linked", "front"}}, ids{"screen", "detail", "photo"},
			map[document.ElementID][2]float64{"front": {71, -232.75}, "linked": {-21.5, -24}, "photo": {-66.5, 251}}},
	})
}

func TestOnlyFramesAndShapesWithAreaTakeMovedElements(t *testing.T) {
	for into, want := range map[document.ElementID]error{
		"detail": nil,
		"linked": nil,
		"circle": nil,
		"star":   nil,
		"rule":   document.ErrNotFound,
		"group":  document.ErrNotFound,
		"text":   document.ErrNotFound,
		"photo":  document.ErrNotFound,
		"button": document.ErrNotFound,
	} {
		_, documents := openContents(t, everyKind())
		if _, err := documents.MoveElements("file", 0, ids{"front"}, 1, 1, copies{"front": into}, nil); !errors.Is(err, want) {
			t.Errorf("%s へ移した結果 = %v, want %v", into, err, want)
		}
	}
}

func checkReparenting(t *testing.T, cases []reparenting) {
	t.Helper()
	for _, c := range cases {
		checkEdit(t, c.name,
			func(d *screen.Documents) (int, error) {
				return d.MoveElements("file", 0, c.elements, 0.5, 7, c.into, nil)
			},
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
			}, nil)
		},
		func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
			for id, at := range positions {
				row := elements[id]
				row.X, row.Y = at[0], at[1]
				elements[id] = row
			}
			for id, children := range map[document.ElementID]ids{"screen": {"group", "nested", "circle", "rule", "star", "photo"}, "group": nil, "nested": nil, "detail": nil} {
				row := elements[id]
				row.Children = children
				elements[id] = row
			}
			pages["page"] = document.Page{Children: ids{"screen", "detail", "front", "linked", "text", "button"}}
		})
}

func TestParentAndChildLeaveTheirFramesInOneChange(t *testing.T) {
	outside := document.ElementID("")
	positions := map[document.ElementID][2]float64{"nested": {500.25, 209}, "photo": {900, 222}, "star": {600, 6}}
	checkEdit(t, "一緒に外へ出る、親とその中の要素",
		func(d *screen.Documents) (int, error) {
			leaving := changes{}
			for id, at := range positions {
				leaving[id] = screen.ElementChange{X: &at[0], Y: &at[1], Into: &outside}
			}
			return d.ChangeElements("file", 0, leaving, nil)
		},
		func(elements map[document.ElementID]document.Element, pages map[document.PageID]document.Page) {
			for id, at := range positions {
				row := elements[id]
				row.X, row.Y = at[0], at[1]
				elements[id] = row
			}
			for id, children := range map[document.ElementID]ids{"screen": {"linked", "group", "circle", "rule"}, "nested": nil} {
				row := elements[id]
				row.Children = children
				elements[id] = row
			}
			pages["page"] = document.Page{Children: ids{"screen", "detail", "front", "nested", "photo", "star"}}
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

	revision := must[int](t)(documents.MoveElements("file", 0, ids{"mover"}, 770.2, 35.2, copies{"mover": ""}, nil))
	got := contentsOf(t, files)
	if row := got.Elements["mover"]; row.X != 800.4 || row.Y != 65.5 || !slices.Equal(got.Pages["page"].Children, ids{"screen", "mover"}) {
		t.Errorf("位置 = %v, %v、ページの子 = %v, want 800.4, 65.5, [screen mover]", row.X, row.Y, got.Pages["page"].Children)
	}
	must[screen.Step](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
		t.Errorf("1 回取り消した後が %+v, want %+v", got, before)
	}
}

func TestChildrenLeaveTheParentThatMoves(t *testing.T) {
	at := func(x, y float64, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{X: x, Y: y, Content: content}, Children: children}
	}
	files, documents := openPage(t, map[document.ElementID]document.Element{
		"screen": at(0, 0, document.Frame{}, "card"),
		"card":   at(100, 100, document.Rectangle{CornerRadius: document.Direct(0.0)}, "title", "button", "mark"),
		"title":  at(10, 10, document.Rectangle{CornerRadius: document.Direct(0.0)}),
		"button": at(150, 30, document.Rectangle{CornerRadius: document.Direct(0.0)}),
		"mark":   at(160, 40, document.Rectangle{CornerRadius: document.Direct(0.0)}),
	}, "screen")
	before := contentsOf(t, files)

	revision := must[int](t)(documents.MoveElements("file", 0, ids{"card"}, 150, 0, copies{"mark": "", "button": ""}, nil))
	got := contentsOf(t, files)
	if want := (ids{"screen", "button", "mark"}); !slices.Equal(got.Pages["page"].Children, want) || !slices.Equal(got.Elements["card"].Children, ids{"title"}) {
		t.Errorf("ページの子 = %v, want %v。親の子 = %v, want [title]", got.Pages["page"].Children, want, got.Elements["card"].Children)
	}
	if card, button := got.Elements["card"], got.Elements["button"]; card.X != 250 || button.X != 400 || button.Y != 130 {
		t.Errorf("親の X = %v, want 250。外へ出した要素 = %v, %v, want 400, 130", card.X, button.X, button.Y)
	}
	must[screen.Step](t)(documents.Undo("file", revision))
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

	must[int](t)(documents.MoveElements("file", 0, ids{"nested"}, 500, 0, copies{"nested": ""}, nil))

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
	if want := (ids{"far", "far2", "logo", "ring"}); !slices.Equal(got.Pages["other"].Children, want) {
		t.Errorf("ほかのページの重なりの順 = %v, want %v", got.Pages["other"].Children, want)
	}
	if want := len(original.Elements) + 9 + 2 + 1; len(got.Elements) != want {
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
	must[screen.Step](t)(documents.Undo("file", must[screen.Step](t)(documents.Undo("file", again)).Revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, original) {
		t.Errorf("2 回取り消した後 = %+v, want %+v", got, original)
	}
}

func TestPasteFollowsTheSelectionAndTheLaidOutPlaces(t *testing.T) {
	contents := everyKind()
	nested := contents.Elements["nested"]
	nested.Width, nested.Height = 200, 100
	contents.Elements["nested"] = nested
	files, documents := openContents(t, contents)
	revision := 0
	paste := func(from, as, parent document.ElementID, laid map[document.ElementID]screen.Rect, selected ...document.ElementID) [2]float64 {
		t.Helper()
		revision = must[int](t)(documents.PasteElements("file", revision, copies{from: as}, "page", selected, 16, laid))
		got := contentsOf(t, files)
		siblings := got.Pages["page"].Children
		if parent != "page" {
			siblings = got.Elements[parent].Children
		}
		if !slices.Contains(siblings, as) {
			t.Errorf("%s の中 = %v, want %s がある", parent, siblings, as)
		}
		return [2]float64{got.Elements[as].X, got.Elements[as].Y}
	}
	must[ids](t)(documents.CopyElements("file", 0, ids{"front"}, nil))
	places := [][2]float64{paste("front", "new1", "page", nil, "front"), paste("front", "new2", "page", nil, "new1"), paste("front", "new3", "nested", nil, "nested"), paste("front", "new4", "nested", nil, "new3")}
	if want := [][2]float64{{16.5, 16.25}, {32.5, 32.25}, {0.5, 0.25}, {16.5, 16.25}}; !reflect.DeepEqual(places, want) {
		t.Errorf("続けて貼り付けた位置 = %v, want %v", places, want)
	}
	if got := contentsOf(t, files); !slices.Equal(got.Pages["page"].Children, ids{"screen", "detail", "front", "new1", "new2"}) || !slices.Equal(got.Elements["nested"].Children, ids{"photo", "new3", "new4"}) {
		t.Errorf("続けて貼り付けた順 = %v と %v", got.Pages["page"].Children, got.Elements["nested"].Children)
	}

	laid := map[document.ElementID]screen.Rect{"nested": {X: 300, Y: 400, Width: 20, Height: 30}}
	must[ids](t)(documents.CopyElements("file", revision, ids{"nested"}, laid))
	if at := paste("nested", "nested2", "screen", laid, "nested"); at != [2]float64{316, 416} {
		t.Errorf("並べた後の元と同じ所に貼り付けた位置 = %v, want 316, 416", at)
	}
}

func TestPasteReturnsWhatWasCopiedInOneChange(t *testing.T) {
	files, documents := openContents(t, everyKind())
	paste := func(revision int, page document.PageID, as copies) int {
		t.Helper()
		return must[int](t)(documents.PasteElements("file", revision, as, page, nil, 16, nil))
	}
	if revision := paste(0, "page", copies{"far": "new"}); revision != 0 {
		t.Errorf("コピーする前の貼り付け = %d 番, want 0 番", revision)
	}
	laid := map[document.ElementID]screen.Rect{"nested": {X: 300, Y: 400, Width: 20, Height: 30}}
	if copied := must[ids](t)(documents.CopyElements("file", 0, ids{"photo", "none", "nested", "far"}, laid)); !slices.Equal(copied, ids{"nested", "far"}) {
		t.Errorf("コピーした要素 = %v, want nested と far", copied)
	}
	if copied := must[ids](t)(documents.CopyElements("file", 0, ids{"none"}, nil)); !slices.Equal(copied, ids{"nested", "far"}) {
		t.Errorf("ない要素をコピーした後の、覚えている要素 = %v, want 前のまま", copied)
	}
	name := "変えた後"
	must[int](t)(documents.ChangeElements("file", 0, changes{"nested": {Name: &name}, "photo": {Name: &name}}, nil))
	changed := must[int](t)(documents.DeleteElements("file", 1, ids{"far"}, nil, false, false))
	before := contentsOf(t, files)
	as := copies{"photo": "photo2", "none": "none2", "nested": "nested2", "far": "far2"}
	pasted := paste(changed, "other", as)

	got, original := contentsOf(t, files), everyKind()
	if want := (ids{"logo", "ring", "nested2", "far2"}); !slices.Equal(got.Pages["other"].Children, want) {
		t.Errorf("貼り付けたページの子 = %v, want %v", got.Pages["other"].Children, want)
	}
	nested := original.Elements["nested"].Attributes
	nested.X, nested.Y, nested.Width, nested.Height = 200, 600, 20, 30
	if row := got.Elements["nested2"]; !reflect.DeepEqual(row.Attributes, nested) || len(row.Children) != 1 || !reflect.DeepEqual(got.Elements[row.Children[0]], original.Elements["photo"]) {
		t.Errorf("貼り付けたフレーム = %+v, want %+v と写真", row, nested)
	}
	if !reflect.DeepEqual(got.Elements["far2"], original.Elements["far"]) || len(got.Elements) != len(before.Elements)+3 {
		t.Errorf("消した要素の貼り付け = %+v, 要素は %d 個", got.Elements["far2"], len(got.Elements))
	}
	if step := must[screen.Step](t)(documents.Undo("file", pasted)); !reflect.DeepEqual(contentsOf(t, files), before) {
		t.Errorf("1 回取り消した後（%d 番） = %+v, want %+v", step.Revision, contentsOf(t, files), before)
	}

	files.StartSave("file", true)
	files.FinishSave("file", true, nil)
	reopen, err := files.Close("file")
	if err != nil {
		t.Fatal(err)
	}
	reopen()
	if now := must[session.Snapshot](t)(files.Get("file")).Revision; paste(now, "other", as) == now {
		t.Error("閉じるのを断られたファイルで、コピーした要素が貼り付かない")
	}
	files.StartSave("file", true)
	files.FinishSave("file", true, nil)
	must[func()](t)(files.Close("file"))
	opened := must[session.Snapshot](t)(files.Open(everyKind(), 0))
	if now := opened.Revision; paste(now, "page", as) != now {
		t.Error("ファイルを閉じても、コピーした要素が残った")
	}
}

func TestChangingManyElementsIsOneOperation(t *testing.T) {
	contents := everyKind()
	row := contents.Elements["nested"]
	row.Locked = true
	contents.Elements["nested"] = row
	_, documents := openContents(t, contents)
	x := 1.0
	for range 50 {
		_, err := documents.ChangeElements("file", 0, changes{"far": {X: &x}, "front": {X: &x}, "nested": {X: &x}}, nil)
		if failed, ok := errors.AsType[*document.OperationError](err); !ok || failed.Index != 0 {
			t.Fatalf("ロック中の要素を含む変更 = %v, want 0 番の操作の失敗", err)
		}
	}
}

func TestDeleteRemovesElementsWithTheirLinks(t *testing.T) {
	for _, c := range []struct {
		name              string
		elements, removed ids
		page              ids
	}{
		{"行き先が先", ids{"detail", "screen"}, ids{"screen", "linked", "group", "text", "nested", "photo", "circle", "rule", "star", "detail", "button"}, ids{"front"}},
		{"行き先が後", ids{"screen", "detail", "photo"}, ids{"screen", "linked", "group", "text", "nested", "photo", "circle", "rule", "star", "detail", "button"}, ids{"front"}},
		{"もうない要素", ids{"none", "front"}, ids{"front"}, ids{"screen", "detail"}},
	} {
		checkEdit(t, c.name,
			func(d *screen.Documents) (int, error) {
				return d.DeleteElements("file", 0, c.elements, nil, false, false)
			},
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
			return documents.MoveElements("file", 0, ids{"none"}, 1, 1, copies{"none": "screen"}, nil)
		},
		"複製": func() (int, error) { return documents.DuplicateElements("file", 0, copies{"none": "new"}, 16, 16) },
		"削除": func() (int, error) { return documents.DeleteElements("file", 0, ids{"none"}, nil, false, false) },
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
	name, dark, negative, one, corner, sides, rising, nested := "後", "dark", -1.0, 1.0, direct(1), 5, true, document.ElementID("nested")
	refused := func(changes changes) func(*screen.Documents) (int, error) {
		return func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 1, changes, nil) }
	}
	rename := func(id document.ElementID) changes { return changes{"front": {Name: &name}, id: {Name: &name}} }
	for _, c := range []struct {
		reason string
		run    func(*screen.Documents) (int, error)
		want   error
	}{
		{"古い番号で変える", func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 0, rename("far"), nil) }, session.ErrRevisionConflict},
		{"古い番号で置く", func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 0, screen.NewElement{ID: "new", Page: "page", Frame: &screen.Frame{}})
		}, session.ErrRevisionConflict},
		{"古い番号で動かす", func(d *screen.Documents) (int, error) { return d.MoveElements("file", 0, ids{"far"}, 1, 1, nil, nil) }, session.ErrRevisionConflict},
		{"古い番号で複製する", func(d *screen.Documents) (int, error) {
			return d.DuplicateElements("file", 0, copies{"far": "new"}, 1, 1)
		}, session.ErrRevisionConflict},
		{"古い番号でコピーする", func(d *screen.Documents) (int, error) {
			_, err := d.CopyElements("file", 0, ids{"far"}, nil)
			return 0, err
		}, session.ErrRevisionConflict},
		{"古い番号で貼り付ける", func(d *screen.Documents) (int, error) {
			must[ids](t)(d.CopyElements("file", 1, ids{"far"}, nil))
			return d.PasteElements("file", 0, copies{"far": "new"}, "page", nil, 16, nil)
		}, session.ErrRevisionConflict},
		{"古い番号で削除する", func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 0, ids{"far"}, nil, false, false)
		}, session.ErrRevisionConflict},
		{"ロック中の親の中を変える", func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 1, rename("photo"), nil) }, document.ErrLocked},
		{"ロック中の要素も動かす", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "nested"}, 1, 1, nil, nil)
		}, document.ErrLocked},
		{"ロック中のフレームから外へ出す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"linked", "photo"}, 1, 1, copies{"linked": "", "photo": "screen"}, nil)
		}, document.ErrLocked},
		{"もうないフレームへ移す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "linked"}, 1, 1, copies{"linked": "none"}, nil)
		}, document.ErrNotFound},
		{"ほかのページの原本へ移す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "linked"}, 1, 1, copies{"linked": "part"}, nil)
		}, document.ErrNotFound},
		{"ほかのページのフレームへ移す", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"front", "far"}, 1, 1, copies{"far": "detail"}, nil)
		}, document.ErrNotFound},
		{"ロック中のフレームへ入れる", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "front"}, 1, 1, copies{"front": "nested"}, nil)
		}, document.ErrLocked},
		{"フレームを、自分の中へ入れる", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"far", "detail"}, 1, 1, copies{"detail": "detail"}, nil)
		}, document.ErrStructure},
		{"フレームを、自分の中のフレームへ入れる", func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 1, ids{"screen", "detail"}, 1, 1, copies{"screen": "detail", "detail": "screen"}, nil)
		}, document.ErrStructure},
		{"ロック中の親の中で複製する", func(d *screen.Documents) (int, error) {
			return d.DuplicateElements("file", 1, copies{"far": "new", "photo": "new2"}, 1, 1)
		}, document.ErrLocked},
		{"ロック中の子孫も削除する", func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 1, ids{"far", "screen", "detail"}, nil, false, false)
		}, document.ErrLocked},
		{"残る要素の行き先を削除する", func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 1, ids{"far", "detail"}, nil, false, false)
		}, document.ErrReference},
		{"塗りのない種類に塗りを付ける", func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"photo": {Fill: &screen.Value[screen.Color]{Direct: &screen.Color{}}}}, nil)
		}, document.ErrType},
		{"文字ではない種類の文字を変える", func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"far": {Text: new(string)}}, nil)
		}, document.ErrType},
		{"直線に塗りを付ける", refused(changes{"rule": {Fill: &screen.Value[screen.Color]{Direct: &screen.Color{}}}}), document.ErrType},
		{"文字の色を外す", refused(changes{"text": {NoFill: true}}), document.ErrType},
		{"直線の線を外す", refused(changes{"rule": {NoStroke: true}}), document.ErrType},
		{"フレームに線を付ける", refused(changes{"screen": {AddStroke: &screen.Stroke{}}}), document.ErrType},
		{"フレームに不透明度を付ける", refused(changes{"screen": {Opacity: &one}}), document.ErrType},
		{"楕円に角丸を付ける", refused(changes{"circle": {CornerRadius: &corner}}), document.ErrType},
		{"長方形に角の数を付ける", refused(changes{"front": {Sides: &sides}}), document.ErrType},
		{"長方形に直線の向きを付ける", refused(changes{"front": {Rising: &rising}}), document.ErrType},
		{"長方形にモードを付ける", refused(changes{"front": {Mode: &dark}}), document.ErrType},
		{"楕円にモードを付ける", refused(changes{"circle": {Mode: &dark}}), document.ErrType},
		{"直線にモードを付ける", refused(changes{"rule": {Mode: &dark}}), document.ErrType},
		{"多角形にモードを付ける", refused(changes{"star": {Mode: &dark}}), document.ErrType},
		{"パスにモードを付ける", refused(changes{"logo": {Mode: &dark}}), document.ErrType},
		{"文字にモードを付ける", refused(changes{"text": {Mode: &dark}}), document.ErrType},
		{"画像にモードを付ける", refused(changes{"photo": {Mode: &dark}}), document.ErrType},
		{"グループにモードを付ける", refused(changes{"group": {Mode: &dark}}), document.ErrType},
		{"置いた部品にモードを付ける", refused(changes{"button": {Mode: &dark}}), document.ErrType},
		{"ロック中のフレームのモードも変える", refused(changes{"screen": {Mode: &dark}, "nested": {Mode: &dark}}), document.ErrLocked},
		{"種類のない要素を置く", func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page"})
		}, document.ErrType},
		{"ロック中のフレームに置く", func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Parent: &nested, Ellipse: &screen.Ellipse{}})
		}, document.ErrLocked},
		{"要素がない", func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 1, rename("none"), nil) }, document.ErrNotFound},
		{"大きさが負である", func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"far": {Width: &negative}}, nil)
		}, document.ErrValue},
		{"開いていないファイルからコピーする", func(d *screen.Documents) (int, error) {
			_, err := d.CopyElements("closed", 1, ids{"far"}, nil)
			return 0, err
		}, session.ErrNotOpen},
		{"開いていないファイルに貼り付ける", func(d *screen.Documents) (int, error) {
			return d.PasteElements("closed", 1, copies{"far": "new"}, "page", nil, 16, nil)
		}, session.ErrNotOpen},
		{"ファイルを開いていない", func(d *screen.Documents) (int, error) { return d.ChangeElements("closed", 1, rename("far"), nil) }, session.ErrNotOpen},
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
