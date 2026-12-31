package document_test

import (
	"maps"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

var contours = [][]document.Vertex{{{}, {X: 20}, {X: 20, Y: 10}, {Y: 10}}, {{X: 5, Y: 5}, {X: 5, Y: 7}, {X: 7, Y: 5}}}

func overlapping() document.Contents {
	brand, radius := document.FromVariable[document.Color]("brand"), document.FromVariable[float64]("radius")
	stroke := document.Stroke{Color: brand, Width: 3}
	contents := layers()
	contents.Colors = map[document.VariableID]document.Variable[document.Color]{"brand": {Name: "主な色"}}
	contents.Numbers = map[document.VariableID]document.Variable[float64]{"radius": {Name: "角丸", Light: 2, Dark: 2}}
	for id, look := range map[document.ElementID]document.Attributes{
		"back": {Name: "背面", X: 100, Y: 50, Width: 30, Height: 40, Click: goTo("detail"), Content: document.Rectangle{Fill: &brand, Stroke: &stroke, Opacity: 40, CornerRadius: radius}},
		"last": {Name: "前面", X: 110, Y: 40, Width: 20, Height: 10, Click: goTo("screen"), Content: document.Ellipse{Opacity: 100}},
	} {
		contents.Elements[id] = document.Element{Attributes: look}
	}
	return contents
}

func combining(back, front document.ElementID) document.CombineElements {
	return document.CombineElements{Back: back, Front: front, As: "made", Name: "合わせた形1", At: document.Rect{X: 100, Y: 50, Width: 50, Height: 40}, Outline: contours}
}

func TestCombinedShapeTakesTheLookOfTheBackAndTheNearestParent(t *testing.T) {
	contents := overlapping()
	got := applyAndUndo(t, contents, combining("back", "last"))
	back := contents.Elements["back"].Content.(document.Rectangle)
	want := document.Attributes{
		Name: "合わせた形1", X: 100, Y: 50, Width: 50, Height: 40, Click: goTo("detail"),
		Content: document.Combined{
			Fill: back.Fill, Stroke: back.Stroke, Opacity: 40, Outline: contours, Drawn: document.Size{Width: 50, Height: 40},
			Back:  document.Source{Name: "背面", Width: 30, Height: 40, Shape: back},
			Front: document.Source{Name: "前面", X: 20.3, Y: 10.7, Width: 20, Height: 10, Shape: document.Ellipse{Opacity: 100}},
		},
	}
	if row := got.Elements["made"]; !reflect.DeepEqual(row.Attributes, want) || row.Children != nil {
		t.Errorf("合わせた形 = %+v, want %+v", row, want)
	}
	checkChildren(t, "親の違う 2 つ", got, map[document.ElementID]ids{"page": {"screen", "made", "front"}, "screen": {"first", "outer", "detail"}})
	for _, id := range (ids{"back", "last"}) {
		if _, found := got.Elements[id]; found {
			t.Errorf("元の図形 %s が残った", id)
		}
	}

	inside := apply(t, contents, combining("last", "deep"))
	checkChildren(t, "同じフレームの中の 2 つ", inside, map[document.ElementID]ids{"screen": {"first", "outer", "made", "detail"}, "inner": nil})
	if row := inside.Elements["made"]; row.X != 89.7 || row.Y != 29.3 {
		t.Errorf("フレームの中の合わせた形の位置 = %v, %v, want 89.7, 29.3", row.X, row.Y)
	}
}

func TestSeparatingRestoresTheTwoShapes(t *testing.T) {
	made := apply(t, overlapping(), combining("back", "last"))
	separate := document.SeparateElement{ID: "made", Back: "back 2", Front: "last 2"}
	got := applyAndUndo(t, made, separate)
	checkChildren(t, "戻した後", got, map[document.ElementID]ids{"page": {"screen", "back 2", "last 2", "front"}})
	back, front := overlapping().Elements["back"].Attributes, overlapping().Elements["last"].Attributes
	front.X, front.Y, front.Click = 120.3, 60.7, nil
	for id, want := range map[document.ElementID]document.Attributes{"back 2": back, "last 2": front} {
		if row := got.Elements[id].Attributes; !reflect.DeepEqual(row, want) {
			t.Errorf("戻した %s = %+v, want %+v", id, row, want)
		}
	}
	if _, found := got.Elements["made"]; found {
		t.Error("合わせた形が残った")
	}

	changed := apply(t, made, change(made, "made", func(a *document.Attributes) {
		a.X, a.Y, a.Width, a.Height, a.Hidden, a.Click = 10, 20, 100, 20, true, goTo("screen")
	}), separate)
	back.X, back.Y, back.Width, back.Height, back.Hidden, back.Click = 10, 20, 60, 20, true, goTo("screen")
	front.X, front.Y, front.Width, front.Height, front.Hidden = 50.6, 25.35, 40, 5, true
	for id, want := range map[document.ElementID]document.Attributes{"back 2": back, "last 2": front} {
		if row := changed.Elements[id].Attributes; !reflect.DeepEqual(row, want) {
			t.Errorf("動かし、大きさを変え、隠した後に戻した %s = %+v, want %+v", id, row, want)
		}
	}

	small := apply(t, made, change(made, "made", func(a *document.Attributes) { a.X, a.Y, a.Width, a.Height = 0.1, 0.2, 14, 1.7 }), separate)
	for id, want := range map[document.ElementID]document.Rect{"back 2": {X: 0.1, Y: 0.2, Width: 8.4, Height: 1.7}, "last 2": {X: 5.784, Y: 0.65475, Width: 5.6, Height: 0.425}} {
		if row := small.Elements[id]; (document.Rect{X: row.X, Y: row.Y, Width: row.Width, Height: row.Height}) != want {
			t.Errorf("割り切れない割合で縮めた後に戻した %s = %v, %v, %v, %v, want 計算の誤差のない %+v", id, row.X, row.Y, row.Width, row.Height, want)
		}
	}
}

func TestCombinedShapesCanBeCombinedAgain(t *testing.T) {
	once := apply(t, overlapping(), combining("back", "last"))
	again := combining("made", "front")
	again.As = "again"
	twice := apply(t, once, again)
	inner := twice.Elements["again"].Content.(document.Combined).Back.Shape
	if !reflect.DeepEqual(inner, document.Shape(once.Elements["made"].Content.(document.Combined))) {
		t.Errorf("もう一度合わせた形の背面 = %+v, want 初めに合わせた形", inner)
	}
	back := apply(t, twice, document.SeparateElement{ID: "again", Back: "made", Front: "front"}, document.SeparateElement{ID: "made", Back: "back", Front: "last"})
	if got, want := back.Elements["back"], overlapping().Elements["back"]; !reflect.DeepEqual(got, want) {
		t.Errorf("2 回戻した背面 = %+v, want %+v", got, want)
	}
}

func TestOnlyClosedShapesWithoutContentsAreCombined(t *testing.T) {
	contents := overlapping()
	at := func(content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{Width: 10, Height: 10, Content: content}, Children: children}
	}
	line := []document.Vertex{{}, {X: 1, Y: 1}}
	allowed := map[document.ElementID]document.Element{
		"rectangle": at(document.Rectangle{}), "ellipse": at(document.Ellipse{}), "polygon": at(document.Polygon{Sides: 3}), "path": at(document.Path{Points: line, Closed: true}), "combined": at(combined(document.Ellipse{}, document.Ellipse{})),
	}
	refused := map[document.ElementID]document.Element{
		"line": at(document.Line{}), "open": at(document.Path{Points: line}), "text": at(document.Text{}), "image": at(document.Image{Asset: "photo"}), "frame": at(document.Frame{}), "group": at(document.Group{}), "instance": at(document.Instance{Component: "button"}),
		"holding": at(document.Rectangle{}, "held"),
	}
	page := document.Page{}
	for _, rows := range []map[document.ElementID]document.Element{allowed, refused} {
		maps.Copy(contents.Elements, rows)
		page.Children = slices.AppendSeq(page.Children, maps.Keys(rows))
	}
	contents.Elements["held"] = at(document.Ellipse{})
	contents.Pages["other"] = page
	for id := range allowed {
		made := apply(t, contents, combining(id, "front"), document.SeparateElement{ID: "made", Back: "back 2", Front: "front 2"})
		if got := made.Elements["back 2"]; !reflect.DeepEqual(got, contents.Elements[id]) {
			t.Errorf("%s を合わせて戻した後 = %+v, want %+v", id, got, contents.Elements[id])
		}
	}
	for id := range refused {
		refuse(t, contents, document.ErrType, 0, combining(id, "front"))
		refuse(t, contents, document.ErrType, 0, combining("front", id))
	}
	refuse(t, contents, document.ErrType, 0, document.SeparateElement{ID: "front", Back: "back 2", Front: "front 2"})
	refuse(t, apply(t, contents, combining("front", "back")), document.ErrType, 0, document.CreateElement{ID: "new", Parent: document.InElement("made"), Attributes: rectangle("中")})
}

