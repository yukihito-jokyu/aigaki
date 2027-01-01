package screen

import (
	"maps"
	"math"
	"slices"
	"time"

	"aigaki/internal/domain/document"
)

type NewElement struct {
	ID        document.ElementID  `json:"id"`
	Page      document.PageID     `json:"page"`
	Parent    *document.ElementID `json:"parent,omitempty"`
	Name      string              `json:"name"`
	X         float64             `json:"x"`
	Y         float64             `json:"y"`
	Width     float64             `json:"width"`
	Height    float64             `json:"height"`
	Frame     *Frame              `json:"frame,omitempty"`
	Rectangle *Rectangle          `json:"rectangle,omitempty"`
	Ellipse   *Ellipse            `json:"ellipse,omitempty"`
	Line      *Line               `json:"line,omitempty"`
	Polygon   *Polygon            `json:"polygon,omitempty"`
	Path      *Path               `json:"path,omitempty"`
	Instance  *NewInstance        `json:"instance,omitempty"`
}

type NewInstance struct {
	Component document.ComponentID `json:"component"`
	Choice    []string             `json:"choice"`
}

type ElementChange struct {
	Name         *string             `json:"name,omitempty"`
	X            *float64            `json:"x,omitempty"`
	Y            *float64            `json:"y,omitempty"`
	Width        *float64            `json:"width,omitempty"`
	Height       *float64            `json:"height,omitempty"`
	Fill         *Value[Color]       `json:"fill,omitempty"`
	NoFill       bool                `json:"noFill,omitempty"`
	AddStroke    *Stroke             `json:"addStroke,omitempty"`
	StrokeColor  *Value[Color]       `json:"strokeColor,omitempty"`
	StrokeWidth  *float64            `json:"strokeWidth,omitempty"`
	NoStroke     bool                `json:"noStroke,omitempty"`
	Opacity      *float64            `json:"opacity,omitempty"`
	CornerRadius *Value[float64]     `json:"cornerRadius,omitempty"`
	Sides        *int                `json:"sides,omitempty"`
	Rising       *bool               `json:"rising,omitempty"`
	Path         *PathShape          `json:"path,omitempty"`
	Text         *string             `json:"text,omitempty"`
	Font         *string             `json:"font,omitempty"`
	FontSize     *Value[float64]     `json:"fontSize,omitempty"`
	LineHeight   *float64            `json:"lineHeight,omitempty"`
	Align        *string             `json:"align,omitempty"`
	AutoWidth    *bool               `json:"autoWidth,omitempty"`
	Mode         *string             `json:"mode,omitempty"`
	Into         *document.ElementID `json:"into,omitempty"`
	WidthBy      *string             `json:"widthBy,omitempty"`
	HeightBy     *string             `json:"heightBy,omitempty"`
	AddLayout    *Layout             `json:"addLayout,omitempty"`
	NoLayout     bool                `json:"noLayout,omitempty"`
	StaysFrom    int                 `json:"staysFrom,omitempty"`
	Direction    *string             `json:"direction,omitempty"`
	Wrap         *bool               `json:"wrap,omitempty"`
	Columns      *int                `json:"columns,omitempty"`
	Gap          *Value[float64]     `json:"gap,omitempty"`
	RowGap       *Value[float64]     `json:"rowGap,omitempty"`
	PadTop       *Value[float64]     `json:"padTop,omitempty"`
	PadRight     *Value[float64]     `json:"padRight,omitempty"`
	PadBottom    *Value[float64]     `json:"padBottom,omitempty"`
	PadLeft      *Value[float64]     `json:"padLeft,omitempty"`

	Texts  map[document.TextRole]string `json:"texts,omitempty"`
	Choice []string                     `json:"choice,omitempty"`

	Click   *Click   `json:"click,omitempty"`
	NoClick bool     `json:"noClick,omitempty"`
	Hover   []string `json:"hover,omitempty"`
	NoHover bool     `json:"noHover,omitempty"`
	Scroll  *string  `json:"scroll,omitempty"`
}

type NewText struct {
	ID     document.ElementID  `json:"id"`
	Page   document.PageID     `json:"page"`
	Parent *document.ElementID `json:"parent,omitempty"`
	Name   string              `json:"name"`
	X      float64             `json:"x"`
	Y      float64             `json:"y"`
	Width  float64             `json:"width"`
	Height float64             `json:"height"`
	Text   Text                `json:"text"`
}

