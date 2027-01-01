package document_test

import (
	"maps"
	"math"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

type copies = map[document.ElementID]document.ElementID

func paste(copied document.Copied, page document.PageID, as copies, selected ...document.ElementID) document.PasteElements {
	return document.PasteElements{Copied: copied.PastedAs(as, selected), As: as, Page: page, Step: 16}
}

func change(contents document.Contents, id document.ElementID, change func(*document.Attributes)) document.Operation {
	return document.UpdateElement{ID: id, Attributes: attributes(contents, id, change)}
}

type drawn struct {
	document.Attributes
	inside []drawn
}

func draw(contents document.Contents, id document.ElementID) drawn {
	row := contents.Elements[id]
	found := drawn{Attributes: row.Attributes}
	for _, child := range row.Children {
		found.inside = append(found.inside, draw(contents, child))
	}
	return found
}

func TestPasteBesideTheOriginalIsTheSameAsDuplicate(t *testing.T) {
	copied, last := open(t, layers()).Copy(ids{"back", "outer", "last"}, nil), ids{"back", "outer", "last"}
	got, want := layers(), layers()
	for _, round := range []document.ElementID{"2", "3", "4"} {
		pasted, duplicated, now := copies{}, copies{}, ids{}
		for i, id := range (ids{"back", "outer", "last"}) {
			pasted[id], duplicated[last[i]] = id+round, id+round
			now = append(now, id+round)
		}
		next := paste(copied, "page", pasted, last...)
		got, want = apply(t, got, next), apply(t, want, document.DuplicateElements{As: duplicated, DX: 16, DY: 16})
		copied, last = next.Copied, now
		for _, id := range []document.ElementID{"page", "screen"} {
			checkChildren(t, string(round)+" 個目", got, map[document.ElementID]ids{id: childrenOf(want, id)})
		}
		samePositions(t, string(round)+" 個目", got, want)
		if len(got.Elements) != len(want.Elements) {
			t.Errorf("要素は %d 個, want %d 個", len(got.Elements), len(want.Elements))
		}
	}
	for _, id := range (ids{"back2", "outer2", "last2"}) {
		if !reflect.DeepEqual(draw(got, id), draw(want, id)) {
			t.Errorf("貼り付けた %s = %+v, want %+v", id, draw(got, id), draw(want, id))
		}
	}
}

func TestPasteBringsBackWhatWasCopied(t *testing.T) {
	shift := change(layers(), "first", func(a *document.Attributes) { a.Name, a.X, a.Hidden = "変えた後", 300, true })
	arranged := func(c document.Contents) document.Contents {
		screen, first := c.Elements["screen"], c.Elements["first"]
		zero := document.Direct(0.0)
		screen.Content = document.Frame{Layout: &document.Layout{Direction: document.Vertical, Gap: zero, Padding: document.Padding{Top: zero, Right: zero, Bottom: zero, Left: zero}}}
		first.Content, first.WidthBy, first.HeightBy = document.Rectangle{}, document.FillParent, document.FillParent
		c.Elements["screen"], c.Elements["first"] = screen, first
		return c
	}
	laid := document.LaidOut{"first": {X: 3, Y: 4, Width: 200, Height: 20}}
	shape := layers()
	shape.Elements["back"] = document.Element{Attributes: shape.Elements["back"].Attributes, Children: ids{"over"}}
	shape.Elements["over"] = document.Element{Attributes: document.Attributes{X: 1, Y: 2, Width: 10, Height: 10, Content: document.Rectangle{}}}
	hide := func(id document.ElementID) document.Operation {
		return change(layers(), id, func(a *document.Attributes) { a.Hidden = true })
	}
	for _, c := range []struct {
		name     string
		contents document.Contents
		copied   document.ElementID
		laid     document.LaidOut
		after    []document.Operation
		page     document.PageID
		parent   document.ElementID
		children ids
		rect     document.Rect
		by       document.Sizing
	}{
		{"元のまま", layers(), "first", nil, nil, "page", "screen", ids{"first", "new", "outer", "last", "detail"}, document.Rect{X: 61.3, Y: 18.2, Width: 10, Height: 10}, ""},
		{"元を変えた", layers(), "first", nil, []document.Operation{shift}, "page", "screen", ids{"first", "new", "outer", "last", "detail"}, document.Rect{X: 45.3, Y: 2.2, Width: 10, Height: 10}, ""},
		{"元を消した", layers(), "first", nil, []document.Operation{document.DeleteElements{IDs: ids{"first"}}}, "page", "screen", ids{"outer", "last", "detail", "new"}, document.Rect{X: 45.3, Y: 2.2, Width: 10, Height: 10}, ""},
		{"元を別のページへ移した", layers(), "first", nil, []document.Operation{document.MoveElements{IDs: ids{"first"}, Parent: document.InPage("other")}}, "page", "screen", ids{"outer", "last", "detail", "new"}, document.Rect{X: 45.3, Y: 2.2, Width: 10, Height: 10}, ""},
		{"元の親を消した", layers(), "deep", nil, []document.Operation{document.DeleteElements{IDs: ids{"outer"}}}, "page", "page", ids{"back", "screen", "front", "new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"元の親のグループを解除した", layers(), "deep", nil, []document.Operation{document.UngroupElements{IDs: ids{"inner"}}}, "page", "page", ids{"back", "screen", "front", "new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"元の親の親をロックした", layers(), "deep", nil, []document.Operation{change(layers(), "screen", func(a *document.Attributes) { a.Locked = true })}, "page", "page", ids{"back", "screen", "front", "new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"元の親を隠した", layers(), "first", nil, []document.Operation{hide("screen")}, "page", "page", ids{"back", "screen", "front", "new"}, document.Rect{X: 55.6, Y: 22.9, Width: 10, Height: 10}, ""},
		{"元の親の親を隠した", layers(), "deep", nil, []document.Operation{hide("outer")}, "page", "page", ids{"back", "screen", "front", "new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"元の親がグループ", layers(), "deep", nil, nil, "page", "inner", ids{"deep", "new"}, document.Rect{X: 20.4, Y: -64.8, Width: 10, Height: 10}, ""},
		{"元の親が図形", shape, "over", nil, nil, "page", "back", ids{"over", "new"}, document.Rect{X: 17, Y: 18, Width: 10, Height: 10}, ""},
		{"元の親を別のページへ移した", layers(), "deep", nil, []document.Operation{document.MoveElements{IDs: ids{"outer"}, Parent: document.InPage("other")}}, "page", "page", ids{"back", "screen", "front", "new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"元の親を共通部品に登録した", layers(), "deep", nil, []document.Operation{document.RegisterComponent{ID: "inner", Component: "registered", Root: "original"}}, "page", "page", ids{"back", "screen", "front", "original", "new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"別のページ", layers(), "deep", nil, nil, "other", "other", ids{"new"}, document.Rect{X: -10.1, Y: -52.3, Width: 10, Height: 10}, ""},
		{"原本の中の要素を、原本へ", layers(), "part", nil, nil, "parts", "root", ids{"part", "new", "piece"}, document.Rect{X: 17, Y: 17, Width: 10, Height: 10}, ""},
		{"原本の中の要素を、ページへ", layers(), "part", nil, nil, "other", "other", ids{"new"}, document.Rect{X: 1, Y: 1, Width: 10, Height: 10}, ""},
		{"置いた共通部品を、別のページへ", layers(), "last", nil, nil, "other", "other", ids{"new"}, document.Rect{X: 17.3, Y: 27.7, Width: 10, Height: 10}, ""},
		{"自動配置の中", arranged(layers()), "first", laid, nil, "page", "screen", ids{"first", "new", "outer", "last", "detail"}, document.Rect{X: 61.3, Y: 18.2, Width: 10, Height: 10}, document.FillParent},
		{"自動配置の中から、別のページへ", arranged(layers()), "first", laid, nil, "other", "other", ids{"new"}, document.Rect{X: 13.3, Y: 24.7, Width: 200, Height: 20}, ""},
		{"親の自動配置を外した", arranged(layers()), "first", laid, []document.Operation{document.DeleteElements{IDs: ids{"first"}}, document.UpdateElement{ID: "screen", Attributes: layers().Elements["screen"].Attributes}}, "page", "screen", ids{"outer", "last", "detail", "new"}, document.Rect{X: 3, Y: 4, Width: 200, Height: 20}, ""},
	} {
		copied := open(t, c.contents).Copy(ids{c.copied}, c.laid)
		got := apply(t, c.contents, append(c.after, paste(copied, c.page, copies{c.copied: "new"}))...)
		checkChildren(t, c.name, got, map[document.ElementID]ids{c.parent: c.children})
		want := c.contents.Elements[c.copied].Attributes
		want.X, want.Y, want.Width, want.Height, want.WidthBy, want.HeightBy = c.rect.X, c.rect.Y, c.rect.Width, c.rect.Height, c.by, c.by
		if !reflect.DeepEqual(got.Elements["new"].Attributes, want) {
			t.Errorf("%s: 貼り付けた要素 = %+v, want %+v", c.name, got.Elements["new"].Attributes, want)
		}
	}
}

func TestPastedElementsNeverHideTheSameSpot(t *testing.T) {
	copied := open(t, layers()).Copy(ids{"back", "front"}, nil)
	contents, from := layers(), layers().Elements
	moved := func(by float64, pasted copies) {
		t.Helper()
		for id, as := range pasted {
			was, now := from[id], contents.Elements[as]
			if by := by * 16; math.Abs(now.X-was.X-by) > 1e-6 || math.Abs(now.Y-was.Y-by) > 1e-6 {
				t.Errorf("%s の位置 = %v, %v, want %v, %v から %v ずつ", as, now.X, now.Y, was.X, was.Y, by)
			}
		}
	}
	contents = apply(t, contents, paste(copied, "page", copies{"back": "back1", "front": "front1"}))
	moved(1, copies{"back": "back1", "front": "front1"})
	contents = apply(t, contents, paste(copied, "page", copies{"back": "back2", "front": "front2"}))
	moved(2, copies{"back": "back2", "front": "front2"})
	contents = apply(t, contents, document.DeleteElements{IDs: ids{"back1"}}, document.DeleteElements{IDs: ids{"back"}}, paste(copied, "page", copies{"back": "back3", "front": "front3"}))
	moved(3, copies{"back": "back3", "front": "front3"})
	contents = apply(t, contents, paste(copied, "other", copies{"back": "back4", "front": "front4"}))
	moved(0, copies{"back": "back4", "front": "front4"})
	contents = apply(t, contents, paste(copied, "other", copies{"back": "back5", "front": "front5"}))
	moved(1, copies{"back": "back5", "front": "front5"})

	contents = apply(t, layers(), change(layers(), "back", func(a *document.Attributes) { a.Width = 99 }), paste(copied, "page", copies{"back": "back6"}))
	moved(0, copies{"back": "back6"})

	copied = open(t, layers()).Copy(ids{"back"}, nil)
	contents = apply(t, layers(), document.GroupElements{IDs: ids{"back"}, As: "around"}, paste(copied, "page", copies{"back": "back7"}))
	moved(1, copies{"back": "back7"})

	laid := document.LaidOut{"screen": {X: 10.3, Y: 20.7, Width: 120, Height: 40}}
	hugging := open(t, layers()).Copy(ids{"screen"}, laid)
	contents = apply(t, layers(), laid, paste(hugging, "page", copies{"screen": "screen1"}))
	moved(1, copies{"screen": "screen1"})

	copied = open(t, layers()).Copy(ids{"outer"}, nil)
	contents = apply(t, layers(), change(layers(), "inside", func(a *document.Attributes) { a.Width = 99 }), paste(copied, "page", copies{"outer": "outer1"}))
	moved(0, copies{"outer": "outer1"})
	contents = apply(t, layers(), document.UngroupElements{IDs: ids{"outer"}}, document.GroupElements{IDs: ids{"inside", "inner"}, As: "again"}, paste(copied, "page", copies{"outer": "outer2"}))
	moved(1, copies{"outer": "outer2"})
	laid = document.LaidOut{"inside": {X: 0.7, Y: 0.9, Width: 120, Height: 40}}
	contents = apply(t, layers(), laid, paste(open(t, layers()).Copy(ids{"outer"}, laid), "page", copies{"outer": "outer3"}))
	moved(1, copies{"outer": "outer3"})
	contents = apply(t, layers(), change(layers(), "inside", func(a *document.Attributes) { a.Width, a.Height = 10.1, 100.7 }))
	copied = open(t, contents).Copy(ids{"outer"}, nil)
	for i, as := range (ids{"outer4", "outer5", "outer6"}) {
		contents = apply(t, contents, paste(copied, "page", copies{"outer": as}))
		moved(float64(i+1), copies{"outer": as})
	}

	far := layers()
	far.Elements["back"] = document.Element{Attributes: attributes(far, "back", func(a *document.Attributes) { a.X, a.Y = 1e300, 1e300 })}
	apply(t, far, paste(open(t, far).Copy(ids{"back"}, nil), "page", copies{"back": "new"}))
}

func TestPasteGoesIntoTheSelectedFrame(t *testing.T) {
	wide := func(change func(*document.Attributes)) document.Contents {
		c := layers()
		detail := c.Elements["detail"]
		detail.Width, detail.Height = 40, 30
		change(&detail.Attributes)
		c.Elements["detail"] = detail
		around := c.Elements["screen"]
		around.Width, around.Height = 20, 20
		c.Elements["screen"] = around
		c.Elements["far"] = document.Element{Attributes: document.Attributes{Width: 40, Height: 30, Content: document.Frame{}}}
		c.Elements["next"] = document.Element{Attributes: document.Attributes{X: 60, Y: 2.2, Width: 10, Height: 10, Content: document.Rectangle{}}}
		c.Pages["other"] = document.Page{Children: ids{"far", "next"}}
		return c
	}
	grouped := func(x, y, width, height float64) document.Contents {
		c := wide(func(*document.Attributes) {})
		c.Elements["pair"] = document.Element{Attributes: document.Attributes{X: x, Y: y, Content: document.Group{}}, Children: ids{"one", "two"}}
		c.Elements["one"] = document.Element{Attributes: document.Attributes{X: 7, Y: 3, Width: 5, Height: 5, Content: document.Rectangle{}}}
		c.Elements["two"] = document.Element{Attributes: document.Attributes{X: 2 + width, Y: -2 + height, Width: 5, Height: 5, Content: document.Rectangle{}}}
		c.Pages["other"] = document.Page{Children: ids{"far", "next", "pair"}}
		return c
	}
	as, zero := func(*document.Attributes) {}, document.Direct(0.0)
	sized := func(width, height float64) func(*document.Attributes) {
		return func(a *document.Attributes) { a.Width, a.Height = width, height }
	}
	row := func(a *document.Attributes) {
		a.Content = document.Frame{Layout: &document.Layout{Direction: document.Horizontal, Gap: zero, Padding: document.Padding{Top: zero, Right: zero, Bottom: zero, Left: zero}}}
	}
	at := func(x, y float64) document.Rect { return document.Rect{X: x, Y: y, Width: 10, Height: 10} }
	for _, c := range []struct {
		name     string
		contents document.Contents
		copied   ids
		selected ids
		parent   document.ElementID
		children ids
		rects    []document.Rect
	}{
		{"元の親の中と同じ所が見える", wide(as), ids{"back"}, ids{"detail"}, "detail", ids{"back2"}, []document.Rect{at(0.1, 0.2)}},
		{"左と下の外", wide(as), ids{"front"}, ids{"detail"}, "detail", ids{"front2"}, []document.Rect{at(0, 20)}},
		{"右の外", wide(as), ids{"first"}, ids{"detail"}, "detail", ids{"first2"}, []document.Rect{at(30, 2.2)}},
		{"上の外", wide(as), ids{"deep"}, ids{"detail"}, "detail", ids{"deep2"}, []document.Rect{at(4.4, 0)}},
		{"フレームより広く離れている", wide(as), ids{"front", "deep"}, ids{"detail"}, "detail", ids{"front2", "deep2"}, []document.Rect{at(0, 20), at(104.4, -161.7)}},
		{"まとめて寄せれば入る", wide(as), ids{"first", "next"}, ids{"detail"}, "detail", ids{"first2", "next2"}, []document.Rect{at(15.3, 2.2), at(30, 2.2)}},
		{"1 つは見える", wide(as), ids{"front", "back"}, ids{"detail"}, "detail", ids{"front2", "back2"}, []document.Rect{at(-100, 100.9), at(0.1, 0.2)}},
		{"自動配置のフレーム", wide(row), ids{"back"}, ids{"detail"}, "detail", ids{"back2"}, []document.Rect{at(0.1, 0.2)}},
		{"元の親のフレーム", wide(as), ids{"last"}, ids{"screen"}, "screen", ids{"first", "outer", "last", "last2", "detail"}, []document.Rect{at(23, 23)}},
		{"コピーしたフレーム", wide(as), ids{"screen"}, ids{"screen"}, "page", ids{"back", "screen", "screen2", "front"}, []document.Rect{at(26.3, 36.7)}},
		{"コピーしたフレームの中のフレーム", wide(as), ids{"screen"}, ids{"detail"}, "page", ids{"back", "screen", "screen2", "front"}, []document.Rect{at(26.3, 36.7)}},
		{"図形", wide(func(a *document.Attributes) { a.Content = document.Rectangle{} }), ids{"front"}, ids{"detail"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"貼る要素より広く、低いフレーム", wide(sized(40, 5)), ids{"back"}, ids{"detail"}, "detail", ids{"back2"}, []document.Rect{at(0.1, 0.2)}},
		{"貼る要素より狭く、高いフレーム", wide(sized(5, 30)), ids{"back"}, ids{"detail"}, "detail", ids{"back2"}, []document.Rect{at(0.1, 0.2)}},
		{"貼る要素と同じ大きさのフレーム", wide(sized(10, 10)), ids{"front"}, ids{"detail"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"貼る要素の 1 つと同じ大きさのフレーム", wide(as), ids{"front", "far"}, ids{"detail"}, "page", ids{"back", "screen", "front", "front2", "far2"}, []document.Rect{at(-84, 116.9), at(16, 16)}},
		{"グループ", wide(func(a *document.Attributes) { a.Content = document.Group{} }), ids{"front"}, ids{"detail"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"右の外のグループ", grouped(390, 5, 20, 10), ids{"pair"}, ids{"detail"}, "detail", ids{"pair2"}, []document.Rect{at(13, 5)}},
		{"下の外のグループ", grouped(5, 390, 20, 10), ids{"pair"}, ids{"detail"}, "detail", ids{"pair2"}, []document.Rect{at(5, 17)}},
		{"左の外のグループ", grouped(-300, 5, 20, 10), ids{"pair"}, ids{"detail"}, "detail", ids{"pair2"}, []document.Rect{at(-7, 5)}},
		{"左上の値は外でも、中身が見えるグループ", grouped(-10, -5, 20, 10), ids{"pair"}, ids{"detail"}, "detail", ids{"pair2"}, []document.Rect{at(-10, -5)}},
		{"中身がフレームより広く、低いグループ", grouped(0, 0, 41, 29), ids{"pair"}, ids{"detail"}, "detail", ids{"pair2"}, []document.Rect{at(0, 0)}},
		{"中身がフレームより狭く、高いグループ", grouped(0, 0, 39, 31), ids{"pair"}, ids{"detail"}, "detail", ids{"pair2"}, []document.Rect{at(0, 0)}},
		{"中身がフレームと同じ大きさのグループ", grouped(3, 4, 40, 30), ids{"pair"}, ids{"detail"}, "page", ids{"back", "screen", "front", "pair2"}, []document.Rect{at(3, 4)}},
		{"2 つのフレーム", wide(as), ids{"front"}, ids{"detail", "screen"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"ロック中のフレーム", wide(func(a *document.Attributes) { a.Locked = true }), ids{"front"}, ids{"detail"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"非表示のフレーム", wide(func(a *document.Attributes) { a.Hidden = true }), ids{"front"}, ids{"detail"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"別のページのフレーム", wide(as), ids{"front"}, ids{"far"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
		{"消えたフレーム", wide(as), ids{"front"}, ids{"gone"}, "page", ids{"back", "screen", "front", "front2"}, []document.Rect{at(-84, 116.9)}},
	} {
		names := copies{}
		for _, id := range c.copied {
			names[id] = id + "2"
		}
		got := apply(t, c.contents, paste(open(t, c.contents).Copy(c.copied, nil), "page", names, c.selected...))
		checkChildren(t, c.name, got, map[document.ElementID]ids{c.parent: c.children})
		for i, id := range c.copied {
			if row := got.Elements[id+"2"]; math.Abs(row.X-c.rects[i].X) > 1e-6 || math.Abs(row.Y-c.rects[i].Y) > 1e-6 || row.Width != c.contents.Elements[id].Width || row.Height != c.contents.Elements[id].Height {
				t.Errorf("%s: 貼り付けた %s = %v, %v（%v × %v）, want %+v", c.name, id, row.X, row.Y, row.Width, row.Height, c.rects[i])
			}
		}
	}

	copied := open(t, wide(as)).Copy(ids{"screen"}, nil)
	twins := apply(t, wide(as), document.DuplicateElements{As: copies{"screen": "twin"}, DX: 16, DY: 16})
	checkChildren(t, "複製したフレーム", apply(t, twins, paste(copied, "page", copies{"screen": "new"}, "twin")), map[document.ElementID]ids{"page": {"back", "screen", "new", "twin", "front"}})

	for _, id := range (ids{"pair", "original"}) {
		for _, c := range []struct {
			name  string
			group document.Contents
			in    document.ElementID
			x, y  float64
		}{{"右の外", grouped(390, 5, 20, 10), "detail", 13, 5}, {"フレームと同じ大きさ", grouped(3, 4, 40, 30), "page", 3, 4}} {
			pair := c.group.Elements["pair"]
			registered := apply(t, c.group, document.RegisterComponent{ID: "pair", Component: "card", Root: "original", Name: "カード", X: pair.X, Y: pair.Y})
			got := apply(t, registered, paste(open(t, registered).Copy(ids{id}, nil), "page", copies{id: "new"}, "detail"))
			if row := got.Elements["new"]; !slices.Contains(childrenOf(got, c.in), "new") || math.Abs(row.X-c.x) > 1e-6 || math.Abs(row.Y-c.y) > 1e-6 {
				t.Errorf("%sの部品 %s を貼り付けた = %v, %v, want %s の中の %v, %v", c.name, id, row.X, row.Y, c.in, c.x, c.y)
			}
		}
	}

	short := grouped(-300, 5, 320, 10)
	short.Elements["around"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: ids{"pair"}}
	short.Pages["other"] = document.Page{Children: ids{"far", "next", "around"}}
	short = apply(t, short, document.RegisterComponent{ID: "pair", Component: "card", Root: "original", Name: "カード"})
	own := document.LaidOut{"pair/two": {X: 22, Y: 8, Width: 5, Height: 5}}
	for id, x := range map[document.ElementID]float64{"pair": -7, "around": 293} {
		for _, c := range []struct {
			laid document.LaidOut
			x    float64
		}{{nil, short.Elements[id].X}, {own, x}} {
			got := apply(t, short, paste(open(t, short).Copy(ids{id}, c.laid), "page", copies{id: "new"}, "detail"))
			if x := got.Elements["new"].X; !slices.Contains(childrenOf(got, "detail"), "new") || x != c.x {
				t.Errorf("置いた所での大きさが %v の部品 %s を貼り付けた X = %v, want detail の中の %v", c.laid, id, x, c.x)
			}
		}
	}

	hugging := grouped(390, 5, 20, 10)
	hugging.Elements["two"] = document.Element{Attributes: document.Attributes{X: 22, Y: 8, Width: 5, Height: 5, WidthBy: document.HugContent, Content: document.Frame{Layout: &document.Layout{Direction: document.Horizontal, Gap: zero, Padding: document.Padding{Top: zero, Right: zero, Bottom: zero, Left: zero}}}}, Children: ids{"three"}}
	hugging.Elements["three"] = document.Element{Attributes: document.Attributes{Width: 5, Height: 5, Content: document.Rectangle{}}}
	for _, c := range []struct {
		width float64
		in    document.ElementID
		x     float64
	}{{15, "detail", 3}, {30, "page", 390}} {
		copied = open(t, hugging).Copy(ids{"pair"}, document.LaidOut{"two": {X: 22, Y: 8, Width: c.width, Height: 25}})
		got := apply(t, hugging, paste(copied, "page", copies{"pair": "new"}, "detail"))
		if x := got.Elements["new"].X; !slices.Contains(childrenOf(got, c.in), "new") || x != c.x {
			t.Errorf("中のフレームの幅が、並べると %v のグループは、%s の中の子 = %v、X = %v, want new が %v", c.width, c.in, childrenOf(got, c.in), x, c.x)
		}
	}

	filled := wide(row)
	filled.Elements["piece1"] = document.Element{Attributes: document.Attributes{WidthBy: document.FillParent, HeightBy: document.FillParent, Content: document.Rectangle{}}}
	filled.Elements["detail"] = document.Element{Attributes: filled.Elements["detail"].Attributes, Children: ids{"piece1"}}
	hug := document.Element{Attributes: document.Attributes{Width: 50, Height: 40, WidthBy: document.HugContent, HeightBy: document.HugContent, Content: filled.Elements["detail"].Content}}
	filled.Elements["hug"] = hug
	filled.Pages["page"] = document.Page{Children: append(slices.Clone(filled.Pages["page"].Children), "hug")}
	copied = open(t, filled).Copy(ids{"piece1"}, document.LaidOut{"piece1": {X: 1, Y: 2, Width: 40, Height: 30}})
	if row := apply(t, filled, paste(copied, "page", copies{"piece1": "new"}, "hug")).Elements["new"]; row.WidthBy != document.Fixed || row.HeightBy != document.Fixed || row.Width != 40 || row.Height != 30 {
		t.Errorf("「内容に合わせる」フレームに貼り付けた要素 = %+v, want 並んでいたときの大きさの「固定」", row)
	}
}

func TestRepeatedPasteStaysInTheSameFrame(t *testing.T) {
	contents := layers()
	detail := contents.Elements["detail"]
	detail.Width, detail.Height = 40, 30
	contents.Elements["detail"] = detail
	copied := open(t, contents).Copy(ids{"back"}, nil)
	put := func(as document.ElementID, selected ...document.ElementID) {
		t.Helper()
		next := paste(copied, "page", copies{"back": as}, selected...)
		contents, copied = apply(t, contents, next), next.Copied
	}
	put("a1", "detail")
	put("a2", "a1")
	contents = apply(t, contents, document.DeleteElements{IDs: ids{"a2"}})
	put("a3", "a2")
	put("b1", "back")
	put("b2", "b1")
	put("b3")
	checkChildren(t, "続けて貼り付けた", contents, map[document.ElementID]ids{"detail": {"a1", "a3"}, "page": {"back", "b1", "b2", "b3", "screen", "front"}})

	contents = layers()
	copied = open(t, contents).Copy(ids{"detail"}, nil)
	for i, as := range (ids{"new1", "new2", "new3"}) {
		next := paste(copied, "page", copies{"detail": as}, append(ids{"detail"}, "new1", "new2")[i])
		contents, copied = apply(t, contents, next), next.Copied
	}
	checkChildren(t, "続けて貼り付けたフレーム", contents, map[document.ElementID]ids{"screen": {"first", "outer", "last", "detail", "new1", "new2", "new3"}, "new1": nil, "new2": nil})
}

func TestPasteBringsLinksAndImages(t *testing.T) {
	photo := document.CreateElement{ID: "placed", Parent: document.InPage("page1"), Attributes: document.Attributes{Click: goTo("list"), Content: document.Image{Asset: "added"}}}
	asset := document.AddAsset{ID: "added", Asset: document.Asset{Type: document.PNG, Width: 3, Height: 2}}
	copied := open(t, apply(t, sample(), asset, photo)).Copy(ids{"list", "placed", "button"}, nil)
	as := copies{"list": "list2", "placed": "placed2", "button": "button2"}

	got := apply(t, sample(), paste(copied, "page1", as))
	if got.Assets["added"] != asset.Asset || got.Elements["placed2"].Content != photo.Attributes.Content {
		t.Errorf("画像を置いたのを取り消した後の貼り付け = %+v, 画像 = %+v", got.Elements["placed2"], got.Assets)
	}
	for id, pasted := range as {
		if want := sample().Elements[id].Content; want != nil && !reflect.DeepEqual(got.Elements[pasted].Content, want) {
			t.Errorf("%s を貼り付けた要素 = %+v, want %+v", id, got.Elements[pasted].Content, want)
		}
	}
	link := func(contents document.Contents, id document.ElementID) document.Action {
		return contents.Elements[id].Click
	}
	open2 := func(contents document.Contents) document.ElementID { return contents.Elements["list2"].Children[2] }
	if link(got, "placed2") != goTo("list2") || link(got, open2(got)) != goTo("detail") {
		t.Errorf("遷移 = %+v と %+v, want 一緒に貼り付けた要素と、残っている要素", link(got, "placed2"), link(got, open2(got)))
	}

	gone := apply(t, sample(), change(sample(), "open", func(a *document.Attributes) { a.Click = nil }), document.DeleteElements{IDs: ids{"detail"}}, paste(copied, "page1", as))
	if left := link(gone, open2(gone)); left != nil {
		t.Errorf("行き先を消した後の遷移 = %+v, want なし", left)
	}
}

func TestPasteRefusesWhatTheDocumentCannotHold(t *testing.T) {
	registered := apply(t, layers(), document.RegisterComponent{ID: "outer", Component: "registered", Root: "original"})
	written := layers()
	written.Elements["part"] = document.Element{Attributes: document.Attributes{Content: document.Text{}}}
	written = apply(t, written, document.ChangeTexts{ID: "last", Texts: map[document.TextRole]string{"part": "置いた所の文字"}})
	inked, spaced := layers(), layers()
	inked.Colors = map[document.VariableID]document.Variable[document.Color]{"ink": {}}
	inked.Elements["back"] = document.Element{Attributes: document.Attributes{Content: document.Ellipse{Fill: new(document.FromVariable[document.Color]("ink"))}}}
	unused := layers()
	unused.Colors = inked.Colors
	spaced.Numbers = map[document.VariableID]document.Variable[float64]{"round": {}}
	spaced.Elements["back"] = document.Element{Attributes: document.Attributes{Content: document.Rectangle{CornerRadius: document.FromVariable[float64]("round")}}}
	sized, dark := layers(), layers()
	sized.Numbers = spaced.Numbers
	sized.Elements["back"] = document.Element{Attributes: document.Attributes{Content: document.Text{FontSize: document.FromVariable[float64]("round")}}}
	dark.Settings.Mode = document.Dark
	states := apply(t, unlocked(withStates(t)), document.ChangePageMode{ID: "parts", Mode: document.Dark}, choose("kinds", off(nil)))
	renamed := apply(t, states, document.NameVariants{ID: "card", Axes: []string{"状態"}, Choices: map[document.ElementID][]string{"original": {"通常"}, "off": {"停止"}}})
	split := apply(t, states, document.NameVariants{ID: "card", Axes: []string{"状態", "大きさ"}, Choices: map[document.ElementID][]string{"original": {"通常", "中"}, "off": {"無効", "中"}}})
	plain := apply(t, withTwoTexts(t), document.NameVariants{ID: "card", Axes: []string{"状態"}, Choices: map[document.ElementID][]string{"original": {"通常"}}})
	joined := apply(t, plain, document.NameVariants{ID: "card", Choices: map[document.ElementID][]string{"original": nil}})
	erased := apply(t, states, choose("kinds", on(nil)), document.DeleteElements{IDs: ids{"off"}, WithTexts: true})
	hovering := apply(t, states, choose("kinds", document.Instance{Component: "card", Choice: []string{"通常"}, Hover: []string{"無効"}}))
	for name, c := range map[string]struct {
		contents, copied document.Contents
		root             document.ElementID
		page             document.PageID
		as               copies
		reason           error
	}{
		"使用中の識別子":           {layers(), layers(), "back", "page", copies{"back": "front"}, document.ErrDuplicateID},
		"コピーしていない要素":        {layers(), layers(), "back", "page", copies{"front": "new"}, document.ErrNotFound},
		"ないページ":             {layers(), layers(), "back", "missing", copies{"back": "new"}, document.ErrNotFound},
		"原本にない文字":           {layers(), written, "last", "page", copies{"last": "new"}, document.ErrReference},
		"取り消した色の変数":         {layers(), inked, "back", "page", copies{"back": "new"}, document.ErrReference},
		"消した色の変数":           {apply(t, unused, document.DeleteVariable{ID: "ink"}), inked, "back", "page", copies{"back": "new"}, document.ErrReference},
		"取り消した数値の変数":        {layers(), spaced, "back", "page", copies{"back": "new"}, document.ErrReference},
		"登録を取り消した共通部品":      {layers(), registered, "outer", "page", copies{"outer": "new"}, document.ErrReference},
		"別モードで消した数の変数":      {dark, sized, "back", "page", copies{"back": "new"}, document.ErrReference},
		"別モードで消した共通部品":      {dark, registered, "outer", "page", copies{"outer": "new"}, document.ErrReference},
		"名前を変えた組み合わせ":       {renamed, states, "kinds", "other", copies{"kinds": "new"}, document.ErrReference},
		"項目を足した後の共通部品":      {split, states, "kinds", "other", copies{"kinds": "new"}, document.ErrReference},
		"項目をなくした後の共通部品":     {joined, plain, "kinds", "other", copies{"kinds": "new"}, document.ErrReference},
		"消した組み合わせ":          {erased, states, "kinds", "other", copies{"kinds": "new"}, document.ErrReference},
		"別モードで名前を変えた組み合わせ":  {renamed, states, "kinds", "parts", copies{"kinds": "new"}, document.ErrReference},
		"ホバーだけで使う、消した組み合わせ": {erased, hovering, "kinds", "other", copies{"kinds": "new"}, document.ErrReference},
		"別モードで消した組み合わせ":     {erased, states, "kinds", "parts", copies{"kinds": "new"}, document.ErrReference},
	} {
		t.Run(name, func(t *testing.T) {
			refuse(t, c.contents, c.reason, 0, paste(open(t, c.copied).Copy(ids{c.root}, nil), c.page, c.as))
		})
	}
}

type modes struct{ file, page, from, to document.Mode }

func textIn(fontSize document.Value[float64], lineHeight *document.Value[float64]) document.Content {
	return document.Text{Text: "お知らせ", Color: document.Direct(document.Color{A: 255}), FontSize: fontSize, LineHeight: lineHeight, AutoWidth: true}
}

func screensInModes(modes modes, piece document.Element) document.Contents {
	screen := func(mode document.Mode, children ids) document.Element {
		return document.Element{Attributes: document.Attributes{Width: 390, Height: 600, Content: document.Frame{Mode: mode}}, Children: children}
	}
	return document.Contents{
		ID:         "file",
		Settings:   document.Settings{Name: "見本", Mode: modes.file, PageOrder: []document.PageID{"page"}},
		Pages:      map[document.PageID]document.Page{"page": {Name: "ページ", Mode: modes.page, Children: ids{"from", "to", "plain", "root"}}},
		Components: map[document.ComponentID]document.Component{"made": {Axes: []document.Axis{{Options: []string{"変わらない", "変わる"}}}, Variants: []document.Variant{{Choice: []string{"変わらない"}, Root: "plain"}, {Choice: []string{"変わる"}, Root: "root"}}}},
		Numbers:    map[document.VariableID]document.Variable[float64]{"size": {Name: "大きさ", Light: 32, Dark: 14}, "same": {Name: "同じ", Light: 32, Dark: 32}},
		Elements: map[document.ElementID]document.Element{
			"from":  screen(modes.from, ids{"piece"}),
			"to":    screen(modes.to, nil),
			"piece": piece,
			"plain": {Attributes: document.Attributes{X: 900, Content: document.Group{}}, Children: ids{"still"}},
			"still": {Attributes: document.Attributes{X: 120, Width: 192, Height: 38, Content: textIn(document.Direct(16.0), nil)}},
			"root":  {Attributes: document.Attributes{X: 900, Content: document.Group{}}, Children: ids{"label"}},
			"label": {Attributes: document.Attributes{Width: 192, Height: 38, Content: textIn(document.FromVariable[float64]("size"), nil)}},
		},
	}
}

func TestPasteInAnotherModeNeverHidesTheSameSpot(t *testing.T) {
	shown := func(x, width, height float64, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{X: x, Y: 20, Width: width, Height: height, Content: content}, Children: children}
	}
	words := textIn(document.FromVariable[float64]("size"), nil)
	for _, c := range []struct {
		name    string
		piece   document.Element
		resized func(id, inside document.ElementID, x, y float64) document.LaidOut
	}{
		{"文字", shown(40, 192, 38, words), func(id, _ document.ElementID, x, y float64) document.LaidOut {
			return document.LaidOut{id: {X: x, Y: y, Width: 84, Height: 17}}
		}},
		{"グループ", shown(40, 0, 0, document.Group{}, "item"), func(_, inside document.ElementID, _, _ float64) document.LaidOut {
			return document.LaidOut{inside: {X: 5, Y: 20, Width: 84, Height: 17}}
		}},
		{"部品", shown(40, 0, 0, document.Instance{Component: "made", Choice: []string{"変わる"}}), func(id, _ document.ElementID, _, _ float64) document.LaidOut {
			return document.LaidOut{id + "/label": {Width: 84, Height: 17}}
		}},
	} {
		contents := screensInModes(modes{document.Light, document.Inherit, document.Light, document.Dark}, c.piece)
		if len(c.piece.Children) > 0 {
			contents.Elements["item"] = shown(5, 192, 38, words)
		}
		to := contents.Elements["to"]
		to.Children = ids{"back"}
		contents.Elements["to"], contents.Elements["back"] = to, shown(40, 192, 38, document.Rectangle{})
		copied, laid := open(t, contents).Copy(ids{"piece"}, nil), document.LaidOut{}
		for i, as := range (ids{"new1", "new2", "new3"}) {
			contents = apply(t, contents, laid, paste(copied, "page", copies{"piece": as}, "to"))
			row, by := contents.Elements[as], float64(16*i)
			if row.X != 40+by || row.Y != 20+by {
				t.Errorf("%sの %d 回目の貼り付け = %v, %v, want %v, %v", c.name, i+1, row.X, row.Y, 40+by, 20+by)
			}
			var inside document.ElementID
			if len(row.Children) > 0 {
				inside = row.Children[0]
			}
			for id, at := range c.resized(as, inside, row.X, row.Y) {
				laid[id] = at
			}
		}
	}
}

func TestPasteInAnotherModeNeverHidesTextOutsideItsShape(t *testing.T) {
	type elements = map[document.ElementID]document.Element
	at := func(x, y, width, height float64, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{X: x, Y: y, Width: width, Height: height, Content: content}, Children: children}
	}
	words := at(5, 5, 128, 38, textIn(document.FromVariable[float64]("size"), nil))
	still, same := at(5, 5, 128, 38, textIn(document.Direct(32.0), nil)), at(5, 5, 128, 38, textIn(document.FromVariable[float64]("same"), nil))
	wide := elements{"origin": at(900, 200, 0, 0, document.Group{}, "shape"), "shape": at(0, 0, 200, 80, document.Rectangle{}, "text"), "text": words}
	apart, sameCorner := at(300, 300, 9, 9, document.Rectangle{}), at(40, 20, 84, 17, words.Content)
	small, large := document.Size{Width: 60, Height: 17}, document.Size{Width: 290, Height: 90}
	kept, group := document.Size{Width: 128, Height: 38}, at(40, 20, 0, 0, document.Group{}, "shape")
	badge, badged := at(0, 0, 90, 30, document.Rectangle{}, "count"), at(40, 20, 0, 0, document.Group{}, "badge")
	zero := document.Direct(0.0)
	row := at(0, 0, 100, 40, document.Frame{Layout: &document.Layout{Direction: document.Horizontal, Gap: zero, RowGap: zero, Padding: document.Padding{Top: zero, Right: zero, Bottom: zero, Left: zero}}}, "shape")
	row.WidthBy = document.HugContent
	size := document.FromVariable[float64]("size")
	hugging := func(gap document.Value[float64], padding document.Padding) document.Element {
		frame := at(5, 5, 128, 38, document.Frame{Layout: &document.Layout{Direction: document.Horizontal, Gap: gap, RowGap: zero, Padding: padding}})
		frame.WidthBy = document.HugContent
		return frame
	}
	for _, c := range []struct {
		name   string
		piece  document.Element
		inside elements
		back   document.Element
		text   document.ElementID
		size   document.Size
		to     document.Mode
		aside  int
	}{
		{"文字がはみ出すグループ", group, elements{"shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": words}, apart, "text", small, document.Dark, 0},
		{"貼り付けると文字がはみ出すグループ", group, elements{"shape": at(0, 0, 200, 80, document.Ellipse{}, "text"), "text": words}, apart, "text", large, document.Dark, 0},
		{"文字がはみ出すグループを入れたグループ", at(40, 20, 0, 0, document.Group{}, "group"), elements{"group": at(0, 0, 0, 0, document.Group{}, "shape"), "shape": at(0, 0, 100, 40, document.Polygon{Sides: 6}, "text"), "text": words}, apart, "text", small, document.Dark, 0},
		{"文字がはみ出す部品", at(40, 20, 0, 0, document.Instance{Component: "button"}), elements{"origin": at(900, 200, 0, 0, document.Group{}, "shape"), "shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": words}, apart, "/text", small, document.Dark, 0},
		{"左上の角が画面の外にあるグループ", at(-100, 20, 0, 0, document.Group{}, "shape"), elements{"shape": at(0, 0, 200, 80, document.Rectangle{}, "text"), "text": words}, apart, "text", small, document.Dark, 0},
		{"左上の角が画面の外にある部品", at(-100, 20, 0, 0, document.Instance{Component: "button"}), wide, apart, "/text", small, document.Dark, 0},
		{"同じ大きさの図形があるグループ", group, elements{"shape": at(0, 0, 200, 80, document.Rectangle{}, "text"), "text": words}, at(40, 20, 200, 80, document.Rectangle{}), "text", small, document.Dark, 1},
		{"同じ大きさの図形がある部品", at(40, 20, 0, 0, document.Instance{Component: "button"}), wide, at(40, 20, 200, 80, document.Rectangle{}), "/text", small, document.Dark, 1},
		{"変数を使わない文字がはみ出すグループ", group, elements{"shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": still}, sameCorner, "text", kept, document.Dark, 0},
		{"ライトとダークが同じ変数の文字がはみ出すグループ", group, elements{"shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": same}, sameCorner, "text", kept, document.Dark, 0},
		{"固定のフレームの中に文字があるグループ", group, elements{"shape": at(0, 0, 100, 40, document.Frame{}, "text"), "text": words}, sameCorner, "text", small, document.Dark, 0},
		{"文字がはみ出す図形", at(40, 20, 100, 40, document.Rectangle{}, "text"), elements{"text": words}, sameCorner, "text", small, document.Dark, 0},
		{"文字がはみ出す部品を入れたグループ", at(40, 20, 0, 0, document.Group{}, "placed"), elements{"placed": at(0, 0, 0, 0, document.Instance{Component: "button"}), "origin": wide["origin"], "shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": words}, apart, "-placed/text", small, document.Dark, 0},
		{"並びの中の図形に文字があるグループ", at(40, 20, 0, 0, document.Group{}, "row"), elements{"row": row, "shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": words}, sameCorner, "text", small, document.Dark, 0},
		{"図形の中に、間隔が変数のフレームがあるグループ", group, elements{"shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": hugging(size, document.Padding{Top: zero, Right: zero, Bottom: zero, Left: zero})}, apart, "text", small, document.Dark, 0},
		{"図形の中に、余白が変数のフレームがあるグループ", group, elements{"shape": at(0, 0, 100, 40, document.Rectangle{}, "text"), "text": hugging(zero, document.Padding{Top: zero, Right: size, Bottom: zero, Left: size})}, apart, "text", small, document.Dark, 0},
		{"同じモードの画面へ貼るグループ", group, elements{"shape": wide["shape"], "text": words, "badge": badge, "count": words}, badged, "text", kept, document.Light, 0},
		{"1×1 の図形", at(40, 20, 1, 1, document.Rectangle{}), elements{"badge": badge, "count": words}, badged, "none", kept, document.Dark, 0},
		{"1×1 の図形があるグループ", group, elements{"shape": wide["shape"], "text": words}, at(40, 20, 1, 1, document.Rectangle{}), "text", small, document.Dark, 0},
	} {
		contents := screensInModes(modes{document.Light, document.Inherit, document.Light, c.to}, c.piece)
		maps.Copy(contents.Elements, c.inside)
		if _, ok := c.inside["origin"]; ok {
			page := contents.Pages["page"]
			page.Children = append(page.Children, "origin")
			contents.Pages["page"], contents.Components["button"] = page, document.Component{Variants: []document.Variant{{Root: "origin"}}}
		}
		to := contents.Elements["to"]
		to.Children = ids{"back"}
		contents.Elements["to"], contents.Elements["back"] = to, c.back
		copied, laid := open(t, contents).Copy(ids{"piece"}, nil), document.LaidOut{}
		for i, as := range (ids{"new1", "new2", "new3"}) {
			made := copies{}
			for id := range copied.Elements {
				made[id] = as + "-" + id
			}
			made["piece"] = as
			contents = apply(t, contents, laid, paste(copied, "page", made, "to"))
			by := float64(16 * (i + c.aside))
			if row, x, y := contents.Elements[as], c.piece.X+by, c.piece.Y+by; row.X != x || row.Y != y {
				t.Errorf("%sの %d 回目の貼り付け = %v, %v, want %v, %v", c.name, i+1, row.X, row.Y, x, y)
			}
			text := made[c.text]
			if text == "" {
				text = as + c.text
			}
			laid[text] = document.Rect{X: 5, Y: 5, Width: c.size.Width, Height: c.size.Height}
		}
	}
}

func TestPasteKeepsWhatShrinksInAnotherModeInSight(t *testing.T) {
	size, same, plain, zero := document.FromVariable[float64]("size"), document.FromVariable[float64]("same"), document.Direct(16.0), document.Direct(0.0)
	text := textIn
	row := func(gap, rowGap, top, right, bottom, left document.Value[float64]) document.Content {
		padding := document.Padding{Top: top, Right: right, Bottom: bottom, Left: left}
		return document.Frame{Layout: &document.Layout{Direction: document.Horizontal, Gap: gap, RowGap: rowGap, Padding: padding}}
	}
	still := row(zero, zero, zero, zero, zero, zero)
	words := text(size, nil)
	hugs := func(width, height document.Sizing) func(*document.Attributes) {
		return func(a *document.Attributes) { a.WidthBy, a.HeightBy = width, height }
	}
	fixed, empty := hugs(document.Fixed, document.Fixed), func(a *document.Attributes) { a.Width, a.Height = 0, 0 }
	apart := modes{document.Light, document.Inherit, document.Light, document.Dark}
	for _, c := range []struct {
		name          string
		content, item document.Content
		sizing        func(*document.Attributes)
		modes         modes
		x, want       float64
		inside        float64
	}{
		{"文字の大きさ", words, nil, fixed, apart, -100, 0, 0},
		{"行間", text(plain, &size), nil, fixed, apart, -100, 0, 0},
		{"左上が見える文字", words, nil, fixed, apart, 40, 40, 0},
		{"変数を使わない文字", text(plain, &plain), nil, fixed, apart, -100, -100, 0},
		{"ライトとダークが同じ変数の文字", text(same, &same), nil, fixed, apart, -100, -100, 0},
		{"中の文字", still, words, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"高さだけ内容に合わせる", still, words, hugs(document.Fixed, document.HugContent), apart, -100, 0, 0},
		{"中の部品の文字", still, document.Instance{Component: "made", Choice: []string{"変わる"}}, hugs(document.HugContent, document.HugContent), apart, -100, 0, 0},
		{"中の部品の、変数を使わない組み合わせ", still, document.Instance{Component: "made", Choice: []string{"変わらない"}}, hugs(document.HugContent, document.HugContent), apart, -100, -100, 0},
		{"間隔", row(size, zero, zero, zero, zero, zero), nil, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"行の間隔", row(zero, size, zero, zero, zero, zero), nil, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"上の余白", row(zero, zero, size, zero, zero, zero), nil, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"右の余白", row(zero, zero, zero, size, zero, zero), nil, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"下の余白", row(zero, zero, zero, zero, size, zero), nil, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"左の余白", row(zero, zero, zero, zero, zero, size), nil, hugs(document.HugContent, document.Fixed), apart, -100, 0, 0},
		{"変数を使わない並び", still, text(plain, nil), hugs(document.HugContent, document.HugContent), apart, -100, -100, 0},
		{"大きさが固定の並び", still, words, fixed, apart, -100, -100, 0},
		{"自分のモードを持つ並び", document.Frame{Mode: document.Light, Layout: still.(document.Frame).Layout}, words, hugs(document.HugContent, document.HugContent), apart, -100, -100, 0},
		{"中に文字がある図形", document.Rectangle{}, words, fixed, apart, -100, -100, 0},
		{"図形", document.Rectangle{}, nil, fixed, apart, -100, -100, 0},
		{"同じモードの画面", words, nil, fixed, modes{document.Light, document.Inherit, document.Dark, document.Dark}, -100, -100, 0},
		{"どちらもページに合わせる", words, nil, fixed, modes{document.Light, document.Dark, document.Inherit, document.Inherit}, -100, -100, 0},
		{"ページと同じモードの画面", words, nil, fixed, modes{document.Light, document.Dark, document.Dark, document.Inherit}, -100, -100, 0},
		{"ページと違うモードの画面", words, nil, fixed, modes{document.Light, document.Dark, document.Light, document.Inherit}, -100, 0, 0},
		{"ファイルと同じモードの画面", words, nil, fixed, modes{document.Dark, document.Inherit, document.Dark, document.Inherit}, -100, -100, 0},
		{"ファイルと違うモードの画面", words, nil, fixed, modes{document.Dark, document.Inherit, document.Inherit, document.Light}, -100, 0, 0},
		{"グループの中の文字", document.Group{}, words, empty, apart, -100, 0, 0},
		{"左上が見えるグループの中の文字", document.Group{}, words, empty, apart, 40, 40, 0},
		{"変数を使わない文字のグループ", document.Group{}, text(plain, nil), empty, apart, -100, -100, 0},
		{"同じモードの画面へ貼り付けるグループ", document.Group{}, words, empty, modes{document.Light, document.Inherit, document.Dark, document.Dark}, -100, -100, 0},
		{"グループの左上は外でも、中の文字の左上が見えるグループ", document.Group{}, words, empty, apart, -100, -100, 120},
		{"グループの左上は見えても、中の文字の左上が外のグループ", document.Group{}, words, empty, apart, 10, 110, -110},
		{"置いた部品の文字", document.Instance{Component: "made", Choice: []string{"変わる"}}, nil, empty, apart, -100, 0, 0},
		{"左上が見える部品の文字", document.Instance{Component: "made", Choice: []string{"変わる"}}, nil, empty, apart, 40, 40, 0},
		{"置いた部品の、変数を使わない組み合わせ", document.Instance{Component: "made", Choice: []string{"変わらない"}}, nil, empty, apart, -220, -220, 0},
	} {
		piece := document.Element{Attributes: document.Attributes{X: c.x, Y: 20, Width: 192, Height: 38, Content: c.content}}
		c.sizing(&piece.Attributes)
		contents := screensInModes(c.modes, piece)
		if c.item != nil {
			piece.Children = ids{"item"}
			contents.Elements["piece"], contents.Elements["item"] = piece, document.Element{Attributes: document.Attributes{X: c.inside, Width: 192, Height: 38, Content: c.item}}
		}
		got := apply(t, contents, paste(open(t, contents).Copy(ids{"piece"}, nil), "page", copies{"piece": "new"}, "to"))
		if row := got.Elements["new"]; row.X != c.want || row.Y != 20 || !slices.Equal(childrenOf(got, "to"), ids{"new"}) {
			t.Errorf("%s: 貼り付けた位置 = %v, %v, want %v, 20", c.name, row.X, row.Y, c.want)
		}
	}
}
