package document

import (
	"reflect"
	"slices"
)

type Parent struct {
	page      PageID
	element   ElementID
	component ComponentID
}

func InPage(id PageID) Parent {
	return Parent{page: id}
}

func InElement(id ElementID) Parent {
	return Parent{element: id}
}

type RenameFile struct {
	Name string
}

type CreateElement struct {
	ID         ElementID
	Parent     Parent
	Index      int
	Attributes Attributes
}

type UpdateElement struct {
	ID         ElementID
	Attributes Attributes
}

type DeleteElement struct {
	ID ElementID
}

type MoveElement struct {
	ID     ElementID
	Parent Parent
	Index  int
}

type DuplicateElement struct {
	ID ElementID
	As ElementID
}

func (op RenameFile) apply(d *draft) error {
	settings := *d.settings
	settings.Name = op.Name
	d.settings = &settings
	return nil
}

func (op CreateElement) apply(d *draft) error {
	if d.elements[op.ID] != nil {
		return ErrDuplicateID
	}
	d.elements[op.ID] = &Element{Attributes: op.Attributes}
	return d.insert(op.Parent, op.Index, op.ID)
}

func (op UpdateElement) apply(d *draft) error {
	row := d.elements[op.ID]
	if row == nil {
		return ErrNotFound
	}
	if reflect.TypeOf(row.Content) != reflect.TypeOf(op.Attributes.Content) {
		return ErrType
	}
	unlocked := row.Attributes
	unlocked.Locked = false
	if row.Locked && reflect.DeepEqual(op.Attributes, unlocked) {
		if parent := d.places[op.ID].element; parent != "" {
			if err := d.writable(parent); err != nil {
				return err
			}
		}
	} else if err := d.writable(op.ID); err != nil {
		return err
	}
	d.elements[op.ID] = &Element{Attributes: op.Attributes, Children: row.Children}
	return nil
}

func (op DeleteElement) apply(d *draft) error {
	if err := d.writable(op.ID); err != nil {
		return err
	}
	subtree := d.subtree(op.ID)
	for _, id := range subtree {
		if d.elements[id].Locked {
			return ErrLocked
		}
	}
	if err := d.remove(op.ID); err != nil {
		return err
	}
	for _, id := range subtree {
		delete(d.elements, id)
	}
	return nil
}

func (op MoveElement) apply(d *draft) error {
	if err := d.writable(op.ID); err != nil {
		return err
	}
	if err := d.remove(op.ID); err != nil {
		return err
	}
	return d.insert(op.Parent, op.Index, op.ID)
}

func (op DuplicateElement) apply(d *draft) error {
	if d.elements[op.ID] == nil {
		return ErrNotFound
	}
	if d.elements[op.As] != nil {
		return ErrDuplicateID
	}
	subtree := d.subtree(op.ID)
	copies := make(map[ElementID]ElementID, len(subtree))
	for _, id := range subtree {
		copies[id] = NewID[ElementID]()
	}
	copies[op.ID] = op.As
	for _, id := range subtree {
		row := clone(*d.elements[id])
		for i, child := range row.Children {
			row.Children[i] = copies[child]
		}
		if link, ok := row.Click.(GoTo); ok {
			if frame, inside := copies[link.Frame]; inside {
				link.Frame = frame
				row.Click = link
			}
		}
		d.elements[copies[id]] = &row
	}
	parent := d.places[op.ID]
	siblings, err := d.children(parent)
	if err != nil {
		return err
	}
	return d.insert(parent, slices.Index(*siblings, op.ID)+1, op.As)
}

type draft struct {
	tables
	places map[ElementID]Parent
}

func (d *draft) writable(id ElementID) error {
	if d.elements[id] == nil {
		return ErrNotFound
	}
	for ; id != ""; id = d.places[id].element {
		if d.elements[id].Locked {
			return ErrLocked
		}
	}
	return nil
}

func (d *draft) children(parent Parent) (*[]ElementID, error) {
	switch {
	case parent.component != "":
		return nil, ErrStructure
	case parent.element != "":
		if err := d.writable(parent.element); err != nil {
			return nil, err
		}
		row := clone(*d.elements[parent.element])
		d.elements[parent.element] = &row
		return &row.Children, nil
	case d.pages[parent.page] != nil:
		row := clone(*d.pages[parent.page])
		d.pages[parent.page] = &row
		return &row.Children, nil
	default:
		return nil, ErrNotFound
	}
}

func (d *draft) insert(parent Parent, index int, id ElementID) error {
	siblings, err := d.children(parent)
	if err != nil {
		return err
	}
	if index < 0 || index > len(*siblings) {
		return ErrStructure
	}
	*siblings = slices.Insert(*siblings, index, id)
	return nil
}

func (d *draft) remove(id ElementID) error {
	siblings, err := d.children(d.places[id])
	if err != nil {
		return err
	}
	*siblings = slices.DeleteFunc(*siblings, func(sibling ElementID) bool { return sibling == id })
	if len(*siblings) == 0 {
		*siblings = nil
	}
	return nil
}

func (d *draft) subtree(id ElementID) []ElementID {
	ids := []ElementID{id}
	for i := 0; i < len(ids); i++ {
		ids = append(ids, d.elements[ids[i]].Children...)
	}
	return ids
}