func (d *Documents) CreateElement(id document.FileID, revision int, element NewElement) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		parent, siblings := holding(now, element.Page, element.Parent)
		return []document.Operation{document.CreateElement{
			ID:     element.ID,
			Parent: parent,
			Index:  len(siblings),
			Attributes: document.Attributes{
				Name: element.Name, X: element.X, Y: element.Y, Width: element.Width, Height: element.Height,
				Content: element.content(),
			},
		}}
	})
}

func (e NewElement) content() document.Content {
	switch {
	case e.Frame != nil:
		return document.Frame{Mode: document.Mode(e.Frame.Mode), Fill: fillOf(e.Frame.Fill), Layout: layoutOf(e.Frame.Layout)}
	case e.Rectangle != nil:
		return document.Rectangle{
			Fill: fillOf(e.Rectangle.Fill), Stroke: strokeOf(e.Rectangle.Stroke), Opacity: e.Rectangle.Opacity,
			CornerRadius: numberOf(e.Rectangle.CornerRadius),
		}
	case e.Ellipse != nil:
		return document.Ellipse{Fill: fillOf(e.Ellipse.Fill), Stroke: strokeOf(e.Ellipse.Stroke), Opacity: e.Ellipse.Opacity}
	case e.Line != nil:
		return document.Line{Stroke: *strokeOf(&e.Line.Stroke), Opacity: e.Line.Opacity, Rising: e.Line.Rising}
	case e.Polygon != nil:
		return document.Polygon{Fill: fillOf(e.Polygon.Fill), Stroke: strokeOf(e.Polygon.Stroke), Opacity: e.Polygon.Opacity, Sides: e.Polygon.Sides}
	case e.Path != nil:
		return document.Path{Fill: fillOf(e.Path.Fill), Stroke: strokeOf(e.Path.Stroke), Opacity: e.Path.Opacity, Points: pointsOf(e.Path.Points), Closed: e.Path.Closed}
	case e.Instance != nil:
		return document.Instance{Component: e.Instance.Component, Choice: e.Instance.Choice}
	}
	return nil
}

func pointsOf(from []Vertex) []document.Vertex {
	var to []document.Vertex
	for _, at := range from {
		to = append(to, document.Vertex{X: at.X, Y: at.Y, Before: (*document.Point)(at.Before), After: (*document.Point)(at.After), Smooth: at.Smooth})
	}
	return to
}

func fillOf(from *Value[Color]) *document.Value[document.Color] {
	if from == nil {
		return nil
	}
	to := colorOf(*from)
	return &to
}

func strokeOf(from *Stroke) *document.Stroke {
	if from == nil {
		return nil
	}
	return &document.Stroke{Color: colorOf(from.Color), Width: from.Width}
}

func colorOf(from Value[Color]) document.Value[document.Color] {
	if from.Direct == nil {
		return variableOf[document.Color](from.Variable)
	}
	return document.Direct(document.Color(*from.Direct))
}

func numberOf(from Value[float64]) document.Value[float64] {
	if from.Direct == nil {
		return variableOf[float64](from.Variable)
	}
	return document.Direct(*from.Direct)
}

func variableOf[T document.Color | float64](id *document.VariableID) document.Value[T] {
	if id == nil {
		return document.FromVariable[T]("")
	}
	return document.FromVariable[T](*id)
}

func (d *Documents) CreateText(id document.FileID, revision int, text NewText) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		parent, siblings := holding(now, text.Page, text.Parent)
		return []document.Operation{document.CreateElement{
			ID:     text.ID,
			Parent: parent,
			Index:  len(siblings),
			Attributes: document.Attributes{
				Name: text.Name, X: text.X, Y: text.Y, Width: text.Width, Height: text.Height,
				Content: document.Text{
					Text: text.Text.Text, Role: text.Text.Role, Color: colorOf(text.Text.Color), FontSize: numberOf(text.Text.FontSize),
					Font: text.Text.Font, LineHeight: lengthOf(text.Text.LineHeight), Align: document.Align(text.Text.Align), AutoWidth: text.Text.AutoWidth,
				},
			},
		}}
	})
}

func lengthOf(from *Value[float64]) *document.Value[float64] {
	if from == nil {
		return nil
	}
	to := numberOf(*from)
	return &to
}

func (d *Documents) ChangeElements(id document.FileID, revision int, changes map[document.ElementID]ElementChange, laid map[document.ElementID]Rect) (int, error) {
	return d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		var updates document.UpdateElements
		var written []document.Operation
		into := map[document.ElementID]document.ElementID{}
		for element, change := range changes {
			to := now.Elements[element].Attributes
			if change.WidthBy != nil || change.HeightBy != nil {
				to = laidAt(to, laid, element)
			}
			updates = append(updates, document.UpdateElement{ID: element, Attributes: change.of(to), StaysFrom: change.StaysFrom})
			if change.Texts != nil {
				written = append(written, document.ChangeTexts{ID: element, Texts: change.Texts})
			}
			if change.Into != nil {
				into[element] = *change.Into
			}
		}
		return append(append(reparent(now, into), updates), written...)
	})
}

