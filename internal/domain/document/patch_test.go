package document

import (
	"errors"
	"reflect"
	"testing"
)

type replaceEverything struct{}

func (replaceEverything) apply(d *draft) error {
	d.settings = &Settings{Name: "後", Mode: Dark, PageOrder: []PageID{"b", "a"}}
	d.pages["b"] = &Page{Name: "後", Children: []ElementID{"y"}}
	d.elements["y"] = &Element{Attributes: Attributes{Content: Group{}}}
	d.elements["z"] = &Element{Attributes: Attributes{Content: Group{}}}
	d.components["c"] = &Component{Name: "後", Variants: []Variant{{Root: "z"}}}
	d.colors["color"] = &Variable[Color]{Name: "後"}
	delete(d.numbers, "number")
	d.assets["asset"] = &Asset{Type: JPEG, Width: 2, Height: 2}
	return nil
}

func TestEveryTableIsUndoneAndRedone(t *testing.T) {
	first, err := New(Contents{
		ID:       "file",
		Settings: Settings{Name: "前", Mode: Light, PageOrder: []PageID{"a"}},
		Pages:    map[PageID]Page{"a": {Name: "前", Children: []ElementID{"x"}}},
		Elements: map[ElementID]Element{"x": {Attributes: Attributes{Content: Group{}}}},
		Colors:   map[VariableID]Variable[Color]{"color": {Name: "前"}},
		Numbers:  map[VariableID]Variable[float64]{"number": {Name: "前"}},
		Assets:   map[AssetID]Asset{"asset": {Type: PNG, Width: 1, Height: 1}},
	})
	if err != nil {
		t.Fatal(err)
	}
	last, patch, err := first.Apply(replaceEverything{})
	if err != nil {
		t.Fatal(err)
	}
	before, after := reflect.ValueOf(first.Contents()), reflect.ValueOf(last.Contents())
	for i := range before.NumField() {
		if name := before.Type().Field(i).Name; name != "ID" && reflect.DeepEqual(before.Field(i).Interface(), after.Field(i).Interface()) {
			t.Errorf("%s が変わっていないので、取り消しを確かめられない", name)
		}
	}

	undone, err := patch.Undo(last)
	if err != nil || !reflect.DeepEqual(undone.Contents(), first.Contents()) {
		t.Errorf("取り消し = %+v, %v", undone.Contents(), err)
	}
	redone, err := patch.Redo(undone)
	if err != nil || !reflect.DeepEqual(redone.Contents(), last.Contents()) {
		t.Errorf("やり直し = %+v, %v", redone.Contents(), err)
	}
}

func TestUnchangedRowsKeepTheirPointers(t *testing.T) {
	group := Element{Attributes: Attributes{Content: Group{}}}
	first, err := New(Contents{
		ID:       "file",
		Settings: Settings{Mode: Light, PageOrder: []PageID{"a", "b"}},
		Pages:    map[PageID]Page{"a": {Children: []ElementID{"x", "y"}}, "b": {Children: []ElementID{"z"}}},
		Elements: map[ElementID]Element{"x": group, "y": group, "z": group},
	})
	if err != nil {
		t.Fatal(err)
	}
	renamed := group.Attributes
	renamed.Name = "後"
	last, patch, err := first.Apply(
		UpdateElement{ID: "x", Attributes: renamed},
		UpdateElement{ID: "z", Attributes: group.Attributes},
		MoveElements{IDs: []ElementID{"y"}, Parent: InPage("a"), Index: 0},
		MoveElements{IDs: []ElementID{"y"}, Parent: InPage("a"), Index: 1},
	)
	if err != nil {
		t.Fatal(err)
	}

	if last.tables.elements["x"] == first.tables.elements["x"] {
		t.Error("変わった行が、前の版と同じポインタである")
	}
	same := func(name string, d Document, ids ...ElementID) {
		if d.tables.settings != first.tables.settings || d.tables.pages["a"] != first.tables.pages["a"] || d.tables.pages["b"] != first.tables.pages["b"] {
			t.Errorf("%s: 変わっていないページが、別のポインタになった", name)
		}
		for _, id := range ids {
			if d.tables.elements[id] != first.tables.elements[id] {
				t.Errorf("%s: 変わっていない要素 %s が、別のポインタになった", name, id)
			}
		}
	}
	same("変更", last, "y", "z")
	undone, err := patch.Undo(last)
	if err != nil {
		t.Fatal(err)
	}
	same("取り消し", undone, "x", "y", "z")
}

type setNumber struct {
	id     VariableID
	number Variable[float64]
}

func (op setNumber) apply(d *draft) error {
	d.numbers[op.id] = &op.number
	return nil
}

func TestVariableInUseCannotBecomeNegative(t *testing.T) {
	doc, err := New(Contents{
		ID:       "file",
		Settings: Settings{Mode: Light, PageOrder: []PageID{"a"}},
		Pages:    map[PageID]Page{"a": {Children: []ElementID{"x", "y"}}},
		Elements: map[ElementID]Element{
			"x": {Attributes: Attributes{Content: Rectangle{CornerRadius: FromVariable[float64]("radius")}}},
			"y": {Attributes: Attributes{Content: Text{FontSize: FromVariable[float64]("size")}}},
		},
		Numbers: map[VariableID]Variable[float64]{"radius": {}, "size": {}, "unused": {}},
	})
	if err != nil {
		t.Fatal(err)
	}
	for id, want := range map[VariableID]error{"radius": ErrValue, "size": ErrValue, "unused": nil} {
		for _, number := range []Variable[float64]{{Light: -1}, {Dark: -1}} {
			if _, _, err := doc.Apply(setNumber{id, number}); !errors.Is(err, want) {
				t.Errorf("%s を %+v に変える = %v, want %v", id, number, err, want)
			}
		}
	}
}
