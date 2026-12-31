package screen

import (
	"time"

	"aigaki/internal/domain/document"
)

type Contents struct {
	ID         document.FileID                           `json:"id"`
	Name       string                                    `json:"name"`
	Mode       string                                    `json:"mode"`
	Pages      []Page                                    `json:"pages"`
	Elements   map[document.ElementID]Element            `json:"elements"`
	Components map[document.ComponentID][]Variant        `json:"components"`
	Axes       map[document.ComponentID][]string         `json:"axes"`
	Colors     map[document.VariableID]Variable[Color]   `json:"colors"`
	Numbers    map[document.VariableID]Variable[float64] `json:"numbers"`
}

type Page struct {
	ID       document.PageID      `json:"id"`
	Name     string               `json:"name"`
	Mode     string               `json:"mode"`
	Children []document.ElementID `json:"children"`
}

type Element struct {
	Name      string               `json:"name"`
	X         float64              `json:"x"`
	Y         float64              `json:"y"`
	Width     float64              `json:"width"`
	Height    float64              `json:"height"`
	WidthBy   string               `json:"widthBy,omitempty"`
	HeightBy  string               `json:"heightBy,omitempty"`
	Hidden    bool                 `json:"hidden"`
	Locked    bool                 `json:"locked"`
	Click     *Click               `json:"click,omitempty"`
	Children  []document.ElementID `json:"children"`
	Frame     *Frame               `json:"frame,omitempty"`
	Rectangle *Rectangle           `json:"rectangle,omitempty"`
	Ellipse   *Ellipse             `json:"ellipse,omitempty"`
	Line      *Line                `json:"line,omitempty"`
	Polygon   *Polygon             `json:"polygon,omitempty"`
	Path      *Path                `json:"path,omitempty"`
	Combined  *Combined            `json:"combined,omitempty"`
	Text      *Text                `json:"text,omitempty"`
	Image     *Image               `json:"image,omitempty"`
	Instance  *Instance            `json:"instance,omitempty"`
	Group     *Group               `json:"group,omitempty"`
}

type Click struct {
	Frame   *document.ElementID `json:"frame,omitempty"`
	Overlay bool                `json:"overlay,omitempty"`
	Effect  string              `json:"effect"`
	Seconds float64             `json:"seconds"`
}

type Frame struct {
	Mode   string        `json:"mode"`
	Fill   *Value[Color] `json:"fill,omitempty"`
	Layout *Layout       `json:"layout,omitempty"`
	Scroll string        `json:"scroll,omitempty"`
}

type Layout struct {
	Direction string         `json:"direction"`
	Wrap      bool           `json:"wrap,omitempty"`
	Columns   int            `json:"columns,omitempty"`
	Padding   Padding        `json:"padding"`
	Gap       Value[float64] `json:"gap"`
	RowGap    Value[float64] `json:"rowGap"`
}

type Padding struct {
	Top    Value[float64] `json:"top"`
	Right  Value[float64] `json:"right"`
	Bottom Value[float64] `json:"bottom"`
	Left   Value[float64] `json:"left"`
}

type Stroke struct {
	Color Value[Color] `json:"color"`
	Width float64      `json:"width"`
}

type Rectangle struct {
	Fill         *Value[Color]  `json:"fill,omitempty"`
	Stroke       *Stroke        `json:"stroke,omitempty"`
	Opacity      float64        `json:"opacity"`
	CornerRadius Value[float64] `json:"cornerRadius"`
}

type Ellipse struct {
	Fill    *Value[Color] `json:"fill,omitempty"`
	Stroke  *Stroke       `json:"stroke,omitempty"`
	Opacity float64       `json:"opacity"`
}

type Line struct {
	Stroke  Stroke  `json:"stroke"`
	Opacity float64 `json:"opacity"`
	Rising  bool    `json:"rising"`
}

type Polygon struct {
	Fill    *Value[Color] `json:"fill,omitempty"`
	Stroke  *Stroke       `json:"stroke,omitempty"`
	Opacity float64       `json:"opacity"`
	Sides   int           `json:"sides"`
}

