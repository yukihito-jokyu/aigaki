package document

import (
	"fmt"
	"math"
	"slices"
)

type Layout struct {
	Direction Direction
	Wrap      bool
	Padding   Padding
	Gap       Value[float64]
}

type Direction string

const (
	Vertical   Direction = "vertical"
	Horizontal Direction = "horizontal"
)

func (l Layout) along() Side {
	if l.Direction == Horizontal {
		return Width
	}
	return Height
}

type Padding struct {
	Top, Right, Bottom, Left Value[float64]
}

type Sizing string

const (
	Fixed      Sizing = ""
	FillParent Sizing = "fill"
	HugContent Sizing = "hug"
)

type Side string

const (
	Width  Side = "width"
	Height Side = "height"
)

func (a Attributes) sizing(side Side) Sizing {
	if side == Width {
		return a.WidthBy
	}
	return a.HeightBy
}

type Rect struct {
	X, Y, Width, Height float64
}

type LaidOut map[ElementID]Rect

func (op LaidOut) apply(d *draft) error {
	d.laid = op
	return nil
}

type UnsizedError struct {
	Parent, Child ElementID
	Side          Side
}

func (e *UnsizedError) Error() string {
	return fmt.Sprintf("要素 %q と、中の要素 %q の %s が互いに決まりません", e.Parent, e.Child, e.Side)
}

func laysOut(content Content) bool {
	frame, ok := content.(Frame)
	return ok && frame.Layout != nil
}

func (d *draft) rect(id ElementID) Rect {
	if laid, ok := d.laid[id]; ok {
		return laid
	}
	row := d.elements[id]
	return Rect{row.X, row.Y, row.Width, row.Height}
}

func (d *draft) settle(id ElementID, sides ...Side) *Element {
	row, at := *d.elements[id], d.rect(id)
	delete(d.laid, id)
	row.X, row.Y, row.Width, row.Height = at.X, at.Y, at.Width, at.Height
	if row.WidthBy == FillParent && slices.Contains(sides, Width) {
		row.WidthBy = Fixed
	}
	if row.HeightBy == FillParent && slices.Contains(sides, Height) {
		row.HeightBy = Fixed
	}
	d.elements[id] = &row
	return &row
}

func (d *draft) settleLayouts(frames []ElementID) {
	beside := map[ElementID]Side{}
	for _, id := range frames {
		parent := d.places[id].element
		if d.elements[parent] == nil || !laysOut(d.elements[parent].Content) {
			continue
		}
		layout := d.elements[parent].Content.(Frame).Layout
		side := layout.along()
		if d.elements[id].sizing(side) != FillParent || !layout.Wrap && !d.followsContent(parent, side) {
			continue
		}
		for _, sibling := range d.elements[parent].Children {
			if row := d.elements[sibling]; row.sizing(side) == FillParent && !row.Hidden {
				beside[sibling] = side
			}
		}
	}
	for id, side := range beside {
		d.settle(id, side)
	}
	for _, id := range frames {
		frame := d.settle(id)
		frame.WidthBy, frame.HeightBy = Fixed, Fixed
		for _, child := range frame.Children {
			d.settle(child, Width, Height)
		}
	}
}

func (d *draft) followsContent(id ElementID, side Side) bool {
	for d.elements[id] != nil && d.elements[id].sizing(side) == FillParent {
		id = d.places[id].element
	}
	return d.elements[id] != nil && d.elements[id].sizing(side) == HugContent
}

func (d *draft) keepUndecided(before tables) {
	for id, at := range d.laid {
		if before.elements[id] == nil || d.elements[id] == nil {
			continue
		}
		row := *d.elements[id]
		changed := !slices.Equal(before.inside(id), d.inside(id))
		if row.WidthBy == HugContent && (changed || before.decided(id, Width)) && !d.decided(id, Width) {
			row.Width = at.Width
		}
		if row.HeightBy == HugContent && (changed || before.decided(id, Height)) && !d.decided(id, Height) {
			row.Height = at.Height
		}
		d.elements[id] = &row
	}
}

func (t tables) decided(id ElementID, side Side) bool {
	row := t.elements[id]
	return laysOut(row.Content) && slices.ContainsFunc(row.Children, func(child ElementID) bool {
		if !t.shown(child) || t.flat(child, side, false) {
			return false
		}
		_, text := t.elements[child].Content.(Text)
		return text || t.elements[child].sizing(side) != FillParent || t.decided(child, side)
	})
}

