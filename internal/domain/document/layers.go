package document

import "math"

type MoveElements struct {
	IDs    []ElementID
	Parent Parent
	Index  int
}

func (op MoveElements) apply(d *draft) error {
	return d.move(op.IDs, op.Parent, d.origin(op.Parent), op.Index)
}

type point struct{ x, y float64 }

func (d *draft) origin(parent Parent) point {
	var at point
	for id := parent.element; d.elements[id] != nil; id = d.places[id].element {
		at.x += d.elements[id].X
		at.y += d.elements[id].Y
	}
	return at
}

func (d *draft) move(ids []ElementID, parent Parent, to point, index int) error {
	from := make([]point, len(ids))
	for i, id := range ids {
		if err := d.writable(id); err != nil {
			return err
		}
		from[i] = d.origin(d.places[id])
	}
	for i, id := range ids {
		if err := d.remove(id); err != nil {
			return err
		}
		row := *d.elements[id]
		row.X = rebased(row.X, from[i].x, to.x)
		row.Y = rebased(row.Y, from[i].y, to.y)
		d.elements[id] = &row
	}
	for i, id := range ids {
		if err := d.insert(parent, index+i, id); err != nil {
			return err
		}
	}
	return nil
}

func rebased(value, from, to float64) float64 {
	if from == to {
		return value
	}
	return tidy(value + from - to)
}

func tidy(value float64) float64 {
	return math.Round(value*1e6) / 1e6
}
