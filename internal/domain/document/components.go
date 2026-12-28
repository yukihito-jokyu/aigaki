package document

import "slices"

type RegisterComponent struct {
	ID        ElementID
	Component ComponentID
	Root      ElementID
	Name      string
}

type DetachInstances struct {
	IDs []ElementID
}

func (op RegisterComponent) apply(d *draft) error {
	if d.components[op.Component] != nil || d.elements[op.Root] != nil {
		return ErrDuplicateID
	}
	if err := d.writable(op.ID); err != nil {
		return err
	}
	placed := *d.elements[op.ID]
	if _, group := placed.Content.(Group); !group {
		return ErrType
	}
	d.elements[op.Root] = &Element{Attributes: Attributes{Content: Group{}}, Children: placed.Children}
	d.components[op.Component] = &Component{Name: op.Name, Variants: []Variant{{Root: op.Root}}}
	placed.Content, placed.Children = Instance{Component: op.Component}, nil
	d.elements[op.ID] = &placed
	return nil
}

func (op DetachInstances) apply(d *draft) error {
	for _, id := range op.IDs {
		if err := d.writable(id); err != nil {
			return err
		}
		row := *d.elements[id]
		if _, instance := row.Content.(Instance); !instance {
			return ErrType
		}
		inside, _ := d.held(&row)
		copies := newIDs(d.subtree(inside...))
		d.copyAs(copies, d.tables)
		row.Content, row.Children = Group{}, slices.Clone(inside)
		retarget(row.Children, copies)
		d.elements[id] = &row
	}
	return nil
}

func (t tables) held(row *Element) (children []ElementID, wraps bool) {
	switch content := row.Content.(type) {
	case Group:
		return row.Children, true
	case Instance:
		return t.elements[t.original(content)].Children, true
	}
	return row.Children, false
}

func (t tables) original(instance Instance) ElementID {
	variants := t.components[instance.Component].Variants
	chosen := slices.IndexFunc(variants, func(variant Variant) bool { return slices.Equal(variant.Choice, instance.Choice) })
	return variants[chosen].Root
}
