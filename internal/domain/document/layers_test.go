package document_test

import (
	"math"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

type ids = []document.ElementID

func layers() document.Contents {
	at := func(x, y float64, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{X: x, Y: y, Width: 10, Height: 10, Content: content}, Children: children}
	}
	return document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light, PageOrder: []document.PageID{"page", "other", "parts"}},
		Pages:    map[document.PageID]document.Page{"page": {Children: ids{"back", "screen", "front"}}, "other": {}, "parts": {Children: ids{"root"}}},
		Elements: map[document.ElementID]document.Element{
			"back":   at(0.1, 0.2, document.Rectangle{}),
			"screen": at(10.3, 20.7, document.Frame{}, "first", "outer", "last", "detail"),
			"first":  at(45.3, 2.2, document.Text{}),
			"outer":  at(5.5, 6.6, document.Group{}, "inside", "inner"),
			"inside": at(0.7, 0.9, document.Image{Asset: "photo"}),
			"inner":  at(-30.3, 1.2, document.Group{}, "deep"),
			"deep":   at(4.4, -80.8, document.Rectangle{}),
			"last":   at(7, 7, document.Instance{Component: "button"}),
			"detail": at(0, 0, document.Frame{}),
			"front":  at(-100, 100.9, document.Rectangle{}),
			"root":   at(0, 0, document.Group{}, "part", "piece"),
			"part":   at(1, 1, document.Rectangle{}),
			"piece":  at(2, 2, document.Rectangle{}),
		},
		Components: map[document.ComponentID]document.Component{"button": {Variants: []document.Variant{{Root: "root"}}}},
		Assets:     map[document.AssetID]document.Asset{"photo": {Type: document.PNG, Width: 1, Height: 1}},
	}
}

func positions(contents document.Contents) map[document.ElementID][2]float64 {
	found := map[document.ElementID][2]float64{}
	var visit func(children ids, x, y float64)
	visit = func(children ids, x, y float64) {
		for _, id := range children {
			row := contents.Elements[id]
			found[id] = [2]float64{x + row.X, y + row.Y}
			visit(row.Children, x+row.X, y+row.Y)
		}
	}
	for _, page := range contents.Pages {
		visit(page.Children, 0, 0)
	}
	return found
}

func samePositions(t *testing.T, name string, got, want document.Contents) {
	t.Helper()
	after := positions(got)
	for id, before := range positions(want) {
		if now, found := after[id]; found && (math.Abs(now[0]-before[0]) > 1e-6 || math.Abs(now[1]-before[1]) > 1e-6) {
			t.Errorf("%s: %s の画面上の位置が %v から %v に変わった", name, id, before, now)
		}
	}
}

func childrenOf(contents document.Contents, parent document.ElementID) ids {
	if page, found := contents.Pages[document.PageID(parent)]; found {
		return page.Children
	}
	return contents.Elements[parent].Children
}

func checkChildren(t *testing.T, name string, got document.Contents, want map[document.ElementID]ids) {
	t.Helper()
	for parent, children := range want {
		if now := childrenOf(got, parent); !slices.Equal(now, children) {
			t.Errorf("%s: %s の子 = %v, want %v", name, parent, now, children)
		}
	}
}

func TestMovingToAnotherParentKeepsThePosition(t *testing.T) {
	for _, c := range []struct {
		name      string
		operation document.MoveElements
		want      map[document.ElementID]ids
	}{
		{"フレームからページへ", document.MoveElements{IDs: ids{"first"}, Parent: document.InPage("page"), Index: 1}, map[document.ElementID]ids{"page": {"back", "first", "screen", "front"}, "screen": {"outer", "last", "detail"}}},
		{"別のフレームへ", document.MoveElements{IDs: ids{"last"}, Parent: document.InElement("detail")}, map[document.ElementID]ids{"screen": {"first", "outer", "detail"}, "detail": {"last"}}},
		{"長方形の中へ", document.MoveElements{IDs: ids{"last"}, Parent: document.InElement("back")}, map[document.ElementID]ids{"screen": {"first", "outer", "detail"}, "back": {"last"}}},
		{"入れ子のグループの中へ", document.MoveElements{IDs: ids{"front"}, Parent: document.InElement("inner"), Index: 1}, map[document.ElementID]ids{"page": {"back", "screen"}, "inner": {"deep", "front"}}},
		{"入れ子のグループごと", document.MoveElements{IDs: ids{"outer"}, Parent: document.InPage("other")}, map[document.ElementID]ids{"screen": {"first", "last", "detail"}, "other": {"outer"}, "outer": {"inside", "inner"}}},
		{"親が違う要素", document.MoveElements{IDs: ids{"back", "deep", "last"}, Parent: document.InElement("outer"), Index: 1}, map[document.ElementID]ids{"page": {"screen", "front"}, "outer": {"inside", "back", "deep", "last", "inner"}, "inner": nil}},
		{"親と子を同じ所へ", document.MoveElements{IDs: ids{"screen", "outer"}, Parent: document.InPage("other")}, map[document.ElementID]ids{"screen": {"first", "last", "detail"}, "other": {"screen", "outer"}}},
	} {
		got := apply(t, layers(), c.operation)
		samePositions(t, c.name, got, layers())
		checkChildren(t, c.name, got, c.want)
	}

	precise := layers()
	row := precise.Elements["first"]
	row.X = 45.123456789
	precise.Elements["first"] = row
	got := apply(t, precise, document.MoveElements{IDs: ids{"first"}, Parent: document.InElement("screen"), Index: 2})
	if !reflect.DeepEqual(got.Elements["first"], row) {
		t.Errorf("同じ親の中で動かした要素 = %+v, want %+v", got.Elements["first"], row)
	}
}