func TestCombiningRefusesInvalidTargets(t *testing.T) {
	contents := overlapping()
	used := combining("back", "last")
	used.As = "front"
	empty := combining("back", "last")
	empty.Outline = nil
	for _, c := range []struct {
		contents  document.Contents
		reason    error
		operation document.Operation
	}{
		{contents, document.ErrNotFound, combining("back", "missing")},
		{contents, document.ErrDuplicateID, combining("back", "back")},
		{contents, document.ErrDuplicateID, used},
		{contents, document.ErrValue, empty},
		{locked(overlapping(), "back"), document.ErrLocked, combining("back", "last")},
		{locked(overlapping(), "last"), document.ErrLocked, combining("back", "last")},
		{locked(overlapping(), "screen"), document.ErrLocked, combining("back", "last")},
	} {
		refuse(t, c.contents, c.reason, 0, c.operation)
	}
	made := apply(t, contents, combining("back", "last"))
	for _, c := range []struct {
		contents    document.Contents
		reason      error
		id          document.ElementID
		back, front document.ElementID
	}{
		{made, document.ErrNotFound, "missing", "a", "b"},
		{made, document.ErrDuplicateID, "made", "front", "b"},
		{made, document.ErrDuplicateID, "made", "a", "front"},
		{made, document.ErrDuplicateID, "made", "a", "a"},
		{locked(apply(t, contents, combining("back", "last")), "made"), document.ErrLocked, "made", "a", "b"},
	} {
		refuse(t, c.contents, c.reason, 0, document.SeparateElement{ID: c.id, Back: c.back, Front: c.front})
	}
}