type Path struct {
	Fill    *Value[Color] `json:"fill,omitempty"`
	Stroke  *Stroke       `json:"stroke,omitempty"`
	Opacity float64       `json:"opacity"`
	PathShape
}

type PathShape struct {
	Points []Vertex `json:"points"`
	Closed bool     `json:"closed"`
}

type Combined struct {
	Fill    *Value[Color] `json:"fill,omitempty"`
	Stroke  *Stroke       `json:"stroke,omitempty"`
	Opacity float64       `json:"opacity"`
	Outline [][]Vertex    `json:"outline"`
	Drawn   Size          `json:"drawn"`
	Back    Element       `json:"back"`
	Front   Element       `json:"front"`
}

type Vertex struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Before *Point  `json:"before,omitempty"`
	After  *Point  `json:"after,omitempty"`
	Smooth bool    `json:"smooth"`
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type Text struct {
	Text       string            `json:"text"`
	Role       document.TextRole `json:"role"`
	Color      Value[Color]      `json:"color"`
	FontSize   Value[float64]    `json:"fontSize"`
	Font       string            `json:"font"`
	LineHeight *Value[float64]   `json:"lineHeight,omitempty"`
	Align      string            `json:"align"`
	AutoWidth  bool              `json:"autoWidth"`
}

type Image struct {
	Asset  document.AssetID `json:"asset"`
	Type   string           `json:"type"`
	File   string           `json:"file"`
	Width  int              `json:"width"`
	Height int              `json:"height"`
}

type Instance struct {
	Component document.ComponentID         `json:"component"`
	Choice    []string                     `json:"choice"`
	Hover     []string                     `json:"hover,omitempty"`
	Texts     map[document.TextRole]string `json:"texts"`
}

type Group struct{}

type Variant struct {
	Choice []string           `json:"choice"`
	Root   document.ElementID `json:"root"`
}

type Color struct {
	R uint8 `json:"r"`
	G uint8 `json:"g"`
	B uint8 `json:"b"`
	A uint8 `json:"a"`
}

type Variable[T any] struct {
	Name  string `json:"name"`
	Light T      `json:"light"`
	Dark  T      `json:"dark"`
}

type Value[T any] struct {
	Variable *document.VariableID `json:"variable,omitempty"`
	Direct   *T                   `json:"direct,omitempty"`
}

func contents(doc document.Document) Contents {
	from := doc.Contents()
	to := Contents{
		ID:         from.ID,
		Name:       from.Settings.Name,
		Mode:       string(from.Settings.Mode),
		Elements:   make(map[document.ElementID]Element, len(from.Elements)),
		Components: map[document.ComponentID][]Variant{},
		Axes:       map[document.ComponentID][]string{},
		Colors:     map[document.VariableID]Variable[Color]{},
		Numbers:    map[document.VariableID]Variable[float64]{},
	}
	for _, id := range from.Settings.PageOrder {
		page := from.Pages[id]
		to.Pages = append(to.Pages, Page{ID: id, Name: page.Name, Mode: string(page.Mode), Children: page.Children})
	}
	for id, row := range from.Elements {
		to.Elements[id] = element(row, from.Assets)
	}
	for id, component := range from.Components {
		for _, variant := range component.Variants {
			to.Components[id] = append(to.Components[id], Variant(variant))
		}
		for _, axis := range component.Axes {
			to.Axes[id] = append(to.Axes[id], axis.Name)
		}
	}
	for id, variable := range from.Colors {
		to.Colors[id] = Variable[Color]{variable.Name, Color(variable.Light), Color(variable.Dark)}
	}
	for id, variable := range from.Numbers {
		to.Numbers[id] = Variable[float64]{variable.Name, variable.Light, variable.Dark}
	}
	return to
}

