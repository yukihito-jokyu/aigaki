package screen_test

import (
	"reflect"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

type rects = map[document.ElementID]screen.Rect

func direct(length float64) screen.Value[float64] {
	return screen.Value[float64]{Direct: &length}
}

func column() *document.Layout {
	return &document.Layout{
		Direction: document.Vertical,
		Wrap:      true,
		Columns:   3,
		Padding:   document.Padding{Top: document.Direct(1.0), Right: document.Direct(2.0), Bottom: document.Direct(3.0), Left: document.Direct(4.0)},
		Gap:       document.Direct(5.0),
		RowGap:    document.Direct(6.0),
	}
}

func withCard() document.Contents {
	contents := everyKind()
	card := contents.Elements["photo"]
	card.Content = document.Text{Text: "見出し", Color: red, FontSize: document.Direct(16.0)}
	nested := contents.Elements["nested"]
	nested.Children = ids{"card"}
	contents.Elements["card"], contents.Elements["nested"] = card, nested
	delete(contents.Elements, "photo")
	return contents
}

func laidOut() document.Contents {
	contents := withCard()
	change := func(id document.ElementID, change func(*document.Attributes)) {
		row := contents.Elements[id]
		change(&row.Attributes)
		contents.Elements[id] = row
	}
	change("nested", func(a *document.Attributes) { a.Content = document.Frame{Layout: column()} })
	change("card", func(a *document.Attributes) { a.WidthBy = document.FillParent })
	return contents
}

func TestLayoutSettingsChangeOneByOne(t *testing.T) {
	horizontal, grid, hug, fill, fixed, columns, width, length := "horizontal", "grid", "hug", "fill", "", 2, 12.5, direct(12.5)
	twelve := document.Direct(12.5)
	layout := func(change func(*document.Layout)) func(*document.Element) {
		return func(row *document.Element) {
			to := column()
			change(to)
			row.Content = document.Frame{Layout: to}
		}
	}
	laid := rects{"nested": {X: 1, Y: 2, Width: 300, Height: 400}, "card": {X: 4, Y: 1, Width: 294, Height: 147}}
	for name, c := range map[string]struct {
		change screen.ElementChange
		id     document.ElementID
		want   func(*document.Element)
	}{
		"向き":           {screen.ElementChange{Direction: &horizontal}, "nested", layout(func(to *document.Layout) { to.Direction = document.Horizontal })},
		"グリッド":         {screen.ElementChange{Direction: &grid}, "nested", layout(func(to *document.Layout) { to.Direction = document.Grid })},
		"列数":           {screen.ElementChange{Columns: &columns}, "nested", layout(func(to *document.Layout) { to.Columns = 2 })},
		"行間":           {screen.ElementChange{RowGap: &length}, "nested", layout(func(to *document.Layout) { to.RowGap = twelve })},
		"間隔":           {screen.ElementChange{Gap: &length}, "nested", layout(func(to *document.Layout) { to.Gap = twelve })},
		"上の余白":         {screen.ElementChange{PadTop: &length}, "nested", layout(func(to *document.Layout) { to.Padding.Top = twelve })},
		"右の余白":         {screen.ElementChange{PadRight: &length}, "nested", layout(func(to *document.Layout) { to.Padding.Right = twelve })},
		"下の余白":         {screen.ElementChange{PadBottom: &length}, "nested", layout(func(to *document.Layout) { to.Padding.Bottom = twelve })},
		"左の余白":         {screen.ElementChange{PadLeft: &length}, "nested", layout(func(to *document.Layout) { to.Padding.Left = twelve })},
		"付いていれば付け直さない": {screen.ElementChange{AddLayout: &screen.Layout{Direction: "horizontal"}}, "nested", layout(func(*document.Layout) {})},
		"幅を内容に合わせる": {screen.ElementChange{WidthBy: &hug}, "nested", func(row *document.Element) {
			row.X, row.Y, row.Width, row.Height, row.WidthBy = 1, 2, 300, 400, document.HugContent
		}},
		"高さを内容に合わせる": {screen.ElementChange{HeightBy: &hug}, "nested", func(row *document.Element) {
			row.X, row.Y, row.Width, row.Height, row.HeightBy = 1, 2, 300, 400, document.HugContent
		}},
		"幅を固定にする": {screen.ElementChange{WidthBy: &fixed}, "card", func(row *document.Element) {
			row.X, row.Y, row.Width, row.Height, row.WidthBy = 4, 1, 294, 147, document.Fixed
		}},
		"幅を固定にして、大きさを変える": {screen.ElementChange{WidthBy: &fixed, Width: &width}, "card", func(row *document.Element) {
			row.X, row.Y, row.Width, row.Height, row.WidthBy = 4, 1, 12.5, 147, document.Fixed
		}},
		"変えていない大きさ": {screen.ElementChange{Name: &fill}, "card", func(row *document.Element) { row.Name = "fill" }},
	} {
		files, documents := openContents(t, laidOut())
		revision := must[int](t)(documents.ChangeElements("file", 0, changes{c.id: c.change}, laid))
		want := laidOut()
		row := want.Elements[c.id]
		c.want(&row)
		want.Elements[c.id] = row
		if got := contentsOf(t, files); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %+v, want %+v", name, got.Elements[c.id], want.Elements[c.id])
		}
		if revision == 0 {
			continue
		}
		must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, laidOut()) {
			t.Errorf("%s: 1 回取り消した後 = %+v, want 元の文書", name, got.Elements)
		}
	}
}