func (t tables) inside(id ElementID) (found []ElementID) {
	if row := t.elements[id]; laysOut(row.Content) {
		for _, child := range row.Children {
			if t.shown(child) {
				found = append(append(found, child), t.inside(child)...)
			}
		}
	}
	return found
}

func (t tables) shown(id ElementID) bool {
	row := t.elements[id]
	_, group := row.Content.(Group)
	return !row.Hidden && (!group || slices.ContainsFunc(row.Children, t.shown))
}

func (c *checker) layout(layout *Layout) error {
	if layout == nil {
		return nil
	}
	if layout.Direction != Vertical && layout.Direction != Horizontal {
		return fmt.Errorf("並べる向き %q: %w", layout.Direction, ErrValue)
	}
	for _, length := range []Value[float64]{layout.Padding.Top, layout.Padding.Right, layout.Padding.Bottom, layout.Padding.Left, layout.Gap} {
		if err := c.length(length); err != nil {
			return err
		}
	}
	return nil
}

func checkSizes(before, after tables) error {
	for id, row := range after.elements {
		for _, side := range []Side{Width, Height} {
			if row.sizing(side) != HugContent {
				continue
			}
			child := after.unsized(row, side, false)
			if child != "" && before.leftUnsized(id, side) {
				child = after.unsized(row, side, true)
			}
			if child != "" {
				return &UnsizedError{id, child, side}
			}
		}
	}
	return nil
}

// 長さが 0 の要素も数えていた版のファイルには、いまの決まりでは断る形が残っている。
func (t tables) leftUnsized(id ElementID, side Side) bool {
	row := t.elements[id]
	return row == nil || row.sizing(side) == HugContent && t.unsized(row, side, false) != ""
}

func (c *checker) sizing(id ElementID, row *Element) error {
	for _, side := range []Side{Width, Height} {
		switch row.sizing(side) {
		case Fixed:
		case FillParent:
			parent := c.elements[c.places[id].element]
			if parent == nil || !laysOut(parent.Content) || !stretches(row.Content, side) {
				return fmt.Errorf("親に合わせる: %w", ErrType)
			}
		case HugContent:
			if !laysOut(row.Content) {
				return fmt.Errorf("内容に合わせる: %w", ErrType)
			}
		default:
			return fmt.Errorf("大きさの決め方 %q: %w", row.sizing(side), ErrValue)
		}
	}
	return nil
}

func stretches(content Content, side Side) bool {
	switch content := content.(type) {
	case Text:
		return side == Width && !content.AutoWidth
	case Path:
		return !content.straight(side)
	case Frame, Rectangle, Ellipse, Line, Polygon:
		return true
	}
	return false
}

func (p Path) straight(side Side) bool {
	along := func(at Point) float64 {
		if side == Width {
			return at.X
		}
		return at.Y
	}
	first := along(Point{p.Points[0].X, p.Points[0].Y})
	return !slices.ContainsFunc(p.Points, func(at Vertex) bool {
		return along(Point{at.X, at.Y}) != first || at.Before != nil && along(*at.Before) != first || at.After != nil && along(*at.After) != first
	})
}

func (t tables) unsized(row *Element, side Side, countFlat bool) ElementID {
	flows := row.Content.(Frame).Layout.along() == side
	var first ElementID
	for _, id := range row.Children {
		if !countFlat && t.flat(id, side, true) {
			continue
		}
		lacking := t.lacking(id, side, countFlat)
		if lacking == "" && !flows {
			return ""
		}
		if first == "" {
			first = lacking
		}
	}
	return first
}

func (t tables) lacking(id ElementID, side Side, countFlat bool) ElementID {
	row := t.elements[id]
	if row.sizing(side) != FillParent {
		return ""
	}
	if _, text := row.Content.(Text); text {
		return ""
	}
	if !laysOut(row.Content) {
		return id
	}
	return t.unsized(row, side, countFlat)
}

func (t tables) flat(id ElementID, side Side, countHidden bool) bool {
	start, end := t.span(id, side, countHidden)
	return end <= start
}

func (t tables) span(id ElementID, side Side, countHidden bool) (start, end float64) {
	row := t.elements[id]
	at, length := row.X, row.Width
	if side == Height {
		at, length = row.Y, row.Height
	}
	switch row.Content.(type) {
	case Group:
		start, end = math.Inf(1), math.Inf(-1)
		for _, child := range row.Children {
			if countHidden || t.shown(child) {
				from, to := t.span(child, side, countHidden)
				start, end = min(start, at+from), max(end, at+to)
			}
		}
		return start, end
	case Text, Instance:
		length = 1
	}
	if row.sizing(side) != Fixed {
		length = 1
	}
	return at, at + length
}
