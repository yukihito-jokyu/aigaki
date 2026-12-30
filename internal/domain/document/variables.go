package document

import "reflect"

type CreateVariable[T Color | float64] struct {
	ID       VariableID
	Variable Variable[T]
}

type UpdateVariable[T Color | float64] struct {
	ID       VariableID
	Variable Variable[T]
}

type DeleteVariable struct {
	ID   VariableID
	Uses map[ElementID]VariableUse
}

type VariableUse struct {
	Mode Mode
	Size *Size
}

func (op CreateVariable[T]) apply(d *draft) error {
	rows := variablesOf[T](d)
	if rows[op.ID] != nil {
		return ErrDuplicateID
	}
	rows[op.ID] = &op.Variable
	return nil
}

func (op UpdateVariable[T]) apply(d *draft) error {
	rows := variablesOf[T](d)
	if rows[op.ID] == nil {
		return ErrNotFound
	}
	rows[op.ID] = &op.Variable
	return nil
}

func (op DeleteVariable) apply(d *draft) error {
	if d.colors[op.ID] == nil && d.numbers[op.ID] == nil {
		return ErrNotFound
	}
	for id, use := range op.Uses {
		if err := d.keepValue(op.ID, id, use); err != nil {
			return err
		}
	}
	delete(d.colors, op.ID)
	delete(d.numbers, op.ID)
	return nil
}

func (d *draft) keepValue(variable VariableID, id ElementID, use VariableUse) error {
	if d.elements[id] == nil {
		return ErrNotFound
	}
	if use.Mode != Light && use.Mode != Dark {
		return ErrValue
	}
	row := clone(*d.elements[id])
	eachValue(reflect.ValueOf(&row.Content).Elem(), func(value any) {
		switch value := value.(type) {
		case *Value[Color]:
			value.keep(variable, d.colors[variable], use.Mode)
		case *Value[float64]:
			value.keep(variable, d.numbers[variable], use.Mode)
		}
	})
	if _, text := row.Content.(Text); text && use.Size != nil {
		row.Width, row.Height = use.Size.Width, use.Size.Height
	}
	d.elements[id] = &row
	return nil
}

func (v *Value[T]) keep(id VariableID, variable *Variable[T], mode Mode) {
	if !v.bound || v.variable != id {
		return
	}
	*v = Direct(variable.Light)
	if mode == Dark {
		*v = Direct(variable.Dark)
	}
}

func eachValue(v reflect.Value, visit func(any)) {
	switch v.Kind() {
	case reflect.Struct:
		switch value := v.Addr().Interface().(type) {
		case *Value[Color], *Value[float64]:
			visit(value)
		default:
			for i := range v.NumField() {
				eachValue(v.Field(i), visit)
			}
		}
	case reflect.Pointer:
		if !v.IsNil() {
			eachValue(v.Elem(), visit)
		}
	case reflect.Interface:
		if !v.IsNil() {
			held := reflect.New(v.Elem().Type()).Elem()
			held.Set(v.Elem())
			eachValue(held, visit)
			v.Set(held)
		}
	}
}

func variablesOf[T Color | float64](d *draft) map[VariableID]*Variable[T] {
	if colors, ok := any(d.colors).(map[VariableID]*Variable[T]); ok {
		return colors
	}
	return any(d.numbers).(map[VariableID]*Variable[T])
}
