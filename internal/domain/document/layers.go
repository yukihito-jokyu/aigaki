package document

import (
	"maps"
	"math"
	"slices"
)

type UpdateElements []UpdateElement

type MoveElements struct {
	IDs    []ElementID
	Parent Parent
	Index  int
}

type StepElements struct {
	IDs     []ElementID
	Forward bool
}

type GroupElements struct {
	IDs       []ElementID
	As        ElementID
	Name      string
	StaysFrom int
}

type UngroupElements struct {
	IDs []ElementID
}

func (op UpdateElements) apply(d *draft) error {
	var freed []UpdateElement
	var added, gridded []ElementID
	for _, update := range op {
		before := d.elements[update.ID]
		if err := d.update(update); err != nil {
			return err
		}
		if laysOut(before.Content) && !laysOut(update.Attributes.Content) {
			freed = append(freed, update)
		}
		if !laysOut(before.Content) && laysOut(update.Attributes.Content) {
			added = append(added, update.ID)
		}
		if !inGrid(before.Content) && inGrid(update.Attributes.Content) {
			gridded = append(gridded, update.ID)
		}
	}
	d.settleLayouts(freed)
	if len(added) > 0 {
		if _, err := check(d.tables); err != nil {
			return err
		}
	}
	for _, id := range added {
		if err := d.orderAsSeen(id); err != nil {
			return err
		}
	}
	for _, id := range gridded {
		d.fillColumns(id)
	}
	return nil
}

func (op MoveElements) apply(d *draft) error {
	return d.move(op.IDs, op.Parent, d.origin(op.Parent), op.Index)
}

func (op StepElements) apply(d *draft) error {
	moving := map[ElementID]bool{}
	parents := map[Parent]bool{}
	for _, id := range op.IDs {
		if err := d.writable(id); err != nil {
			return err
		}
		moving[id] = true
		parents[d.places[id]] = true
	}
	for parent := range parents {
		siblings, err := d.children(parent)
		if err != nil {
			return err
		}
		if op.Forward {
			slices.Reverse(*siblings)
		}
		for i := 1; i < len(*siblings); i++ {
			if back, id := (*siblings)[i-1], (*siblings)[i]; moving[id] && !moving[back] {
				(*siblings)[i-1], (*siblings)[i] = id, back
			}
		}
		if op.Forward {
			slices.Reverse(*siblings)
		}
	}
	return nil
}

func (op GroupElements) apply(d *draft) error {
	if len(op.IDs) == 0 {
		return ErrStructure
	}
	corner := point{math.Inf(1), math.Inf(1)}
	for _, id := range op.IDs {
		if err := d.writable(id); err != nil {
			return err
		}
		at := d.origin(InElement(id))
		corner = point{min(corner.x, at.x), min(corner.y, at.y)}
	}
	at, err := d.cover(op.IDs, op.As, Attributes{Name: op.Name, X: corner.x, Y: corner.y, Content: Group{}}, op.StaysFrom)
	if err != nil {
		return err
	}
	return d.move(op.IDs, InElement(op.As), at, 0)
}

func (d *draft) cover(ids []ElementID, as ElementID, row Attributes, staysFrom int) (point, error) {
	if d.elements[as] != nil {
		return point{}, ErrDuplicateID
	}
	parent, front := d.sharedParent(ids)
	if !slices.ContainsFunc(ids, func(id ElementID) bool { return d.places[id] != parent }) {
		d.settleAround([]UpdateElement{{ID: front, StaysFrom: staysFrom}})
	}
	siblings, err := d.children(parent)
	if err != nil {
		return point{}, err
	}
	base := d.origin(parent)
	row.X, row.Y = tidy(row.X-base.x), tidy(row.Y-base.y)
	d.elements[as] = &Element{Attributes: row}
	return point{base.x + row.X, base.y + row.Y}, d.insert(parent, slices.Index(*siblings, front)+1, as)
}

func (op UngroupElements) apply(d *draft) error {
	d.places = maps.Clone(d.places)
	for _, id := range op.IDs {
		if err := d.writable(id); err != nil {
			return err
		}
		group := d.elements[id]
		if _, ok := group.Content.(Group); !ok {
			return ErrType
		}
		parent := d.places[id]
		siblings, err := d.children(parent)
		if err != nil {
			return err
		}
		if err := d.move(group.Children, parent, d.origin(parent), slices.Index(*siblings, id)); err != nil {
			return err
		}
		if err := d.remove(id); err != nil {
			return err
		}
		delete(d.elements, id)
		for _, child := range group.Children {
			row := *d.elements[child]
			row.Hidden = row.Hidden || group.Hidden
			d.elements[child] = &row
			d.places[child] = parent
		}
	}
	return nil
}

type point struct{ x, y float64 }

func (d *draft) origin(parent Parent) point {
	var at point
	for id := parent.element; d.elements[id] != nil; id = d.places[id].element {
		rect := d.rect(id)
		at.x += rect.X
		at.y += rect.Y
	}
	return at
}

func (d *draft) sharedParent(ids []ElementID) (Parent, ElementID) {
	holds := map[Parent]int{}
	for _, id := range ids {
		for id != "" {
			holds[d.places[id]]++
			id = d.places[id].element
		}
	}
	front := ids[len(ids)-1]
	parent := d.places[front]
	for parent.element != "" && holds[parent] < len(ids) {
		front = parent.element
		parent = d.places[front]
	}
	return parent, front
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
		if d.places[id] != parent {
			row := d.settle(id, Width, Height)
			row.X = tidy(row.X + from[i].x - to.x)
			row.Y = tidy(row.Y + from[i].y - to.y)
		}
	}
	for i, id := range ids {
		if err := d.insert(parent, index+i, id); err != nil {
			return err
		}
	}
	return nil
}

func tidy(value float64) float64 {
	return math.Round(value*1e6) / 1e6
}