func TestTurningIntoAGridFillsTheColumnsInOneChange(t *testing.T) {
	contents, two, twelve, horizontal, grid := withCard(), 2, direct(12), "horizontal", "grid"
	nested, card := contents.Elements["nested"], contents.Elements["card"]
	nested.Content = document.Frame{Layout: column()}
	contents.Elements["nested"] = nested
	files, documents := openContents(t, contents)
	revision := must[int](t)(documents.ChangeElements("file", 0, changes{"nested": {Direction: &grid, Columns: &two, RowGap: &twelve}}, nil))
	want := column()
	want.Direction, want.Columns, want.RowGap = document.Grid, 2, document.Direct(12.0)
	card.WidthBy = document.FillParent
	got := contentsOf(t, files)
	if !reflect.DeepEqual(got.Elements["nested"].Content, document.Frame{Layout: want}) || !reflect.DeepEqual(got.Elements["card"], card) {
		t.Errorf("グリッドにした後 = %+v、中の文字 = %+v, want %+v と %+v", got.Elements["nested"], got.Elements["card"], want, card)
	}
	back := must[int](t)(documents.ChangeElements("file", revision, changes{"nested": {Direction: &horizontal}}, nil))
	if got := contentsOf(t, files); !reflect.DeepEqual(got.Elements["card"], card) {
		t.Errorf("横へ戻した後の、中の文字 = %+v, want %+v", got.Elements["card"], card)
	}
	undone := must[screen.Step](t)(documents.Undo("file", back))
	must[screen.Step](t)(documents.Undo("file", undone.Revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, contents) {
		t.Errorf("取り消した後 = %+v, want 元の文書", got.Elements)
	}
}

func TestWrappingTurnsOffAndOn(t *testing.T) {
	files, documents := openContents(t, laidOut())
	want, revision := laidOut(), 0
	for _, wrap := range []bool{false, true} {
		revision = must[int](t)(documents.ChangeElements("file", revision, changes{"nested": {Wrap: &wrap}}, nil))
		want.Elements["nested"].Content.(document.Frame).Layout.Wrap = wrap
		if got := contentsOf(t, files); !reflect.DeepEqual(got, want) {
			t.Errorf("折り返しを %v にした後 = %+v, want %+v", wrap, got.Elements["nested"], want.Elements["nested"])
		}
	}
}

func TestLayoutIsAddedAndRemovedInOneChange(t *testing.T) {
	added := &screen.Layout{Direction: "vertical", Wrap: true, Columns: 3, Padding: screen.Padding{Top: direct(1), Right: direct(2), Bottom: direct(3), Left: direct(4)}, Gap: direct(5), RowGap: direct(6)}
	files, documents := openContents(t, withCard())
	revision := must[int](t)(documents.ChangeElements("file", 0, changes{"nested": {AddLayout: added}}, nil))
	want := withCard()
	nested := want.Elements["nested"]
	nested.Content = document.Frame{Layout: column()}
	want.Elements["nested"] = nested
	if got := contentsOf(t, files); !reflect.DeepEqual(got, want) {
		t.Errorf("自動配置を付けた後 = %+v, want %+v", got.Elements["nested"], nested)
	}

	fill := "fill"
	revision = must[int](t)(documents.ChangeElements("file", revision, changes{"card": {WidthBy: &fill}}, nil))
	before := contentsOf(t, files)
	laid := rects{"card": {X: 4, Y: 1, Width: 94, Height: 47}}
	revision = must[int](t)(documents.ChangeElements("file", revision, changes{"nested": {NoLayout: true}}, laid))
	want = withCard()
	card := want.Elements["card"]
	card.X, card.Y, card.Width, card.Height = 4, 1, 94, 47
	want.Elements["card"] = card
	if got := contentsOf(t, files); !reflect.DeepEqual(got, want) {
		t.Errorf("自動配置を外した後 = %+v, want %+v", got.Elements, want.Elements)
	}
	must[screen.Step](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
		t.Errorf("外したのを 1 回取り消した後 = %+v, want %+v", got.Elements, before.Elements)
	}
}

func TestChangesHearWhereTheOutsideStays(t *testing.T) {
	for from, want := range map[int]document.Sizing{0: document.Fixed, 1: document.FillParent, 2: document.Fixed} {
		contents := laidOut()
		nested, card, beside := contents.Elements["nested"], contents.Elements["card"], contents.Elements["card"]
		card.Content, card.WidthBy, card.HeightBy = document.Frame{Layout: column()}, document.Fixed, document.FillParent
		beside.Content, beside.WidthBy, beside.HeightBy = document.Rectangle{Opacity: 100}, document.Fixed, document.FillParent
		part := beside
		part.HeightBy = document.Fixed
		nested.Children = ids{"card", "beside", "one", "two"}
		contents.Elements["nested"], contents.Elements["card"], contents.Elements["beside"] = nested, card, beside
		contents.Elements["one"], contents.Elements["two"] = part, part
		for name, send := range map[string]func(*screen.Documents) (int, error){
			"自動配置を外す": func(d *screen.Documents) (int, error) {
				return d.ChangeElements("file", 0, changes{"card": {NoLayout: true, StaysFrom: from}}, nil)
			},
			"グループにする": func(d *screen.Documents) (int, error) {
				return d.GroupElements("file", 0, ids{"card"}, "new", "", nil, from)
			},
			"図形を合わせる": func(d *screen.Documents) (int, error) {
				made := screen.Combination{Back: "one", Front: "two", As: "new", At: screen.Rect{Width: 1, Height: 1}, Outline: [][]screen.Vertex{{{}, {X: 1}}}}
				return d.CombineElements("file", 0, made, nil, from)
			},
		} {
			files, documents := openContents(t, contents)
			must[int](t)(send(documents))
			if got := contentsOf(t, files).Elements["beside"].HeightBy; got != want {
				t.Errorf("%s、%d 段目から動かない: 隣の高さの決め方 = %q, want %q", name, from, got, want)
			}
		}
	}
}

func TestChangesUseTheLaidOutPlaces(t *testing.T) {
	cardLaid := rects{"nested": {X: 50, Y: 60, Width: 200, Height: 100}, "card": {X: 4, Y: 1, Width: 194, Height: 97}}
	at := func(id document.ElementID) *document.ElementID { return &id }
	for name, c := range map[string]struct {
		run  func(*screen.Documents) (int, error)
		id   document.ElementID
		want screen.Rect
	}{
		"外へのドラッグ": {func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 0, ids{"card"}, 500, 7, copies{"card": ""}, cardLaid)
		}, "card", screen.Rect{X: 454, Y: 268, Width: 194, Height: 97}},
		"文書に残った値と同じ所へのドラッグ": {func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 0, ids{"card"}, -50, -60, copies{"card": ""}, rects{"card": {X: 53, Y: 64, Width: 100, Height: 50}})
		}, "card", screen.Rect{X: -67, Y: 244, Width: 100, Height: 50}},
		"一覧での移動": {func(d *screen.Documents) (int, error) {
			return d.PlaceElements("file", 0, ids{"card"}, screen.Place{Page: "page"}, nil, cardLaid)
		}, "card", screen.Rect{X: -46, Y: 261, Width: 194, Height: 97}},
		"見える所へ寄せる、一覧での移動": {func(d *screen.Documents) (int, error) {
			return d.PlaceElements("file", 0, ids{"card"}, screen.Place{Page: "page"}, map[document.ElementID]screen.Shift{"card": {X: 10, Y: -5}}, cardLaid)
		}, "card", screen.Rect{X: -36, Y: 256, Width: 194, Height: 97}},
		"グループ化": {func(d *screen.Documents) (int, error) {
			return d.GroupElements("file", 0, ids{"card", "front"}, "new", "", cardLaid, 1)
		}, "new", screen.Rect{X: -46, Y: 0.25}},
		"グループの解除": {func(d *screen.Documents) (int, error) {
			return d.UngroupElements("file", 0, ids{"group"}, rects{"group": {X: 90, Y: 80}})
		}, "text", screen.Rect{X: 91, Y: 82, Width: 100, Height: 50}},
		"揃えて別のフレームへ": {func(d *screen.Documents) (int, error) {
			x, y := 8.0, 9.0
			return d.ChangeElements("file", 0, changes{"circle": {X: &x, Y: &y, Into: at("nested")}}, cardLaid)
		}, "circle", screen.Rect{X: 8, Y: 9, Width: 100, Height: 50}},
	} {
		files, documents := openContents(t, laidOut())
		revision := must[int](t)(c.run(documents))
		row := contentsOf(t, files).Elements[c.id]
		if got := (screen.Rect{X: row.X, Y: row.Y, Width: row.Width, Height: row.Height}); got != c.want {
			t.Errorf("%s: %s = %+v, want %+v", name, c.id, got, c.want)
		}
		must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, laidOut()) {
			t.Errorf("%s: 1 回取り消した後 = %+v, want 元の文書", name, got.Elements)
		}
	}

	files, documents := openContents(t, laidOut())
	if revision := must[int](t)(documents.PlaceElements("file", 0, ids{"card"}, screen.Place{Page: "page", Parent: at("nested")}, nil, cardLaid)); revision != 0 {
		t.Errorf("何も変わらない移動が、番号 %d の変更になった: %+v", revision, contentsOf(t, files).Elements["card"])
	}
	if revision := must[int](t)(documents.MoveElements("file", 0, ids{"card"}, 30, 40, nil, cardLaid)); revision != 0 {
		t.Errorf("並んだ要素を同じフレームの中で動かす、何も変わらない移動が、番号 %d の変更になった: %+v", revision, contentsOf(t, files).Elements["card"])
	}
	must[int](t)(documents.MoveElements("file", 0, ids{"card", "circle"}, 30, 40, nil, cardLaid))
	got, before := contentsOf(t, files).Elements, laidOut().Elements
	if !reflect.DeepEqual(got["card"], before["card"]) || got["circle"].X != before["circle"].X+30 || got["circle"].Y != before["circle"].Y+40 {
		t.Errorf("並んでいない要素と一緒に動かした後 = %+v、%+v, want 並んだ要素は %+v のまま、並んでいない要素だけが動く", got["card"], got["circle"], before["card"])
	}
}

