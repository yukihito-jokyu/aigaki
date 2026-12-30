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
	Mode     Mode
	InParent Rect
	OnPage   Rect
}

type PasteElements struct {
	Copied Copied
	As     map[ElementID]ElementID
	Page   PageID
	Step   float64
}

func (d Document) Copy(ids []ElementID, laid LaidOut) Copied {
	now := draft{tables: d.tables.withOriginalsPlaced(), places: d.places, laid: laid}
	copied := Copied{Elements: map[ElementID]Element{}, Assets: map[AssetID]Asset{}, Pasted: map[ElementID]ElementID{}}
	for _, id := range ids {
		at, from := now.rect(id), now.origin(d.places[id])
		copied.Roots = append(copied.Roots, CopiedRoot{id, d.places[id], now.modeIn(d.places[id]), at, at.moved(from.x, from.y)})
	}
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
		chosen = chosen && !slices.ContainsFunc(op.Copied.Roots, func(r CopiedRoot) bool { return r.InParent.Width >= size.Width && r.InParent.Height >= size.Height })
	}
	ids, pasted, resized := []ElementID{}, map[ElementID]Parent{}, map[ElementID]bool{}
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
		ids, pasted[as], resized[as] = append(ids, as), parent, root.Mode != d.modeIn(parent) && d.resizes(as)
	}
	if chosen && len(ids) > 0 {
		d.bringInto(into.element, ids, resized)
	}
	d.stepAside(ids, pasted, op.Step)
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

func (d *draft) modeIn(parent Parent) Mode {
	page := parent.page
	for id := parent.element; id != ""; id = d.places[id].element {
		if frame, ok := d.elements[id].Content.(Frame); ok && frame.Mode != Inherit {
			return frame.Mode
		}
		page = d.places[id].page
	}
	if mode := d.pages[page].Mode; mode != Inherit {
		return mode
	}
	return d.settings.Mode
}

func (d *draft) resizes(id ElementID) bool {
	varies := func(values ...Value[float64]) bool {
		return slices.ContainsFunc(values, func(value Value[float64]) bool {
			variable, bound := value.Variable()
			return bound && d.numbers[variable] != nil && d.numbers[variable].Light != d.numbers[variable].Dark
		})
	}
	row := d.elements[id]
	switch content := row.Content.(type) {
	case Text:
		return varies(content.FontSize) || content.LineHeight != nil && varies(*content.LineHeight)
	case Frame:
		if row.WidthBy != HugContent && row.HeightBy != HugContent {
			return false
		}
		padding := content.Layout.Padding
		return varies(content.Layout.Gap, content.Layout.RowGap, padding.Top, padding.Right, padding.Bottom, padding.Left) || slices.ContainsFunc(row.Children, d.resizes)
	case Instance:
		component := d.components[content.Component]
		return component != nil && offers(component.Variants, content.Choice) && d.resizes(d.original(content))
	}
	return slices.ContainsFunc(row.Children, d.resizes)
}

func (d *draft) bringInto(frame ElementID, ids []ElementID, resized map[ElementID]bool) {
	size, box := d.rect(frame), d.rect(ids[0])
	for _, id := range ids {
		at := d.rect(id)
		seen := at
		if resized[id] {
			// 並べた後の大きさは Go では測れないので、どの大きさでも見える左上の 1 ポイントで決める。
			seen.Width, seen.Height = min(1, at.Width), min(1, at.Height)
		}
		if seen.X < size.Width && seen.X+seen.Width > 0 && seen.Y < size.Height && seen.Y+seen.Height > 0 {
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

func (d *draft) stepAside(ids []ElementID, pasted map[ElementID]Parent, step float64) {
	type spot struct {
		in Parent
		at Rect
	}
	by, taken := 0.0, make(map[spot]bool, len(d.places))
	for id, in := range d.places {
		taken[spot{in, d.rect(id).moved(0, 0)}] = true
	}
	covered := func(id ElementID) bool { return taken[spot{pasted[id], d.rect(id).moved(by, by)}] }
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
