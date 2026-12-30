package screen

import "aigaki/internal/domain/document"

type Size struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

func (d *Documents) RegisterComponent(id document.FileID, revision int, group document.ElementID, as document.ComponentID, root document.ElementID, name string, x, y float64) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.RegisterComponent{ID: group, Component: as, Root: root, Name: name, X: x, Y: y}}
	})
}

func (d *Documents) NameVariants(id document.FileID, revision int, component document.ComponentID, axes []string, choices map[document.ElementID][]string) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.NameVariants{ID: component, Axes: axes, Choices: choices}}
	})
}

func (d *Documents) AddVariant(id document.FileID, revision int, from, as document.ElementID, choice []string, x, y float64) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.AddVariant{From: from, Root: as, Choice: choice, X: x, Y: y}}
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
