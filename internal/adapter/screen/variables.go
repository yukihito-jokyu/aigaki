package screen

import (
	"cmp"

	"aigaki/internal/domain/document"
)

type NewVariable struct {
	ID     document.VariableID `json:"id"`
	Name   string              `json:"name"`
	Color  *Color              `json:"color,omitempty"`
	Number float64             `json:"number,omitempty"`
}

type VariableChange struct {
	Name   *string              `json:"name,omitempty"`
	Color  *ModeValues[Color]   `json:"color,omitempty"`
	Number *ModeValues[float64] `json:"number,omitempty"`
}

type ModeValues[T Color | float64] struct {
	Light *T `json:"light,omitempty"`
	Dark  *T `json:"dark,omitempty"`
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
			to := cmp.Or(change.Color, &ModeValues[Color]{})
			operations = append(operations, updatedVariable(variable, now.Colors[variable], change.Name, (*document.Color)(to.Light), (*document.Color)(to.Dark)))
		}
		if !isColor && change.Color == nil || change.Number != nil {
			to := cmp.Or(change.Number, &ModeValues[float64]{})
			operations = append(operations, updatedVariable(variable, now.Numbers[variable], change.Name, to.Light, to.Dark))
		}
		return operations
	})
}

func updatedVariable[T document.Color | float64](id document.VariableID, to document.Variable[T], name *string, light, dark *T) document.Operation {
	if name != nil {
		to.Name = *name
	}
	if light != nil {
		to.Light = *light
	}
	if dark != nil {
		to.Dark = *dark
	}
	return document.UpdateVariable[T]{ID: id, Variable: to}
}

type VariableUse struct {
	Mode string `json:"mode"`
	Size *Size  `json:"size,omitempty"`
}

func (d *Documents) DeleteVariable(id document.FileID, revision int, variable document.VariableID, uses map[document.ElementID]VariableUse) (int, error) {
	kept := map[document.ElementID]document.VariableUse{}
	for element, use := range uses {
		kept[element] = document.VariableUse{Mode: document.Mode(use.Mode), Size: (*document.Size)(use.Size)}
	}
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.DeleteVariable{ID: variable, Uses: kept}}
	})
}
