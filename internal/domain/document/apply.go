package document

import (
	"errors"
	"fmt"
	"reflect"
)

var (
	ErrNotFound    = errors.New("対象が見つかりません")
	ErrLocked      = errors.New("ロックされています")
	ErrDuplicateID = errors.New("識別子が重複しています")
	ErrStructure   = errors.New("階層や順番が正しくありません")
	ErrReference   = errors.New("参照先がありません")
	ErrType        = errors.New("種類が合いません")
	ErrValue       = errors.New("値が正しくありません")
)

type Operation interface {
	apply(d *draft) error
}

type OperationError struct {
	Index int
	Err   error
}

func (e *OperationError) Error() string {
	return fmt.Sprintf("%d 番の操作: %v", e.Index, e.Err)
}

func (e *OperationError) Unwrap() error {
	return e.Err
}

func (d Document) Apply(operations ...Operation) (Document, Patch, error) {
	next := draft{tables: d.tables.copy(), places: d.places}
	for i, operation := range clone(operations) {
		if operation == nil {
			return Document{}, Patch{}, &OperationError{i, ErrType}
		}
		if !validText(reflect.ValueOf(operation)) {
			return Document{}, Patch{}, &OperationError{i, fmt.Errorf("UTF-8 でない文字列: %w", ErrValue)}
		}
		if err := operation.apply(&next); err != nil {
			return Document{}, Patch{}, &OperationError{i, err}
		}
		places, err := check(next.tables)
		if err != nil {
			return Document{}, Patch{}, &OperationError{i, err}
		}
		next.places = places
	}
	next.keepUndecided(d.tables)
	if err := checkSizes(next.tables); err != nil {
		return Document{}, Patch{}, err
	}
	patch := reconcile(d.id, d.tables, &next.tables)
	changed := Document{id: d.id, tables: next.tables, places: next.places}
	if changed.looksLike(d, patch) {
		return d, Patch{}, nil
	}
	return changed, patch, nil
}