func TestVainChangesKeepTheRedo(t *testing.T) {
	number := func(value float64) *float64 { return &value }
	word := func(value string) *string { return &value }
	at := func(x, y, width, height float64, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{X: x, Y: y, Width: width, Height: height, Content: content}, Children: children}
	}
	text := at(0, 300, 32, 24, document.Text{Text: "見本", FontSize: document.Direct(16.0)})
	text.WidthBy = document.FillParent
	files, documents := openPage(t, map[document.ElementID]document.Element{
		"list":  at(0, 0, 400, 600, document.Frame{Layout: &document.Layout{Direction: document.Vertical}}, "box", "pair", "nest", "alone", "text"),
		"box":   at(5, 50, 100, 40, document.Rectangle{}),
		"pair":  at(0, 0, 0, 0, document.Group{}, "left", "right"),
		"left":  at(0, 0, 60, 60, document.Rectangle{}),
		"right": at(100, 10, 60, 60, document.Rectangle{}),
		"nest":  at(0, 0, 0, 0, document.Group{}, "knot", "tail"),
		"knot":  at(0, 0, 0, 0, document.Group{}, "head"),
		"head":  at(0, 0, 60, 60, document.Rectangle{}),
		"tail":  at(70, 0, 60, 60, document.Rectangle{}),
		"alone": at(0, 0, 0, 0, document.Group{}, "dot"),
		"dot":   at(0, 0, 60, 60, document.Rectangle{}),
		"text":  text,
		"free":  at(500, 0, 50, 50, document.Rectangle{}),
	}, "list", "free")
	laid := rects{"box": {Width: 100, Height: 40}, "pair": {Y: 40}, "nest": {Y: 110}, "alone": {Y: 170}, "text": {Y: 230, Width: 400, Height: 48}}
	move := func(elements ids, into copies) func(int) (int, error) {
		return func(revision int) (int, error) {
			return documents.MoveElements("file", revision, elements, 30, 20, into, laid)
		}
	}
	change := func(changes changes) func(int) (int, error) {
		return func(revision int) (int, error) { return documents.ChangeElements("file", revision, changes, laid) }
	}

	must[int](t)(move(ids{"free"}, nil)(0))
	revision := must[screen.Step](t)(documents.Undo("file", 1)).Revision
	before := contentsOf(t, files)
	size, align, fixed, wrap := direct(16), "", "", false
	for name, run := range map[string]func(int) (int, error){
		"グループの中身を全部ドラッグ":        move(ids{"left", "right"}, nil),
		"グループの中のグループの中身も全部ドラッグ": move(ids{"head", "tail"}, nil),
		"中身が 1 つのグループの X":       change(changes{"dot": {X: number(20)}}),
		"中身が 1 つのグループの Y":       change(changes{"dot": {Y: number(20)}}),
		"同じ幅":                   change(changes{"box": {Width: number(100), WidthBy: &fixed}}),
		"同じ高さ":                  change(changes{"box": {Height: number(40), HeightBy: &fixed}}),
		"親に合わせる文字の、同じ大きさ":       change(changes{"text": {FontSize: &size, AutoWidth: &wrap, Width: number(400), Height: number(48)}}),
		"親に合わせる文字の、同じ揃え":        change(changes{"text": {Align: &align, AutoWidth: &wrap, Width: number(400), Height: number(48)}}),
		"親に合わせる文字を、もう一度合わせる":    change(changes{"text": {WidthBy: word("fill"), AutoWidth: &wrap, Width: number(400), Height: number(48)}}),
	} {
		if got := must[int](t)(run(revision)); got != revision {
			t.Errorf("%sで、番号が %d から %d になった", name, revision, got)
			revision = must[screen.Step](t)(documents.Undo("file", got)).Revision
		}
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
			t.Errorf("%sの後 = %+v, want 元の文書", name, got.Elements)
		}
	}
	revision = must[screen.Step](t)(documents.Redo("file", revision)).Revision
	if got := contentsOf(t, files).Elements["free"].X; got != 530 {
		t.Errorf("やり直した後の X = %v, want 530", got)
	}

	before = contentsOf(t, files)
	for name, run := range map[string]func(int) (int, error){
		"グループの一部をドラッグ":     move(ids{"left"}, nil),
		"外へのドラッグ":          move(ids{"dot"}, copies{"dot": ""}),
		"並んでいない要素と一緒のドラッグ": move(ids{"left", "right", "free"}, nil),
		"違う幅": change(changes{"box": {Width: number(90), WidthBy: &fixed}}),
		"親に合わせる幅を、同じ大きさで固定にする": change(changes{"text": {WidthBy: &fixed}}),
	} {
		got := must[int](t)(run(revision))
		if got != revision+1 {
			t.Errorf("%sで、番号が %d から %d になった", name, revision, got)
		}
		revision = must[screen.Step](t)(documents.Undo("file", got)).Revision
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
			t.Errorf("%s: 1 回取り消した後 = %+v, want 元の文書", name, got.Elements)
		}
	}
}

