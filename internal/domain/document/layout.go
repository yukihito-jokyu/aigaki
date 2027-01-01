package document

import (
	"cmp"
	"fmt"
	"math"
	"reflect"
	"slices"
)

type Layout struct {
	Direction Direction
	Wrap      bool
	Columns   int
	Padding   Padding
	Gap       Value[float64]
	RowGap    Value[float64]
}

type Direction string

const (
	Vertical   Direction = "vertical"
	Horizontal Direction = "horizontal"
	Grid       Direction = "grid"
)

func (l Layout) along() Side {
	switch l.Direction {
	case Horizontal:
		return Width
	case Vertical:
		return Height
	}
	return ""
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

func (r Rect) span(side Side) (start, end float64) {
	if side == Width {
		return r.X, r.X + r.Width
	}
	return r.Y, r.Y + r.Height
}

func (r Rect) with(other Rect) Rect {
	right, bottom := max(r.X+r.Width, other.X+other.Width), max(r.Y+r.Height, other.Y+other.Height)
	x, y := min(r.X, other.X), min(r.Y, other.Y)
	return Rect{x, y, tidy(right - x), tidy(bottom - y)}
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

func inGrid(content Content) bool {
	return laysOut(content) && content.(Frame).Layout.Direction == Grid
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

func (d *draft) settleAround(freed []UpdateElement) {
	for _, update := range freed {
		var around, moving []ElementID
		for id := d.places[update.ID].element; len(around)+1 != update.StaysFrom && d.elements[id] != nil && laysOut(d.elements[id].Content); id = d.places[id].element {
			around = append(around, id)
			if layout := d.elements[id].Content.(Frame).Layout; update.StaysFrom > 0 || layout.Direction == Grid || layout.Wrap || d.followsContent(id, layout.along()) {
				moving = around
			}
		}
		for _, id := range moving {
			side := d.elements[id].Content.(Frame).Layout.along()
			if side == "" {
				continue
			}
			for _, child := range d.elements[id].Children {
				if row := d.elements[child]; row.sizing(side) == FillParent && !row.Hidden {
					d.settle(child, side)
				}
			}
		}
	}
}

func (d *draft) settleLayouts(freed []UpdateElement) {
	d.settleAround(freed)
	for _, update := range freed {
		frame := d.settle(update.ID)
		frame.WidthBy, frame.HeightBy = Fixed, Fixed
		for _, child := range frame.Children {
			d.settle(child, Width, Height)
		}
	}
}

type seen struct {
	id  ElementID
	box Rect
}

func (d *draft) orderAsSeen(id ElementID) error {
	children, err := d.children(InElement(id))
	if err != nil {
		return err
	}
	along, across := d.elements[id].Content.(Frame).Layout.along(), Width
	if along == Width {
		across = Height
	}
	var found []seen
	for _, child := range *children {
		found = append(found, seen{child, d.box(child)})
	}
	for i, one := range inOrder(found, along, across) {
		(*children)[i] = one.id
	}
	return nil
}

func inOrder(all []seen, along, across Side) (ordered []seen) {
	rows, columns := sorted(all, along, across), sorted(all, across, along)
	for len(rows) > 0 {
		parts := split(rows, along)
		if len(parts) == 1 {
			parts = split(columns, across)
		}
		if len(parts) > 1 {
			for _, part := range parts {
				ordered = append(ordered, inOrder(part, along, across)...)
			}
			return ordered
		}
		first := rows[0]
		ordered, rows = append(ordered, first), rows[1:]
		columns = slices.DeleteFunc(columns, func(one seen) bool { return one.id == first.id })
	}
	return ordered
}

func sorted(all []seen, by, then Side) []seen {
	return slices.SortedStableFunc(slices.Values(all), func(a, b seen) int {
		start, _ := a.box.span(by)
		other, _ := b.box.span(by)
		beside, _ := a.box.span(then)
		otherBeside, _ := b.box.span(then)
		return cmp.Or(cmp.Compare(start, other), cmp.Compare(beside, otherBeside))
	})
}

func split(sorted []seen, by Side) (parts [][]seen) {
	from, reached := 0, math.Inf(-1)
	for i, one := range sorted {
		start, end := one.box.span(by)
		if i > from && start >= tidy(reached-1) {
			parts = append(parts, sorted[from:i])
			from = i
		}
		reached = max(reached, end)
	}
	return append(parts, sorted[from:])
}

func (d *draft) box(id ElementID) Rect {
	drawn := d.drawn(id, "")
	if len(drawn) == 0 {
		return d.rect(id)
	}
	box := drawn[0]
	if _, wraps := d.held(d.elements[id]); wraps {
		for _, one := range drawn {
			box = box.with(one)
		}
	}
	return box
}

func (d *draft) drawn(id, instance ElementID) (found []Rect) {
	at, row := d.rect(id), d.elements[id]
	if part, ok := d.laid[instance+"/"+id]; ok {
		at = part
	}
	children, wraps := d.held(row)
	if !wraps {
		found = append(found, at)
	}
	if _, frame := row.Content.(Frame); frame {
		return found
	}
	if _, ok := row.Content.(Instance); ok {
		instance = id
	}
	for _, child := range children {
		if !d.shown(child) {
			continue
		}
		for _, inside := range d.drawn(child, instance) {
			inside.X, inside.Y = tidy(at.X+inside.X), tidy(at.Y+inside.Y)
			found = append(found, inside)
		}
	}
	return found
}

func (d *draft) followsContent(id ElementID, side Side) bool {
	for d.elements[id] != nil && d.elements[id].sizing(side) == FillParent {
		id = d.places[id].element
	}
	return d.elements[id] != nil && d.elements[id].sizing(side) == HugContent
}

func (d *draft) fillColumns(grid ElementID) {
	if d.widthFromContent(grid) {
		return
	}
	for _, id := range d.elements[grid].Children {
		row := *d.elements[id]
		if row.Locked || row.WidthBy != Fixed {
			continue
		}
		switch content := row.Content.(type) {
		case Frame, Rectangle:
		case Text:
			content.AutoWidth = false
			row.Content = content
		default:
			continue
		}
		row.WidthBy = FillParent
		d.elements[id] = &row
	}
}

func (d *draft) widthFromContent(id ElementID) bool {
	for d.elements[id] != nil && d.elements[id].WidthBy == FillParent {
		id = d.places[id].element
		if parent := d.elements[id]; parent != nil && laysOut(parent.Content) {
			if layout := parent.Content.(Frame).Layout; layout.Wrap && layout.along() == Width {
				return true
			}
		}
	}
	return d.followsContent(id, Width)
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

func (d Document) looksLike(before Document, patch Patch) bool {
	elements := patch.elements
	patch.elements = nil
	if !patch.Empty() {
		return false
	}
	originals, flowing := d.tables.originals(), map[ElementID]bool{}
	for id, row := range elements {
		if row.before == nil || row.after == nil || !reflect.DeepEqual(row.after.withUnusedOf(*row.before), *row.before) {
			return false
		}
		for !d.flows(id) {
			id = d.places[id].element
			if id == "" || !isGroup(d.tables.elements[id]) || originals[id] != "" {
				return false
			}
		}
		flowing[id] = true
	}
	for id := range flowing {
		if _, together := d.tables.shift(before.tables, id); !together {
			return false
		}
		for ; id != ""; id = d.places[id].element {
			if !d.tables.shown(id) {
				return false
			}
		}
	}
	return true
}

func (d Document) flows(id ElementID) bool {
	holder := d.tables.elements[d.places[id].element]
	return holder != nil && laysOut(holder.Content)
}

func isGroup(row *Element) bool {
	_, group := row.Content.(Group)
	return group
}

func (e Element) withUnusedOf(before Element) Element {
	_, text := e.Content.(Text)
	e.X, e.Y = before.X, before.Y
	if e.WidthBy == FillParent {
		e.Width = before.Width
	}
	if e.HeightBy == FillParent || text && e.WidthBy == FillParent {
		e.Height = before.Height
	}
	return e
}

func (t tables) shift(before tables, id ElementID) (by point, together bool) {
	row, was := t.elements[id], before.elements[id]
	var inside point
	together = true
	if isGroup(row) {
		for i, child := range row.Children {
			moved, same := t.shift(before, child)
			together = together && same && (i == 0 || moved == inside)
			inside = moved
		}
	}
	return point{tidy(row.X - was.X + inside.x), tidy(row.Y - was.Y + inside.y)}, together
}

func (t tables) shown(id ElementID) bool {
	row := t.elements[id]
	children, wraps := t.held(row)
	return !row.Hidden && (!wraps || slices.ContainsFunc(children, t.shown))
}

func (c *checker) layout(layout *Layout) error {
	if layout == nil {
		return nil
	}
	if !slices.Contains([]Direction{Vertical, Horizontal, Grid}, layout.Direction) {
		return fmt.Errorf("並べる向き %q: %w", layout.Direction, ErrValue)
	}
	if layout.Columns < 0 || layout.Direction == Grid && layout.Columns == 0 {
		return fmt.Errorf("列数 %d: %w", layout.Columns, ErrValue)
	}
	for _, length := range []Value[float64]{layout.Padding.Top, layout.Padding.Right, layout.Padding.Bottom, layout.Padding.Left, layout.Gap, layout.RowGap} {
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
	case Frame, Rectangle, Ellipse, Line, Polygon, Combined:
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
		if lacking == "" && !flows && !c.flat(id, side, true) {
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

func (t tables) flat(id ElementID, side Side, countHidden bool) bool {
	start, end := t.span(id, side, countHidden)
	return end <= start
}

func (t tables) span(id ElementID, side Side, countHidden bool) (start, end float64) {
	row := t.elements[id]
	at, end := Rect{row.X, row.Y, row.Width, row.Height}.span(side)
	if children, wraps := t.held(row); wraps {
		start, end = math.Inf(1), math.Inf(-1)
		for _, child := range children {
			if countHidden || t.shown(child) {
				from, to := t.span(child, side, countHidden)
				start, end = min(start, at+from), max(end, at+to)
			}
		}
		return start, end
	}
	if _, text := row.Content.(Text); text || row.sizing(side) != Fixed {
		end = at + 1
	}
	return at, end
}
