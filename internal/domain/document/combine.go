package document

import "slices"

type Shape interface {
	Content
	look() (fill *Value[Color], stroke *Stroke, opacity float64)
}

func (r Rectangle) look() (*Value[Color], *Stroke, float64) { return r.Fill, r.Stroke, r.Opacity }
func (e Ellipse) look() (*Value[Color], *Stroke, float64)   { return e.Fill, e.Stroke, e.Opacity }
func (p Polygon) look() (*Value[Color], *Stroke, float64)   { return p.Fill, p.Stroke, p.Opacity }
func (p Path) look() (*Value[Color], *Stroke, float64)      { return p.Fill, p.Stroke, p.Opacity }
func (c Combined) look() (*Value[Color], *Stroke, float64)  { return c.Fill, c.Stroke, c.Opacity }

func combinable(row *Element) (Shape, error) {
	shape, ok := row.Content.(Shape)
	if path, isPath := row.Content.(Path); !ok || len(row.Children) > 0 || isPath && !path.Closed {
		return nil, ErrType
	}
	return shape, nil
}

// At と Outline は、画面がページの座標で計算した結果である。
type CombineElements struct {
	Back, Front ElementID
	As          ElementID
	Name        string
	At          Rect
	Outline     [][]Vertex
	StaysFrom   int
}

type SeparateElement struct {
	ID          ElementID
	Back, Front ElementID
}

func (op CombineElements) apply(d *draft) error {
	if op.Back == op.Front {
		return ErrDuplicateID
	}
	ids := []ElementID{op.Back, op.Front}
	var sources [2]Source
	for i, id := range ids {
		if err := d.writable(id); err != nil {
			return err
		}
		shape, err := combinable(d.elements[id])
		if err != nil {
			return err
		}
		from, size := d.origin(InElement(id)), d.rect(id)
		sources[i] = Source{Name: d.elements[id].Name, X: tidy(from.x - op.At.X), Y: tidy(from.y - op.At.Y), Width: size.Width, Height: size.Height, Shape: shape}
	}
	fill, stroke, opacity := sources[0].Shape.look()
	made := Combined{Fill: fill, Stroke: stroke, Opacity: opacity, Outline: op.Outline, Drawn: Size{op.At.Width, op.At.Height}, Back: sources[0], Front: sources[1]}
	row := Attributes{Name: op.Name, X: op.At.X, Y: op.At.Y, Width: op.At.Width, Height: op.At.Height, Click: d.elements[op.Back].Click, Content: made}
	if _, err := d.cover(ids, op.As, row, op.StaysFrom); err != nil {
		return err
	}
	for _, id := range ids {
		if err := d.remove(id); err != nil {
			return err
		}
		delete(d.elements, id)
	}
	return nil
}

func (op SeparateElement) apply(d *draft) error {
	if err := d.writable(op.ID); err != nil {
		return err
	}
	row, at := d.elements[op.ID], d.rect(op.ID)
	made, ok := row.Content.(Combined)
	if !ok {
		return ErrType
	}
	if op.Back == op.Front || d.elements[op.Back] != nil || d.elements[op.Front] != nil {
		return ErrDuplicateID
	}
	siblings, err := d.children(d.places[op.ID])
	if err != nil {
		return err
	}
	index := slices.Index(*siblings, op.ID)
	*siblings = slices.Replace(*siblings, index, index+1, op.Back, op.Front)
	across, down := at.Width/made.Drawn.Width, at.Height/made.Drawn.Height
	restored := func(from Source) *Element {
		return &Element{Attributes: Attributes{
			Name: from.Name, X: tidy(at.X + from.X*across), Y: tidy(at.Y + from.Y*down), Width: tidy(from.Width * across), Height: tidy(from.Height * down),
			Hidden: row.Hidden, Content: from.Shape,
		}}
	}
	d.elements[op.Back], d.elements[op.Front] = restored(made.Back), restored(made.Front)
	d.elements[op.Back].Click = row.Click
	delete(d.elements, op.ID)
	return nil
}