func TestGroupingKeepsPositionsAndUngroupingRestoresTheDocument(t *testing.T) {
	for _, c := range []struct {
		name    string
		grouped ids
		want    map[document.ElementID]ids
	}{
		{"並んだ要素", ids{"first", "outer"}, map[document.ElementID]ids{"screen": {"group", "last", "detail"}, "group": {"first", "outer"}}},
		{"1 つの要素", ids{"deep"}, map[document.ElementID]ids{"inner": {"group"}, "group": {"deep"}}},
		{"フレーム", ids{"back", "screen"}, map[document.ElementID]ids{"page": {"group", "front"}, "group": {"back", "screen"}}},
	} {
		grouped := apply(t, layers(), document.GroupElements{IDs: c.grouped, As: "group", Name: "グループ1"})
		samePositions(t, c.name, grouped, layers())
		checkChildren(t, c.name, grouped, c.want)
		if row := grouped.Elements["group"]; row.Name != "グループ1" || row.Content != (document.Group{}) {
			t.Errorf("%s: できたグループ = %+v", c.name, row)
		}
		if got := apply(t, grouped, document.UngroupElements{IDs: ids{"group"}}); !reflect.DeepEqual(got, apply(t, layers())) {
			t.Errorf("%s: 解除した後 = %+v, want %+v", c.name, got.Elements, layers().Elements)
		}
	}
}

func TestGroupIsPlacedInTheNearestParentOfAllElements(t *testing.T) {
	for _, c := range []struct {
		name    string
		grouped ids
		want    map[document.ElementID]ids
		x, y    float64
	}{
		{"同じフレームの中", ids{"first", "inside", "deep"}, map[document.ElementID]ids{
			"screen": {"outer", "group", "last", "detail"}, "outer": {"inner"}, "inner": nil, "group": {"first", "inside", "deep"},
		}, -20.4, -73},
		{"フレームの外と中", ids{"back", "last"}, map[document.ElementID]ids{
			"page": {"screen", "group", "front"}, "screen": {"first", "outer", "detail"}, "group": {"back", "last"},
		}, 0.1, 0.2},
		{"足し引きで端数が出る位置", ids{"first", "inside"}, map[document.ElementID]ids{
			"screen": {"outer", "group", "last", "detail"}, "outer": {"inner"}, "group": {"first", "inside"},
		}, 6.2, 2.2},
		{"親と子", ids{"screen", "last"}, map[document.ElementID]ids{
			"page": {"back", "group", "front"}, "screen": {"first", "outer", "detail"}, "group": {"screen", "last"},
		}, 10.3, 20.7},
	} {
		got := apply(t, layers(), document.GroupElements{IDs: c.grouped, As: "group"})
		samePositions(t, c.name, got, layers())
		checkChildren(t, c.name, got, c.want)
		if row := got.Elements["group"]; row.X != c.x || row.Y != c.y {
			t.Errorf("%s: グループの位置 = %v, %v, want 中の要素の左上 %v, %v", c.name, row.X, row.Y, c.x, c.y)
		}
	}
}

func TestUngroupingPutsTheContentsInItsPlace(t *testing.T) {
	linked := apply(t, layers(), change(layers(), "outer", func(a *document.Attributes) { a.Click = goTo("detail") }))
	got := applyAndUndo(t, linked, document.UngroupElements{IDs: ids{"outer"}})
	samePositions(t, "入れ子のグループ", got, layers())
	checkChildren(t, "入れ子のグループ", got, map[document.ElementID]ids{"screen": {"first", "inside", "inner", "last", "detail"}})
	if _, found := got.Elements["outer"]; found {
		t.Error("解除したグループが残った")
	}
	for id, row := range got.Elements {
		if row.Click != nil {
			t.Errorf("解除したグループの動作が、%s に移った: %+v", id, row.Click)
		}
	}

	hidden := layers()
	outer := hidden.Elements["outer"]
	outer.Hidden = true
	hidden.Elements["outer"] = outer
	got = apply(t, hidden, document.UngroupElements{IDs: ids{"outer"}})
	if !got.Elements["inside"].Hidden || !got.Elements["inner"].Hidden || got.Elements["last"].Hidden {
		t.Errorf("非表示のグループを解除した後の要素 = %+v", got.Elements)
	}
}

