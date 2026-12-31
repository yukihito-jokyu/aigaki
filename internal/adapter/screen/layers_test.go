package screen_test

import (
	"errors"
	"fmt"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

type elementRows = map[document.ElementID]document.Element
type pageRows = map[document.PageID]document.Page

func at(id document.ElementID) *document.ElementID { return &id }

func edit(rows elementRows, id document.ElementID, change func(*document.Element)) {
	row := rows[id]
	change(&row)
	rows[id] = row
}

func place(rows elementRows, id document.ElementID, x, y float64) {
	edit(rows, id, func(row *document.Element) { row.X, row.Y = x, y })
}

func children(rows elementRows, id document.ElementID, now ...document.ElementID) {
	edit(rows, id, func(row *document.Element) { row.Children = now })
}

func TestPlacingFindsThePositionInTheCurrentDocument(t *testing.T) {
	for _, c := range []struct {
		name   string
		moved  ids
		to     screen.Place
		by     map[document.ElementID]screen.Shift
		change func(elementRows, pageRows)
	}{
		{"同じ親の手前の端へ", ids{"linked"}, screen.Place{Page: "page", Parent: at("screen")}, nil, func(rows elementRows, _ pageRows) {
			children(rows, "screen", "group", "nested", "circle", "rule", "star", "linked")
		}},
		{"同じ親の別の要素の前へ", ids{"linked"}, screen.Place{Page: "page", Parent: at("screen"), Before: at("nested")}, nil, func(rows elementRows, _ pageRows) {
			children(rows, "screen", "group", "linked", "nested", "circle", "rule", "star")
		}},
		{"別のフレームへ", ids{"linked"}, screen.Place{Page: "page", Parent: at("detail"), Before: at("button")}, nil, func(rows elementRows, _ pageRows) {
			children(rows, "screen", "group", "nested", "circle", "rule", "star")
			children(rows, "detail", "linked", "button")
			place(rows, "linked", -92, 209)
		}},
		{"別のフレームへ、位置を寄せて", ids{"linked", "front"}, screen.Place{Page: "page", Parent: at("detail")}, map[document.ElementID]screen.Shift{"linked": {X: 100, Y: -200}, "none": {X: 1, Y: 1}}, func(rows elementRows, pages pageRows) {
			children(rows, "screen", "group", "nested", "circle", "rule", "star")
			children(rows, "detail", "button", "linked", "front")
			pages["page"] = document.Page{Children: ids{"screen", "detail"}}
			place(rows, "linked", 8, 9)
		}},
		{"長方形へ", ids{"linked"}, screen.Place{Page: "page", Parent: at("front")}, nil, func(rows elementRows, _ pageRows) {
			children(rows, "screen", "group", "nested", "circle", "rule", "star")
			children(rows, "front", "linked")
			place(rows, "linked", -92.5, 208.75)
		}},
		{"選んだ順でなく、いまの並びのまま、ページへ", ids{"nested", "text", "group"}, screen.Place{Page: "page", Before: at("detail")}, nil, func(rows elementRows, pages pageRows) {
			children(rows, "screen", "linked", "circle", "rule", "star")
			pages["page"] = document.Page{Children: ids{"screen", "group", "nested", "detail", "front"}}
			place(rows, "group", -90, 220)
			place(rows, "nested", -70, 240)
		}},
	} {
		checkEdit(t, c.name, func(d *screen.Documents) (int, error) { return d.PlaceElements("file", 0, c.moved, c.to, c.by, nil) }, c.change)
	}
}

func TestOrderVisibilityAndLockAreOneChange(t *testing.T) {
	for _, c := range []struct {
		name   string
		run    func(*screen.Documents) (int, error)
		change func(elementRows, pageRows)
	}{
		{"手前へ", func(d *screen.Documents) (int, error) { return d.StepElements("file", 0, ids{"linked", "text"}, true) }, func(rows elementRows, _ pageRows) {
			children(rows, "screen", "group", "linked", "nested", "circle", "rule", "star")
		}},
		{"背面へ", func(d *screen.Documents) (int, error) {
			return d.StepElements("file", 0, ids{"nested", "front"}, false)
		}, func(rows elementRows, pages pageRows) {
			children(rows, "screen", "linked", "nested", "group", "circle", "rule", "star")
			pages["page"] = document.Page{Children: ids{"screen", "front", "detail"}}
		}},
		{"隠す", func(d *screen.Documents) (int, error) {
			return d.HideElements("file", 0, ids{"text", "group", "button"}, true, nil)
		}, func(rows elementRows, _ pageRows) {
			for _, id := range (ids{"group", "button"}) {
				edit(rows, id, func(row *document.Element) { row.Hidden = true })
			}
		}},
		{"ロックする", func(d *screen.Documents) (int, error) {
			return d.LockElements("file", 0, ids{"photo", "nested", "front"}, true)
		}, func(rows elementRows, _ pageRows) {
			for _, id := range (ids{"nested", "front"}) {
				edit(rows, id, func(row *document.Element) { row.Locked = true })
			}
		}},
	} {
		checkEdit(t, c.name, c.run, c.change)
	}
}

func TestShowingAndUnlockingBringBackTheDocument(t *testing.T) {
	files, documents := openContents(t, everyKind())
	hidden := must[int](t)(documents.HideElements("file", 0, ids{"photo"}, true, nil))
	shown := must[int](t)(documents.HideElements("file", hidden, ids{"photo"}, false, nil))
	locked := must[int](t)(documents.LockElements("file", shown, ids{"photo"}, true))
	unlocked := must[int](t)(documents.LockElements("file", locked, ids{"photo"}, false))
	if got := contentsOf(t, files); unlocked != 4 || !reflect.DeepEqual(got, everyKind()) {
		t.Errorf("元に戻した後は番号 %d の %+v", unlocked, got)
	}
}

func TestGroupingAndUngroupingAreOneChange(t *testing.T) {
	checkEdit(t, "グループにする", func(d *screen.Documents) (int, error) {
		return d.GroupElements("file", 0, ids{"nested", "photo", "linked"}, "new", "グループ1", nil, 1)
	}, func(rows elementRows, _ pageRows) {
		children(rows, "screen", "group", "new", "circle", "rule", "star")
		rows["new"] = document.Element{Attributes: document.Attributes{Name: "グループ1", X: 8, Y: 9, Content: document.Group{}}, Children: ids{"linked", "nested"}}
		place(rows, "linked", 0, 0)
		place(rows, "nested", 22, 31)
	})
	checkEdit(t, "グループを解除する", func(d *screen.Documents) (int, error) {
		return d.UngroupElements("file", 0, ids{"linked", "group", "detail"}, nil)
	}, func(rows elementRows, _ pageRows) {
		children(rows, "screen", "linked", "text", "nested", "circle", "rule", "star")
		delete(rows, "group")
		place(rows, "text", 11, 22)
	})
}

func TestCombiningAndSeparatingAreOneChange(t *testing.T) {
	outline := [][]screen.Vertex{{{Smooth: true}, {X: 7, Before: &screen.Point{X: 6}, After: &screen.Point{X: 7, Y: 1}}}, {{X: 2, Y: 2}, {X: 3, Y: 3}}}
	made := screen.Combination{Back: "linked", Front: "circle", As: "new", Name: "合わせた形1", At: screen.Rect{X: -92, Y: 209, Width: 103, Height: 53}, Outline: outline}
	laid := map[document.ElementID]screen.Rect{"circle": {X: 11, Y: 12, Width: 60, Height: 40}}
	checkEdit(t, "合わせる", func(d *screen.Documents) (int, error) { return d.CombineElements("file", 0, made, laid, 1) }, func(rows elementRows, _ pageRows) {
		children(rows, "screen", "group", "nested", "new", "rule", "star")
		linked := rows["linked"].Attributes
		look := linked.Content.(document.Rectangle)
		rows["new"] = document.Element{Attributes: document.Attributes{Name: "合わせた形1", X: 8, Y: 9, Width: 103, Height: 53, Click: linked.Click, Content: document.Combined{
			Fill: look.Fill, Stroke: look.Stroke, Opacity: look.Opacity,
			Outline: [][]document.Vertex{{{Smooth: true}, {X: 7, Before: &document.Point{X: 6}, After: &document.Point{X: 7, Y: 1}}}, {{X: 2, Y: 2}, {X: 3, Y: 3}}},
			Drawn:   document.Size{Width: 103, Height: 53},
			Back:    document.Source{Name: "前", Width: 100, Height: 50, Shape: look},
			Front:   document.Source{Name: "前", X: 3, Y: 3, Width: 60, Height: 40, Shape: document.Ellipse{Fill: &red, Opacity: 100}},
		}}}
		delete(rows, "linked")
		delete(rows, "circle")
	})
	checkEdit(t, "元の 2 つに戻す", func(d *screen.Documents) (int, error) {
		return d.SeparateElement("file", 0, "ring", "back", "front2", map[document.ElementID]screen.Rect{"ring": {X: 19, Y: 20, Width: 20, Height: 50}})
	}, func(rows elementRows, pages pageRows) {
		square := document.Attributes{Name: "元", X: 19, Y: 20, Width: 20, Height: 50, Content: document.Rectangle{Fill: &red, Opacity: 100}}
		pages["other"] = document.Page{Children: ids{"far", "logo", "back", "front2"}}
		rows["back"], rows["front2"] = document.Element{Attributes: square}, document.Element{Attributes: square}
		delete(rows, "ring")
	})
}

type layerEdit struct {
	name string
	run  func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error)
}

