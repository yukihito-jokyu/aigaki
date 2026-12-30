package document

import (
	"maps"
	"slices"
)

type Copied struct {
	Roots    []CopiedRoot
	Elements map[ElementID]Element
	Assets   map[AssetID]Asset
	Pasted   map[ElementID]ElementID
	Into     ElementID
}

type CopiedRoot struct {
	ID       ElementID
	Parent   Parent
	InParent Rect
	OnPage   Rect
	Box      Rect
}

type PasteElements struct {
	Copied Copied
	As     map[ElementID]ElementID
	Page   PageID
	Step   float64
}

func (d Document) Copy(ids []ElementID, laid LaidOut) Copied {
	now := draft{tables: d.tables, places: d.places, laid: laid}
	copied := Copied{Elements: map[ElementID]Element{}, Assets: map[AssetID]Asset{}, Pasted: map[ElementID]ElementID{}}
	for _, id := range ids {
		at, from := now.rect(id), now.origin(d.places[id])
		copied.Roots = append(copied.Roots, CopiedRoot{id, d.places[id], at, at.moved(from.x, from.y), now.box(id)})
	}
	now.tables = d.tables.withOriginalsPlaced()
	for _, id := range now.subtree(ids...) {
		row := now.elements[id]
		copied.Elements[id] = *row
		if image, ok := row.Content.(Image); ok {
			copied.Assets[image.Asset] = *now.assets[image.Asset]
		}
	}
	return copied
}

func (c Copied) PastedAs(as map[ElementID]ElementID, selected []ElementID) Copied {
	if !slices.ContainsFunc(selected, func(id ElementID) bool { return c.Pasted[id] != "" }) {
		c.Into = ""
		if len(selected) == 1 && c.Elements[selected[0]].Content == nil {
			c.Into = selected[0]
		}
	}
	c.Pasted = maps.Clone(c.Pasted)
	for id, pasted := range as {
		c.Pasted[pasted] = id
	}
	return c
}

func (c Copied) holdsInstance() bool {
	for _, row := range c.Elements {
		if _, ok := row.Content.(Instance); ok {
			return true
		}
	}
	return false
}

func (op PasteElements) apply(d *draft) error {
	for id, asset := range op.Copied.Assets {
		if err := (AddAsset{id, asset}).apply(d); err != nil {
			return err
		}
	}
	if err := d.copyFrom(tables{elements: rows(op.Copied.Elements)}, op.As); err != nil {
		return err
	}
	page, into := InPage(op.Page), InElement(op.Copied.Into)
	shared := op.Copied.holdsInstance()
	takes := func(parent Parent) bool { return d.takes(parent, op.Page) && !(shared && d.inOriginal(parent.element)) }
	chosen := takes(into)
	if chosen {
		size := d.rect(into.element)
		_, chosen = d.elements[into.element].Content.(Frame)
		chosen = chosen && !slices.ContainsFunc(op.Copied.Roots, func(r CopiedRoot) bool { return r.Box.Width >= size.Width && r.Box.Height >= size.Height })
	}
	ids, pasted, taken := []ElementID{}, map[ElementID]CopiedRoot{}, d.taken()
	for _, root := range op.Copied.Roots {
		as, parent, at := op.As[root.ID], root.Parent, root.InParent
		if as == "" {
			continue
		}
		if chosen {
			parent = into
		} else if !takes(parent) {
			parent, at = page, root.OnPage
		}
		if holder := d.elements[parent.element]; parent != root.Parent || holder == nil || !laysOut(holder.Content) {
			row := d.elements[as]
			row.X, row.Y, row.Width, row.Height = at.X, at.Y, at.Width, at.Height
			d.settle(as, Width, Height)
		}
		if err := d.insertInFront(parent, as, func(id ElementID) bool { return id == root.ID || op.Copied.Pasted[id] == root.ID }); err != nil {
			return err
		}
		root.Parent = parent
		ids, pasted[as] = append(ids, as), root
	}
	if chosen && len(ids) > 0 {
		d.bringInto(into.element, ids, pasted)
	}
	d.stepAside(ids, pasted, taken, op.Step)
	return nil
}

func (d *draft) takes(parent Parent, page PageID) bool {
	if d.writable(parent.element) != nil {
		return false
	}
	_, group := d.elements[parent.element].Content.(Group)
	shown := (group || Holds(d.elements[parent.element].Content)) && Document{places: d.places}.pageOf(parent.element) == page
	for id := parent.element; id != ""; id = d.places[id].element {
		shown = shown && !d.elements[id].Hidden
	}
	return shown
}

func (d *draft) boxOf(id ElementID, root CopiedRoot) Rect {
	at := d.rect(id)
	if root.Box == root.InParent {
		return at
	}
	return root.Box.moved(at.X-root.InParent.X, at.Y-root.InParent.Y)
}

func (d *draft) bringInto(frame ElementID, ids []ElementID, pasted map[ElementID]CopiedRoot) {
	size, box := d.rect(frame), d.boxOf(ids[0], pasted[ids[0]])
	for _, id := range ids {
		at := d.boxOf(id, pasted[id])
		if at.X < size.Width && at.X+at.Width > 0 && at.Y < size.Height && at.Y+at.Height > 0 {
			return
		}
		both := Rect{X: min(box.X, at.X), Y: min(box.Y, at.Y)}
		both.Width, both.Height = max(box.X+box.Width, at.X+at.Width)-both.X, max(box.Y+box.Height, at.Y+at.Height)-both.Y
		if both.Width <= size.Width && both.Height <= size.Height {
			box = both
		}
	}
	for _, id := range ids {
		at := d.rect(id).moved(max(0, min(box.X, size.Width-box.Width))-box.X, max(0, min(box.Y, size.Height-box.Height))-box.Y)
		d.elements[id].X, d.elements[id].Y = at.X, at.Y
	}
}

type spot struct {
	in Parent
	at Rect
}

func (d *draft) taken() map[spot]bool {
	taken := make(map[spot]bool, len(d.places))
	for id, in := range d.places {
		taken[spot{in, d.box(id).moved(0, 0)}] = true
	}
	return taken
}

func (d *draft) stepAside(ids []ElementID, pasted map[ElementID]CopiedRoot, taken map[spot]bool, step float64) {
	by := 0.0
	covered := func(id ElementID) bool { return taken[spot{pasted[id].Parent, d.boxOf(id, pasted[id]).moved(by, by)}] }
	for tries := len(taken); tries > 0 && slices.ContainsFunc(ids, covered); tries-- {
		by += step
	}
	for _, id := range ids {
		at := d.rect(id).moved(by, by)
		d.elements[id].X, d.elements[id].Y = at.X, at.Y
	}
}

func (r Rect) moved(x, y float64) Rect {
	r.X, r.Y = tidy(r.X+x), tidy(r.Y+y)
	return r
}