func TestUngroupingNestedGroupsAtOnce(t *testing.T) {
	for name, groups := range map[string]ids{"外側から": {"outer", "inner"}, "内側から": {"inner", "outer"}} {
		before := open(t, layers())
		after, _, err := before.Apply(document.UngroupElements{IDs: groups})
		if err != nil {
			t.Fatal(err)
		}
		got := after.Contents()
		samePositions(t, name, got, layers())
		checkChildren(t, name, got, map[document.ElementID]ids{"screen": {"first", "inside", "deep", "last", "detail"}})
		for _, id := range groups {
			if _, found := got.Elements[id]; found {
				t.Errorf("%s: 解除したグループ %s が残った", name, id)
			}
		}
		if _, _, err := before.Apply(document.GroupElements{IDs: ids{"deep"}, As: "group"}); err != nil {
			t.Errorf("%s: 解除した後の、元の文書への操作 = %v", name, err)
		}
	}
}

func TestStepMovesOnePlaceInEachParent(t *testing.T) {
	for _, c := range []struct {
		name    string
		moved   ids
		forward bool
		want    map[document.ElementID]ids
	}{
		{"手前へ", ids{"first"}, true, map[document.ElementID]ids{"screen": {"outer", "first", "last", "detail"}}},
		{"背面へ", ids{"last"}, false, map[document.ElementID]ids{"screen": {"first", "last", "outer", "detail"}}},
		{"並んだ要素を手前へ", ids{"first", "outer"}, true, map[document.ElementID]ids{"screen": {"last", "first", "outer", "detail"}}},
		{"離れた要素を背面へ", ids{"outer", "detail"}, false, map[document.ElementID]ids{"screen": {"outer", "first", "detail", "last"}}},
		{"端の要素は動かず、隣の要素も追い越さない", ids{"last", "detail"}, true, map[document.ElementID]ids{"screen": {"first", "outer", "last", "detail"}}},
		{"親が違う要素", ids{"back", "inside"}, true, map[document.ElementID]ids{"page": {"screen", "back", "front"}, "outer": {"inner", "inside"}}},
	} {
		got := apply(t, layers(), document.StepElements{IDs: c.moved, Forward: c.forward})
		checkChildren(t, c.name, got, c.want)
		if !reflect.DeepEqual(positions(got), positions(layers())) {
			t.Errorf("%s: 位置が変わった", c.name)
		}
	}
}

func TestLayerOperationsRefuseInvalidTargets(t *testing.T) {
	for name, c := range map[string]struct {
		operation document.Operation
		reason    error
	}{
		"ない要素のグループ化":     {document.GroupElements{IDs: ids{"back", "missing"}, As: "group"}, document.ErrNotFound},
		"ない要素の順番":        {document.StepElements{IDs: ids{"missing"}}, document.ErrNotFound},
		"ないグループの解除":      {document.UngroupElements{IDs: ids{"missing"}}, document.ErrNotFound},
		"ない親の中への移動":      {document.MoveElements{IDs: ids{"back"}, Parent: document.InElement("missing")}, document.ErrNotFound},
		"使用中の識別子でのグループ化": {document.GroupElements{IDs: ids{"back"}, As: "front"}, document.ErrDuplicateID},
		"空のグループ化":        {document.GroupElements{As: "group"}, document.ErrStructure},
		"原本の解除":          {document.UngroupElements{IDs: ids{"root"}}, document.ErrReference},
		"置いた部品を原本の中へ移動":  {document.MoveElements{IDs: ids{"last"}, Parent: document.InElement("root")}, document.ErrStructure},
		"グループでない要素の解除":   {document.UngroupElements{IDs: ids{"screen"}}, document.ErrType},
	} {
		t.Run(name, func(t *testing.T) { refuse(t, layers(), c.reason, 0, c.operation) })
	}
}

func TestLayerOperationsRefuseLockedElements(t *testing.T) {
	for name, c := range map[string]struct {
		locked    document.ElementID
		operation document.Operation
	}{
		"グループ化":        {"back", document.GroupElements{IDs: ids{"back", "front"}, As: "group"}},
		"親がロック中のグループ化": {"screen", document.GroupElements{IDs: ids{"deep", "front"}, As: "group"}},
		"解除":           {"outer", document.UngroupElements{IDs: ids{"outer"}}},
		"中にロック中の要素がある解除":   {"inside", document.UngroupElements{IDs: ids{"outer"}}},
		"親がロック中の解除":        {"screen", document.UngroupElements{IDs: ids{"inner"}}},
		"順番":               {"back", document.StepElements{IDs: ids{"back"}, Forward: true}},
		"親がロック中の順番":        {"screen", document.StepElements{IDs: ids{"first"}, Forward: true}},
		"まとめた移動":           {"last", document.MoveElements{IDs: ids{"back", "last"}, Parent: document.InPage("other")}},
		"移動先の祖先がロック中の移動":   {"screen", document.MoveElements{IDs: ids{"back"}, Parent: document.InElement("inner")}},
		"まとめた要素の親がロック中の移動": {"outer", document.MoveElements{IDs: ids{"back", "deep"}, Parent: document.InPage("other")}},
	} {
		t.Run(name, func(t *testing.T) { refuse(t, locked(layers(), c.locked), document.ErrLocked, 0, c.operation) })
	}
}
