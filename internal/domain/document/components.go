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
	X, Y      float64
}

type Size struct {
	Width  float64
	Height float64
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
	d.elements[op.Root] = &Element{Attributes: Attributes{Name: op.Name, X: op.X, Y: op.Y, Content: Group{}}, Children: placed.Children}
	d.components[op.Component] = &Component{Variants: []Variant{{Root: op.Root}}}
	placed.Content, placed.Children = Instance{Component: op.Component}, nil
	d.elements[op.ID] = &placed
	page := Document{places: d.places}.pageOf(op.ID)
	return d.insert(InPage(page), len(d.pages[page].Children), op.Root)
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
		d.copyAs(copies, d.tables)
		for original, as := range copies {
			copied := d.elements[as]
			text, ok := copied.Content.(Text)
			from, _ := d.elements[original].Content.(Text)
			own, changed := instance.Texts[from.roleOf(original)]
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
		if row.Click == nil {
			row.Click = d.elements[d.original(instance)].Click
		}
		if link, ok := row.Click.(GoTo); ok && copies[link.Frame] != "" {
			link.Frame = copies[link.Frame]
			row.Click = link
		}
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

func (t tables) withOriginalsPlaced() tables {
	t.elements = maps.Clone(t.elements)
	for id, component := range t.components {
		for _, variant := range component.Variants {
			row := *t.elements[variant.Root]
			row.Content, row.Children = Instance{Component: id, Choice: variant.Choice}, nil
			row.Click = nil
			t.elements[variant.Root] = &row
		}
	}
	return t
}

func (d *draft) inOriginal(id ElementID) bool {
	originals := d.originals()
	for id != "" && originals[id] == "" {
		id = d.places[id].element
	}
	return id != ""
}

func (d *draft) discard(ids []ElementID) {
	for _, id := range ids {
		delete(d.elements, id)
	}
	for id, component := range d.components {
		left := clone(*component)
		left.Variants = slices.DeleteFunc(left.Variants, func(variant Variant) bool { return d.elements[variant.Root] == nil })
		if len(left.Variants) < len(component.Variants) {
			left.listOptions()
		}
		if d.components[id] = &left; len(left.Variants) == 0 {
			delete(d.components, id)
		}
	}
}

func (d *draft) dropLostTexts() {
	for id, row := range d.elements {
		instance, _ := row.Content.(Instance)
		component := d.components[instance.Component]
		if component == nil {
			continue
		}
		left := map[TextRole]bool{}
		for _, variant := range component.Variants {
			for _, inside := range d.subtree(variant.Root) {
				if text, ok := d.elements[inside].Content.(Text); ok {
					left[text.roleOf(inside)] = true
				}
			}
		}
		instance.Texts = maps.Clone(instance.Texts)
		maps.DeleteFunc(instance.Texts, func(role TextRole, _ string) bool { return !left[role] })
		changed := *row
		changed.Content = instance
		d.elements[id] = &changed
	}
}

func (t tables) original(instance Instance) ElementID {
	variants := t.components[instance.Component].Variants
	chosen := slices.IndexFunc(variants, func(variant Variant) bool { return slices.Equal(variant.Choice, instance.Choice) })
	return variants[chosen].Root
}