func element(row document.Element, assets map[document.AssetID]document.Asset) Element {
	to := Element{Name: row.Name, X: row.X, Y: row.Y, Width: row.Width, Height: row.Height, WidthBy: string(row.WidthBy), HeightBy: string(row.HeightBy), Hidden: row.Hidden, Locked: row.Locked, Click: click(row.Click), Children: row.Children}
	switch content := row.Content.(type) {
	case document.Frame:
		to.Frame = &Frame{string(content.Mode), fill(content.Fill), layout(content.Layout), string(content.Scroll)}
	case document.Rectangle:
		to.Rectangle = &Rectangle{fill(content.Fill), stroke(content.Stroke), content.Opacity, number(content.CornerRadius)}
	case document.Ellipse:
		to.Ellipse = &Ellipse{fill(content.Fill), stroke(content.Stroke), content.Opacity}
	case document.Line:
		to.Line = &Line{*stroke(&content.Stroke), content.Opacity, content.Rising}
	case document.Polygon:
		to.Polygon = &Polygon{fill(content.Fill), stroke(content.Stroke), content.Opacity, content.Sides}
	case document.Path:
		to.Path = &Path{fill(content.Fill), stroke(content.Stroke), content.Opacity, PathShape{points(content.Points), content.Closed}}
	case document.Combined:
		to.Combined = &Combined{
			Fill: fill(content.Fill), Stroke: stroke(content.Stroke), Opacity: content.Opacity, Drawn: Size(content.Drawn),
			Back: source(content.Back), Front: source(content.Front),
		}
		for _, contour := range content.Outline {
			to.Combined.Outline = append(to.Combined.Outline, points(contour))
		}
	case document.Text:
		to.Text = &Text{
			content.Text, content.Role, color(content.Color), number(content.FontSize),
			content.Font, length(content.LineHeight), string(content.Align), content.AutoWidth,
		}
	case document.Image:
		asset := assets[content.Asset]
		to.Image = &Image{content.Asset, string(asset.Type), content.File, asset.Width, asset.Height}
	case document.Instance:
		to.Instance = &Instance{content.Component, content.Choice, content.Hover, content.Texts}
	case document.Group:
		to.Group = &Group{}
	}
	return to
}

func source(from document.Source) Element {
	return element(document.Element{Attributes: document.Attributes{Name: from.Name, X: from.X, Y: from.Y, Width: from.Width, Height: from.Height, Content: from.Shape}}, nil)
}

func points(from []document.Vertex) []Vertex {
	var to []Vertex
	for _, at := range from {
		to = append(to, Vertex{at.X, at.Y, (*Point)(at.Before), (*Point)(at.After), at.Smooth})
	}
	return to
}

func click(from document.Action) *Click {
	switch from := from.(type) {
	case document.GoTo:
		return &Click{&from.Frame, from.Overlay, string(from.Transition.Effect), seconds(from.Transition)}
	case document.CloseOverlay:
		return &Click{Effect: string(from.Transition.Effect), Seconds: seconds(from.Transition)}
	}
	return nil
}

func seconds(from document.Transition) float64 {
	return float64(from.Duration) / float64(time.Second)
}

func fill(from *document.Value[document.Color]) *Value[Color] {
	if from == nil {
		return nil
	}
	to := color(*from)
	return &to
}

func length(from *document.Value[float64]) *Value[float64] {
	if from == nil {
		return nil
	}
	to := number(*from)
	return &to
}

func stroke(from *document.Stroke) *Stroke {
	if from == nil {
		return nil
	}
	return &Stroke{color(from.Color), from.Width}
}

func color(from document.Value[document.Color]) Value[Color] {
	if id, bound := from.Variable(); bound {
		return Value[Color]{Variable: &id}
	}
	direct, _ := from.Direct()
	to := Color(direct)
	return Value[Color]{Direct: &to}
}

func number(from document.Value[float64]) Value[float64] {
	if id, bound := from.Variable(); bound {
		return Value[float64]{Variable: &id}
	}
	direct, _ := from.Direct()
	return Value[float64]{Direct: &direct}
}
