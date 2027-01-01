package document_test

import (
	"errors"
	"maps"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

func flow(direction document.Direction) document.Frame {
	return document.Frame{Layout: &document.Layout{Direction: direction}}
}

func wrapping(direction document.Direction) document.Frame {
	return document.Frame{Layout: &document.Layout{Direction: direction, Wrap: true}}
}

func grid(columns int) document.Frame {
	return document.Frame{Layout: &document.Layout{Direction: document.Grid, Columns: columns}}
}

func sized(content document.Content, width, height document.Sizing, children ...document.ElementID) document.Element {
	return document.Element{Attributes: document.Attributes{Width: 10, Height: 10, WidthBy: width, HeightBy: height, Content: content}, Children: children}
}

func within(elements map[document.ElementID]document.Element, roots ...document.ElementID) document.Contents {
	contents := sample()
	contents.Pages["page1"] = document.Page{Children: roots}
	for _, id := range []document.ElementID{"list", "detail", "title", "card", "photo", "home", "open"} {
		delete(contents.Elements, id)
	}
	for id, row := range elements {
		contents.Elements[id] = row
	}
	return contents
}

func TestLayoutTakesOnlyKnownDirectionsAndWholeColumns(t *testing.T) {
	type setting struct {
		direction document.Direction
		columns   int
	}
	for to, reason := range map[setting]error{
		{document.Vertical, 0}: nil, {document.Horizontal, 0}: nil, {document.Vertical, 3}: nil, {document.Horizontal, 3}: nil,
		{document.Grid, 1}: nil, {document.Grid, 3}: nil, {document.Grid, 1e9}: nil,
		{"", 0}: document.ErrValue, {"", 3}: document.ErrValue, {"tree", 3}: document.ErrValue,
		{document.Grid, 0}: document.ErrValue, {document.Grid, -1}: document.ErrValue, {document.Vertical, -1}: document.ErrValue,
	} {
		frame := document.Frame{Layout: &document.Layout{Direction: to.direction, Columns: to.columns}}
		_, err := document.New(within(map[document.ElementID]document.Element{"card": sized(frame, "", "")}, "card"))
		if !errors.Is(err, reason) {
			t.Errorf("向き %q、列数 %d = %v, want %v", to.direction, to.columns, err, reason)
		}
	}
}

func TestEachKindOffersOnlyTheSizingsItCanFollow(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	wrapped, single := document.Text{FontSize: document.Direct(16.0)}, document.Text{FontSize: document.Direct(16.0), AutoWidth: true}
	for name, c := range map[string]struct {
		content       document.Content
		width, height []document.Sizing
	}{
		"自動配置のフレーム": {flow(document.Vertical), []document.Sizing{fixed, fill, hug}, []document.Sizing{fixed, fill, hug}},
		"フレーム":      {document.Frame{}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"四角形":       {document.Rectangle{}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"円":         {document.Ellipse{}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"直線":        {document.Line{}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"多角形":       {document.Polygon{Sides: 3}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"合わせた形":     {combined(document.Ellipse{}, document.Ellipse{}), []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"折り返す文字":    {wrapped, []document.Sizing{fixed, fill}, []document.Sizing{fixed}},
		"折り返さない文字":  {single, []document.Sizing{fixed}, []document.Sizing{fixed}},
		"画像":        {document.Image{Asset: "photo"}, []document.Sizing{fixed}, []document.Sizing{fixed}},
		"パス":        {document.Path{Points: []document.Vertex{{}, {X: 1, Y: 1}}}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"横にまっすぐなパス": {document.Path{Points: []document.Vertex{{Y: 5}, {X: 1, Y: 5}}}, []document.Sizing{fixed, fill}, []document.Sizing{fixed}},
		"縦にまっすぐなパス": {document.Path{Points: []document.Vertex{{X: 5}, {X: 5, Y: 1}}}, []document.Sizing{fixed}, []document.Sizing{fixed, fill}},
		"点が縦に並ぶ、前へ曲がるパス": {document.Path{Points: []document.Vertex{{}, {Y: 1, Before: &document.Point{X: 1, Y: 1}}}}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"点が縦に並ぶ、後へ曲がるパス": {document.Path{Points: []document.Vertex{{After: &document.Point{X: 1}}, {Y: 1}}}, []document.Sizing{fixed, fill}, []document.Sizing{fixed, fill}},
		"グループ": {document.Group{}, []document.Sizing{fixed}, []document.Sizing{fixed}},
		"共通部品": {document.Instance{Component: "button", Choice: []string{"通常"}}, []document.Sizing{fixed}, []document.Sizing{fixed}},
	} {
		for _, parent := range []document.Content{flow(document.Vertical), flow(document.Horizontal), grid(2), document.Frame{}, document.Group{}} {
			for _, by := range []document.Sizing{fixed, fill, hug, "half"} {
				try := func(side string, offered []document.Sizing, child document.Element) {
					var want error = document.ErrType
					for _, one := range offered {
						if one == by && (by != fill || reflect.TypeOf(parent) == reflect.TypeFor[document.Frame]() && parent.(document.Frame).Layout != nil) {
							want = nil
						}
					}
					if by == "half" {
						want = document.ErrValue
					}
					_, err := document.New(within(map[document.ElementID]document.Element{"card": sized(parent, "", "", "child"), "child": child}, "card"))
					if !errors.Is(err, want) {
						t.Errorf("%T の中の%sの%s %q = %v, want %v", parent, name, side, by, err, want)
					}
				}
				try("幅", c.width, sized(c.content, by, ""))
				try("高さ", c.height, sized(c.content, "", by))
			}
		}
	}
	if _, err := document.New(within(map[document.ElementID]document.Element{"card": sized(document.Rectangle{}, fill, "")}, "card")); !errors.Is(err, document.ErrType) {
		t.Errorf("ページの直下で親に合わせる = %v, want %v", err, document.ErrType)
	}
}

func TestSizesThatDependOnEachOtherAreRefused(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	column, across := flow(document.Vertical), flow(document.Horizontal)
	text := document.Text{FontSize: document.Direct(16.0)}
	hidden := sized(document.Rectangle{}, fill, fixed)
	hidden.Hidden = true
	for name, c := range map[string]struct {
		elements map[document.ElementID]document.Element
		want     *document.UnsizedError
	}{
		"図形の幅":  {map[document.ElementID]document.Element{"card": sized(across, hug, "", "a", "b"), "a": sized(text, fill, ""), "b": sized(document.Rectangle{}, fill, "")}, &document.UnsizedError{Parent: "card", Child: "b", Side: document.Width}},
		"図形の高さ": {map[document.ElementID]document.Element{"card": sized(column, "", hug, "a", "b"), "a": sized(document.Rectangle{}, "", ""), "b": sized(document.Ellipse{}, "", fill)}, &document.UnsizedError{Parent: "card", Child: "b", Side: document.Height}},
		"直角の向きで、どれも決まらない幅":  {map[document.ElementID]document.Element{"card": sized(column, hug, "", "a", "b"), "a": sized(document.Rectangle{}, fill, ""), "b": sized(document.Rectangle{}, fill, "")}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Width}},
		"直角の向きで、どれも決まらない高さ": {map[document.ElementID]document.Element{"card": sized(across, "", hug, "a"), "a": sized(document.Rectangle{}, "", fill)}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Height}},
		"直角の向きで、1 つが決まる幅":   {map[document.ElementID]document.Element{"card": sized(column, hug, "", "a", "b"), "a": sized(document.Rectangle{}, fill, ""), "b": sized(text, fill, "")}, nil},
		"直角の向きで、1 つが決まる高さ":  {map[document.ElementID]document.Element{"card": sized(across, "", hug, "a", "b"), "a": sized(document.Rectangle{}, "", fill), "b": sized(document.Rectangle{}, "", "")}, nil},
		"隣で高さが決まる列の中のすき間": {map[document.ElementID]document.Element{
			"card": sized(across, "", hug, "photo", "side"), "photo": sized(document.Rectangle{}, "", ""), "side": sized(column, fill, fill, "rest"), "rest": sized(document.Frame{}, "", fill),
		}, nil},
		"高さが決まらない列の中のすき間": {map[document.ElementID]document.Element{
			"card": sized(across, "", hug, "side"), "side": sized(column, "", fill, "title", "rest"), "title": sized(text, "", ""), "rest": sized(document.Frame{}, "", fill),
		}, &document.UnsizedError{Parent: "card", Child: "rest", Side: document.Height}},
		"自動配置でないフレーム": {map[document.ElementID]document.Element{"card": sized(column, hug, "", "a"), "a": sized(document.Frame{}, fill, "")}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Width}},
		"非表示の図形":      {map[document.ElementID]document.Element{"card": sized(column, hug, "", "a"), "a": hidden}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Width}},
		"離れた親": {map[document.ElementID]document.Element{
			"card": sized(column, hug, "", "row"), "row": sized(flow(document.Horizontal), fill, "", "a"), "a": sized(document.Line{}, fill, ""),
		}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Width}},
		"間の親が固定": {map[document.ElementID]document.Element{
			"card": sized(column, hug, "", "row"), "row": sized(flow(document.Horizontal), "", "", "a"), "a": sized(document.Line{}, fill, ""),
		}, nil},
		"グリッドで、1 つが決まる幅と高さ": {map[document.ElementID]document.Element{
			"card": sized(grid(2), hug, hug, "a", "b", "c"), "a": sized(document.Rectangle{}, fill, fill), "b": sized(document.Rectangle{}, fixed, fill), "c": sized(document.Rectangle{}, fill, fixed),
		}, nil},
		"グリッドで、どれも決まらない幅":  {map[document.ElementID]document.Element{"card": sized(grid(2), hug, hug, "a", "b"), "a": sized(document.Rectangle{}, fill, fixed), "b": sized(document.Rectangle{}, fill, fixed)}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Width}},
		"グリッドで、どれも決まらない高さ": {map[document.ElementID]document.Element{"card": sized(grid(2), hug, hug, "a", "b"), "a": sized(document.Rectangle{}, fixed, fill), "b": sized(document.Rectangle{}, fixed, fill)}, &document.UnsizedError{Parent: "card", Child: "a", Side: document.Height}},
		"内容に合わせる行の中のグリッド": {map[document.ElementID]document.Element{
			"card": sized(across, hug, "", "inner"), "inner": sized(grid(2), fill, "", "a", "b"), "a": sized(document.Rectangle{}, fill, ""), "b": sized(text, fill, ""),
		}, nil},
		"違う向き":        {map[document.ElementID]document.Element{"card": sized(column, hug, "", "a"), "a": sized(document.Rectangle{}, "", fill)}, nil},
		"親が固定":        {map[document.ElementID]document.Element{"card": sized(column, "", "", "a"), "a": sized(document.Rectangle{}, fill, fill)}, nil},
		"文字の自然な幅":     {map[document.ElementID]document.Element{"card": sized(column, hug, hug, "a"), "a": sized(text, fill, "")}, nil},
		"自動配置の自然な大きさ": {map[document.ElementID]document.Element{"card": sized(column, hug, hug, "row"), "row": sized(flow(document.Horizontal), fill, fill)}, nil},
	} {
		for _, wrap := range []bool{false, true} {
			for _, row := range c.elements {
				if frame, ok := row.Content.(document.Frame); ok && frame.Layout != nil {
					frame.Layout.Wrap = wrap
				}
			}
			_, err := document.New(within(c.elements, "card"))
			var got *document.UnsizedError
			errors.As(err, &got)
			if !reflect.DeepEqual(got, c.want) || c.want == nil && err != nil {
				t.Errorf("%s、折り返し %v = %v, want %v", name, wrap, err, c.want)
			}
		}
	}
}

func TestSizesAreCheckedAfterAllOperations(t *testing.T) {
	contents := within(map[document.ElementID]document.Element{
		"card":  sized(flow(document.Vertical), document.HugContent, "", "title", "row"),
		"title": sized(document.Text{FontSize: document.Direct(16.0)}, "", ""),
		"row":   sized(document.Rectangle{}, document.FillParent, ""),
		"free":  sized(document.Frame{}, "", ""),
	}, "card", "free")
	drop := func(id document.ElementID) document.Operation { return document.DeleteElements{IDs: ids{id}} }
	out := func(id document.ElementID) document.Operation {
		return document.MoveElements{IDs: ids{id}, Parent: document.InPage("page1")}
	}
	for name, operations := range map[string][]document.Operation{
		"消す": {drop("title"), drop("row")}, "逆の順番で消す": {drop("row"), drop("title")},
		"外へ出す": {out("title"), out("row")}, "逆の順番で外へ出す": {out("row"), out("title")},
	} {
		if got := apply(t, contents, operations...).Elements["card"]; len(got.Children) != 0 {
			t.Errorf("%s: 中に残った要素 = %q, want なし", name, got.Children)
		}
	}
	for name, operations := range map[string][]document.Operation{
		"最後の操作": {rename(contents, "free", "空き"), drop("title")}, "途中の操作": {out("title"), rename(contents, "free", "空き")},
	} {
		doc := open(t, contents)
		_, _, err := doc.Apply(operations...)
		var got *document.UnsizedError
		if want := (document.UnsizedError{Parent: "card", Child: "row", Side: document.Width}); !errors.As(err, &got) || *got != want {
			t.Errorf("%sで決まらなくなった大きさ = %v, want %v", name, err, &want)
		}
		if !reflect.DeepEqual(doc.Contents(), contents) {
			t.Errorf("%s: 断った後に、文書が変わった", name)
		}
	}
}

func TestElementsWithoutLengthDoNotDecideTheSize(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	const refused, seen, decided = 0.0, 300.0, 10.0
	type elements = map[document.ElementID]document.Element
	shape, line, group := document.Rectangle{}, document.Line{}, document.Group{}
	text, button := document.Text{FontSize: document.Direct(16.0)}, document.Instance{Component: "button", Choice: []string{"通常"}}
	for side, direction := range map[document.Side]document.Direction{document.Width: document.Vertical, document.Height: document.Horizontal} {
		by := func(content document.Content, sizing document.Sizing, length float64, children ...document.ElementID) document.Element {
			row := sized(content, "", "", children...)
			if side == document.Width {
				row.WidthBy, row.Width = sizing, length
			} else {
				row.HeightBy, row.Height = sizing, length
			}
			return row
		}
		apart, far, hidden := by(line, fixed, 0), by(group, fixed, 0, "deep"), by(shape, fixed, 10)
		hidden.Hidden = true
		if side == document.Width {
			apart.X, far.X = 20, 20
		} else {
			apart.Y, far.Y = 20, 20
		}
		for name, c := range map[string]struct {
			beside elements
			want   float64
		}{
			"線":        {elements{"line": by(line, fixed, 0)}, refused},
			"四角形":      {elements{"line": by(shape, fixed, 0)}, refused},
			"線だけのグループ": {elements{"line": by(group, fixed, 0, "part"), "part": apart}, refused},
			"まっすぐなパス":  {elements{"line": by(document.Path{Points: []document.Vertex{{}, {}}}, fixed, 0)}, refused},
			"線だけの共通部品": {elements{"line": by(button, fixed, 0), "panel": by(group, fixed, 0, "label", "circle", "rule", "star", "logo"), "label": by(line, fixed, 0), "circle": by(line, fixed, 0), "rule": by(line, fixed, 0), "star": by(line, fixed, 0), "logo": by(line, fixed, 0), "button": by(shape, fixed, 10)}, refused},
			"線だけの行":    {elements{"line": by(flow(direction), fill, 10, "part"), "part": apart}, seen},
			"線と非表示の図形のグループ": {elements{"line": by(group, fixed, 0, "part", "last"), "part": apart, "last": hidden}, seen},
			"長さのある図形":       {elements{"line": by(shape, fixed, 10)}, decided},
			"文字":            {elements{"line": by(text, fixed, 0)}, decided},
			"共通部品":          {elements{"line": by(button, fixed, 0)}, decided},
			"内容に合わせる行":      {elements{"line": by(flow(direction), hug, 0, "part"), "part": by(shape, fixed, 10)}, decided},
			"中身のある、親に合わせる行": {elements{"line": by(flow(direction), fill, 0, "part"), "part": by(shape, fixed, 10)}, decided},
			"線と図形のグループ":     {elements{"line": by(group, fixed, 0, "part", "last"), "part": apart, "last": by(shape, fixed, 10)}, decided},
			"線と、離れたグループの線":  {elements{"line": by(group, fixed, 0, "part", "last"), "part": by(line, fixed, 0), "last": far, "deep": by(line, fixed, 0)}, decided},
		} {
			contentsWith := func(sizing document.Sizing, children ...document.ElementID) document.Contents {
				rows := elements{"card": by(flow(direction), sizing, decided, append(children, "line", "rest")...), "rest": by(shape, fill, 0)}
				for _, child := range children {
					rows[child] = by(shape, fixed, 10)
				}
				maps.Copy(rows, c.beside)
				return within(rows, "card")
			}
			check := func(action string, contents document.Contents, want float64, child document.ElementID, operation document.Operation) {
				t.Helper()
				after, _, err := open(t, contents).Apply(document.LaidOut{"card": {Width: seen, Height: seen}}, operation)
				if want == refused {
					var got *document.UnsizedError
					if want := (document.UnsizedError{Parent: "card", Child: child, Side: side}); !errors.As(err, &got) || *got != want {
						t.Errorf("%sの隣で%s = %v, want %v", name, action, err, &want)
					}
					return
				}
				if err != nil {
					t.Errorf("%sの隣で%s = %v, want 断らない", name, action, err)
					return
				}
				card := after.Contents().Elements["card"]
				if got := map[document.Side]float64{document.Width: card.Width, document.Height: card.Height}[side]; got != want {
					t.Errorf("%sの隣で%s: 親の %s = %v, want %v", name, action, side, got, want)
				}
			}
			full, bare := contentsWith(hug, "box"), contentsWith(fixed)
			hide := document.UpdateElement{ID: "box", Attributes: attributes(full, "box", func(a *document.Attributes) { a.Hidden = true })}
			hugged := document.UpdateElement{ID: "card", Attributes: by(bare.Elements["card"].Content, hug, seen).Attributes}
			check("消す", full, c.want, "rest", document.DeleteElements{IDs: ids{"box"}})
			check("外へ出す", full, c.want, "rest", document.MoveElements{IDs: ids{"box"}, Parent: document.InPage("page1")})
			check("長さを 0 にする", full, c.want, "rest", document.UpdateElement{ID: "box", Attributes: by(shape, fixed, 0).Attributes})
			check("親に合わせる", full, c.want, "box", document.UpdateElement{ID: "box", Attributes: by(shape, fill, 10).Attributes})
			if c.want == refused {
				check("隠す", full, seen, "", hide)
				check("親を内容に合わせる", bare, refused, "rest", hugged)
			} else {
				check("隠す", full, c.want, "", hide)
				check("親を内容に合わせる", bare, seen, "", hugged)
			}
		}
	}
}

func laidOut() (document.Contents, document.LaidOut) {
	contents := within(map[document.ElementID]document.Element{
		"card":  sized(flow(document.Vertical), document.HugContent, document.HugContent, "title", "row", "badge", "group"),
		"title": sized(document.Text{FontSize: document.Direct(16.0)}, document.FillParent, ""),
		"row":   sized(flow(document.Horizontal), document.FillParent, "", "order"),
		"badge": sized(flow(document.Horizontal), document.HugContent, document.HugContent),
		"order": sized(document.Rectangle{}, "", document.FillParent),
		"group": sized(document.Group{}, "", "", "part"),
		"part":  sized(document.Rectangle{}, "", ""),
		"free":  sized(document.Frame{}, "", ""),
	}, "card", "free")
	return contents, document.LaidOut{
		"card": {X: 30, Y: 40, Width: 320, Height: 200}, "title": {X: 16, Y: 17, Width: 288, Height: 24}, "row": {X: 16, Y: 49, Width: 288, Height: 40},
		"order": {X: 3, Y: 4, Width: 282, Height: 32}, "badge": {X: 16, Y: 95, Width: 0, Height: 0}, "group": {X: 16, Y: 97},
	}
}

func placed(content document.Content, x, y, width, height float64, children ...document.ElementID) document.Element {
	return document.Element{Attributes: document.Attributes{X: x, Y: y, Width: width, Height: height, Content: content}, Children: children}
}

func addLayout(contents document.Contents, id document.ElementID, direction document.Direction) document.UpdateElement {
	return document.UpdateElement{ID: id, Attributes: attributes(contents, id, func(a *document.Attributes) { a.Content = flow(direction) })}
}

func TestAddingTheLayoutKeepsTheOrderOnScreen(t *testing.T) {
	type elements = map[document.ElementID]document.Element
	shape, group := document.Rectangle{}, document.Group{}
	away := func(row document.Element) document.Element {
		row.Hidden = true
		return row
	}
	fixed := func(row document.Element) document.Element {
		row.Locked = true
		return row
	}
	button := sample().Elements["button"].Content
	hug := placed(flow(document.Vertical), 100, 0, 50, 10)
	hug.HeightBy = document.HugContent
	for name, c := range map[string]struct {
		elements   elements
		back, want ids
	}{
		"縦に離れた要素":                    {elements{"a": placed(shape, 50, 0, 40, 40), "b": placed(shape, 0, 60, 40, 40), "c": placed(shape, 20, 120, 40, 40)}, ids{"c", "a", "b"}, ids{"a", "b", "c"}},
		"上端が同じで、高さの違う要素":             {elements{"a": placed(shape, 0, 10, 40, 20), "b": placed(shape, 60, 10, 40, 90), "c": placed(shape, 120, 10, 40, 40)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"位置が同じ要素は、重なり順":              {elements{"a": placed(shape, 0, 60, 40, 40), "b": placed(shape, 0, 60, 90, 90), "c": placed(shape, 0, 0, 40, 40)}, ids{"b", "a", "c"}, ids{"c", "b", "a"}},
		"少しずれた横一列":                   {elements{"a": placed(shape, 0, 12, 40, 40), "b": placed(shape, 60, 10, 40, 40), "c": placed(shape, 120, 11, 40, 40)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"下で揃えた、高さの違う横一列":             {elements{"a": placed(shape, 10, 80, 30, 30), "b": placed(shape, 50, 50, 30, 60), "c": placed(shape, 90, 20, 30, 90), "d": placed(shape, 130, 65, 30, 45)}, ids{"d", "c", "b", "a"}, ids{"a", "b", "c", "d"}},
		"上端が少し低い、背の高い要素から始まる横一列":     {elements{"a": placed(shape, 10, 11, 60, 100), "b": placed(shape, 90, 10, 60, 40)}, ids{"b", "a"}, ids{"a", "b"}},
		"印が 2 行の中央にある":               {elements{"a": placed(shape, 10, 24, 24, 24), "b": placed(shape, 50, 10, 90, 24), "c": placed(shape, 50, 42, 90, 24)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"画像が題より少し低い":                 {elements{"a": placed(shape, 0, 2, 80, 80), "b": placed(shape, 100, 0, 100, 20), "c": placed(shape, 100, 30, 100, 20)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"画像が題と説明の右にある":               {elements{"a": placed(shape, 0, 0, 100, 20), "b": placed(shape, 0, 30, 100, 20), "c": placed(shape, 120, 2, 80, 80)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"2 列の格子は、行ごと":                {elements{"a": placed(shape, 0, 0, 40, 60), "b": placed(shape, 60, 0, 40, 40), "c": placed(shape, 0, 70, 40, 30), "d": placed(shape, 60, 70, 40, 50)}, ids{"d", "c", "b", "a"}, ids{"a", "b", "c", "d"}},
		"左に縦の 3 つ、右に背の高い 1 つ":        {elements{"a": placed(shape, 0, 0, 40, 40), "b": placed(shape, 0, 60, 40, 40), "c": placed(shape, 0, 120, 40, 40), "d": placed(shape, 200, 0, 90, 200)}, ids{"d", "c", "b", "a"}, ids{"a", "b", "c", "d"}},
		"高さが重なり合う 2 列は、列ごと":          {elements{"a": placed(shape, 0, 0, 40, 100), "b": placed(shape, 0, 110, 40, 40), "c": placed(shape, 60, 0, 40, 60), "d": placed(shape, 60, 70, 40, 60)}, ids{"a", "c", "d", "b"}, ids{"a", "b", "c", "d"}},
		"背景の上の、縦の要素":                 {elements{"a": placed(shape, 0, 0, 300, 200), "b": placed(shape, 100, 20, 90, 20), "c": placed(shape, 0, 90, 90, 20)}, ids{"a", "c", "b"}, ids{"a", "b", "c"}},
		"背景の上の、ずれた横一列":               {elements{"a": placed(shape, 0, 0, 300, 200), "b": placed(shape, 20, 42, 60, 40), "c": placed(shape, 150, 40, 60, 40), "d": placed(shape, 20, 120, 60, 40)}, ids{"a", "c", "b", "d"}, ids{"a", "b", "c", "d"}},
		"背景の上の、画像と 2 行":              {elements{"a": placed(shape, 0, 0, 300, 200), "b": placed(shape, 10, 12, 80, 80), "c": placed(shape, 110, 10, 100, 20), "d": placed(shape, 110, 40, 100, 20)}, ids{"d", "c", "b", "a"}, ids{"a", "b", "c", "d"}},
		"上端が同じで、重なる要素は、左から右":         {elements{"a": placed(shape, 0, 0, 100, 90), "b": placed(shape, 50, 0, 100, 100)}, ids{"b", "a"}, ids{"a", "b"}},
		"斜めに重ねた要素は、上から下":             {elements{"a": placed(shape, 10, 0, 100, 100), "b": placed(shape, 0, 10, 100, 100)}, ids{"b", "a"}, ids{"a", "b"}},
		"少し重なる縦の列":                   {elements{"a": placed(shape, 0, 0, 40, 40), "b": placed(shape, 20, 35, 40, 40), "c": placed(shape, 0, 70, 40, 40)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"少し重なる横一列":                   {elements{"a": placed(shape, 0, 10, 40, 40), "b": placed(shape, 39, 10, 40, 40), "c": placed(shape, 78, 10, 40, 40)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"1 px 重なり、上下にもずれた横一列":        {elements{"a": placed(shape, 0, 12, 40, 40), "b": placed(shape, 39, 10, 40, 40), "c": placed(shape, 78, 11, 40, 40)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"すき間のない格子の 1 つが、1 px 下がっている": {elements{"a": placed(shape, 10, 11, 50, 40), "b": placed(shape, 60, 10, 50, 40), "c": placed(shape, 10, 50, 50, 40), "d": placed(shape, 60, 50, 50, 40)}, ids{"d", "c", "b", "a"}, ids{"a", "b", "c", "d"}},
		"2 px 重なる印は、題と説明の間に入れない":     {elements{"a": placed(shape, 10, 22, 24, 24), "b": placed(shape, 50, 0, 90, 24), "c": placed(shape, 50, 28, 90, 40)}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"共通部品は、見えている中身の枠で比べる":        {elements{"a": placed(shape, 0, 100, 40, 40), "b": placed(button, 60, 0, 0, 0)}, ids{"b", "a"}, ids{"a", "b"}},
		"小数の位置で、ちょうど 1 px 重なる要素":     {elements{"a": placed(shape, 60, 0.1, 40, 2.2), "b": placed(shape, 0, 1.3, 40, 40)}, ids{"b", "a"}, ids{"a", "b"}},
		"非表示とロック中の要素":                {elements{"a": placed(shape, 0, 0, 40, 40), "b": away(placed(shape, 0, 60, 40, 40)), "c": fixed(placed(shape, 0, 120, 40, 40)), "d": placed(shape, 0, 180, 40, 40)}, ids{"c", "d", "b", "a"}, ids{"a", "b", "c", "d"}},
		"グループは、中身を囲む枠で比べる": {elements{
			"a": placed(shape, 0, 50, 40, 40), "b": placed(group, 0, 0, 0, 0, "part", "gone"), "part": placed(shape, 0, 100, 40, 40), "gone": away(placed(shape, 0, 0, 40, 40)),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"グループは、図形からはみ出た中身も囲む": {elements{
			"a": placed(group, 0, 0, 0, 0, "part"), "part": placed(shape, 0, 100, 40, 40, "over"), "over": placed(shape, 0, -100, 40, 40), "b": placed(shape, 0, 50, 40, 40),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"グループは、フレームからはみ出た中身を囲まない": {elements{
			"a": placed(shape, 0, 50, 40, 40), "b": placed(group, 0, 0, 0, 0, "part"), "part": placed(document.Frame{}, 0, 100, 40, 40, "over"), "over": placed(shape, 0, -100, 40, 40),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"グループの枠は、離れた中身の全部を囲む": {elements{
			"a": placed(shape, 0, 20, 40, 20), "b": placed(group, 60, 0, 0, 0, "top", "low"), "top": placed(shape, 0, 0, 10, 10), "low": placed(shape, 0, 60, 10, 10),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"共通部品の枠は、離れた中身の全部を囲む": {elements{
			"a": placed(shape, 0, 20, 40, 20), "b": placed(button, 60, 0, 0, 0),
			"root": placed(group, 0, 0, 0, 0, "panel", "top", "low"), "panel": away(sample().Elements["panel"]), "top": placed(shape, 0, 0, 10, 10), "low": placed(shape, 0, 60, 10, 10),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"共通部品の中の、変えて長くした文字は、原本の文字の大きさで比べる": {elements{
			"a": placed(document.Instance{Component: "button", Choice: []string{"通常"}, Texts: map[document.TextRole]string{"long": "一行目\n二行目\n三行目"}}, 60, 0, 0, 0), "b": placed(shape, 0, 30, 40, 40),
			"root": placed(group, 0, 0, 0, 0, "panel", "words"), "panel": away(sample().Elements["panel"]), "words": placed(document.Text{Text: "原本", Role: "long"}, 0, 0, 24, 24),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"図形は、はみ出た中身を数えない": {elements{
			"a": placed(shape, 0, 50, 40, 40), "b": placed(shape, 0, 100, 40, 40, "over"), "over": placed(shape, 0, -100, 40, 40),
		}, ids{"b", "a"}, ids{"a", "b"}},
		"中身がすべて非表示のグループは、グループの位置で比べる": {elements{
			"a": placed(shape, 0, 0, 40, 40), "b": placed(group, 0, 60, 0, 0, "gone"), "gone": away(placed(shape, 0, 0, 40, 40)), "c": placed(shape, 0, 120, 40, 40),
		}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"中身がすべて非表示の共通部品は、部品の位置で比べる": {elements{
			"a": placed(shape, 0, 0, 40, 40), "b": placed(button, 0, 60, 0, 0), "root": placed(group, 0, 0, 0, 0, "panel"), "panel": away(sample().Elements["panel"]), "c": placed(shape, 0, 120, 40, 40),
		}, ids{"c", "b", "a"}, ids{"a", "b", "c"}},
		"小数の位置が同じグループと要素は、重なり順": {elements{
			"a": placed(group, 0, 0.1, 0, 0, "part"), "part": placed(shape, 0, 0.2, 40, 40), "b": placed(shape, 0, 0.3, 40, 40),
		}, ids{"a", "b"}, ids{"a", "b"}},
		"内容に合わせるフレームは、画面の大きさで比べる": {elements{"a": hug, "b": placed(shape, 0, 50, 50, 10)}, ids{"a", "b"}, ids{"b", "a"}},
		"1 つ": {elements{"a": placed(shape, 0, 60, 40, 40)}, ids{"a"}, ids{"a"}},
		"なし":  {elements{}, nil, nil},
	} {
		for _, direction := range []document.Direction{document.Vertical, document.Horizontal} {
			elements, laid := elements{"card": placed(document.Frame{}, 0, 0, 400, 400, c.back...)}, document.LaidOut{"a": {X: 100, Width: 50, Height: 200}}
			for id, row := range c.elements {
				elements[id] = row
			}
			if direction == document.Horizontal {
				for id, row := range elements {
					row.X, row.Y, row.Width, row.Height, row.WidthBy, row.HeightBy = row.Y, row.X, row.Height, row.Width, row.HeightBy, row.WidthBy
					elements[id] = row
				}
				laid["a"] = document.Rect{Y: 100, Width: 200, Height: 50}
			}
			contents := within(elements, "card")
			before := open(t, contents)
			operations := []document.Operation{addLayout(contents, "card", direction)}
			if c.elements["a"].HeightBy == document.HugContent {
				operations = append([]document.Operation{laid}, operations...)
			}
			after, patch, err := before.Apply(operations...)
			if err != nil {
				t.Fatal(err)
			}
			want := within(elements, "card")
			card := want.Elements["card"]
			card.Content, card.Children = flow(direction), c.want
			want.Elements["card"] = card
			if got := after.Contents(); !reflect.DeepEqual(got, want) {
				t.Errorf("%s（%s）: %q, want %q", name, direction, got.Elements["card"].Children, c.want)
			}
			if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), contents) {
				t.Errorf("%s（%s）: 1 回取り消した後 = %q, %v, want %q", name, direction, undone.Contents().Elements["card"].Children, err, c.back)
			}
		}
	}
}

func TestAddingTheLayoutToABrokenReferenceIsRefused(t *testing.T) {
	contents := within(map[document.ElementID]document.Element{
		"card": placed(document.Frame{}, 0, 0, 400, 400, "part"), "part": placed(sample().Elements["button"].Content, 0, 0, 0, 0),
	}, "card")
	for _, broken := range []document.Instance{{Component: "missing", Choice: []string{"通常"}}, {Component: "button", Choice: []string{"ない"}}} {
		change := document.UpdateElement{ID: "part", Attributes: attributes(contents, "part", func(a *document.Attributes) { a.Content = broken })}
		refuse(t, contents, document.ErrReference, 0, document.UpdateElements{change, addLayout(contents, "card", document.Vertical)})
	}
}

func TestOnlyAddingTheLayoutReordersElements(t *testing.T) {
	shape := document.Rectangle{}
	elements := func(outer, inner document.Content) document.Contents {
		return within(map[document.ElementID]document.Element{
			"card": placed(outer, 0, 0, 400, 400, "low", "inner"), "low": placed(shape, 0, 200, 40, 40), "inner": placed(inner, 0, 0, 100, 100, "right", "left"),
			"right": placed(shape, 60, 0, 40, 40), "left": placed(shape, 0, 0, 40, 40),
		}, "card")
	}
	column, plain := flow(document.Vertical), document.Frame{}
	order := func(contents document.Contents) [2]ids {
		return [2]ids{contents.Elements["card"].Children, contents.Elements["inner"].Children}
	}
	kept, outside, both := [2]ids{{"low", "inner"}, {"right", "left"}}, [2]ids{{"inner", "low"}, {"right", "left"}}, [2]ids{{"inner", "low"}, {"left", "right"}}
	for name, c := range map[string]struct {
		contents   document.Contents
		operations func(document.Contents) []document.Operation
		want       [2]ids
	}{
		"外だけに付ける": {elements(plain, plain), func(now document.Contents) []document.Operation {
			return []document.Operation{addLayout(now, "card", document.Vertical)}
		}, outside},
		"中と外に一緒に付ける": {elements(plain, plain), func(now document.Contents) []document.Operation {
			return []document.Operation{document.UpdateElements{addLayout(now, "card", document.Vertical), addLayout(now, "inner", document.Vertical)}}
		}, both},
		"位置を変えるのと一緒に付ける": {elements(plain, plain), func(now document.Contents) []document.Operation {
			moved := document.UpdateElement{ID: "low", Attributes: attributes(now, "low", func(a *document.Attributes) { a.Y = -100 })}
			return []document.Operation{document.UpdateElements{addLayout(now, "card", document.Vertical), moved}}
		}, kept},
		"付いているフレームの向きを変える": {elements(column, column), func(now document.Contents) []document.Operation {
			return []document.Operation{document.UpdateElements{addLayout(now, "card", document.Horizontal), addLayout(now, "inner", document.Horizontal)}}
		}, kept},
		"外す": {elements(column, column), func(now document.Contents) []document.Operation {
			return []document.Operation{document.UpdateElement{ID: "card", Attributes: attributes(now, "card", func(a *document.Attributes) { a.Content = plain })}}
		}, kept},
		"名前を変える": {elements(plain, plain), func(now document.Contents) []document.Operation {
			return []document.Operation{rename(now, "card", "カード")}
		}, kept},
	} {
		if got := order(apply(t, c.contents, c.operations(c.contents)...)); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

func rectOf(row document.Element) document.Rect {
	return document.Rect{X: row.X, Y: row.Y, Width: row.Width, Height: row.Height}
}

func TestElementsLeavingTheirParentKeepTheLaidOutPlace(t *testing.T) {
	contents, laid := laidOut()
	for name, c := range map[string]struct {
		operation document.Operation
		id        document.ElementID
		want      document.Rect
	}{
		"ページへ":         {document.MoveElements{IDs: ids{"order"}, Parent: document.InPage("page1")}, "order", document.Rect{X: 49, Y: 93, Width: 282, Height: 32}},
		"別のフレームへ":      {document.MoveElements{IDs: ids{"title"}, Parent: document.InElement("free")}, "title", document.Rect{X: 46, Y: 57, Width: 288, Height: 24}},
		"別の自動配置へ":      {document.MoveElements{IDs: ids{"title"}, Parent: document.InElement("row")}, "title", document.Rect{X: 0, Y: -32, Width: 288, Height: 24}},
		"動かしていない要素の中へ": {document.MoveElements{IDs: ids{"free"}, Parent: document.InElement("group")}, "free", document.Rect{X: -46, Y: -137, Width: 10, Height: 10}},
		"グループへ":        {document.GroupElements{IDs: ids{"title", "row"}, As: "new"}, "row", document.Rect{X: 0, Y: 32, Width: 288, Height: 40}},
		"できたグループ":      {document.GroupElements{IDs: ids{"title", "row"}, As: "new"}, "new", document.Rect{X: 16, Y: 17}},
		"グループの解除":      {document.UngroupElements{IDs: ids{"group"}}, "part", document.Rect{X: 16, Y: 97, Width: 10, Height: 10}},
	} {
		got := apply(t, contents, laid, c.operation).Elements[c.id]
		if rectOf(got) != c.want {
			t.Errorf("%s: %s = %+v, want %+v", name, c.id, rectOf(got), c.want)
		}
		if got.WidthBy == document.FillParent || got.HeightBy == document.FillParent {
			t.Errorf("%s: 親を移った %s が、「親に合わせる」のまま", name, c.id)
		}
	}
	if got := apply(t, contents, laid, document.MoveElements{IDs: ids{"order"}, Parent: document.InPage("page1")}).Elements["row"]; got.WidthBy != document.FillParent || rectOf(got) != rectOf(contents.Elements["row"]) {
		t.Errorf("動かしていない親 = %+v, want 変わらない", got)
	}
	reordered := apply(t, contents, laid, document.MoveElements{IDs: ids{"title"}, Parent: document.InElement("card"), Index: 2})
	if !reflect.DeepEqual(reordered.Elements["title"], contents.Elements["title"]) {
		t.Errorf("同じ親の中で並べ替えた要素 = %+v, want %+v", reordered.Elements["title"], contents.Elements["title"])
	}
}

func TestRemovingTheLayoutKeepsPlacesAndSizes(t *testing.T) {
	contents, laid := laidOut()
	contents = locked(contents, "title")
	remove := document.UpdateElement{ID: "card", Attributes: attributes(contents, "card", func(a *document.Attributes) { a.Content = document.Frame{} })}
	before := open(t, contents)
	after, patch, err := before.Apply(laid, remove)
	if err != nil {
		t.Fatal(err)
	}
	got := after.Contents().Elements
	for _, id := range (ids{"card", "title", "row", "badge", "group"}) {
		if rectOf(got[id]) != laid[id] {
			t.Errorf("%s = %+v, want 並んでいた位置と大きさ %+v", id, rectOf(got[id]), laid[id])
		}
	}
	for id, want := range map[document.ElementID][2]document.Sizing{"card": {}, "title": {}, "row": {}, "badge": {document.HugContent, document.HugContent}, "order": {document.Fixed, document.FillParent}} {
		if now := [2]document.Sizing{got[id].WidthBy, got[id].HeightBy}; now != want {
			t.Errorf("%s の大きさの決め方 = %q, want %q", id, now, want)
		}
	}
	if !reflect.DeepEqual(got["order"], contents.Elements["order"]) {
		t.Errorf("中の自動配置の子 = %+v, want 変わらない", got["order"])
	}
	if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), contents) {
		t.Errorf("1 回取り消した後 = %+v, %v, want 元の文書", undone.Contents(), err)
	}

	unchanged := apply(t, contents, laid, document.UpdateElement{ID: "card", Attributes: contents.Elements["card"].Attributes})
	if !reflect.DeepEqual(unchanged, contents) {
		t.Errorf("何も変えない変更の後 = %+v, want 変わらない", unchanged)
	}
}

func TestRemovingTheLayoutFixesHiddenElementsAtTheirOwnSize(t *testing.T) {
	contents, laid := laidOut()
	card, hidden := contents.Elements["card"], sized(document.Rectangle{}, document.FillParent, "")
	hidden.Hidden = true
	contents.Elements["away"] = hidden
	card.Children = append(card.Children, "away")
	contents.Elements["card"] = card
	remove := document.UpdateElement{ID: "card", Attributes: attributes(contents, "card", func(a *document.Attributes) { a.Content = document.Frame{} })}
	want := hidden
	want.WidthBy = document.Fixed
	if got := apply(t, contents, laid, remove).Elements["away"]; !reflect.DeepEqual(got, want) {
		t.Errorf("非表示の子 = %+v, want %+v", got.Attributes, want.Attributes)
	}
}

func TestRemovingNestedLayoutsTogetherKeepsPlacesAndSizes(t *testing.T) {
	contents, laid := laidOut()
	plain := func(a *document.Attributes) { a.Content = document.Frame{} }
	same := func(*document.Attributes) {}
	card := document.UpdateElement{ID: "card", Attributes: attributes(contents, "card", plain)}
	row := document.UpdateElement{ID: "row", Attributes: attributes(contents, "row", plain)}
	title := document.UpdateElement{ID: "title", Attributes: attributes(contents, "title", same)}
	for name, remove := range map[string]document.UpdateElements{"親が先": {card, row, title}, "子が先": {title, row, card}} {
		got := apply(t, contents, laid, remove).Elements
		for _, id := range (ids{"card", "title", "row", "order"}) {
			if rectOf(got[id]) != laid[id] || got[id].WidthBy != document.Fixed || got[id].HeightBy != document.Fixed {
				t.Errorf("%s: %s = %+v（%q、%q）, want 並んでいた位置と大きさの固定 %+v", name, id, rectOf(got[id]), got[id].WidthBy, got[id].HeightBy, laid[id])
			}
		}
	}
}

func TestRemovingTheLayoutFixesTheElementsAroundItOnlyWhenTheyWouldMove(t *testing.T) {
	const fixed, fill = document.Fixed, document.FillParent
	turned := map[document.Direction]document.Direction{document.Horizontal: document.Vertical, document.Vertical: document.Horizontal}
	for along, across := range turned {
		by := func(content document.Content, alongBy, acrossBy document.Sizing, children ...document.ElementID) document.Element {
			if along == document.Horizontal {
				return sized(content, alongBy, acrossBy, children...)
			}
			return sized(content, acrossBy, alongBy, children...)
		}
		hidden, locked := by(document.Rectangle{}, fill, fixed), by(document.Rectangle{}, fill, fixed)
		hidden.Hidden, locked.Locked = true, true
		inside := map[document.ElementID]document.Element{
			"main": by(flow(along), fill, fixed, "wrap", "distant"), "under": by(document.Rectangle{}, fixed, fill), "distant": by(document.Rectangle{}, fill, fixed),
			"wrap": by(wrapping(along), fill, fixed, "card", "beside", "box", "hidden", "locked"),
			"card": by(flow(across), fill, fixed, "row", "below"), "beside": by(flow(along), fill, fill), "box": by(document.Rectangle{}, fixed, fixed), "hidden": hidden, "locked": locked,
			"row": by(flow(along), fill, fixed, "inner", "next"), "below": by(document.Rectangle{}, fixed, fill),
			"inner": by(flow(across), fill, fill), "next": by(document.Rectangle{}, fill, fill),
		}
		around := map[document.ElementID][2]document.Sizing{"card": {}, "beside": {fixed, fill}, "locked": {}, "below": {}, "next": {fixed, fill}}
		farther := maps.Clone(around)
		farther["wrap"], farther["distant"] = [2]document.Sizing{}, [2]document.Sizing{}
		farthest := maps.Clone(farther)
		farthest["under"] = [2]document.Sizing{}
		nearer := maps.Clone(around)
		nearer["wrap"], nearer["distant"] = [2]document.Sizing{}, [2]document.Sizing{}
		for name, c := range map[string]struct {
			outermost document.Sizing
			freed     ids
			from      int
			want      map[document.ElementID][2]document.Sizing
		}{
			"どこから動かないかがわからない":           {fixed, ids{"inner"}, 0, around},
			"わからないまま、カードも一緒に外す":         {fixed, ids{"inner", "beside"}, 0, around},
			"わからず、一番外も中身で決まる":           {document.HugContent, ids{"inner"}, 0, farther},
			"1 段目から動かない":                {fixed, ids{"inner"}, 1, map[document.ElementID][2]document.Sizing{}},
			"2 段目から動かない":                {fixed, ids{"inner"}, 2, map[document.ElementID][2]document.Sizing{"next": {fixed, fill}}},
			"3 段目から動かない。隣のカードは、自分から数える": {fixed, ids{"inner", "beside"}, 3, nearer},
			"一番外より外の段から動かない":            {fixed, ids{"inner"}, 9, farthest},
		} {
			elements := maps.Clone(inside)
			elements["far"] = by(flow(across), c.outermost, fixed, "main", "under")
			laid := document.LaidOut{}
			for i, id := range slices.Sorted(maps.Keys(elements)) {
				laid[id] = document.Rect{X: float64(i), Y: float64(i + 10), Width: float64(i + 100), Height: float64(i + 200)}
			}
			contents, want := within(elements, "far"), within(elements, "far")
			var remove document.UpdateElements
			sizings := maps.Clone(c.want)
			for _, id := range c.freed {
				plain := attributes(contents, id, func(a *document.Attributes) { a.Content = document.Frame{} })
				remove = append(remove, document.UpdateElement{ID: id, Attributes: plain, StaysFrom: c.from})
				want.Elements[id], sizings[id] = document.Element{Attributes: plain}, [2]document.Sizing{}
			}
			for id, sizing := range sizings {
				row, at := want.Elements[id], laid[id]
				row.X, row.Y, row.Width, row.Height = at.X, at.Y, at.Width, at.Height
				is := by(nil, sizing[0], sizing[1])
				row.WidthBy, row.HeightBy = is.WidthBy, is.HeightBy
				want.Elements[id] = row
			}
			for range remove {
				remove = append(remove[1:], remove[0])
				after, patch, err := open(t, contents).Apply(maps.Clone(laid), remove)
				if err != nil {
					t.Fatal(err)
				}
				for id := range elements {
					if got := after.Contents().Elements[id]; !reflect.DeepEqual(got, want.Elements[id]) {
						t.Errorf("%s、%s（%s から）: %s = %+v, want %+v", along, name, remove[0].ID, id, got.Attributes, want.Elements[id].Attributes)
					}
				}
				if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), contents) {
					t.Errorf("%s、%s: 1 回取り消した後 = %+v, %v, want 元の文書", along, name, undone.Contents(), err)
				}
			}
		}
	}
}

func TestRemovingTheLayoutInsideAGridFixesOnlyTheRowInsideIt(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	wrapped := grid(2)
	wrapped.Layout.Wrap = true
	for name, card := range map[string]document.Element{
		"固定のグリッド":           sized(grid(2), fixed, fixed, "a", "b", "c"),
		"内容に合わせるグリッド":       sized(grid(2), hug, hug, "a", "b", "c"),
		"折り返しの設定が残る固定のグリッド": sized(wrapped, fixed, fixed, "a", "b", "c"),
	} {
		contents := within(map[document.ElementID]document.Element{
			"card": card, "b": sized(document.Rectangle{}, fill, fill), "c": sized(document.Rectangle{}, fixed, fixed),
			"a":     sized(flow(document.Vertical), fill, fill, "inner", "beside"),
			"inner": sized(flow(document.Horizontal), fill, fill), "beside": sized(document.Rectangle{}, fill, fill),
		}, "card")
		laid := document.LaidOut{"inner": {Width: 145, Height: 100}, "beside": {Y: 100, Width: 145, Height: 20}, "a": {Width: 145, Height: 130}, "b": {X: 155, Width: 145, Height: 130}}
		remove := document.UpdateElement{ID: "inner", Attributes: attributes(contents, "inner", func(a *document.Attributes) { a.Content = document.Frame{} })}
		got := apply(t, contents, laid, document.UpdateElements{remove}).Elements
		beside := sized(document.Rectangle{}, fill, fixed)
		beside.X, beside.Y, beside.Width, beside.Height = 0, 100, 145, 20
		for id, want := range map[document.ElementID]document.Element{"beside": beside, "card": card, "a": contents.Elements["a"], "b": contents.Elements["b"]} {
			if !reflect.DeepEqual(got[id], want) {
				t.Errorf("%s: %s = %+v, want %+v", name, id, got[id].Attributes, want.Attributes)
			}
		}
	}
}

func TestRemovingTheLayoutFixesTheElementBesideItWhenTheParentHugsThem(t *testing.T) {
	const fill, hug = document.FillParent, document.HugContent
	for along, by := range map[document.Direction]func(width, height document.Sizing) (document.Sizing, document.Sizing){
		document.Horizontal: func(width, height document.Sizing) (document.Sizing, document.Sizing) { return width, height },
		document.Vertical:   func(width, height document.Sizing) (document.Sizing, document.Sizing) { return height, width },
	} {
		width, height := by(fill, "")
		child, parent := sized(flow(along), width, height), sized(flow(along), hug, hug, "inner", "beside")
		contents := within(map[document.ElementID]document.Element{"card": parent, "inner": child, "beside": child}, "card")
		remove := document.UpdateElement{ID: "inner", Attributes: attributes(contents, "inner", func(a *document.Attributes) { a.Content = document.Frame{} })}
		at := document.Rect{X: 200, Y: 3, Width: 201, Height: 41}
		after, _, err := open(t, contents).Apply(document.LaidOut{"beside": at}, document.UpdateElements{remove})
		if err != nil {
			t.Fatal(err)
		}
		want := child
		want.X, want.Y, want.Width, want.Height, want.WidthBy, want.HeightBy = at.X, at.Y, at.Width, at.Height, document.Fixed, document.Fixed
		if got := after.Contents().Elements["beside"]; !reflect.DeepEqual(got, want) {
			t.Errorf("%s: 隣 = %+v, want 見えていた大きさの固定 %+v", along, got.Attributes, want.Attributes)
		}
	}
}

func TestGroupingFixesTheElementsAroundItOnlyWhenTheyWouldMove(t *testing.T) {
	const fixed, fill = document.Fixed, document.FillParent
	for along, across := range map[document.Direction]document.Direction{document.Horizontal: document.Vertical, document.Vertical: document.Horizontal} {
		by := func(content document.Content, alongBy, acrossBy document.Sizing, children ...document.ElementID) document.Element {
			if along == document.Horizontal {
				return sized(content, alongBy, acrossBy, children...)
			}
			return sized(content, acrossBy, alongBy, children...)
		}
		shape := document.Rectangle{}
		hidden, locked := by(shape, fill, fixed), by(shape, fill, fixed)
		hidden.Hidden, locked.Locked = true, true
		contents := within(map[document.ElementID]document.Element{
			"wrap": by(wrapping(along), fixed, fixed, "card", "beside", "hidden", "locked"),
			"card": by(flow(across), fill, fixed, "row", "under"), "under": by(shape, fixed, fixed), "beside": by(shape, fill, fill), "hidden": hidden, "locked": locked,
			"row": by(flow(along), fill, fixed, "first", "second", "next"), "first": by(shape, fill, fill), "second": by(shape, fill, fixed), "next": by(shape, fill, fill),
		}, "wrap")
		laid := document.LaidOut{}
		for i, id := range (ids{"card", "beside", "locked", "row", "first", "second", "next"}) {
			laid[id] = document.Rect{X: float64(i), Y: float64(i + 10), Width: float64(i + 100), Height: float64(i + 200)}
		}
		together := ids{"first", "second"}
		for name, c := range map[string]struct {
			operation document.GroupElements
			fixed     ids
		}{
			"親の違う要素":          {document.GroupElements{IDs: ids{"first", "under"}}, nil},
			"親の違う要素を、逆の順で選ぶ":  {document.GroupElements{IDs: ids{"under", "first"}}, nil},
			"どこから動かないかがわからない": {document.GroupElements{IDs: together}, ids{"next", "card", "beside", "locked"}},
			"1 段目から動かない":      {document.GroupElements{IDs: together, StaysFrom: 1}, nil},
			"2 段目から動かない":      {document.GroupElements{IDs: together, StaysFrom: 2}, ids{"next"}},
			"4 段目から動かない":      {document.GroupElements{IDs: together, StaysFrom: 4}, ids{"next", "card", "beside", "locked"}},
		} {
			c.operation.As = "new"
			after, patch, err := open(t, contents).Apply(maps.Clone(laid), c.operation)
			if err != nil {
				t.Fatal(err)
			}
			for _, id := range (ids{"next", "row", "card", "beside", "locked", "hidden"}) {
				want := contents.Elements[id]
				if slices.Contains(c.fixed, id) {
					want.X, want.Y, want.Width, want.Height = laid[id].X, laid[id].Y, laid[id].Width, laid[id].Height
					sizing := by(nil, fixed, map[bool]document.Sizing{true: fill}[id == "next" || id == "beside"])
					want.WidthBy, want.HeightBy = sizing.WidthBy, sizing.HeightBy
				}
				if got := after.Contents().Elements[id].Attributes; !reflect.DeepEqual(got, want.Attributes) {
					t.Errorf("%s、%s: %s = %+v, want %+v", along, name, id, got, want.Attributes)
				}
			}
			if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), contents) {
				t.Errorf("%s、%s: 1 回取り消した後 = %+v, %v, want 元の文書", along, name, undone.Contents(), err)
			}
			loosened, patch, err := after.Apply(maps.Clone(laid), document.UngroupElements{IDs: ids{"new"}})
			if err != nil {
				t.Fatal(err)
			}
			for _, id := range (ids{"next", "card", "beside", "locked", "hidden"}) {
				if got, want := loosened.Contents().Elements[id].Attributes, after.Contents().Elements[id].Attributes; !reflect.DeepEqual(got, want) {
					t.Errorf("%s、%s: 解いた後の %s = %+v, want 変わらない %+v", along, name, id, got, want)
				}
			}
			if undone, err := patch.Undo(loosened); err != nil || !reflect.DeepEqual(undone.Contents(), after.Contents()) {
				t.Errorf("%s、%s: 解いた後に 1 回取り消した後 = %+v, %v, want グループにした文書", along, name, undone.Contents(), err)
			}
		}
	}
}

func TestGroupingInsideAGridLeavesTheOtherCellsAlone(t *testing.T) {
	const fixed, fill = document.Fixed, document.FillParent
	shape := sized(document.Rectangle{}, fill, fill)
	contents := within(map[document.ElementID]document.Element{
		"wrap": sized(wrapping(document.Horizontal), fixed, fixed, "card", "beside"), "beside": shape,
		"card": sized(grid(2), fill, fill, "a", "b", "c"), "a": shape, "b": shape, "c": shape,
	}, "wrap")
	laid := document.LaidOut{}
	for i, id := range (ids{"card", "beside", "a", "b", "c"}) {
		laid[id] = document.Rect{X: float64(i), Y: float64(i + 10), Width: float64(i + 100), Height: float64(i + 200)}
	}
	for from, isFixed := range map[int]bool{0: true, 1: false, 2: false, 3: true} {
		got := apply(t, contents, laid, document.GroupElements{IDs: ids{"a", "b"}, As: "new", StaysFrom: from}).Elements
		for _, id := range (ids{"card", "beside", "c"}) {
			want := contents.Elements[id].Attributes
			if isFixed && id != "c" {
				want.X, want.Y, want.Width, want.Height, want.WidthBy = laid[id].X, laid[id].Y, laid[id].Width, laid[id].Height, fixed
			}
			if !reflect.DeepEqual(got[id].Attributes, want) {
				t.Errorf("%d 段目から動かない: %s = %+v, want %+v", from, id, got[id].Attributes, want)
			}
		}
	}
}

func TestChangedPlaceWinsOverTheLaidOutPlace(t *testing.T) {
	contents, laid := laidOut()
	moved := document.UpdateElement{ID: "title", Attributes: attributes(contents, "title", func(a *document.Attributes) { a.X, a.Y, a.Width, a.Height = 100, 200, 288, 24 })}
	got := apply(t, contents, laid, moved, document.MoveElements{IDs: ids{"title"}, Parent: document.InPage("page1")}).Elements["title"]
	if want := (document.Rect{X: 130, Y: 240, Width: 288, Height: 24}); rectOf(got) != want {
		t.Errorf("動かしてから外へ出した要素 = %+v, want %+v", rectOf(got), want)
	}
}

func TestEmptiedFrameKeepsItsLaidOutSize(t *testing.T) {
	const fixed, hug = document.Fixed, document.HugContent
	shape := sized(document.Rectangle{}, "", "")
	hidden := shape
	hidden.Hidden = true
	laid := document.LaidOut{"card": {X: 10, Y: 10, Width: 300, Height: 200}}
	drop := func(id document.ElementID) document.Operation { return document.DeleteElements{IDs: ids{id}} }
	out := func(to document.Parent, moved ...document.ElementID) document.Operation {
		return document.MoveElements{IDs: moved, Parent: to}
	}
	for _, by := range [][2]document.Sizing{{hug, hug}, {hug, fixed}, {fixed, hug}} {
		contents := within(map[document.ElementID]document.Element{
			"card": sized(flow(document.Vertical), by[0], by[1], "a", "group", "away"), "a": shape, "group": sized(document.Group{}, "", "", "part"), "part": shape,
			"away": hidden, "free": sized(document.Frame{}, "", ""),
		}, "card", "free")
		hide := func(id document.ElementID) document.Operation {
			return document.UpdateElement{ID: id, Attributes: attributes(contents, id, func(a *document.Attributes) { a.Hidden = true })}
		}
		emptied := contents.Elements["card"].Attributes
		if by[0] == hug {
			emptied.Width = 300
		}
		if by[1] == hug {
			emptied.Height = 200
		}
		for name, c := range map[string]struct {
			operations []document.Operation
			want       document.Attributes
		}{
			"消す":           {[]document.Operation{drop("a"), drop("group")}, emptied},
			"ページへ出す":       {[]document.Operation{out(document.InPage("page1"), "a", "group")}, emptied},
			"別のフレームへ移す":    {[]document.Operation{out(document.InElement("free"), "a", "group")}, emptied},
			"隠す":           {[]document.Operation{hide("a"), hide("group")}, emptied},
			"グループは中身だけを隠す": {[]document.Operation{hide("part"), drop("a")}, emptied},
			"1 つ残す":        {[]document.Operation{drop("a")}, contents.Elements["card"].Attributes},
			"フレームも消す":      {[]document.Operation{drop("card")}, document.Attributes{}},
		} {
			operations := append([]document.Operation{laid}, c.operations...)
			if got := apply(t, contents, operations...).Elements["card"].Attributes; !reflect.DeepEqual(got, c.want) {
				t.Errorf("%q: %s = %+v, want %+v", by, name, got, c.want)
			}
		}
	}
	added := document.CreateElement{ID: "new", Parent: document.InPage("page1"), Attributes: sized(flow(document.Vertical), hug, hug).Attributes}
	contents := within(map[document.ElementID]document.Element{})
	if got := apply(t, contents, document.LaidOut{"new": {}}, added).Elements["new"].Attributes; !reflect.DeepEqual(got, added.Attributes) {
		t.Errorf("一緒に作った要素 = %+v, want %+v", got, added.Attributes)
	}
}

func TestFrameKeepsItsLaidOutSizeWhenNothingDecidesIt(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	shape := sized(document.Rectangle{}, "", "")
	flat, hidden := shape, shape
	flat.Height, hidden.Hidden = 0, true
	text, image := sample().Elements["title"].Content, sample().Elements["photo"].Content
	row := flow(document.Horizontal)
	drop := func(document.Contents) []document.Operation {
		return []document.Operation{document.DeleteElements{IDs: ids{"a"}}}
	}
	out := func(document.Contents) []document.Operation {
		return []document.Operation{document.MoveElements{IDs: []document.ElementID{"a"}, Parent: document.InPage("page1")}}
	}
	change := func(id document.ElementID, change func(*document.Attributes)) func(document.Contents) []document.Operation {
		return func(contents document.Contents) []document.Operation {
			return []document.Operation{document.UpdateElement{ID: id, Attributes: attributes(contents, id, change)}}
		}
	}
	hide := change("a", func(a *document.Attributes) { a.Hidden = true })
	type elements = map[document.ElementID]document.Element
	inside := func(rest document.Element) elements {
		return elements{"card": sized(flow(document.Vertical), hug, hug, "a", "rest"), "a": shape, "rest": rest}
	}
	button, panel := sized(sample().Elements["button"].Content, "", ""), sample().Elements["panel"]
	emptied := inside(button)
	panel.Hidden = true
	emptied["panel"] = panel
	inRow := elements{"card": sized(flow(document.Vertical), hug, hug, "row"), "row": sized(row, fill, fill, "a"), "a": shape}
	emptyRow := elements{"card": sized(flow(document.Vertical), hug, hug, "a"), "a": sized(row, fill, fill)}
	for name, c := range map[string]struct {
		elements      elements
		operations    func(document.Contents) []document.Operation
		width, height float64
	}{
		"仕切り線だけが見える":        {inside(sized(document.Rectangle{}, fill, fixed)), hide, 300, 10},
		"横線だけが見える":          {inside(flat), hide, 10, 200},
		"ただのフレームだけが見える":     {elements{"card": sized(flow(document.Vertical), hug, hug, "a", "plain"), "a": shape, "plain": sized(document.Frame{}, fill, fixed, "b"), "b": shape}, hide, 300, 10},
		"空の自動配置だけが残る":       {inside(sized(row, fill, fill)), drop, 300, 200},
		"行の中身を消す":           {inRow, drop, 300, 200},
		"行の中身を隠す":           {inRow, hide, 300, 200},
		"行の中身を外へ出す":         {inRow, out, 300, 200},
		"中の空の行を、親に合わせる":     {elements{"card": sized(flow(document.Vertical), hug, hug, "row"), "row": sized(row, fixed, fixed)}, change("row", func(a *document.Attributes) { a.WidthBy = fill }), 300, 10},
		"前から空":              {elements{"card": sized(flow(document.Vertical), hug, hug, "a"), "a": hidden}, drop, 10, 10},
		"前から中身が見えないグループを消す": {elements{"card": sized(flow(document.Vertical), hug, hug, "a"), "a": sized(document.Group{}, "", "", "b"), "b": hidden}, drop, 10, 10},
		"前からある空の行を消す":       {emptyRow, drop, 300, 200},
		"前からある空の行を隠す":       {emptyRow, hide, 300, 200},
		"前からある空の行を外へ出す":     {emptyRow, out, 300, 200},
		"前からある行の中の、空の行を消す":  {elements{"card": sized(flow(document.Vertical), hug, hug, "row"), "row": sized(row, fill, fill, "a"), "a": sized(row, fill, fill)}, drop, 300, 200},
		"前から決まらず、ほかの要素を変える": {emptyRow, change("a", func(a *document.Attributes) { a.Name = "行" }), 10, 10},
		"固定の要素が残る":          {inside(shape), hide, 10, 10},
		"文字が残る":             {inside(sized(text, fill, fixed)), hide, 10, 10},
		"画像が残る":             {inside(sized(image, fixed, fixed)), hide, 10, 10},
		"内容に合わせるフレームが残る":    {inside(sized(row, hug, hug)), hide, 10, 10},
		"中身のある、親に合わせる行が残る":  {elements{"card": sized(flow(document.Vertical), hug, hug, "a", "row"), "a": shape, "row": sized(row, fill, fill, "b"), "b": shape}, hide, 10, 10},
		"中身のある共通部品が残る":      {inside(button), hide, 10, 10},
		"中身がすべて非表示の共通部品が残る": {emptied, hide, 300, 200},
		"中身のあるグループが残る":      {elements{"card": sized(flow(document.Vertical), hug, hug, "a", "group"), "a": shape, "group": sized(document.Group{}, "", "", "b"), "b": shape}, hide, 10, 10},
	} {
		contents := within(c.elements, "card")
		laid := document.LaidOut{"card": {X: 10, Y: 10, Width: 300, Height: 200}}
		want := contents.Elements["card"].Attributes
		want.Width, want.Height = c.width, c.height
		if got := apply(t, contents, append([]document.Operation{laid}, c.operations(contents)...)...).Elements["card"].Attributes; !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %+v, want %+v", name, got, want)
		}
	}
}

func TestAddingTheLayoutFollowsTheEditedOriginal(t *testing.T) {
	contents := within(map[document.ElementID]document.Element{
		"card": placed(document.Frame{}, 0, 0, 400, 400, "b", "a"), "a": placed(sample().Elements["button"].Content, 0, 0, 0, 0), "b": placed(document.Rectangle{}, 0, 50, 40, 40),
	}, "card")
	lower := document.UpdateElement{ID: "panel", Attributes: attributes(contents, "panel", func(a *document.Attributes) { a.Y = 300 })}
	add := addLayout(contents, "card", document.Vertical)
	before, after := apply(t, contents, add).Elements["card"].Children, apply(t, contents, lower, add).Elements["card"].Children
	if !slices.Equal(before, ids{"a", "b"}) || !slices.Equal(after, ids{"b", "a"}) {
		t.Errorf("原本を下げる前 = %q、下げた後 = %q, want [a b]、[b a]", before, after)
	}
}

func turned(contents document.Contents, frames ...document.ElementID) document.UpdateElements {
	var updates document.UpdateElements
	for _, id := range frames {
		updates = append(updates, document.UpdateElement{ID: id, Attributes: attributes(contents, id, func(a *document.Attributes) { a.Content = grid(2) })})
	}
	return updates
}

func TestTurningIntoAGridFillsTheColumns(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	wrapped, single := document.Text{FontSize: document.Direct(16.0)}, document.Text{FontSize: document.Direct(16.0), AutoWidth: true}
	instance := document.Instance{Component: "button", Choice: []string{"通常"}}
	path := document.Path{Points: []document.Vertex{{}, {X: 1, Y: 1}}}
	rectangle, column, plain := document.Rectangle{}, flow(document.Vertical), document.Frame{}
	hide, lock := func(a *document.Attributes) { a.Hidden = true }, func(a *document.Attributes) { a.Locked = true }
	marked := func(row document.Element, mark func(*document.Attributes)) document.Element {
		mark(&row.Attributes)
		return row
	}
	for name, c := range map[string]struct{ before, after document.Element }{
		"固定の、自動配置でないフレーム": {sized(plain, fixed, fixed, "part"), sized(plain, fill, fixed, "part")},
		"固定の、自動配置のフレーム":   {sized(column, fixed, hug, "part"), sized(column, fill, hug, "part")},
		"固定の長方形":          {sized(rectangle, fixed, fill), sized(rectangle, fill, fill)},
		"固定の文字":           {sized(wrapped, fixed, fixed), sized(wrapped, fill, fixed)},
		"自動の文字":           {sized(single, fixed, fixed), sized(wrapped, fill, fixed)},
		"非表示の、固定の長方形":     {marked(sized(rectangle, fixed, fixed), hide), marked(sized(rectangle, fill, fixed), hide)},
		"親に合わせる長方形":       {sized(rectangle, fill, fixed), sized(rectangle, fill, fixed)},
		"内容に合わせるフレーム":     {sized(column, hug, hug, "part"), sized(column, hug, hug, "part")},
		"ロック中のフレーム":       {marked(sized(plain, fixed, fixed), lock), marked(sized(plain, fixed, fixed), lock)},
		"ロック中の長方形":        {marked(sized(rectangle, fixed, fixed), lock), marked(sized(rectangle, fixed, fixed), lock)},
		"ロック中の、自動の文字":     {marked(sized(single, fixed, fixed), lock), marked(sized(single, fixed, fixed), lock)},
		"楕円":              {sized(document.Ellipse{}, fixed, fixed), sized(document.Ellipse{}, fixed, fixed)},
		"多角形":             {sized(document.Polygon{Sides: 3}, fixed, fixed), sized(document.Polygon{Sides: 3}, fixed, fixed)},
		"合わせた形":           {sized(combined(document.Ellipse{}, document.Ellipse{}), fixed, fixed), sized(combined(document.Ellipse{}, document.Ellipse{}), fixed, fixed)},
		"線":               {sized(document.Line{}, fixed, fixed), sized(document.Line{}, fixed, fixed)},
		"パス":              {sized(path, fixed, fixed), sized(path, fixed, fixed)},
		"画像":              {sized(document.Image{Asset: "photo"}, fixed, fixed), sized(document.Image{Asset: "photo"}, fixed, fixed)},
		"グループ":            {sized(document.Group{}, fixed, fixed, "part"), sized(document.Group{}, fixed, fixed, "part")},
		"共通部品":            {sized(instance, fixed, fixed), sized(instance, fixed, fixed)},
	} {
		for start, from := range map[string]document.Frame{"縦": column, "横": flow(document.Horizontal), "折り返す横": wrapping(document.Horizontal), "グリッド": grid(3), "自動配置なし": plain} {
			if start == "自動配置なし" && (c.before.WidthBy == fill || c.before.HeightBy == fill) {
				continue
			}
			elements := map[document.ElementID]document.Element{"card": sized(from, fixed, fixed, "one"), "one": c.before}
			part := sized(rectangle, fixed, fixed)
			if c.before.Children != nil {
				elements["part"] = part
			}
			want := c.after
			if start == "グリッド" {
				want = c.before
			}
			contents := within(elements, "card")
			got := apply(t, contents, turned(contents, "card")).Elements
			if !reflect.DeepEqual(got["one"], want) {
				t.Errorf("%s（%s から）= %+v, want %+v", name, start, got["one"].Attributes, want.Attributes)
			}
			if c.before.Children != nil && !reflect.DeepEqual(got["part"], part) {
				t.Errorf("%s の中の要素 = %+v, want 変わらない", name, got["part"].Attributes)
			}
		}
	}
}

func TestTurningIntoAGridKeepsTheSizesThatDecideTheWidth(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	column, across, shape := flow(document.Vertical), flow(document.Horizontal), sized(document.Rectangle{}, fixed, fixed)
	kept := document.Frame{Layout: &document.Layout{Direction: document.Grid, Columns: 2, Wrap: true}}
	list := func(width document.Sizing) document.Element { return sized(column, width, hug, "one", "other") }
	for name, c := range map[string]struct {
		parents map[document.ElementID]document.Element
		want    document.Sizing
	}{
		"固定":                    {map[document.ElementID]document.Element{"card": sized(column, fixed, fixed, "list"), "list": list(fixed)}, fill},
		"固定の列の幅に合わせる":           {map[document.ElementID]document.Element{"card": sized(column, fixed, fixed, "list"), "list": list(fill)}, fill},
		"固定の行の残りに合わせる":          {map[document.ElementID]document.Element{"card": sized(across, fixed, fixed, "list"), "list": list(fill)}, fill},
		"縦に折り返すフレームに合わせる":       {map[document.ElementID]document.Element{"card": sized(wrapping(document.Vertical), fixed, fixed, "list"), "list": list(fill)}, fill},
		"折り返しの設定が残るグリッドに合わせる":   {map[document.ElementID]document.Element{"card": sized(kept, fixed, fixed, "list"), "list": list(fill)}, fill},
		"横に折り返すフレームの中の、固定":      {map[document.ElementID]document.Element{"card": sized(wrapping(document.Horizontal), fixed, fixed, "list"), "list": list(fixed)}, fill},
		"内容に合わせる":               {map[document.ElementID]document.Element{"card": sized(column, fixed, fixed, "list"), "list": list(hug)}, fixed},
		"内容に合わせる列に合わせる":         {map[document.ElementID]document.Element{"card": sized(column, hug, fixed, "list"), "list": list(fill)}, fixed},
		"内容に合わせる列に合わせる行に合わせる":   {map[document.ElementID]document.Element{"card": sized(column, hug, fixed, "row"), "row": sized(across, fill, hug, "list"), "list": list(fill)}, fixed},
		"横に折り返すフレームに合わせる":       {map[document.ElementID]document.Element{"card": sized(wrapping(document.Horizontal), fixed, fixed, "list"), "list": list(fill)}, fixed},
		"横に折り返すフレームに合わせる列に合わせる": {map[document.ElementID]document.Element{"card": sized(wrapping(document.Horizontal), fixed, fixed, "row"), "row": sized(column, fill, hug, "list"), "list": list(fill)}, fixed},
	} {
		c.parents["one"], c.parents["other"] = shape, sized(document.Ellipse{}, fixed, fixed)
		contents := within(c.parents, "card")
		got, want := apply(t, contents, turned(contents, "list")).Elements["one"], shape
		want.WidthBy = c.want
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s: 中の要素 = %+v, want %+v", name, got.Attributes, want.Attributes)
		}
	}
}

func TestElementsMovedIntoAGridKeepTheirWidth(t *testing.T) {
	const fixed = document.Fixed
	shape := sized(document.Rectangle{}, fixed, fixed)
	contents := within(map[document.ElementID]document.Element{"card": sized(grid(2), fixed, fixed, "one"), "one": shape, "later": shape}, "card", "later")
	got := apply(t, contents, document.MoveElements{IDs: ids{"later"}, Parent: document.InElement("card"), Index: 1}).Elements
	if !reflect.DeepEqual(got["card"].Children, ids{"one", "later"}) || got["one"].WidthBy != fixed || got["later"].WidthBy != fixed {
		t.Errorf("移した後の並び = %q、幅 = %q と %q, want 固定のまま", got["card"].Children, got["one"].WidthBy, got["later"].WidthBy)
	}
}

func TestNestedFramesTurnIntoGridsTogether(t *testing.T) {
	const fixed, fill = document.Fixed, document.FillParent
	contents := within(map[document.ElementID]document.Element{
		"card": sized(flow(document.Vertical), fixed, fixed, "list"), "list": sized(flow(document.Vertical), fixed, fixed, "one"), "one": sized(document.Rectangle{}, fixed, fixed),
	}, "card")
	for _, order := range []ids{{"card", "list"}, {"list", "card"}} {
		got := apply(t, contents, turned(contents, order...)).Elements
		if want := sized(grid(2), fill, fixed, "one"); !reflect.DeepEqual(got["list"], want) {
			t.Errorf("%v: 中のグリッド = %+v, want %+v", order, got["list"].Attributes, want.Attributes)
		}
		if got["one"].WidthBy != fill || got["card"].WidthBy != fixed {
			t.Errorf("%v: 一番中の幅 = %q、一番外の幅 = %q", order, got["one"].WidthBy, got["card"].WidthBy)
		}
	}
}

func besideLayouts(holder document.Content) document.Contents {
	fill, hidden := document.FillParent, sized(document.Rectangle{}, document.FillParent, "")
	hidden.Hidden = true
	alone := sized(document.Rectangle{}, "", "")
	alone.Hidden = true
	contents := within(map[document.ElementID]document.Element{
		"holder":   sized(holder, "", "", "box", "wide", "tall", "text", "auto", "hug", "deck", "unseen", "pair", "half", "nest", "bare", "shape", "original"),
		"box":      sized(document.Rectangle{}, "", ""),
		"wide":     sized(document.Rectangle{}, fill, ""),
		"tall":     sized(document.Rectangle{}, "", fill),
		"text":     sized(document.Text{FontSize: document.Direct(16.0)}, fill, ""),
		"auto":     sized(document.Text{FontSize: document.Direct(16.0)}, "", ""),
		"hug":      sized(flow(document.Vertical), document.HugContent, document.HugContent),
		"deck":     sized(flow(document.Vertical), "", "", "leaf", "twig"),
		"leaf":     sized(document.Rectangle{}, "", ""),
		"twig":     sized(document.Rectangle{}, "", ""),
		"unseen":   hidden,
		"pair":     sized(document.Group{}, "", "", "left", "right"),
		"left":     sized(document.Rectangle{}, "", ""),
		"right":    sized(document.Rectangle{}, "", ""),
		"half":     sized(document.Group{}, "", "", "seen", "veiled"),
		"seen":     sized(document.Rectangle{}, "", ""),
		"veiled":   alone,
		"room":     sized(document.Frame{}, "", "", "holder"),
		"nest":     sized(document.Group{}, "", "", "knot", "tail"),
		"knot":     sized(document.Group{}, "", "", "head", "neck"),
		"head":     sized(document.Rectangle{}, "", ""),
		"neck":     sized(document.Rectangle{}, "", ""),
		"tail":     sized(document.Rectangle{}, "", ""),
		"bare":     sized(document.Group{}, "", "", "gone"),
		"gone":     alone,
		"shape":    sized(document.Rectangle{}, "", "", "inside"),
		"inside":   sized(document.Rectangle{}, "", ""),
		"original": sized(document.Group{}, "", "", "part"),
		"part":     sized(document.Rectangle{}, "", ""),
		"outer":    sized(document.Group{}, "", "", "dot"),
		"dot":      sized(document.Rectangle{}, "", ""),
	}, "room", "outer")
	contents.Components["badge"] = document.Component{Variants: []document.Variant{{Root: "original"}}}
	return contents
}

func TestChangesThatLookTheSameAreNotChanges(t *testing.T) {
	type rects map[document.ElementID]document.Rect
	by := func(x, y float64) document.Rect { return document.Rect{X: x, Y: y} }
	wider, taller := document.Rect{Width: 5}, document.Rect{Height: 5}
	for name, holder := range map[string]document.Content{
		"縦": flow(document.Vertical), "横": flow(document.Horizontal), "グリッド": grid(2),
		"縦の折り返し": wrapping(document.Vertical), "横の折り返し": wrapping(document.Horizontal), "自動配置でないフレーム": document.Frame{},
	} {
		contents := besideLayouts(holder)
		laysOut := holder != document.Content(document.Frame{})
		if !laysOut {
			for id, row := range contents.Elements {
				row.WidthBy, row.HeightBy = "", ""
				if id == "hug" {
					row.Content = document.Frame{}
				}
				contents.Elements[id] = row
			}
		}
		check := func(change string, drawn bool, operations ...document.Operation) {
			t.Helper()
			before := open(t, contents)
			after, patch, err := before.Apply(operations...)
			if err != nil {
				t.Fatalf("%s、%s: %v", name, change, err)
			}
			if patch.Empty() == drawn {
				t.Errorf("%s、%s: 変更になったか = %v, want %v", name, change, !patch.Empty(), drawn)
			}
			if !drawn && !reflect.DeepEqual(after.Contents(), before.Contents()) {
				t.Errorf("%s、%s: 変更にならないのに、文書が変わった", name, change)
			}
		}
		moved := func(rects rects) document.UpdateElements {
			var updates document.UpdateElements
			for id, by := range rects {
				updates = append(updates, document.UpdateElement{ID: id, Attributes: attributes(contents, id, func(to *document.Attributes) {
					to.X, to.Y, to.Width, to.Height = to.X+by.X, to.Y+by.Y, to.Width+by.Width, to.Height+by.Height
				})})
			}
			return updates
		}
		for change, rects := range map[string]rects{
			"並んだ要素の X":                  {"box": by(3, 0)},
			"並んだ要素の Y":                  {"box": by(0, 3)},
			"並んだグループの位置":                {"pair": by(3, 4)},
			"親に合わせる幅":                   {"wide": wider},
			"親に合わせる高さ":                  {"tall": taller},
			"幅を親に合わせる文字の、幅と高さ":          {"text": {X: 1, Y: 2, Width: 3, Height: 4}},
			"グループの中身を全部":                {"left": by(3, 4), "right": by(3, 4)},
			"グループと中身を全部":                {"pair": by(1, 1), "left": by(3, 4), "right": by(3, 4)},
			"非表示の要素も含めて、グループの中身を全部":     {"seen": by(3, 4), "veiled": by(3, 4)},
			"グループの中のグループの中身と、残りを全部":     {"head": by(3, 4), "neck": by(3, 4), "tail": by(3, 4)},
			"グループの中のグループと、残りを全部":        {"knot": by(3, 4), "tail": by(3, 4)},
			"並んだ要素と、別のグループの中身を全部":       {"box": by(9, 9), "left": by(3, 4), "right": by(3, 4)},
			"小数の誤差しか違わない量だけ、グループの中身を全部": {"left": by(0.3, 0.3), "right": by(0.30000000000000004, 0.30000000000000004)},
			"並んだフレームと、その中の並んだ要素の 1 つ":   {"deck": by(3, 0), "leaf": by(3, 0)},
		} {
			check(change, !laysOut, moved(rects))
			for _, id := range []document.ElementID{"holder", "room"} {
				row := contents.Elements[id]
				row.Hidden = true
				contents.Elements[id] = row
				check(string(id)+" が非表示のときの、"+change, true, moved(rects))
				row.Hidden = false
				contents.Elements[id] = row
			}
		}
		for change, rects := range map[string]rects{
			"固定の幅":  {"box": wider},
			"固定の高さ": {"box": taller},
			"幅だけ親に合わせる要素の高さ":               {"wide": taller},
			"高さだけ親に合わせる要素の幅":               {"tall": wider},
			"固定の文字の高さ":                     {"auto": taller},
			"内容に合わせる幅":                     {"hug": wider},
			"内容に合わせる高さ":                    {"hug": taller},
			"非表示の要素の位置":                    {"unseen": by(3, 0)},
			"非表示の要素の、親に合わせる幅":              {"unseen": wider},
			"見える中身のないグループの中身":              {"gone": by(3, 0)},
			"グループの中身の 1 つ":                 {"left": by(3, 4)},
			"グループの中身を、違う X だけ":             {"left": by(3, 4), "right": by(2, 4)},
			"グループの中身を、違う Y だけ":             {"left": by(3, 4), "right": by(3, 5)},
			"非表示の要素を残して、グループの見える中身だけ":      {"seen": by(3, 4)},
			"グループの、非表示の中身だけ":               {"veiled": by(3, 4)},
			"グループの中のグループの中身だけ":             {"head": by(3, 4), "neck": by(3, 4)},
			"グループの中のグループの中身の前の 1 つと、残りを全部": {"head": by(3, 4), "tail": by(3, 4)},
			"グループの中のグループの中身の後の 1 つと、残りを全部": {"neck": by(3, 4), "tail": by(3, 4)},
			"グループの中身を全部と、大きさ":              {"left": {X: 3, Width: 5}, "right": by(3, 0)},
			"図形の中身を全部":                     {"inside": by(3, 4)},
			"部品の原本の中身を全部":                  {"part": by(3, 4)},
			"並んでいないグループの中身を全部":             {"dot": by(3, 4)},
			"並んだ要素と、並んでいない要素":              {"box": by(3, 4), "outer": by(3, 4)},
		} {
			check(change, true, moved(rects))
		}
		vain := moved(rects{"left": by(3, 4), "right": by(3, 4)})
		look := func(change func(*document.Attributes)) document.Operation {
			return document.UpdateElement{ID: "box", Attributes: attributes(contents, "box", change)}
		}
		for change, operation := range map[string]document.Operation{
			"名前":     look(func(to *document.Attributes) { to.Name = "箱" }),
			"表示":     look(func(to *document.Attributes) { to.Hidden = true }),
			"ロック":    look(func(to *document.Attributes) { to.Locked = true }),
			"塗り":     look(func(to *document.Attributes) { to.Content = document.Rectangle{Opacity: 5} }),
			"順番":     document.MoveElements{IDs: []document.ElementID{"box"}, Parent: document.InElement("holder"), Index: 1},
			"作成":     document.CreateElement{ID: "new", Parent: document.InElement("holder"), Attributes: document.Attributes{Content: document.Rectangle{}}},
			"削除":     document.DeleteElements{IDs: []document.ElementID{"box"}},
			"ファイル":   document.RenameFile{Name: "別"},
			"ページ":    document.RenamePage{ID: "page1", Name: "別"},
			"部品":     document.NameVariants{ID: "button", Axes: []string{"別"}, Choices: map[document.ElementID][]string{"root": {"通常"}}},
			"色の変数":   document.UpdateVariable[document.Color]{ID: "brand", Variable: document.Variable[document.Color]{Name: "別"}},
			"数値の変数":  document.UpdateVariable[float64]{ID: "radius", Variable: document.Variable[float64]{Name: "別"}},
			"画像のデータ": document.AddAsset{ID: "new", Asset: document.Asset{Type: document.PNG, Width: 1, Height: 1}},
		} {
			check("グループの中身を全部と、"+change, true, vain, operation)
		}
	}
}
