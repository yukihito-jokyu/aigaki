package screen

import (
	"slices"

	"aigaki/internal/domain/document"
)

type Place struct {
	Page   document.PageID     `json:"page"`
	Parent *document.ElementID `json:"parent,omitempty"`
	Before *document.ElementID `json:"before,omitempty"`
}

type Shift struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

func (d *Documents) PlaceElements(id document.FileID, revision int, elements []document.ElementID, to Place, by map[document.ElementID]Shift, laid map[document.ElementID]Rect) (int, error) {
	return d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		moving := outermost(now, elements)
		parent, children := document.InPage(to.Page), now.Pages[to.Page].Children
		if to.Parent != nil {
			parent, children = document.InElement(*to.Parent), now.Elements[*to.Parent].Children
		}
		staying := slices.DeleteFunc(slices.Clone(children), func(child document.ElementID) bool { return slices.Contains(moving, child) })
		index := len(staying)
		if to.Before != nil {
			index = slices.Index(staying, *to.Before)
		}
		var shifted document.UpdateElements
		for _, element := range moving {
			row := now.Elements[element].Attributes
			if shift := by[element]; shift != (Shift{}) {
				row = laidAt(row, laid, element)
				row.X += shift.X
				row.Y += shift.Y
			}
			shifted = append(shifted, document.UpdateElement{ID: element, Attributes: row})
		}
		return []document.Operation{shifted, document.MoveElements{IDs: moving, Parent: parent, Index: index}}
	})
}

func (d *Documents) StepElements(id document.FileID, revision int, elements []document.ElementID, forward bool) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		return []document.Operation{document.StepElements{IDs: outermost(now, elements), Forward: forward}}
	})
}

func (d *Documents) GroupElements(id document.FileID, revision int, elements []document.ElementID, as document.ElementID, name string, laid map[document.ElementID]Rect) (int, error) {
	return d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		grouped := outermost(now, elements)
		if len(grouped) == 0 {
			return nil
		}
		return []document.Operation{document.GroupElements{IDs: grouped, As: as, Name: name}}
	})
}

func (d *Documents) UngroupElements(id document.FileID, revision int, elements []document.ElementID, laid map[document.ElementID]Rect) (int, error) {
	return d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		groups := slices.DeleteFunc(outermost(now, elements), func(id document.ElementID) bool {
			_, group := now.Elements[id].Content.(document.Group)
			return !group
		})
		return []document.Operation{document.UngroupElements{IDs: groups}}
	})
}

func (d *Documents) HideElements(id document.FileID, revision int, elements []document.ElementID, hidden bool, laid map[document.ElementID]Rect) (int, error) {
	return d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		return []document.Operation{updated(now, outermost(now, elements), func(to *document.Attributes) { to.Hidden = hidden })}
	})
}

func (d *Documents) LockElements(id document.FileID, revision int, elements []document.ElementID, locked bool) (int, error) {
	return d.update(id, revision, elements, func(to *document.Attributes) { to.Locked = locked })
}
