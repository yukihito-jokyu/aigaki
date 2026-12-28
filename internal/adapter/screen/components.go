package screen

import "aigaki/internal/domain/document"

func (d *Documents) RegisterComponent(id document.FileID, revision int, group document.ElementID, as document.ComponentID, root document.ElementID, name string) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.RegisterComponent{ID: group, Component: as, Root: root, Name: name}}
	})
}

func (d *Documents) DetachInstances(id document.FileID, revision int, elements []document.ElementID) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.DetachInstances{IDs: elements}}
	})
}