func TestCombiningInALayoutTakesOnePlaceAndMovesNothingElse(t *testing.T) {
	const fixed, fill = document.Fixed, document.FillParent
	shape := document.Rectangle{}
	contents := within(map[document.ElementID]document.Element{
		"wrap": sized(wrapping(document.Horizontal), fixed, fixed, "card", "beside"), "beside": sized(shape, fill, fill),
		"card": sized(flow(document.Vertical), fill, fixed, "before", "first", "second", "after"), "before": sized(shape, fill, fixed), "first": sized(shape, fill, fill), "second": sized(shape, fill, fixed), "after": sized(shape, fill, fill),
	}, "wrap")
	laid := document.LaidOut{}
	for i, id := range (ids{"card", "beside", "before", "first", "second", "after"}) {
		laid[id] = document.Rect{X: float64(i), Y: float64(i + 10), Width: float64(i + 100), Height: float64(i + 200)}
	}
	for _, staysFrom := range []int{0, 1, 2} {
		combine := combining("first", "second")
		combine.At, combine.StaysFrom = document.Rect{X: 3, Y: 23, Width: 105, Height: 205}, staysFrom
		combined, _, err := open(t, contents).Apply(maps.Clone(laid), combine)
		if err != nil {
			t.Fatal(err)
		}
		grouped, _, err := open(t, contents).Apply(maps.Clone(laid), document.GroupElements{IDs: ids{"first", "second"}, As: "made", StaysFrom: staysFrom})
		if err != nil {
			t.Fatal(err)
		}
		for _, id := range (ids{"wrap", "beside", "card", "before", "after"}) {
			if got, want := combined.Contents().Elements[id], grouped.Contents().Elements[id]; !reflect.DeepEqual(got, want) {
				t.Errorf("動かない段 %d: %s = %+v, want グループにしたときと同じ %+v", staysFrom, id, got, want)
			}
		}
		made := combined.Contents().Elements["made"].Content.(document.Combined)
		for id, from := range map[document.ElementID]document.Source{"first": made.Back, "second": made.Front} {
			at := laid[id]
			if want := (document.Source{X: at.X - 3, Y: at.Y - 13, Width: at.Width, Height: at.Height, Shape: shape}); !reflect.DeepEqual(from, want) {
				t.Errorf("動かない段 %d: 元の %s = %+v, want 描かれていた位置と大きさ %+v", staysFrom, id, from, want)
			}
		}
		separated, _, err := combined.Apply(document.LaidOut{"made": {X: 7, Y: 8, Width: 210, Height: 410}}, document.SeparateElement{ID: "made", Back: "first", Front: "second"})
		if err != nil {
			t.Fatal(err)
		}
		checkChildren(t, "並びの中で戻した後", separated.Contents(), map[document.ElementID]ids{"card": {"before", "first", "second", "after"}})
		if row := separated.Contents().Elements["first"]; row.X != 7 || row.Y != 8 || row.Width != 206 || row.Height != 406 {
			t.Errorf("並びの中で戻した背面 = %+v, want 描かれていた大きさから戻す", row.Attributes)
		}
	}
}
