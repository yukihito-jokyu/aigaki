package designfile

import (
	"encoding/json/v2"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

const (
	oldestVersion  = 1
	formatVersion  = 3
	manifestName   = "manifest.json"
	documentName   = "document.json"
	componentsName = "components.json"
	variablesName  = "variables.json"
	imageFolder    = "assets/"
)

func pageName(id document.PageID) string {
	return "pages/" + url.PathEscape(string(id)) + ".json"
}

func imageName(id document.AssetID, kind document.AssetType) string {
	return imageFolder + url.PathEscape(string(id)) + "." + string(kind)
}

type manifestJSON struct {
	FormatVersion int             `json:"formatVersion"`
	FileID        document.FileID `json:"fileId"`
	Revision      int             `json:"revision"`
	SavedAt       time.Time       `json:"savedAt"`
	Required      []string        `json:"required"`
}

type documentJSON struct {
	Name   string                         `json:"name"`
	Mode   document.Mode                  `json:"mode"`
	Pages  []document.PageID              `json:"pages"`
	Assets map[document.AssetID]assetJSON `json:"assets"`
}

type assetJSON struct {
	Type   document.AssetType `json:"type"`
	Width  int                `json:"width"`
	Height int                `json:"height"`
}

type pageJSON struct {
	Name     string        `json:"name"`
	Mode     document.Mode `json:"mode,omitzero"`
	Children []elementJSON `json:"children"`
}

type elementJSON struct {
	ID       document.ElementID `json:"id"`
	Name     string             `json:"name"`
	X        float64            `json:"x"`
	Y        float64            `json:"y"`
	Width    float64            `json:"width"`
	Height   float64            `json:"height"`
	WidthBy  document.Sizing    `json:"widthBy,omitzero"`
	HeightBy document.Sizing    `json:"heightBy,omitzero"`
	Hidden   bool               `json:"hidden"`
	Locked   bool               `json:"locked"`
	Click    *clickJSON         `json:"click,omitzero"`
	Frame    *frameJSON         `json:"frame,omitzero"`
	Group    *struct{}          `json:"group,omitzero"`
	Text     *textJSON          `json:"text,omitzero"`
	Image    *imageJSON         `json:"image,omitzero"`
	Instance *instanceJSON      `json:"instance,omitzero"`
	Line     *lineJSON          `json:"line,omitzero"`
	shapeJSON
	Children []elementJSON `json:"children,omitzero"`
}

type shapeJSON struct {
	Rectangle *rectangleJSON `json:"rectangle,omitzero"`
	Ellipse   *ellipseJSON   `json:"ellipse,omitzero"`
	Polygon   *polygonJSON   `json:"polygon,omitzero"`
	Path      *pathJSON      `json:"path,omitzero"`
	Combined  *combinedJSON  `json:"combined,omitzero"`
}

type clickJSON struct {
	GoTo         *goToJSON       `json:"goTo,omitzero"`
	CloseOverlay *transitionJSON `json:"closeOverlay,omitzero"`
}

type goToJSON struct {
	Frame      document.ElementID `json:"frame"`
	Overlay    bool               `json:"overlay"`
	Transition transitionJSON     `json:"transition"`
}

type transitionJSON struct {
	Effect   document.Effect `json:"effect"`
	Duration int64           `json:"durationNs"`
}

type frameJSON struct {
	Mode   document.Mode              `json:"mode,omitzero"`
	Fill   *valueJSON[document.Color] `json:"fill,omitzero"`
	Layout *layoutJSON                `json:"layout,omitzero"`
	Scroll document.Scroll            `json:"scroll,omitzero"`
}

type layoutJSON struct {
	Direction document.Direction  `json:"direction"`
	Wrap      bool                `json:"wrap,omitzero"`
	Columns   int                 `json:"columns,omitzero"`
	Padding   paddingJSON         `json:"padding"`
	Gap       *valueJSON[float64] `json:"gap"`
	RowGap    *valueJSON[float64] `json:"rowGap,omitzero"`
}

type paddingJSON struct {
	Top    *valueJSON[float64] `json:"top"`
	Right  *valueJSON[float64] `json:"right"`
	Bottom *valueJSON[float64] `json:"bottom"`
	Left   *valueJSON[float64] `json:"left"`
}

type strokeJSON struct {
	Color *valueJSON[document.Color] `json:"color"`
	Width float64                    `json:"width"`
}

type rectangleJSON struct {
	Fill         *valueJSON[document.Color] `json:"fill,omitzero"`
	Stroke       *strokeJSON                `json:"stroke,omitzero"`
	Opacity      *float64                   `json:"opacity,omitzero"`
	CornerRadius *valueJSON[float64]        `json:"cornerRadius"`
}

type ellipseJSON struct {
	Fill    *valueJSON[document.Color] `json:"fill,omitzero"`
	Stroke  *strokeJSON                `json:"stroke,omitzero"`
	Opacity *float64                   `json:"opacity,omitzero"`
}

type lineJSON struct {
	Stroke  *strokeJSON `json:"stroke"`
	Opacity *float64    `json:"opacity,omitzero"`
	Rising  bool        `json:"rising"`
}

type polygonJSON struct {
	Fill    *valueJSON[document.Color] `json:"fill,omitzero"`
	Stroke  *strokeJSON                `json:"stroke,omitzero"`
	Opacity *float64                   `json:"opacity,omitzero"`
	Sides   int                        `json:"sides"`
}

type pathJSON struct {
	Fill    *valueJSON[document.Color] `json:"fill,omitzero"`
	Stroke  *strokeJSON                `json:"stroke,omitzero"`
	Opacity *float64                   `json:"opacity,omitzero"`
	Closed  bool                       `json:"closed"`
	Points  []vertexJSON               `json:"points"`
}

type combinedJSON struct {
	Fill    *valueJSON[document.Color] `json:"fill,omitzero"`
	Stroke  *strokeJSON                `json:"stroke,omitzero"`
	Opacity *float64                   `json:"opacity,omitzero"`
	Outline [][]vertexJSON             `json:"outline"`
	Drawn   sizeJSON                   `json:"drawn"`
	Back    sourceJSON                 `json:"back"`
	Front   sourceJSON                 `json:"front"`
}

type sizeJSON struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type sourceJSON struct {
	Name   string  `json:"name"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
	shapeJSON
}

type vertexJSON struct {
	X      float64    `json:"x"`
	Y      float64    `json:"y"`
	Before *pointJSON `json:"before,omitzero"`
	After  *pointJSON `json:"after,omitzero"`
	Smooth bool       `json:"smooth"`
}

type pointJSON struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type textJSON struct {
	Text       string                     `json:"text"`
	Role       document.TextRole          `json:"role,omitzero"`
	Color      *valueJSON[document.Color] `json:"color"`
	FontSize   *valueJSON[float64]        `json:"fontSize"`
	Font       string                     `json:"font,omitzero"`
	LineHeight *valueJSON[float64]        `json:"lineHeight,omitzero"`
	Align      document.Align             `json:"align,omitzero"`
	AutoWidth  bool                       `json:"autoWidth,omitzero"`
}

type imageJSON struct {
	Asset document.AssetID `json:"asset"`
	File  string           `json:"file,omitzero"`
}

type instanceJSON struct {
	Component document.ComponentID         `json:"component"`
	Choice    []string                     `json:"choice"`
	Hover     []string                     `json:"hover,omitzero"`
	Texts     map[document.TextRole]string `json:"texts"`
}

type valueJSON[T document.Color | float64] struct {
	Direct   *T                   `json:"direct,omitzero"`
	Variable *document.VariableID `json:"variable,omitzero"`
}

type componentJSON struct {
	Axes     []axisJSON    `json:"axes"`
	Variants []variantJSON `json:"variants"`
}

type axisJSON struct {
	Name    string   `json:"name"`
	Options []string `json:"options"`
}

type variantJSON struct {
	Choice []string           `json:"choice"`
	Root   document.ElementID `json:"root"`
}

type variablesJSON struct {
	Colors  map[document.VariableID]variableJSON[document.Color] `json:"colors"`
	Numbers map[document.VariableID]variableJSON[float64]        `json:"numbers"`
}

type variableJSON[T document.Color | float64] struct {
	Name  string `json:"name"`
	Light T      `json:"light"`
	Dark  T      `json:"dark"`
}

var options = json.JoinOptions(
	json.Deterministic(true),
	json.RejectUnknownMembers(true),
	json.WithMarshalers(json.MarshalFunc(func(c document.Color) ([]byte, error) {
		return fmt.Appendf(nil, `"#%02x%02x%02x%02x"`, c.R, c.G, c.B, c.A), nil
	})),
	json.WithUnmarshalers(json.UnmarshalFunc(func(b []byte, c *document.Color) error {
		_, err := fmt.Sscanf(string(b), `"#%02x%02x%02x%02x"`, &c.R, &c.G, &c.B, &c.A)
		return err
	})),
)

type item struct {
	name  string
	json  []byte
	image document.AssetID
}

func encode(format int, version session.Snapshot, savedAt time.Time) ([]item, error) {
	c := version.Document.Contents()
	files := []struct {
		name  string
		value any
	}{
		{documentName, documentJSON{c.Settings.Name, c.Settings.Mode, c.Settings.PageOrder, convert(c.Assets, func(a document.Asset) assetJSON { return assetJSON(a) })}},
		{componentsName, convert(c.Components, encodeComponent)},
		{variablesName, variablesJSON{
			convert(c.Colors, func(v document.Variable[document.Color]) variableJSON[document.Color] {
				return variableJSON[document.Color](v)
			}),
			convert(c.Numbers, func(v document.Variable[float64]) variableJSON[float64] { return variableJSON[float64](v) }),
		}},
	}
	for _, id := range c.Settings.PageOrder {
		page := c.Pages[id]
		files = append(files, struct {
			name  string
			value any
		}{pageName(id), pageJSON{page.Name, page.Mode, encodeElements(c, page.Children)}})
	}

	items := make([]item, 1, 1+len(files)+len(c.Assets))
	for _, file := range files {
		content, err := json.Marshal(file.value, options)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", file.name, err)
		}
		items = append(items, item{name: file.name, json: content})
	}
	for _, id := range slices.Sorted(maps.Keys(c.Assets)) {
		items = append(items, item{name: imageName(id, c.Assets[id].Type), image: id})
	}
	manifest := manifestJSON{FormatVersion: format, FileID: c.ID, Revision: version.Revision, SavedAt: savedAt}
	for _, item := range items[1:] {
		manifest.Required = append(manifest.Required, item.name)
	}
	content, err := json.Marshal(manifest, options)
	items[0] = item{name: manifestName, json: content}
	return items, err
}

func convert[K comparable, From, To any](from map[K]From, to func(From) To) map[K]To {
	converted := make(map[K]To, len(from))
	for id, value := range from {
		converted[id] = to(value)
	}
	return converted
}

func encodeComponent(component document.Component) componentJSON {
	var encoded componentJSON
	for _, axis := range component.Axes {
		encoded.Axes = append(encoded.Axes, axisJSON(axis))
	}
	for _, variant := range component.Variants {
		encoded.Variants = append(encoded.Variants, variantJSON(variant))
	}
	return encoded
}

func encodeElements(c document.Contents, ids []document.ElementID) []elementJSON {
	var elements []elementJSON
	for _, id := range ids {
		from := c.Elements[id]
		to := elementJSON{
			ID: id, Name: from.Name,
			X: from.X, Y: from.Y, Width: from.Width, Height: from.Height, WidthBy: from.WidthBy, HeightBy: from.HeightBy,
			Hidden: from.Hidden, Locked: from.Locked,
			Children: encodeElements(c, from.Children),
		}
		switch click := from.Click.(type) {
		case document.GoTo:
			to.Click = &clickJSON{GoTo: &goToJSON{click.Frame, click.Overlay, encodeTransition(click.Transition)}}
		case document.CloseOverlay:
			transition := encodeTransition(click.Transition)
			to.Click = &clickJSON{CloseOverlay: &transition}
		}
		switch content := from.Content.(type) {
		case document.Frame:
			to.Frame = &frameJSON{content.Mode, encodeFill(content.Fill), encodeLayout(content.Layout), content.Scroll}
		case document.Group:
			to.Group = &struct{}{}
		case document.Line:
			to.Line = &lineJSON{encodeStroke(&content.Stroke), encodeOpacity(content.Opacity), content.Rising}
		case document.Shape:
			to.shapeJSON = encodeShape(content)
		case document.Text:
			to.Text = &textJSON{
				content.Text, content.Role, encodeValue(content.Color), encodeValue(content.FontSize),
				content.Font, encodeLength(content.LineHeight), content.Align, content.AutoWidth,
			}
		case document.Image:
			image := imageJSON(content)
			to.Image = &image
		case document.Instance:
			instance := instanceJSON(content)
			to.Instance = &instance
		}
		elements = append(elements, to)
	}
	return elements
}

func encodeShape(shape document.Shape) (to shapeJSON) {
	switch content := shape.(type) {
	case document.Rectangle:
		to.Rectangle = &rectangleJSON{encodeFill(content.Fill), encodeStroke(content.Stroke), encodeOpacity(content.Opacity), encodeValue(content.CornerRadius)}
	case document.Ellipse:
		to.Ellipse = &ellipseJSON{encodeFill(content.Fill), encodeStroke(content.Stroke), encodeOpacity(content.Opacity)}
	case document.Polygon:
		to.Polygon = &polygonJSON{encodeFill(content.Fill), encodeStroke(content.Stroke), encodeOpacity(content.Opacity), content.Sides}
	case document.Path:
		to.Path = &pathJSON{encodeFill(content.Fill), encodeStroke(content.Stroke), encodeOpacity(content.Opacity), content.Closed, encodePoints(content.Points)}
	case document.Combined:
		to.Combined = &combinedJSON{
			Fill: encodeFill(content.Fill), Stroke: encodeStroke(content.Stroke), Opacity: encodeOpacity(content.Opacity),
			Drawn: sizeJSON(content.Drawn), Back: encodeSource(content.Back), Front: encodeSource(content.Front),
		}
		for _, contour := range content.Outline {
			to.Combined.Outline = append(to.Combined.Outline, encodePoints(contour))
		}
	}
	return to
}

func encodeSource(from document.Source) sourceJSON {
	return sourceJSON{from.Name, from.X, from.Y, from.Width, from.Height, encodeShape(from.Shape)}
}

func encodeTransition(t document.Transition) transitionJSON {
	return transitionJSON{t.Effect, int64(t.Duration)}
}

func encodeFill(fill *document.Value[document.Color]) *valueJSON[document.Color] {
	if fill == nil {
		return nil
	}
	return encodeValue(*fill)
}

func encodeLayout(layout *document.Layout) *layoutJSON {
	if layout == nil {
		return nil
	}
	padding := layout.Padding
	encoded := &layoutJSON{
		Direction: layout.Direction,
		Wrap:      layout.Wrap,
		Columns:   layout.Columns,
		Padding:   paddingJSON{encodeValue(padding.Top), encodeValue(padding.Right), encodeValue(padding.Bottom), encodeValue(padding.Left)},
		Gap:       encodeValue(layout.Gap),
	}
	if layout.RowGap != document.Direct(0.0) {
		encoded.RowGap = encodeValue(layout.RowGap)
	}
	return encoded
}

func encodeStroke(stroke *document.Stroke) *strokeJSON {
	if stroke == nil {
		return nil
	}
	return &strokeJSON{encodeValue(stroke.Color), stroke.Width}
}

func encodeOpacity(opacity float64) *float64 {
	if opacity == 100 {
		return nil
	}
	return &opacity
}

func encodePoints(points []document.Vertex) []vertexJSON {
	var encoded []vertexJSON
	for _, at := range points {
		encoded = append(encoded, vertexJSON{at.X, at.Y, (*pointJSON)(at.Before), (*pointJSON)(at.After), at.Smooth})
	}
	return encoded
}

func encodeLength(length *document.Value[float64]) *valueJSON[float64] {
	if length == nil {
		return nil
	}
	return encodeValue(*length)
}

func encodeValue[T document.Color | float64](v document.Value[T]) *valueJSON[T] {
	if id, bound := v.Variable(); bound {
		return &valueJSON[T]{Variable: &id}
	}
	direct, _ := v.Direct()
	return &valueJSON[T]{Direct: &direct}
}

type elements map[document.ElementID]document.Element

func (all elements) decode(from []elementJSON) ([]document.ElementID, error) {
	var ids []document.ElementID
	for _, e := range from {
		if _, used := all[e.ID]; used {
			return nil, fmt.Errorf("要素 %q: %w", e.ID, document.ErrDuplicateID)
		}
		all[e.ID] = document.Element{}
		children, err := all.decode(e.Children)
		if err != nil {
			return nil, err
		}
		all[e.ID] = document.Element{
			Attributes: document.Attributes{
				Name: e.Name,
				X:    e.X, Y: e.Y, Width: e.Width, Height: e.Height, WidthBy: e.WidthBy, HeightBy: e.HeightBy,
				Hidden: e.Hidden, Locked: e.Locked,
				Click: decodeClick(e.Click), Content: decodeContent(e),
			},
			Children: children,
		}
		ids = append(ids, e.ID)
	}
	return ids, nil
}

func decodeClick(click *clickJSON) document.Action {
	switch {
	case click == nil:
		return nil
	case click.GoTo != nil:
		return document.GoTo{Frame: click.GoTo.Frame, Overlay: click.GoTo.Overlay, Transition: decodeTransition(click.GoTo.Transition)}
	case click.CloseOverlay != nil:
		return document.CloseOverlay{Transition: decodeTransition(*click.CloseOverlay)}
	default:
		return nil
	}
}

func decodeTransition(t transitionJSON) document.Transition {
	return document.Transition{Effect: t.Effect, Duration: time.Duration(t.Duration)}
}

func decodeContent(e elementJSON) document.Content {
	switch {
	case e.Frame != nil:
		return document.Frame{Mode: e.Frame.Mode, Fill: decodeFill(e.Frame.Fill), Layout: decodeLayout(e.Frame.Layout), Scroll: e.Frame.Scroll}
	case e.Group != nil:
		return document.Group{}
	case e.Line != nil:
		line := document.Line{Opacity: decodeOpacity(e.Line.Opacity), Rising: e.Line.Rising}
		if stroke := decodeStroke(e.Line.Stroke); stroke != nil {
			line.Stroke = *stroke
		}
		return line
	case e.Text != nil:
		return document.Text{
			Text: e.Text.Text, Role: e.Text.Role, Color: decodeValue(e.Text.Color), FontSize: decodeValue(e.Text.FontSize),
			Font: e.Text.Font, LineHeight: decodeLength(e.Text.LineHeight), Align: e.Text.Align, AutoWidth: e.Text.AutoWidth,
		}
	case e.Image != nil:
		return document.Image(*e.Image)
	case e.Instance != nil:
		return document.Instance(*e.Instance)
	default:
		return decodeShape(e.shapeJSON)
	}
}

func decodeShape(e shapeJSON) document.Shape {
	switch {
	case e.Rectangle != nil:
		return document.Rectangle{
			Fill: decodeFill(e.Rectangle.Fill), Stroke: decodeStroke(e.Rectangle.Stroke), Opacity: decodeOpacity(e.Rectangle.Opacity),
			CornerRadius: decodeValue(e.Rectangle.CornerRadius),
		}
	case e.Ellipse != nil:
		return document.Ellipse{Fill: decodeFill(e.Ellipse.Fill), Stroke: decodeStroke(e.Ellipse.Stroke), Opacity: decodeOpacity(e.Ellipse.Opacity)}
	case e.Polygon != nil:
		return document.Polygon{Fill: decodeFill(e.Polygon.Fill), Stroke: decodeStroke(e.Polygon.Stroke), Opacity: decodeOpacity(e.Polygon.Opacity), Sides: e.Polygon.Sides}
	case e.Path != nil:
		return document.Path{Fill: decodeFill(e.Path.Fill), Stroke: decodeStroke(e.Path.Stroke), Opacity: decodeOpacity(e.Path.Opacity), Closed: e.Path.Closed, Points: decodePoints(e.Path.Points)}
	case e.Combined != nil:
		combined := document.Combined{
			Fill: decodeFill(e.Combined.Fill), Stroke: decodeStroke(e.Combined.Stroke), Opacity: decodeOpacity(e.Combined.Opacity),
			Drawn: document.Size(e.Combined.Drawn), Back: decodeSource(e.Combined.Back), Front: decodeSource(e.Combined.Front),
		}
		for _, contour := range e.Combined.Outline {
			combined.Outline = append(combined.Outline, decodePoints(contour))
		}
		return combined
	default:
		return nil
	}
}

func decodeSource(e sourceJSON) document.Source {
	return document.Source{Name: e.Name, X: e.X, Y: e.Y, Width: e.Width, Height: e.Height, Shape: decodeShape(e.shapeJSON)}
}

func decodePoints(points []vertexJSON) []document.Vertex {
	var decoded []document.Vertex
	for _, at := range points {
		decoded = append(decoded, document.Vertex{X: at.X, Y: at.Y, Before: (*document.Point)(at.Before), After: (*document.Point)(at.After), Smooth: at.Smooth})
	}
	return decoded
}

func decodeFill(fill *valueJSON[document.Color]) *document.Value[document.Color] {
	if fill == nil {
		return nil
	}
	value := decodeValue(fill)
	return &value
}

func decodeLayout(layout *layoutJSON) *document.Layout {
	if layout == nil {
		return nil
	}
	padding := layout.Padding
	return &document.Layout{
		Direction: layout.Direction,
		Wrap:      layout.Wrap,
		Columns:   layout.Columns,
		Padding:   document.Padding{Top: decodeValue(padding.Top), Right: decodeValue(padding.Right), Bottom: decodeValue(padding.Bottom), Left: decodeValue(padding.Left)},
		Gap:       decodeValue(layout.Gap),
		RowGap:    decodeValue(layout.RowGap),
	}
}

func decodeStroke(stroke *strokeJSON) *document.Stroke {
	if stroke == nil {
		return nil
	}
	return &document.Stroke{Color: decodeValue(stroke.Color), Width: stroke.Width}
}

func decodeOpacity(opacity *float64) float64 {
	if opacity == nil {
		return 100
	}
	return *opacity
}

func decodeLength(length *valueJSON[float64]) *document.Value[float64] {
	if length == nil {
		return nil
	}
	value := decodeValue(length)
	return &value
}

func decodeValue[T document.Color | float64](v *valueJSON[T]) document.Value[T] {
	switch {
	case v != nil && v.Variable != nil:
		return document.FromVariable[T](*v.Variable)
	case v != nil && v.Direct != nil:
		return document.Direct(*v.Direct)
	default:
		return document.Value[T]{}
	}
}
