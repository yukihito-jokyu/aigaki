package document

import (
	"crypto/rand"
	"fmt"
	"maps"
	"reflect"
	"regexp"
)

type (
	FileID      string
	PageID      string
	ElementID   string
	ComponentID string
	VariableID  string
	AssetID     string
)

func NewID[T ~string]() T {
	return T(rand.Text())
}

var generated = regexp.MustCompile(`^[A-Z2-7]{26,64}$`)

func IsGenerated(id FileID) bool {
	return generated.MatchString(string(id))
}

type Contents struct {
	ID         FileID
	Settings   Settings
	Pages      map[PageID]Page
	Elements   map[ElementID]Element
	Components map[ComponentID]Component
	Colors     map[VariableID]Variable[Color]
	Numbers    map[VariableID]Variable[float64]
	Assets     map[AssetID]Asset
}

type Settings struct {
	Name      string
	Mode      Mode
	PageOrder []PageID
}

type Page struct {
	Name     string
	Mode     Mode
	Children []ElementID
}

type Element struct {
	Attributes
	Children []ElementID
}

type Attributes struct {
	Name                string
	X, Y, Width, Height float64
	WidthBy, HeightBy   Sizing
	Hidden, Locked      bool
	Click               Action
	Content             Content
}

type Content interface{ content() }

type Frame struct {
	Mode   Mode
	Fill   *Value[Color]
	Layout *Layout
	Scroll Scroll
}

type Scroll string

const (
	NoScroll         Scroll = ""
	ScrollVertical   Scroll = "vertical"
	ScrollHorizontal Scroll = "horizontal"
)

type Group struct{}

type Stroke struct {
	Color Value[Color]
	Width float64
}

type Rectangle struct {
	Fill         *Value[Color]
	Stroke       *Stroke
	Opacity      float64
	CornerRadius Value[float64]
}

type Ellipse struct {
	Fill    *Value[Color]
	Stroke  *Stroke
	Opacity float64
}

type Line struct {
	Stroke  Stroke
	Opacity float64
	Rising  bool
}

type Polygon struct {
	Fill    *Value[Color]
	Stroke  *Stroke
	Opacity float64
	Sides   int
}

type Point struct{ X, Y float64 }

type Vertex struct {
	X, Y          float64
	Before, After *Point
	Smooth        bool
}

type Path struct {
	Fill    *Value[Color]
	Stroke  *Stroke
	Opacity float64
	Points  []Vertex
	Closed  bool
}

type Combined struct {
	Fill        *Value[Color]
	Stroke      *Stroke
	Opacity     float64
	Outline     [][]Vertex
	Drawn       Size
	Back, Front Source
}

type Source struct {
	Name                string
	X, Y, Width, Height float64
	Shape               Shape
}

type TextRole string

type Align string

const (
	AlignLeft   Align = ""
	AlignCenter Align = "center"
	AlignRight  Align = "right"
)

type Text struct {
	Text       string
	Role       TextRole
	Color      Value[Color]
	FontSize   Value[float64]
	Font       string
	LineHeight *Value[float64]
	Align      Align
	AutoWidth  bool
}

type Image struct {
	Asset AssetID
	File  string
}

type Instance struct {
	Component ComponentID
	Choice    []string
	Hover     []string
	Texts     map[TextRole]string
}

func Holds(content Content) bool {
	switch content.(type) {
	case Frame, Rectangle, Ellipse, Polygon:
		return true
	default:
		return false
	}
}

func (Frame) content()     {}
func (Group) content()     {}
func (Rectangle) content() {}
func (Ellipse) content()   {}
func (Line) content()      {}
func (Polygon) content()   {}
func (Path) content()      {}
func (Combined) content()  {}
func (Text) content()      {}
func (Image) content()     {}
func (Instance) content()  {}

type Component struct {
	Axes     []Axis
	Variants []Variant
}

type Axis struct {
	Name    string
	Options []string
}

type Variant struct {
	Choice []string
	Root   ElementID
}

type AssetType string

const (
	PNG  AssetType = "png"
	JPEG AssetType = "jpeg"
)

type Asset struct {
	Type          AssetType
	Width, Height int
}

func (a Asset) Turned() Asset {
	return Asset{Type: a.Type, Width: a.Height, Height: a.Width}
}

type Document struct {
	id     FileID
	tables tables
	places map[ElementID]Parent
}

type tables struct {
	settings   *Settings
	pages      map[PageID]*Page
	elements   map[ElementID]*Element
	components map[ComponentID]*Component
	colors     map[VariableID]*Variable[Color]
	numbers    map[VariableID]*Variable[float64]
	assets     map[AssetID]*Asset
}

func New(contents Contents) (Document, error) {
	settings := clone(contents.Settings)
	t := tables{
		settings:   &settings,
		pages:      rows(contents.Pages),
		elements:   rows(contents.Elements),
		components: rows(contents.Components),
		colors:     rows(contents.Colors),
		numbers:    rows(contents.Numbers),
		assets:     rows(contents.Assets),
	}
	if contents.ID == "" {
		return Document{}, fmt.Errorf("ファイルの識別子: %w", ErrValue)
	}
	if !validText(reflect.ValueOf(contents)) {
		return Document{}, fmt.Errorf("UTF-8 でない文字列: %w", ErrValue)
	}
	places, err := checkAll(t)
	if err != nil {
		return Document{}, err
	}
	return Document{id: contents.ID, tables: t, places: places}, nil
}

func (d Document) ID() FileID {
	return d.id
}

func (d Document) Name() string {
	return d.tables.settings.Name
}

func (d Document) Contents() Contents {
	return Contents{
		ID:         d.id,
		Settings:   clone(*d.tables.settings),
		Pages:      values(d.tables.pages),
		Elements:   values(d.tables.elements),
		Components: values(d.tables.components),
		Colors:     values(d.tables.colors),
		Numbers:    values(d.tables.numbers),
		Assets:     values(d.tables.assets),
	}
}

func (c *Contents) DropUnusedAssets() {
	used := map[AssetID]bool{}
	for _, row := range c.Elements {
		if image, ok := row.Content.(Image); ok {
			used[image.Asset] = true
		}
	}
	maps.DeleteFunc(c.Assets, func(id AssetID, _ Asset) bool { return !used[id] })
}

func rows[K comparable, V any](values map[K]V) map[K]*V {
	rows := make(map[K]*V, len(values))
	for id, value := range values {
		value = clone(value)
		rows[id] = &value
	}
	return rows
}

func values[K comparable, V any](rows map[K]*V) map[K]V {
	values := make(map[K]V, len(rows))
	for id, row := range rows {
		values[id] = clone(*row)
	}
	return values
}
