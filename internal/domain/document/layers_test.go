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
		Settings: document.Settings{Mode: document.Light, PageOrder: []document.PageID{"page", "other"}},
		Pages:    map[document.PageID]document.Page{"page": {Children: ids{"back", "screen", "front"}}, "other": {}},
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
