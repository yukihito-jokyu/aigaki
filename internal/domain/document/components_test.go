package document_test

import (
	"errors"
	"maps"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

func everyKind() document.Contents {
	contents := layers()
	at := func(from document.ElementID, x float64) document.Attributes {
		return attributes(sample(), from, func(a *document.Attributes) { a.X, a.Y, a.Width, a.Height = x, -x, 30, 20 })
	}
	elements := map[document.ElementID]document.Element{
		"kinds":     {Attributes: document.Attributes{Name: "カード", X: 12.5, Y: -3, Hidden: true, Click: goTo("detail"), Content: document.Group{}}, Children: ids{"flow", "rectangle", "ellipse", "line", "polygon", "path", "text", "image", "group"}},
		"flow":      {Attributes: at("detail", 1), Children: ids{"filling"}},
		"filling":   {Attributes: at("circle", 2)},
		"rectangle": {Attributes: at("open", 3), Children: ids{"over"}},
		"over":      {Attributes: at("star", 4)},
		"ellipse":   {Attributes: at("circle", 5)},
		"line":      {Attributes: at("rule", 6)},
		"polygon":   {Attributes: at("star", 7)},
		"path":      {Attributes: at("logo", 8)},
		"text":      {Attributes: at("title", 9)},
		"image":     {Attributes: at("photo", 10)},
		"group":     {Attributes: document.Attributes{Name: "中のグループ", X: 11, Content: document.Group{}}, Children: ids{"grouped"}},
		"grouped":   {Attributes: at("open", 12)},
	}
	change := func(id document.ElementID, change func(*document.Attributes)) {
		row := elements[id]
		change(&row.Attributes)
		elements[id] = row
	}
	change("flow", func(a *document.Attributes) { a.HeightBy = document.HugContent })
	change("filling", func(a *document.Attributes) { a.WidthBy = document.FillParent })
	change("rectangle", func(a *document.Attributes) { a.Click = goTo("flow") })
	change("polygon", func(a *document.Attributes) { a.Hidden = true })
	change("path", func(a *document.Attributes) { a.Locked = true })
	change("grouped", func(a *document.Attributes) { a.Click = goTo("detail") })
	maps.Copy(contents.Elements, elements)
	contents.Pages["other"] = document.Page{Children: ids{"kinds"}}
	contents.Colors, contents.Numbers = sample().Colors, sample().Numbers
	return contents
}

var register = document.RegisterComponent{ID: "kinds", Component: "card", Root: "original", Name: "カード 1"}

func applyAndUndo(t *testing.T, contents document.Contents, operation document.Operation) document.Contents {
	t.Helper()
	before := open(t, contents)
	after, patch, err := before.Apply(operation)
	if err != nil {
		t.Fatal(err)
	}
	if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), before.Contents()) {
		t.Errorf("1 回取り消した後 = %+v, %v, want %+v", undone.Contents(), err, before.Contents())
	}
	return after.Contents()
}

func TestRegisteringMovesTheContentsAndLeavesAnInstance(t *testing.T) {
	got := applyAndUndo(t, everyKind(), register)

	want := everyKind()
	kinds := want.Elements["kinds"]
	want.Elements["original"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: kinds.Children}
	kinds.Content, kinds.Children = document.Instance{Component: "card"}, nil
	want.Elements["kinds"] = kinds
	want.Components["card"] = document.Component{Name: "カード 1", Variants: []document.Variant{{Root: "original"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("登録した後 =\n%+v\nwant\n%+v", got, want)
	}
}

func TestDetachingCopiesTheOriginalIntoTheInstances(t *testing.T) {
	registered := apply(t, everyKind(), register, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"kinds": "again"}, DX: 100})
	got := applyAndUndo(t, registered, document.DetachInstances{IDs: ids{"kinds", "again"}})

	inside := ids{"flow", "filling", "rectangle", "over", "ellipse", "line", "polygon", "path", "text", "image", "group", "grouped"}
	if want := len(registered.Elements) + 2*len(inside); len(got.Elements) != want {
		t.Errorf("要素は %d 個, want %d", len(got.Elements), want)
	}
	for instance, x := range map[document.ElementID]float64{"kinds": 12.5, "again": 112.5} {
		copies := map[document.ElementID]document.ElementID{}
		var pair func(originals, copied ids)
		pair = func(originals, copied ids) {
			if len(originals) != len(copied) {
				t.Fatalf("%s: 写した子 = %v, 原本の子 = %v", instance, copied, originals)
			}
			for i, original := range originals {
				if _, used := registered.Elements[copied[i]]; used {
					t.Errorf("%s: %s を写した要素の識別子 %s は、前からある", instance, original, copied[i])
				}
				copies[original] = copied[i]
				pair(everyKind().Elements[original].Children, got.Elements[copied[i]].Children)
			}
		}
		pair(everyKind().Elements["kinds"].Children, got.Elements[instance].Children)
		if len(copies) != len(inside) {
			t.Errorf("%s: 写した要素は %d 個, want %d", instance, len(copies), len(inside))
		}
		for original, id := range copies {
			want := everyKind().Elements[original].Attributes
			if original == "rectangle" {
				want.Click = goTo(copies["flow"])
			}
			if !reflect.DeepEqual(got.Elements[id].Attributes, want) {
				t.Errorf("%s: %s を写した要素 = %+v, want %+v", instance, original, got.Elements[id].Attributes, want)
			}
		}
		if want := attributes(everyKind(), "kinds", func(a *document.Attributes) { a.X = x }); !reflect.DeepEqual(got.Elements[instance].Attributes, want) {
			t.Errorf("%s: 解除した部品 = %+v, want %+v", instance, got.Elements[instance].Attributes, want)
		}
	}
	for id, row := range registered.Elements {
		if id != "kinds" && id != "again" && !reflect.DeepEqual(got.Elements[id], row) {
			t.Errorf("解除していない %s が変わった: %+v, want %+v", id, got.Elements[id], row)
		}
	}
	if !reflect.DeepEqual(got.Components, registered.Components) {
		t.Errorf("解除した後の部品 = %+v, want %+v", got.Components, registered.Components)
	}
}