func TestEmptiedFrameKeepsTheSizeOnScreen(t *testing.T) {
	contents := laidOut()
	nested := contents.Elements["nested"]
	nested.WidthBy, nested.HeightBy = document.HugContent, document.HugContent
	contents.Elements["nested"] = nested
	laid := rects{"nested": {X: nested.X, Y: nested.Y, Width: 200, Height: 100}}
	for name, run := range map[string]func(*screen.Documents) (int, error){
		"消す": func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 0, ids{"card"}, laid, false, false)
		},
		"隠す": func(d *screen.Documents) (int, error) { return d.HideElements("file", 0, ids{"card"}, true, laid) },
		"外へ出す": func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 0, ids{"card"}, 500, 7, copies{"card": ""}, laid)
		},
	} {
		files, documents := openContents(t, contents)
		revision := must[int](t)(run(documents))
		if got := contentsOf(t, files).Elements["nested"]; got.Width != 200 || got.Height != 100 || got.WidthBy != document.HugContent || got.HeightBy != document.HugContent {
			t.Errorf("最後の 1 つを%s: フレーム = %+v, want 見えていた幅 200、高さ 100 のまま、内容に合わせる", name, got.Attributes)
		}
		must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, contents) {
			t.Errorf("最後の 1 つを%s: 1 回取り消した後 = %+v, want 元の文書", name, got.Elements)
		}
	}
}

