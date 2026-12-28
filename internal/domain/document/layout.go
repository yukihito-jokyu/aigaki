package document

import (
	"fmt"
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
	beside := map[ElementID][]Side{}
	hold := func(parent ElementID, side Side) {
		for _, id := range d.elements[parent].Children {
			if row := d.elements[id]; d.layout(parent).along() == side && row.sizing(side) == FillParent && !row.Hidden {
				beside[id] = append(beside[id], side)
			}
		}
	}
	for _, id := range frames {
		near := d.places[id].element
		for _, side := range []Side{Width, Height} {
			for child := id; d.elements[child].sizing(side) == FillParent; child = d.places[child].element {
				parent := d.places[child].element
				if d.elements[parent] == nil || !laysOut(d.elements[parent].Content) {
					break
				}
				if layout := d.layout(parent); layout.Wrap && layout.along() == side {
					hold(parent, side)
				} else if layout.Wrap || child == id && d.followsContent(near, side) {
					hold(near, side)
				}
			}
		}
	}
	for id, sides := range beside {
		d.settle(id, sides...)
	}
	for _, id := range frames {
		frame := d.settle(id)
		frame.WidthBy, frame.HeightBy = Fixed, Fixed
		for _, child := range frame.Children {
			d.settle(child, Width, Height)
		}
	}
}

func (d *draft) layout(id ElementID) *Layout {
	return d.elements[id].Content.(Frame).Layout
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
		if !t.shown(child) {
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

func checkSizes(t tables) error {
	c := checker{tables: t}
	for id, row := range c.elements {
		for _, side := range []Side{Width, Height} {
			if row.sizing(side) != HugContent {
				continue
			}
			if child := c.unsized(row, side); child != "" {
				return &UnsizedError{id, child, side}
			}
		}
	}
	return nil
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

func (c *checker) unsized(row *Element, side Side) ElementID {
	flows := row.Content.(Frame).Layout.along() == side
	var first ElementID
	for _, id := range row.Children {
		lacking := c.lacking(id, side)
		if lacking == "" && !flows {
			return ""
		}
		if first == "" {
			first = lacking
		}
	}
	return first
}

func (c *checker) lacking(id ElementID, side Side) ElementID {
	row := c.elements[id]
	if row.sizing(side) != FillParent {
		return ""
	}
	if _, text := row.Content.(Text); text {
		return ""
	}
	if !laysOut(row.Content) {
		return id
	}
	return c.unsized(row, side)
}