var layerEdits = []layerEdit{
	{"移す", func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error) {
		return d.PlaceElements(file, revision, ids{id}, screen.Place{Page: "other"}, nil, nil)
	}},
	{"順番を変える", func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error) {
		return d.StepElements(file, revision, ids{id}, true)
	}},
	{"グループにする", func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error) {
		return d.GroupElements(file, revision, ids{id}, "new", "グループ1", nil, 1)
	}},
	{"グループを解除する", func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error) {
		return d.UngroupElements(file, revision, ids{id}, nil)
	}},
	{"隠す", func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error) {
		return d.HideElements(file, revision, ids{id}, true, nil)
	}},
	{"ロックする", func(d *screen.Documents, file document.FileID, revision int, id document.ElementID) (int, error) {
		return d.LockElements(file, revision, ids{id}, true)
	}},
}

func TestLayerEditsSkipElementsThatAreGone(t *testing.T) {
	files, documents := openContents(t, everyKind())
	for _, c := range layerEdits {
		if revision, err := c.run(documents, "file", 0, "none"); revision != 0 || err != nil {
			t.Errorf("もうない要素を%s = %d, %v, want 0, nil", c.name, revision, err)
		}
	}
	if got := contentsOf(t, files); !reflect.DeepEqual(got, everyKind()) {
		t.Errorf("文書 = %+v", got)
	}
}

