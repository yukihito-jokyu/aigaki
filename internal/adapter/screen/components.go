package screen

import "aigaki/internal/domain/document"

type Size struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

func (d *Documents) RegisterComponent(id document.FileID, revision int, group document.ElementID, as document.ComponentID, root document.ElementID, name string) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.RegisterComponent{ID: group, Component: as, Root: root, Name: name}}
	})
}

func (d *Documents) DeleteComponent(id document.FileID, revision int, component document.ComponentID) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.DeleteComponent{ID: component}}
	})
}

func (d *Documents) DetachInstances(id document.FileID, revision int, elements []document.ElementID, texts map[document.ElementID]map[document.ElementID]Size) (int, error) {
	sizes := map[document.ElementID]map[document.ElementID]document.Size{}
	for instance, measured := range texts {
		sizes[instance] = map[document.ElementID]document.Size{}
		for text, size := range measured {
			sizes[instance][text] = document.Size(size)
		}
	}
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.DetachInstances{IDs: elements, Sizes: sizes}}
	})
}