func TestScreenReceivesWhichSizeIsUndecided(t *testing.T) {
	hug, fill, vertical, horizontal := "hug", "fill", "vertical", "horizontal"
	contents := laidOut()
	contents.Elements["line"] = document.Element{Attributes: document.Attributes{Content: document.Rectangle{}}}
	nested := contents.Elements["nested"]
	nested.Children = append(nested.Children, "line")
	contents.Elements["nested"] = nested
	for name, c := range map[string]struct {
		changes changes
		want    string
	}{
		"幅":  {changes{"nested": {WidthBy: &hug, Direction: &horizontal}, "line": {WidthBy: &fill}}, `{"parent":"nested","child":"line","side":"width"}`},
		"高さ": {changes{"nested": {HeightBy: &hug, Direction: &vertical}, "line": {HeightBy: &fill}}, `{"parent":"nested","child":"line","side":"height"}`},
	} {
		files, documents := openContents(t, contents)
		_, err := documents.ChangeElements("file", 0, c.changes, nil)
		if got := string(screen.MarshalError(err)); err == nil || got != c.want {
			t.Errorf("%s: 断った理由 = %s, want %s", name, got, c.want)
		}
		if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 0 || !reflect.DeepEqual(after.Document.Contents(), contents) {
			t.Errorf("%s: 断ったのに、文書が変わった", name)
		}
	}
}