func TestRefusedLayerEditsChangeNothing(t *testing.T) {
	type refusal struct {
		name   string
		locked ids
		run    func(*screen.Documents) (int, error)
		want   error
	}
	var cases []refusal
	for _, edit := range layerEdits {
		on := func(file document.FileID, revision int, id document.ElementID) func(*screen.Documents) (int, error) {
			return func(d *screen.Documents) (int, error) { return edit.run(d, file, revision, id) }
		}
		cases = append(cases,
			refusal{"古い番号で" + edit.name, nil, on("file", 0, "group"), session.ErrRevisionConflict},
			refusal{"開いていないファイルで" + edit.name, nil, on("closed", 1, "group"), session.ErrNotOpen},
			refusal{"ロック中の要素を" + edit.name, ids{"group"}, on("file", 1, "group"), document.ErrLocked},
			refusal{"親がロック中の要素を" + edit.name, ids{"screen"}, on("file", 1, "group"), document.ErrLocked},
		)
	}
	to := func(moved document.ElementID, place screen.Place) func(*screen.Documents) (int, error) {
		return func(d *screen.Documents) (int, error) {
			return d.PlaceElements("file", 1, ids{"far", moved}, place, nil, nil)
		}
	}
	combine := func(revision int, back, front document.ElementID) func(*screen.Documents) (int, error) {
		return func(d *screen.Documents) (int, error) {
			made := screen.Combination{Back: back, Front: front, As: "new", At: screen.Rect{Width: 1, Height: 1}, Outline: [][]screen.Vertex{{{}, {X: 1}}}}
			return d.CombineElements("file", revision, made, nil, 1)
		}
	}
	separate := func(revision int, id document.ElementID) func(*screen.Documents) (int, error) {
		return func(d *screen.Documents) (int, error) {
			return d.SeparateElement("file", revision, id, "back", "front2", nil)
		}
	}
	cases = append(cases,
		refusal{"古い番号で図形を合わせる", nil, combine(0, "linked", "circle"), session.ErrRevisionConflict},
		refusal{"古い番号で元の 2 つに戻す", nil, separate(0, "ring"), session.ErrRevisionConflict},
		refusal{"親がロック中の図形を合わせる", ids{"screen"}, combine(1, "linked", "circle"), document.ErrLocked},
		refusal{"直線を合わせる", nil, combine(1, "circle", "rule"), document.ErrType},
		refusal{"もうない図形を合わせる", nil, combine(1, "circle", "none"), document.ErrNotFound},
		refusal{"ロック中の合わせた形を戻す", ids{"ring"}, separate(1, "ring"), document.ErrLocked},
		refusal{"合わせた形でない図形を戻す", nil, separate(1, "circle"), document.ErrType},
		refusal{"もうない合わせた形を戻す", nil, separate(1, "none"), document.ErrNotFound},
		refusal{"ロック中の親の中へ移す", ids{"detail"}, to("linked", screen.Place{Page: "page", Parent: at("detail")}), document.ErrLocked},
		refusal{"自分の中へ移す", nil, to("screen", screen.Place{Page: "page", Parent: at("screen")}), document.ErrStructure},
		refusal{"子孫の中へ移す", nil, to("screen", screen.Place{Page: "page", Parent: at("group")}), document.ErrStructure},
		refusal{"子を持てない要素の中へ移す", nil, to("linked", screen.Place{Page: "page", Parent: at("photo")}), document.ErrType},
		refusal{"もうない親の中へ移す", nil, to("linked", screen.Place{Page: "page", Parent: at("none")}), document.ErrNotFound},
		refusal{"もうない要素の前へ移す", nil, to("linked", screen.Place{Page: "page", Before: at("none")}), document.ErrStructure},
		refusal{"配置した部品を原本の中へ移す", nil, to("button", screen.Place{Page: "page", Parent: at("original")}), document.ErrStructure},
		refusal{"中にロック中の要素があるグループを解除する", ids{"text"}, func(d *screen.Documents) (int, error) {
			return d.UngroupElements("file", 1, ids{"group"}, nil)
		}, document.ErrLocked},
		refusal{"ロック中の親の中でロックを解除する", ids{"screen", "text"}, func(d *screen.Documents) (int, error) {
			return d.LockElements("file", 1, ids{"text"}, false)
		}, document.ErrLocked},
		refusal{"ロック中の要素を表示する", ids{"text"}, func(d *screen.Documents) (int, error) {
			return d.HideElements("file", 1, ids{"text"}, false, nil)
		}, document.ErrLocked},
	)
	for _, c := range cases {
		contents := everyKind()
		edit(contents.Elements, "text", func(row *document.Element) { row.Hidden = true })
		for _, id := range c.locked {
			edit(contents.Elements, id, func(row *document.Element) { row.Locked = true })
		}
		files, documents := openContents(t, contents)
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", c.name, err, c.want)
		}
		if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 1 || !reflect.DeepEqual(after.Document.Contents(), before) {
			t.Errorf("%s: 断ったのに、番号 %d の %+v になった", c.name, after.Revision, after.Document.Contents())
		}
	}
}