func (d *Documents) MoveElements(id document.FileID, revision int, elements []document.ElementID, dx, dy float64, into map[document.ElementID]document.ElementID, laid map[document.ElementID]Rect) (int, error) {
	unmoved := maps.Clone(laid)
	return d.editLaid(id, revision, unmoved, func(now document.Contents) []document.Operation {
		arranged := inLayouts(now)
		moved := slices.DeleteFunc(outermost(now, elements), func(element document.ElementID) bool {
			_, leaving := into[element]
			return arranged[element] && !leaving
		})
		for _, element := range moved {
			row := now.Elements[element]
			row.Attributes = laidAt(row.Attributes, laid, element)
			now.Elements[element] = row
			delete(unmoved, element)
		}
		update := updated(now, moved, func(to *document.Attributes) {
			to.X = shifted(to.X, dx)
			to.Y = shifted(to.Y, dy)
		})
		return append([]document.Operation{update}, reparent(now, into)...)
	})
}

func inLayouts(now document.Contents) map[document.ElementID]bool {
	found := map[document.ElementID]bool{}
	for _, row := range now.Elements {
		if frame, ok := row.Content.(document.Frame); ok && frame.Layout != nil {
			for _, child := range row.Children {
				found[child] = true
			}
		}
	}
	return found
}

func reparent(now document.Contents, into map[document.ElementID]document.ElementID) []document.Operation {
	elements := outermost(now, slices.Collect(maps.Keys(into)))
	for i := 0; i < len(elements); i++ {
		elements = slices.Insert(elements, i+1, now.Elements[elements[i]].Children...)
	}
	var operations []document.Operation
	added := map[document.Parent]int{}
	for _, element := range elements {
		if holder, changing := into[element]; changing {
			to := destinationOf(now, element, holder)
			added[placeOf(now, element).parent]--
			operations = append(operations, document.MoveElements{IDs: []document.ElementID{element}, Parent: to.parent, Index: to.children + added[to.parent]})
			added[to.parent]++
		}
	}
	return operations
}

func shifted(at, by float64) float64 {
	if math.Abs(by) < 2e-6 {
		return at
	}
	return math.Round((at+by)*1e6) / 1e6
}

func (d *Documents) DuplicateElements(id document.FileID, revision int, as map[document.ElementID]document.ElementID, dx, dy float64) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		copies := map[document.ElementID]document.ElementID{}
		for _, element := range outermost(now, slices.Collect(maps.Keys(as))) {
			copies[element] = as[element]
		}
		return []document.Operation{document.DuplicateElements{As: copies, DX: dx, DY: dy}}
	})
}

func (d *Documents) CopyElements(id document.FileID, revision int, elements []document.ElementID, laid map[document.ElementID]Rect) (roots []document.ElementID, err error) {
	copied, err := d.session.Remember(id, revision, func(now document.Document, before document.Copied) document.Copied {
		if copied := now.Copy(outermost(now.Contents(), elements), laidOut(laid)); len(copied.Roots) > 0 {
			return copied
		}
		return before
	})
	for _, root := range copied.Roots {
		roots = append(roots, root.ID)
	}
	return roots, err
}

func (d *Documents) PasteElements(id document.FileID, revision int, as map[document.ElementID]document.ElementID, page document.PageID, selected []document.ElementID, step float64, laid map[document.ElementID]Rect) (int, error) {
	copied, err := d.session.Remember(id, revision, func(_ document.Document, copied document.Copied) document.Copied {
		maps.DeleteFunc(as, func(id, _ document.ElementID) bool {
			return !slices.ContainsFunc(copied.Roots, func(root document.CopiedRoot) bool { return root.ID == id })
		})
		return copied.PastedAs(as, selected)
	})
	if err != nil {
		return 0, err
	}
	return d.editLaid(id, revision, laid, func(document.Contents) []document.Operation {
		return []document.Operation{document.PasteElements{Copied: copied, As: as, Page: page, Step: step}}
	})
}

func (d *Documents) DeleteElements(id document.FileID, revision int, elements []document.ElementID, laid map[document.ElementID]Rect, withTexts, withLinks bool) (int, error) {
	return d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		return []document.Operation{document.DeleteElements{IDs: outermost(now, elements), WithTexts: withTexts, WithLinks: withLinks}}
	})
}

