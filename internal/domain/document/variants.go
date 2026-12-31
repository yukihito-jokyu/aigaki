package document

import "slices"

type NameVariants struct {
	ID      ComponentID
	Axes    []string
	Choices map[ElementID][]string
}

type AddVariant struct {
	From, Root ElementID
	Choice     []string
	X, Y       float64
}

func (op NameVariants) apply(d *draft) error {
	if d.components[op.ID] == nil {
		return ErrNotFound
	}
	named := Component{}
	for _, name := range op.Axes {
		named.Axes = append(named.Axes, Axis{Name: name})
	}
	for _, variant := range d.components[op.ID].Variants {
		choice, given := op.Choices[variant.Root]
		if !given || len(op.Choices) != len(d.components[op.ID].Variants) {
			return ErrReference
		}
		named.Variants = append(named.Variants, Variant{choice, variant.Root})
	}
	for id, row := range d.elements {
		instance, placed := row.Content.(Instance)
		if !placed || instance.Component != op.ID {
			continue
		}
		instance.Choice = op.Choices[d.original(instance)]
		if instance.Hover != nil {
			instance.Hover = op.Choices[d.original(Instance{Component: op.ID, Choice: instance.Hover})]
		}
		renamed := *row
		renamed.Content = instance
		d.elements[id] = &renamed
	}
	named.listOptions()
	d.components[op.ID] = &named
	return nil
}

func (op AddVariant) apply(d *draft) error {
	if d.elements[op.Root] != nil {
		return ErrDuplicateID
	}
	id := d.originals()[op.From]
	if id == "" {
		return ErrNotFound
	}
	from := d.elements[op.From]
	copies := newIDs(d.subtree(from.Children...))
	d.copyAs(copies, d.tables)
	for original, as := range copies {
		if text, ok := d.elements[original].Content.(Text); ok {
			text.Role = text.roleOf(original)
			d.elements[as].Content = text
		}
	}
	root := &Element{Attributes: Attributes{Name: from.Name, X: op.X, Y: op.Y, Content: Group{}}, Children: slices.Clone(from.Children)}
	retarget(root.Children, copies)
	d.elements[op.Root] = root
	component := clone(*d.components[id])
	component.Variants = append(component.Variants, Variant{op.Choice, op.Root})
	component.listOptions()
	d.components[id] = &component
	page := Document{places: d.places}.pageOf(op.From)
	return d.insert(InPage(page), len(d.pages[page].Children), op.Root)
}

func (c *Component) listOptions() {
	for i := range c.Axes {
		c.Axes[i].Options = nil
		for _, variant := range c.Variants {
			if i < len(variant.Choice) && !slices.Contains(c.Axes[i].Options, variant.Choice[i]) {
				c.Axes[i].Options = append(c.Axes[i].Options, variant.Choice[i])
			}
		}
	}
}

func (t tables) originals() map[ElementID]ComponentID {
	of := map[ElementID]ComponentID{}
	for id, component := range t.components {
		for _, variant := range component.Variants {
			of[variant.Root] = id
		}
	}
	return of
}