func BenchmarkLayerEditsOfEveryElement(b *testing.B) {
	contents := everyKind()
	list := slices.Clone(contents.Pages["page"].Children)
	var all ids
	for i := range 1000 {
		id := document.ElementID(fmt.Sprint("row", i))
		all = append(all, id)
		contents.Elements[id] = document.Element{Attributes: document.Attributes{X: float64(i), Content: document.Rectangle{}}}
	}
	contents.Pages["page"] = document.Page{Children: append(list, all...)}
	for name, run := range map[string]func(*screen.Documents) (int, error){
		"group": func(d *screen.Documents) (int, error) { return d.GroupElements("file", 0, all, "new", "", nil, 1) },
		"step":  func(d *screen.Documents) (int, error) { return d.StepElements("file", 0, all, false) },
		"place": func(d *screen.Documents) (int, error) {
			return d.PlaceElements("file", 0, all, screen.Place{Page: "page", Parent: at("screen")}, nil, nil)
		},
		"hide": func(d *screen.Documents) (int, error) { return d.HideElements("file", 0, all, true, nil) },
		"lock": func(d *screen.Documents) (int, error) { return d.LockElements("file", 0, all, true) },
	} {
		b.Run(name, func(b *testing.B) {
			for b.Loop() {
				b.StopTimer()
				files := session.New(func(session.Change) {})
				if _, err := files.Open(contents, 0); err != nil {
					b.Fatal(err)
				}
				documents := screen.NewDocuments(files, nil, nil)
				b.StartTimer()
				if _, err := run(documents); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