func (d *Documents) update(id document.FileID, revision int, elements []document.ElementID, change func(*document.Attributes)) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		return []document.Operation{updated(now, outermost(now, elements), change)}
	})
}

func updated(now document.Contents, elements []document.ElementID, change func(*document.Attributes)) document.UpdateElements {
	var updates document.UpdateElements
	for _, element := range elements {
		to := now.Elements[element].Attributes
		change(&to)
		updates = append(updates, document.UpdateElement{ID: element, Attributes: to})
	}
	return updates
}

func (d *Documents) edit(id document.FileID, revision int, change func(now document.Contents) []document.Operation) (int, error) {
	file, err := d.session.Get(id)
	if err != nil {
		return 0, err
	}
	changed, err := d.session.Apply(id, revision, change(file.Document.Contents())...)
	return changed.Revision, err
}

func actionOf(from Click) document.Action {
	transition := document.Transition{Effect: document.Effect(from.Effect), Duration: time.Duration(math.Round(from.Seconds * float64(time.Second)))}
	if from.Frame == nil {
		return document.CloseOverlay{Transition: transition}
	}
	return document.GoTo{Frame: *from.Frame, Overlay: from.Overlay, Transition: transition}
}

func (c ElementChange) of(to document.Attributes) document.Attributes {
	if c.Name != nil {
		to.Name = *c.Name
	}
	if c.Click != nil {
		to.Click = actionOf(*c.Click)
	}
	if c.NoClick {
		to.Click = nil
	}
	if c.X != nil {
		to.X = *c.X
	}
	if c.Y != nil {
		to.Y = *c.Y
	}
	if c.Width != nil {
		to.Width = *c.Width
	}
	if c.Height != nil {
		to.Height = *c.Height
	}
	if c.Fill != nil {
		to.Content = filled(to.Content, fillOf(c.Fill))
	}
	if c.NoFill {
		to.Content = filled(to.Content, nil)
	}
	if c.AddStroke != nil || c.StrokeColor != nil || c.StrokeWidth != nil || c.NoStroke {
		to.Content = c.stroked(to.Content)
	}
	if c.Opacity != nil {
		to.Content = faded(to.Content, *c.Opacity)
	}
	if c.CornerRadius != nil {
		to.Content = with(to.Content, func(shape *document.Rectangle) { shape.CornerRadius = numberOf(*c.CornerRadius) })
	}
	if c.Sides != nil {
		to.Content = with(to.Content, func(shape *document.Polygon) { shape.Sides = *c.Sides })
	}
	if c.Rising != nil {
		to.Content = with(to.Content, func(line *document.Line) { line.Rising = *c.Rising })
	}
	if c.Path != nil {
		to.Content = with(to.Content, func(path *document.Path) { path.Points, path.Closed = pointsOf(c.Path.Points), c.Path.Closed })
	}
	if c.Mode != nil {
		to.Content = with(to.Content, func(frame *document.Frame) { frame.Mode = document.Mode(*c.Mode) })
	}
	if c.Choice != nil {
		to.Content = with(to.Content, func(placed *document.Instance) { placed.Choice = c.Choice })
	}
	if c.Hover != nil || c.NoHover {
		to.Content = with(to.Content, func(placed *document.Instance) { placed.Hover = c.Hover })
	}
	if c.Scroll != nil {
		to.Content = with(to.Content, func(frame *document.Frame) { frame.Scroll = document.Scroll(*c.Scroll) })
	}
	if c.WidthBy != nil {
		to.WidthBy = document.Sizing(*c.WidthBy)
	}
	if c.HeightBy != nil {
		to.HeightBy = document.Sizing(*c.HeightBy)
	}
	if c.AddLayout != nil || c.NoLayout || c.Direction != nil || c.Wrap != nil || c.Columns != nil || c.Gap != nil || c.RowGap != nil || c.PadTop != nil || c.PadRight != nil || c.PadBottom != nil || c.PadLeft != nil {
		to.Content = with(to.Content, func(frame *document.Frame) { frame.Layout = c.layout(frame.Layout) })
	}
	if c.Text != nil || c.Font != nil || c.FontSize != nil || c.LineHeight != nil || c.Align != nil || c.AutoWidth != nil {
		to.Content = c.written(to.Content)
	}
	return to
}

func with[T document.Content](content document.Content, change func(*T)) document.Content {
	of, ok := content.(T)
	if !ok {
		return nil
	}
	change(&of)
	return of
}

