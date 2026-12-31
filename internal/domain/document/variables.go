package document

type CreateVariable[T Color | float64] struct {
	ID       VariableID
	Variable Variable[T]
}

type UpdateVariable[T Color | float64] struct {
	ID       VariableID
	Variable Variable[T]
}

type DeleteVariable struct{ ID VariableID }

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
	delete(d.colors, op.ID)
	delete(d.numbers, op.ID)
	return nil
}

func variablesOf[T Color | float64](d *draft) map[VariableID]*Variable[T] {
	if colors, ok := any(d.colors).(map[VariableID]*Variable[T]); ok {
		return colors
	}
	return any(d.numbers).(map[VariableID]*Variable[T])
}
