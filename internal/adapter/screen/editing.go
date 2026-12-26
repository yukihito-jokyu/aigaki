package screen

import (
	"maps"
	"math"
	"slices"

	"aigaki/internal/domain/document"
)

type NewFrame struct {
	ID     document.ElementID `json:"id"`
	Page   document.PageID    `json:"page"`
	Name   string             `json:"name"`
	X      float64            `json:"x"`
	Y      float64            `json:"y"`
	Width  float64            `json:"width"`
	Height float64            `json:"height"`
}

type ElementChange struct {
	Name   *string             `json:"name,omitempty"`
	X      *float64            `json:"x,omitempty"`
	Y      *float64            `json:"y,omitempty"`
	Width  *float64            `json:"width,omitempty"`
	Height *float64            `json:"height,omitempty"`
	Fill   *Color              `json:"fill,omitempty"`
	Into   *document.ElementID `json:"into,omitempty"`
}

func (d *Documents) CreateFrame(id document.FileID, revision int, frame NewFrame) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		white := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255})
		return []document.Operation{document.CreateElement{
			ID:     frame.ID,
			Parent: document.InPage(frame.Page),
			Index:  len(now.Pages[frame.Page].Children),
			Attributes: document.Attributes{
				Name: frame.Name, X: frame.X, Y: frame.Y, Width: frame.Width, Height: frame.Height,
				Content: document.Frame{Fill: &white},
			},
		}}
	})
}

func (d *Documents) ChangeElements(id document.FileID, revision int, changes map[document.ElementID]ElementChange) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		var operations []document.Operation
		into := map[document.ElementID]document.ElementID{}
		for element, change := range changes {
			operations = append(operations, document.UpdateElement{ID: element, Attributes: change.of(now.Elements[element].Attributes)})
			if change.Into != nil {
				into[element] = *change.Into
			}
		}
		return append(reparent(now, outermost(now, slices.Collect(maps.Keys(into))), into), operations...)
	})
}

func (d *Documents) MoveElements(id document.FileID, revision int, elements []document.ElementID, dx, dy float64, into map[document.ElementID]document.ElementID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		var operations []document.Operation
		moved := outermost(now, elements)
		for _, element := range moved {
			to := now.Elements[element].Attributes
			to.X = shifted(to.X, dx)
			to.Y = shifted(to.Y, dy)
			operations = append(operations, document.UpdateElement{ID: element, Attributes: to})
		}
		return append(operations, reparent(now, moved, into)...)
	})
}

func reparent(now document.Contents, elements []document.ElementID, into map[document.ElementID]document.ElementID) []document.Operation {
	var operations []document.Operation
	added := map[document.Parent]int{}
	for _, element := range elements {
		if holder, changing := into[element]; changing {
			to := destinationOf(now, element, holder)
			added[placeOf(now, element).parent]--
			operations = append(operations, document.MoveElements{IDs: []document.ElementID{element}, Parent: to.parent, Index: to.children + added[to.parent]})
			added[to.parent]++
		}
	}
	return operations
}

func shifted(at, by float64) float64 {
	if math.Abs(by) < 2e-6 {
		return at
	}
	return math.Round((at+by)*1e6) / 1e6
}

func (d *Documents) DuplicateElements(id document.FileID, revision int, as map[document.ElementID]document.ElementID, dx, dy float64) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		copies := map[document.ElementID]document.ElementID{}
		for _, element := range outermost(now, slices.Collect(maps.Keys(as))) {
			copies[element] = as[element]
		}
		return []document.Operation{document.DuplicateElements{As: copies, DX: dx, DY: dy}}
	})
}

func (d *Documents) DeleteElements(id document.FileID, revision int, elements []document.ElementID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		roots := outermost(now, elements)
		deleted := slices.Clone(roots)
		for i := 0; i < len(deleted); i++ {
			deleted = append(deleted, now.Elements[deleted[i]].Children...)
		}
		var operations []document.Operation
		for _, element := range deleted {
			row := now.Elements[element].Attributes
			if link, ok := row.Click.(document.GoTo); ok && slices.Contains(deleted, link.Frame) {
				row.Click = nil
				operations = append(operations, document.UpdateElement{ID: element, Attributes: row})
			}
		}
		for _, element := range roots {
			operations = append(operations, document.DeleteElement{ID: element})
		}
		return operations
	})
}

func (d *Documents) edit(id document.FileID, revision int, change func(now document.Contents) []document.Operation) (int, error) {
	file, err := d.session.Get(id)
	if err != nil {
		return 0, err
	}
	changed, err := d.session.Apply(id, revision, change(file.Document.Contents())...)
	return changed.Revision, err
}

func (c ElementChange) of(to document.Attributes) document.Attributes {
	if c.Name != nil {
		to.Name = *c.Name
	}
	if c.X != nil {
		to.X = *c.X
	}
	if c.Y != nil {
		to.Y = *c.Y
	}
	if c.Width != nil {
		to.Width = *c.Width
	}
	if c.Height != nil {
		to.Height = *c.Height
	}
	if c.Fill != nil {
		to.Content = filled(to.Content, document.Direct(document.Color(*c.Fill)))
	}
	return to
}

func filled(content document.Content, fill document.Value[document.Color]) document.Content {
	switch content := content.(type) {
	case document.Frame:
		content.Fill = &fill
		return content
	case document.Rectangle:
		content.Fill = &fill
		return content
	}
	return nil
}

func outermost(now document.Contents, elements []document.ElementID) []document.ElementID {
	var found []document.ElementID
	var visit func(ids []document.ElementID)
	visit = func(ids []document.ElementID) {
		for _, id := range ids {
			if slices.Contains(elements, id) {
				found = append(found, id)
			} else {
				visit(now.Elements[id].Children)
			}
		}
	}
	for _, page := range now.Settings.PageOrder {
		visit(now.Pages[page].Children)
	}
	return found
}

type place struct {
	parent   document.Parent
	element  document.ElementID
	children int
}

func placeOf(now document.Contents, id document.ElementID) place {
	for page, row := range now.Pages {
		if slices.Contains(row.Children, id) {
			return place{parent: document.InPage(page), children: len(row.Children)}
		}
	}
	for parent, row := range now.Elements {
		if slices.Contains(row.Children, id) {
			return place{parent: document.InElement(parent), element: parent, children: len(row.Children)}
		}
	}
	return place{}
}

func pageOf(now document.Contents, id document.ElementID) place {
	at := placeOf(now, id)
	for at.element != "" {
		at = placeOf(now, at.element)
	}
	return at
}

func destinationOf(now document.Contents, id, holder document.ElementID) place {
	page := pageOf(now, id)
	if holder == "" {
		return page
	}
	if !document.Holds(now.Elements[holder].Content) || pageOf(now, holder) != page {
		return place{}
	}
	return place{parent: document.InElement(holder), children: len(now.Elements[holder].Children)}
}
