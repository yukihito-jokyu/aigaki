package document_test

import (
	"errors"
	"maps"
	"reflect"
	"testing"

	"aigaki/internal/domain/document"
)

func flow(direction document.Direction) document.Frame {
	return document.Frame{Layout: &document.Layout{Direction: direction}}
}

func wrapping(direction document.Direction) document.Frame {
	return document.Frame{Layout: &document.Layout{Direction: direction, Wrap: true}}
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

func TestLayoutDirectionIsVerticalOrHorizontal(t *testing.T) {
	for direction, reason := range map[document.Direction]error{document.Vertical: nil, document.Horizontal: nil, "": document.ErrValue, "grid": document.ErrValue} {
		_, err := document.New(within(map[document.ElementID]document.Element{"card": sized(flow(direction), "", "")}, "card"))
		if !errors.Is(err, reason) {
			t.Errorf("向き %q = %v, want %v", direction, err, reason)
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
		for _, parent := range []document.Content{flow(document.Vertical), flow(document.Horizontal), document.Frame{}, document.Group{}} {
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
	drop := func(id document.ElementID) document.Operation { return document.DeleteElement{ID: id} }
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
		apart.X, apart.Y, far.X, far.Y, hidden.Hidden = 20, 20, 20, 20, true
		for name, c := range map[string]struct {
			beside elements
			want   float64
		}{
			"線":            {elements{"line": by(line, fixed, 0)}, refused},
			"四角形":          {elements{"line": by(shape, fixed, 0)}, refused},
			"線だけのグループ":     {elements{"line": by(group, fixed, 0, "part"), "part": apart}, refused},
			"同じ所にある線のグループ": {elements{"line": by(group, fixed, 0, "part", "last"), "part": apart, "last": apart}, refused},
			"線だけの行":        {elements{"line": by(flow(direction), fill, 10, "part"), "part": apart}, seen},
			"線と非表示の図形のグループ": {elements{"line": by(group, fixed, 0, "part", "last"), "part": apart, "last": hidden}, seen},
			"長さのある図形":       {elements{"line": by(shape, fixed, 10)}, decided},
			"文字":            {elements{"line": by(text, fixed, 0)}, decided},
			"共通部品":          {elements{"line": by(button, fixed, 0)}, decided},
			"内容に合わせる行":      {elements{"line": by(flow(direction), hug, 0, "part"), "part": by(shape, fixed, 10)}, decided},
			"線と図形のグループ":     {elements{"line": by(group, fixed, 0, "part", "last"), "part": apart, "last": by(shape, fixed, 10)}, decided},
			"離れた線のグループ":     {elements{"line": by(group, fixed, 0, "part", "last"), "part": apart, "last": by(line, fixed, 0)}, decided},
			"共通部品のグループ":     {elements{"line": by(group, fixed, 0, "part"), "part": by(button, fixed, 0)}, decided},
			"線と、離れたグループの線":  {elements{"line": by(group, fixed, 0, "part", "last"), "part": by(line, fixed, 0), "last": far, "deep": by(line, fixed, 0)}, decided},
		} {
			for _, wrap := range []bool{false, true} {
				contentsWith := func(sizing document.Sizing, children ...document.ElementID) document.Contents {
					frame := document.Frame{Layout: &document.Layout{Direction: direction, Wrap: wrap}}
					rows := elements{"card": by(frame, sizing, decided, append(children, "line", "rest")...), "rest": by(shape, fill, 0)}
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
							t.Errorf("%sの隣で%s（折り返し %v）= %v, want %v", name, action, wrap, err, &want)
						}
						return
					}
					if err != nil {
						t.Errorf("%sの隣で%s（折り返し %v）= %v, want 断らない", name, action, wrap, err)
						return
					}
					card := after.Contents().Elements["card"]
					if got := map[document.Side]float64{document.Width: card.Width, document.Height: card.Height}[side]; got != want {
						t.Errorf("%sの隣で%s（折り返し %v）: 親の %s = %v, want %v", name, action, wrap, side, got, want)
					}
				}
				full, bare := contentsWith(hug, "box"), contentsWith(fixed)
				hide := document.UpdateElement{ID: "box", Attributes: attributes(full, "box", func(a *document.Attributes) { a.Hidden = true })}
				hugged := document.UpdateElement{ID: "card", Attributes: by(bare.Elements["card"].Content, hug, seen).Attributes}
				check("消す", full, c.want, "rest", document.DeleteElement{ID: "box"})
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
}

func TestFileWithOnlyLinesBesideStretchedShapesStaysEditable(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	line, shape := sized(document.Line{}, "", ""), sized(document.Rectangle{}, "", fill)
	line.Height = 0
	contents := within(map[document.ElementID]document.Element{
		"card": sized(flow(document.Horizontal), "", hug, "row", "line"), "row": sized(flow(document.Horizontal), "", fill, "thin", "a", "b"), "line": line, "thin": line, "a": shape, "b": shape,
		"list": sized(flow(document.Horizontal), "", hug, "post", "c", "d"), "post": line, "c": sized(document.Rectangle{}, "", ""), "d": shape,
	}, "card", "list")
	fix := document.UpdateElement{ID: "a", Attributes: attributes(contents, "a", func(a *document.Attributes) { a.HeightBy = fixed })}
	for name, operation := range map[string]document.Operation{
		"関係のない変更": rename(contents, "list", "一覧"), "複製": document.DuplicateElements{As: map[document.ElementID]document.ElementID{"card": "copy"}},
		"ページの複製": document.DuplicatePage{ID: "page1", As: "copied"}, "図形を 1 つ減らす": document.DeleteElement{ID: "b"}, "固定にして直す": fix,
	} {
		before := open(t, contents)
		after, patch, err := before.Apply(operation)
		if err != nil {
			t.Errorf("%s = %v, want 断らない", name, err)
			continue
		}
		open(t, after.Contents())
		if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), contents) {
			t.Errorf("%sを取り消した後 = %+v, %v, want 元の文書", name, undone.Contents(), err)
		}
	}
	for name, c := range map[string]struct {
		operations []document.Operation
		want       document.UnsizedError
	}{
		"ほかのフレーム": {[]document.Operation{document.DeleteElement{ID: "c"}}, document.UnsizedError{Parent: "list", Child: "d", Side: document.Height}},
		"線も消す":    {[]document.Operation{document.DeleteElement{ID: "line"}, document.DeleteElement{ID: "thin"}}, document.UnsizedError{Parent: "card", Child: "a", Side: document.Height}},
	} {
		_, _, err := open(t, contents).Apply(c.operations...)
		var got *document.UnsizedError
		if !errors.As(err, &got) || *got != c.want {
			t.Errorf("%sで決まらなくなった高さ = %v, want %v", name, err, &c.want)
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

func TestRemovingTheLayoutKeepsTheElementsBesideIt(t *testing.T) {
	const fixed, fill, hug = document.Fixed, document.FillParent, document.HugContent
	column, across := flow(document.Vertical), flow(document.Horizontal)
	bar := func(content document.Content, width, height document.Sizing) document.Element {
		return sized(content, width, height, "inner", "beside", "away")
	}
	hidden := sized(across, fill, fill)
	hidden.Hidden = true
	laid := document.LaidOut{"inner": {Width: 200, Height: 40}, "beside": {X: 200, Y: 40, Width: 201, Height: 41}}
	for name, c := range map[string]struct {
		parents       map[document.ElementID]document.Element
		width, height document.Sizing
	}{
		"内容に合わせる行":         {map[document.ElementID]document.Element{"card": bar(across, hug, hug)}, fixed, fill},
		"内容に合わせる列":         {map[document.ElementID]document.Element{"card": bar(column, hug, hug)}, fill, fixed},
		"折り返す固定の行":         {map[document.ElementID]document.Element{"card": bar(wrapping(document.Horizontal), fixed, hug)}, fixed, fill},
		"折り返す固定の列":         {map[document.ElementID]document.Element{"card": bar(wrapping(document.Vertical), hug, fixed)}, fill, fixed},
		"固定の行":             {map[document.ElementID]document.Element{"card": bar(across, fixed, hug)}, fill, fill},
		"内容に合わせる親に合わせる行":   {map[document.ElementID]document.Element{"card": sized(column, hug, "", "row"), "row": bar(across, fill, "")}, fixed, fill},
		"固定の親に合わせる行":       {map[document.ElementID]document.Element{"card": sized(column, "", "", "row"), "row": bar(across, fill, "")}, fill, fill},
		"自動配置でないフレームの中の行":  {map[document.ElementID]document.Element{"card": sized(document.Frame{}, "", "", "row"), "row": bar(across, hug, "")}, fixed, fill},
		"内容に合わせる行と、その隣も外す": {map[document.ElementID]document.Element{"card": sized(across, hug, "", "row", "side"), "row": bar(across, fill, ""), "side": sized(across, fill, "")}, fixed, fill},
	} {
		c.parents["inner"], c.parents["beside"], c.parents["away"] = sized(column, fill, fill), sized(across, fill, fill), hidden
		contents := within(c.parents, "card")
		var remove document.UpdateElements
		for _, id := range (ids{"inner", "side"}) {
			if _, found := c.parents[id]; found {
				remove = append(remove, document.UpdateElement{ID: id, Attributes: attributes(contents, id, func(a *document.Attributes) { a.Content = document.Frame{} })})
			}
		}
		for range remove {
			remove = append(remove[1:], remove[0])
			got := apply(t, contents, laid, remove).Elements
			want := sized(across, c.width, c.height)
			if c.width == fixed || c.height == fixed {
				want.X, want.Y, want.Width, want.Height = 200, 40, 201, 41
			}
			if !reflect.DeepEqual(got["beside"], want) {
				t.Errorf("%s（%s から）: 隣 = %+v, want %+v", name, remove[0].ID, got["beside"].Attributes, want.Attributes)
			}
			if !reflect.DeepEqual(got["away"], hidden) {
				t.Errorf("%s: 非表示の隣 = %+v, want 変わらない", name, got["away"].Attributes)
			}
			if !reflect.DeepEqual(got["card"], contents.Elements["card"]) {
				t.Errorf("%s: 一番外の親 = %+v, want 変わらない", name, got["card"].Attributes)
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
	drop := func(id document.ElementID) document.Operation { return document.DeleteElement{ID: id} }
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
	hidden := shape
	hidden.Hidden = true
	text, image := sample().Elements["title"].Content, sample().Elements["photo"].Content
	row := flow(document.Horizontal)
	drop := func(document.Contents) []document.Operation {
		return []document.Operation{document.DeleteElement{ID: "a"}}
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
	inRow := elements{"card": sized(flow(document.Vertical), hug, hug, "row"), "row": sized(row, fill, fill, "a"), "a": shape}
	emptyRow := elements{"card": sized(flow(document.Vertical), hug, hug, "a"), "a": sized(row, fill, fill)}
	for name, c := range map[string]struct {
		elements      elements
		operations    func(document.Contents) []document.Operation
		width, height float64
	}{
		"仕切り線だけが見える":        {inside(sized(document.Rectangle{}, fill, fixed)), hide, 300, 10},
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
