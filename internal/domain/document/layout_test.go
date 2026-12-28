package document_test

import (
	"errors"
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
		"内容に合わせるグリッド":      {map[document.ElementID]document.Element{"card": bar(grid(2), hug, hug)}, fill, fill},
		"折り返しの設定が残るグリッド":   {map[document.ElementID]document.Element{"card": bar(document.Frame{Layout: &document.Layout{Direction: document.Grid, Columns: 2, Wrap: true}}, fixed, fixed)}, fill, fill},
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
