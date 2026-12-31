package document_test

import (
	"maps"
	"testing"
	"time"

	"aigaki/internal/domain/document"
)

func frame(name string) document.Attributes {
	return document.Attributes{Name: name, Width: 390, Height: 844, Content: document.Frame{}}
}

func rectangle(name string) document.Attributes {
	return document.Attributes{Name: name, Width: 10, Height: 10, Content: document.Rectangle{}}
}

func goTo(id document.ElementID) document.Action {
	return document.GoTo{Frame: id, Overlay: true, Transition: document.Transition{Effect: document.Slide, Duration: time.Second}}
}

func combined(back, front document.Shape) document.Combined {
	brand := document.FromVariable[document.Color]("brand")
	return document.Combined{
		Fill: &brand, Stroke: &document.Stroke{Color: brand, Width: 2}, Opacity: 50,
		Outline: [][]document.Vertex{{{}, {X: 10}, {X: 10, Y: 10, Before: &document.Point{X: 12, Y: 5}}}, {{X: 2, Y: 2}, {X: 2, Y: 4}, {X: 4, Y: 4}}},
		Drawn:   document.Size{Width: 10, Height: 10},
		Back:    document.Source{Name: "背面", Width: 10, Height: 10, Shape: back},
		Front:   document.Source{Name: "前面", X: 5, Y: 5, Width: 5, Height: 5, Shape: front},
	}
}

func sample() document.Contents {
	brand := document.FromVariable[document.Color]("brand")
	list, detail, card, photo, open, home := frame("一覧"), frame("詳細"), frame("カード"), rectangle("写真"), rectangle("開く"), rectangle("戻る")
	list.Content = document.Frame{Scroll: document.ScrollVertical}
	length := document.Direct(8.0)
	detail.Content = document.Frame{Fill: &brand, Layout: &document.Layout{Direction: document.Vertical, Padding: document.Padding{Top: length, Right: length, Bottom: length, Left: length}, Gap: length, RowGap: length}}
	card.Content = document.Group{}
	photo.Content = document.Image{Asset: "photo"}
	open.Click = goTo("detail")
	stroke := document.Stroke{Color: brand, Width: 2}
	open.Content = document.Rectangle{Fill: &brand, Stroke: &stroke, Opacity: 50, CornerRadius: document.FromVariable[float64]("radius")}
	circle, rule, star, logo := rectangle("丸"), rectangle("罫線"), rectangle("星"), rectangle("ロゴ")
	circle.Content = document.Ellipse{Fill: &brand, Stroke: &stroke, Opacity: 100}
	rule.Content = document.Line{Stroke: stroke, Opacity: 100, Rising: true}
	star.Content = document.Polygon{Fill: &brand, Stroke: &stroke, Opacity: 100, Sides: 5}
	logo.Content = document.Path{Fill: &brand, Stroke: &stroke, Opacity: 100, Points: []document.Vertex{{After: &document.Point{X: 5}}, {X: 10, Y: 10}}, Closed: true}
	home.Click = goTo("list")
	lineHeight := document.Direct(24.0)
	title := document.Attributes{Name: "見出し", Content: document.Text{Text: "注文", FontSize: document.Direct(16.0), LineHeight: &lineHeight}}
	label := document.Attributes{Name: "文言", Content: document.Text{Text: "ボタン", Role: "label", Color: brand}}
	button := document.Attributes{Name: "ボタン", Content: document.Instance{
		Component: "button",
		Choice:    []string{"通常"},
		Hover:     []string{"通常"},
		Texts:     map[document.TextRole]string{"label": "保存"},
	}}
	return document.Contents{
		ID:       "file",
		Settings: document.Settings{Name: "注文画面", Mode: document.Light, PageOrder: []document.PageID{"page1", "page2"}},
		Pages: map[document.PageID]document.Page{
			"page1": {Name: "画面", Children: []document.ElementID{"list", "detail"}},
			"page2": {Name: "部品", Mode: document.Dark, Children: []document.ElementID{"button", "root"}},
		},
		Elements: map[document.ElementID]document.Element{
			"list":   {Attributes: list, Children: []document.ElementID{"title", "card", "open"}},
			"detail": {Attributes: detail},
			"title":  {Attributes: title},
			"card":   {Attributes: card, Children: []document.ElementID{"photo", "home"}},
			"photo":  {Attributes: photo},
			"home":   {Attributes: home},
			"open":   {Attributes: open},
			"button": {Attributes: button},
			"root":   {Attributes: document.Attributes{Name: "ボタン", Content: document.Group{}}, Children: []document.ElementID{"panel"}},
			"panel":  {Attributes: frame("原本"), Children: []document.ElementID{"label", "circle", "rule", "star", "logo"}},
			"label":  {Attributes: label},
			"circle": {Attributes: circle},
			"rule":   {Attributes: rule},
			"star":   {Attributes: star},
			"logo":   {Attributes: logo},
		},
		Components: map[document.ComponentID]document.Component{"button": {
			Axes:     []document.Axis{{Name: "状態", Options: []string{"通常", "無効"}}},
			Variants: []document.Variant{{Choice: []string{"通常"}, Root: "root"}},
		}},
		Colors:  map[document.VariableID]document.Variable[document.Color]{"brand": {Name: "color.primary", Dark: document.Color{R: 255, A: 255}}},
		Numbers: map[document.VariableID]document.Variable[float64]{"radius": {Name: "radius", Light: 4, Dark: 8}},
		Assets:  map[document.AssetID]document.Asset{"photo": {Type: document.PNG, Width: 20, Height: 10}},
	}
}

func sampleWithCombined() document.Contents {
	contents := sample()
	page := contents.Pages["page1"]
	for _, id := range []document.ElementID{"open", "circle", "star", "logo"} {
		shape := contents.Elements[id].Content.(document.Shape)
		for name, made := range map[document.ElementID]document.Combined{id + " 1": combined(shape, shape), id + " 2": combined(combined(shape, shape), combined(shape, shape))} {
			contents.Elements[name] = document.Element{Attributes: document.Attributes{Content: made}}
			page.Children = append(page.Children, name)
		}
	}
	contents.Pages["page1"] = page
	return contents
}

func open(t *testing.T, contents document.Contents) document.Document {
	t.Helper()
	doc, err := document.New(contents)
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func attributes(contents document.Contents, id document.ElementID, change func(*document.Attributes)) document.Attributes {
	attributes := contents.Elements[id].Attributes
	change(&attributes)
	return attributes
}

func locked(contents document.Contents, ids ...document.ElementID) document.Contents {
	contents.Elements = maps.Clone(contents.Elements)
	for _, id := range ids {
		element := contents.Elements[id]
		element.Locked = true
		contents.Elements[id] = element
	}
	return contents
}