func TestComponentOperationsRefuseInvalidTargets(t *testing.T) {
	change := func(change func(*document.RegisterComponent)) document.Operation {
		operation := register
		change(&operation)
		return operation
	}
	of := func(id document.ElementID) document.Operation {
		return change(func(op *document.RegisterComponent) { op.ID = id })
	}
	holding := everyKind()
	outer := holding.Elements["outer"]
	outer.Children = append(outer.Children, "last")
	holding.Elements["outer"] = outer
	screen := holding.Elements["screen"]
	screen.Children = slices.DeleteFunc(screen.Children, func(id document.ElementID) bool { return id == "last" })
	holding.Elements["screen"] = screen
	registered := apply(t, everyKind(), register)
	for name, c := range map[string]struct {
		contents  document.Contents
		operation document.Operation
		reason    error
	}{
		"ない要素の登録":         {everyKind(), of("missing"), document.ErrNotFound},
		"使用中の部品の識別子での登録":  {everyKind(), change(func(op *document.RegisterComponent) { op.Component = "button" }), document.ErrDuplicateID},
		"使用中の要素の識別子での登録":  {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "back" }), document.ErrDuplicateID},
		"ページと同じ識別子での登録":   {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "other" }), document.ErrDuplicateID},
		"原本と同じ識別子のページの追加": {registered, document.CreatePage{ID: "original"}, document.ErrDuplicateID},
		"置いた部品と同じ識別子での登録": {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "kinds" }), document.ErrDuplicateID},
		"空の部品の識別子での登録":    {everyKind(), change(func(op *document.RegisterComponent) { op.Component = "" }), document.ErrValue},
		"空の要素の識別子での登録":    {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "" }), document.ErrValue},
		"フレームの登録":         {everyKind(), of("screen"), document.ErrType},
		"図形の登録":           {everyKind(), of("back"), document.ErrType},
		"置いた部品の登録":        {everyKind(), of("last"), document.ErrType},
		"共通部品を含むグループの登録":  {holding, of("outer"), document.ErrStructure},
		"原本の中のグループの登録":    {registered, document.RegisterComponent{ID: "group", Component: "new", Root: "new", Name: "中"}, document.ErrStructure},
		"原本の最上位の登録":       {registered, document.RegisterComponent{ID: "original", Component: "new", Root: "new", Name: "中"}, document.ErrType},
		"ロック中のグループの登録":    {locked(everyKind(), "kinds"), of("kinds"), document.ErrLocked},
		"親がロック中のグループの登録":  {locked(everyKind(), "screen"), of("outer"), document.ErrLocked},
		"ない要素の解除":         {registered, document.DetachInstances{IDs: ids{"kinds", "missing"}}, document.ErrNotFound},
		"グループの解除":         {registered, document.DetachInstances{IDs: ids{"kinds", "outer"}}, document.ErrType},
		"同じ部品を 2 回解除":     {registered, document.DetachInstances{IDs: ids{"kinds", "kinds"}}, document.ErrType},
		"ロック中の部品の解除":      {locked(registered, "kinds"), document.DetachInstances{IDs: ids{"kinds"}}, document.ErrLocked},
		"親がロック中の部品の解除":    {locked(registered, "screen"), document.DetachInstances{IDs: ids{"last"}}, document.ErrLocked},
	} {
		t.Run(name, func(t *testing.T) { refuse(t, c.contents, c.reason, 0, c.operation) })
	}
}

func TestOriginalIsAGroup(t *testing.T) {
	for name, content := range map[string]document.Content{"フレーム": document.Frame{}, "長方形": document.Rectangle{}, "文字": document.Text{}} {
		contents := layers()
		contents.Elements["root"] = document.Element{Attributes: document.Attributes{Content: content}}
		delete(contents.Elements, "part")
		delete(contents.Elements, "piece")
		if _, err := document.New(contents); !errors.Is(err, document.ErrType) {
			t.Errorf("一番上が%sの原本 = %v, want %v", name, err, document.ErrType)
		}
	}
}

func TestLockOnTheOriginalIsIgnored(t *testing.T) {
	registered := locked(apply(t, everyKind(), register), "original")
	got := apply(t, registered, document.DeleteElement{ID: "ellipse"})
	if slices.Contains(got.Elements["original"].Children, "ellipse") {
		t.Errorf("原本の一番上がロック中だと、中の要素を消せない: %v", got.Elements["original"].Children)
	}
	refuse(t, locked(registered, "ellipse"), document.ErrLocked, 0, document.MoveElements{IDs: ids{"ellipse"}, Parent: document.InElement("original")})
}
