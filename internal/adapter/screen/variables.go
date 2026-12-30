package screen

import "aigaki/internal/domain/document"

type NewVariable struct {
	ID     document.VariableID `json:"id"`
	Name   string              `json:"name"`
	Color  *Color              `json:"color,omitempty"`
	Number float64             `json:"number,omitempty"`
}

type VariableChange struct {
	Name   *string  `json:"name,omitempty"`
	Color  *Color   `json:"color,omitempty"`
	Number *float64 `json:"number,omitempty"`
}

func (d *Documents) CreateVariable(id document.FileID, revision int, variable NewVariable, changes map[document.ElementID]ElementChange) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		var updates document.UpdateElements
		for element, change := range changes {
			updates = append(updates, document.UpdateElement{ID: element, Attributes: change.of(now.Elements[element].Attributes)})
		}
		return []document.Operation{variable.create(), updates}
	})
}

func (v NewVariable) create() document.Operation {
	if v.Color != nil {
		color := document.Color(*v.Color)
		return document.CreateVariable[document.Color]{ID: v.ID, Variable: document.Variable[document.Color]{Name: v.Name, Light: color, Dark: color}}
	}
	return document.CreateVariable[float64]{ID: v.ID, Variable: document.Variable[float64]{Name: v.Name, Light: v.Number, Dark: v.Number}}
}

func (d *Documents) ChangeVariable(id document.FileID, revision int, variable document.VariableID, change VariableChange) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		var operations []document.Operation
		_, isColor := now.Colors[variable]
		if isColor || change.Color != nil {
			operations = append(operations, updatedVariable(variable, now.Colors[variable], change.Name, (*document.Color)(change.Color)))
		}
		if !isColor && change.Color == nil || change.Number != nil {
			operations = append(operations, updatedVariable(variable, now.Numbers[variable], change.Name, change.Number))
		}
		return operations
	})
}

func updatedVariable[T document.Color | float64](id document.VariableID, to document.Variable[T], name *string, value *T) document.Operation {
	if name != nil {
		to.Name = *name
	}
	if value != nil {
		to.Light, to.Dark = *value, *value
	}
	return document.UpdateVariable[T]{ID: id, Variable: to}
}

func (d *Documents) DeleteVariable(id document.FileID, revision int, variable document.VariableID) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.DeleteVariable{ID: variable}}
	})
}