func (c ElementChange) stroked(content document.Content) document.Content {
	switch content := content.(type) {
	case document.Rectangle:
		content.Stroke = c.stroke(content.Stroke)
		return content
	case document.Ellipse:
		content.Stroke = c.stroke(content.Stroke)
		return content
	case document.Polygon:
		content.Stroke = c.stroke(content.Stroke)
		return content
	case document.Path:
		content.Stroke = c.stroke(content.Stroke)
		return content
	case document.Combined:
		content.Stroke = c.stroke(content.Stroke)
		return content
	case document.Line:
		if !c.NoStroke {
			content.Stroke = *c.stroke(&content.Stroke)
			return content
		}
	}
	return nil
}

func (c ElementChange) stroke(now *document.Stroke) *document.Stroke {
	if now == nil {
		now = strokeOf(c.AddStroke)
	}
	if now == nil || c.NoStroke {
		return nil
	}
	to := *now
	if c.StrokeColor != nil {
		to.Color = colorOf(*c.StrokeColor)
	}
	if c.StrokeWidth != nil {
		to.Width = *c.StrokeWidth
	}
	return &to
}

func faded(content document.Content, opacity float64) document.Content {
	switch content := content.(type) {
	case document.Rectangle:
		content.Opacity = opacity
		return content
	case document.Ellipse:
		content.Opacity = opacity
		return content
	case document.Line:
		content.Opacity = opacity
		return content
	case document.Polygon:
		content.Opacity = opacity
		return content
	case document.Path:
		content.Opacity = opacity
		return content
	case document.Combined:
		content.Opacity = opacity
		return content
	}
	return nil
}

func (c ElementChange) written(content document.Content) document.Content {
	text, ok := content.(document.Text)
	if !ok {
		return nil
	}
	if c.Text != nil {
		text.Text = *c.Text
	}
	if c.Font != nil {
		text.Font = *c.Font
	}
	if c.FontSize != nil {
		text.FontSize = numberOf(*c.FontSize)
	}
	if c.LineHeight != nil {
		height := document.Direct(*c.LineHeight)
		text.LineHeight = &height
	}
	if c.Align != nil {
		text.Align = document.Align(*c.Align)
	}
	if c.AutoWidth != nil {
		text.AutoWidth = *c.AutoWidth
	}
	return text
}

func filled(content document.Content, fill *document.Value[document.Color]) document.Content {
	switch content := content.(type) {
	case document.Frame:
		content.Fill = fill
		return content
	case document.Rectangle:
		content.Fill = fill
		return content
	case document.Ellipse:
		content.Fill = fill
		return content
	case document.Polygon:
		content.Fill = fill
		return content
	case document.Path:
		content.Fill = fill
		return content
	case document.Combined:
		content.Fill = fill
		return content
	case document.Text:
		if fill == nil {
			return nil
		}
		content.Color = *fill
		return content
	}
	return nil
}

func outermost(now document.Contents, elements []document.ElementID) []document.ElementID {
	wanted := make(map[document.ElementID]bool, len(elements))
	for _, id := range elements {
		wanted[id] = true
	}
	var found []document.ElementID
	var visit func(ids []document.ElementID)
	visit = func(ids []document.ElementID) {
		for _, id := range ids {
			if wanted[id] {
				found = append(found, id)
			} else {
				visit(now.Elements[id].Children)
			}
		}
	}
	for _, page := range now.Settings.PageOrder {
		visit(now.Pages[page].Children)
	}
	return found
}

func holding(now document.Contents, page document.PageID, parent *document.ElementID) (document.Parent, []document.ElementID) {
	if parent != nil {
		return document.InElement(*parent), now.Elements[*parent].Children
	}
	return document.InPage(page), now.Pages[page].Children
}

type place struct {
	parent   document.Parent
	element  document.ElementID
	children int
}

func placeOf(now document.Contents, id document.ElementID) place {
	for page, row := range now.Pages {
		if slices.Contains(row.Children, id) {
			return place{parent: document.InPage(page), children: len(row.Children)}
		}
	}
	for parent, row := range now.Elements {
		if slices.Contains(row.Children, id) {
			return place{parent: document.InElement(parent), element: parent, children: len(row.Children)}
		}
	}
	return place{}
}

func pageOf(now document.Contents, id document.ElementID) place {
	at := placeOf(now, id)
	for above := placeOf(now, at.element); above != (place{}); above = placeOf(now, at.element) {
		at = above
	}
	return at
}

func destinationOf(now document.Contents, id, holder document.ElementID) place {
	page := pageOf(now, id)
	if holder == "" {
		return page
	}
	if !document.Holds(now.Elements[holder].Content) || pageOf(now, holder) != page {
		return place{}
	}
	return place{parent: document.InElement(holder), children: len(now.Elements[holder].Children)}
}
