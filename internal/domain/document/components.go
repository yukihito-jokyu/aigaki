package document

import (
	"maps"
	"slices"
	"strings"
)

type RegisterComponent struct {
	ID        ElementID
	Component ComponentID
	Root      ElementID
	Name      string
}

type Size struct {
	Width  float64
	Height float64
}

type DeleteComponent struct {
	ID ComponentID
}

type DetachInstances struct {
	IDs   []ElementID
	Sizes map[ElementID]map[ElementID]Size
}

type ChangeTexts struct {
	ID    ElementID
	Texts map[TextRole]string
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

func (op DeleteComponent) apply(d *draft) error {
	component := d.components[op.ID]
	if component == nil {
		return ErrNotFound
	}
	for _, variant := range component.Variants {
		for _, id := range d.subtree(variant.Root) {
			delete(d.elements, id)
		}
	}
	delete(d.components, op.ID)
	return nil
}

func (op DetachInstances) apply(d *draft) error {
	for _, id := range op.IDs {
		if err := d.writable(id); err != nil {
			return err
		}
		row := *d.elements[id]
		instance, ok := row.Content.(Instance)
		if !ok {
			return ErrType
		}
		inside, _ := d.held(&row)
		copies := newIDs(d.subtree(inside...))
		d.copyAs(copies)
		for original, as := range copies {
			copied := d.elements[as]
			text, ok := copied.Content.(Text)
			own, changed := instance.Texts[text.roleOf(original)]
			if !ok || !changed {
				continue
			}
			text.Text = own
			copied.Content = text
			if size, measured := op.Sizes[id][original]; measured {
				copied.Width, copied.Height = size.Width, size.Height
			}
		}
		row.Content, row.Children = Group{}, slices.Clone(inside)
		retarget(row.Children, copies)
		d.elements[id] = &row
	}
	return nil
}

func (op ChangeTexts) apply(d *draft) error {
	if err := d.writable(op.ID); err != nil {
		return err
	}
	row := *d.elements[op.ID]
	instance, ok := row.Content.(Instance)
	if !ok {
		return ErrType
	}
	inside, _ := d.held(&row)
	originals := map[TextRole]string{}
	for _, id := range d.subtree(inside...) {
		if text, ok := d.elements[id].Content.(Text); ok {
			originals[text.roleOf(id)] = text.Text
		}
	}
	texts := map[TextRole]string{}
	maps.Copy(texts, instance.Texts)
	for role, text := range op.Texts {
		texts[role] = text
		if strings.TrimSpace(text) == "" || text == originals[role] {
			delete(texts, role)
		}
	}
	instance.Texts = texts
	if len(texts) == 0 {
		instance.Texts = nil
	}
	row.Content = instance
	d.elements[op.ID] = &row
	return nil
}

func (d *draft) dropLostTexts() {
	for id, row := range d.elements {
		placed, ok := row.Content.(Instance)
		if !ok {
			continue
		}
		var kept map[TextRole]string
		for _, variant := range d.components[placed.Component].Variants {
			for _, inside := range d.subtree(variant.Root) {
				text, _ := d.elements[inside].Content.(Text)
				role := text.roleOf(inside)
				if own, changed := placed.Texts[role]; changed {
					if kept == nil {
						kept = map[TextRole]string{}
					}
					kept[role] = own
				}
			}
		}
		if len(kept) == len(placed.Texts) {
			continue
		}
		placed.Texts = kept
		changed := *row
		changed.Content = placed
		d.elements[id] = &changed
	}
}

func (t Text) roleOf(id ElementID) TextRole {
	if t.Role == "" {
		return TextRole(id)
	}
	return t.Role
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
