package screen_test

import (
	"encoding/json"
	"errors"
	"testing"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func TestScreenReceivesDocumentsAndChangesAsJSON(t *testing.T) {
	var change screen.Change
	files := session.New(func(c session.Change) { change = screen.Change(c) })
	for _, file := range []struct {
		id   document.FileID
		name string
	}{{"a", "A"}, {"b", "B"}} {
		_, err := files.Open(document.Contents{
			ID:       file.id,
			Settings: document.Settings{Name: file.name, Mode: document.Light, PageOrder: []document.PageID{"page"}},
			Pages:    map[document.PageID]document.Page{"page": {}},
		}, 0)
		if err != nil {
			t.Fatal(err)
		}
	}
	_, err := files.Apply("b", 0, document.CreateElement{
		ID:         "shape",
		Parent:     document.InPage("page"),
		Attributes: document.Attributes{Content: document.Rectangle{}},
	})
	if err != nil {
		t.Fatal(err)
	}
	documents := screen.NewDocuments(files, nil, nil)
	file, err := documents.Get("b")
	if err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		name  string
		value any
		want  string
	}{
		{"Get()", file, `{"document":{"id":"b","name":"B","mode":"light","pages":[{"id":"page","name":"","mode":"","children":["shape"]}],` +
			`"elements":{"shape":{"name":"","x":0,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"children":null,"rectangle":{"opacity":0,"cornerRadius":{"direct":0}}}},` +
			`"components":{},"axes":{},"colors":{},"numbers":{}},"revision":1}`},
		{"通知", change, `{"fileId":"b","revision":1,"sequence":1}`},
		{"Saves()", documents.Saves(), `{"files":[{"document":{"id":"a","name":"A"},"revision":0,"saved":0,"state":"idle","alert":0,"reason":"","savedAt":0,"stoppedQuit":false,"copiedAt":0,"copyFailed":false},{"document":{"id":"b","name":"B"},"revision":1,"saved":0,"state":"idle","alert":0,"reason":"","savedAt":0,"stoppedQuit":false,"copiedAt":0,"copyFailed":false}],"sequence":1}`},
	} {
		if got, err := json.Marshal(c.value); err != nil || string(got) != c.want {
			t.Errorf("%s = %s, %v, want %s", c.name, got, err, c.want)
		}
	}
	if _, err := documents.Get("x"); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("開いていないファイルの Get() = %v", err)
	}
}

func TestScreenUndoesOnlyWhatItShows(t *testing.T) {
	files := session.New(func(session.Change) {})
	contents := document.Contents{
		ID:       "a",
		Settings: document.Settings{Name: "0", Mode: document.Light, PageOrder: []document.PageID{"page"}},
		Pages:    map[document.PageID]document.Page{"page": {}},
	}
	if _, err := files.Open(contents, 0); err != nil {
		t.Fatal(err)
	}
	documents := screen.NewDocuments(files, nil, nil)
	numberOf := func(step screen.Step, err error) (int, error) { return step.Revision, err }
	for i, step := range []struct {
		name     string
		run      func() (int, error)
		want     string
		revision int
		err      error
	}{
		{"変更", func() (int, error) {
			changed, err := files.Apply("a", 0, document.RenameFile{Name: "1"})
			return changed.Revision, err
		}, "1", 1, nil},
		{"取り消し", func() (int, error) { return numberOf(documents.Undo("a", 1)) }, "0", 2, nil},
		{"やり直し", func() (int, error) { return numberOf(documents.Redo("a", 2)) }, "1", 3, nil},
		{"古い番号の取り消し", func() (int, error) { return numberOf(documents.Undo("a", 2)) }, "1", 0, session.ErrRevisionConflict},
		{"古い番号のやり直し", func() (int, error) { return numberOf(documents.Redo("a", 2)) }, "1", 0, session.ErrRevisionConflict},
	} {
		if revision, err := step.run(); revision != step.revision || !errors.Is(err, step.err) {
			t.Errorf("%d 番目の%s = %d, %v, want %d, %v", i, step.name, revision, err, step.revision, step.err)
		}
		if shown, err := documents.Get("a"); err != nil || shown.Document.Name != step.want {
			t.Errorf("%d 番目の%sの後の名前 = %q, %v, want %q", i, step.name, shown.Document.Name, err, step.want)
		}
	}
}

func TestScreenReceivesEverythingItDraws(t *testing.T) {
	accent, lineHeight := document.FromVariable[document.Color]("accent"), document.Direct(24.0)
	stroke := document.Stroke{Color: accent, Width: 2.5}
	curved := []document.Vertex{{X: 1, Y: -2, Smooth: true}, {X: 3, Before: &document.Point{X: 4.5}, After: &document.Point{Y: 6}}}
	files := session.New(func(session.Change) {})
	_, err := files.Open(document.Contents{
		ID:       "file",
		Settings: document.Settings{Name: "見本", Mode: document.Dark, PageOrder: []document.PageID{"p2", "p1"}},
		Pages: map[document.PageID]document.Page{
			"p1": {Name: "一覧", Mode: document.Light, Children: []document.ElementID{"group", "placed", "plain", "column", "ring"}},
			"p2": {Children: []document.ElementID{"root", "first", "second", "third"}},
		},
		Elements: map[document.ElementID]document.Element{
			"group":  {Attributes: document.Attributes{Name: "まとまり", X: 1, Y: -2, Width: 3, Height: 4, Hidden: true, Locked: true, Content: document.Group{}}, Children: []document.ElementID{"shape", "photo", "circle", "rule", "star", "logo"}},
			"shape":  {Attributes: document.Attributes{Click: document.GoTo{Frame: "column", Overlay: true, Transition: document.Transition{Effect: document.Fade, Duration: 200 * time.Millisecond}}, Content: document.Rectangle{Fill: &accent, Stroke: &stroke, Opacity: 50, CornerRadius: document.FromVariable[float64]("radius")}}},
			"circle": {Attributes: document.Attributes{Click: document.CloseOverlay{Transition: document.Transition{Effect: document.Slide, Duration: time.Second}}, Content: document.Ellipse{Fill: &accent, Stroke: &stroke, Opacity: 100}}},
			"rule":   {Attributes: document.Attributes{Click: document.GoTo{Frame: "panel", Transition: document.Transition{Effect: document.Instant}}, Content: document.Line{Stroke: stroke, Opacity: 12.5, Rising: true}}},
			"star":   {Attributes: document.Attributes{Content: document.Polygon{Fill: &accent, Stroke: &stroke, Sides: 6}}},
			"logo":   {Attributes: document.Attributes{Content: document.Path{Fill: &accent, Stroke: &stroke, Opacity: 50, Points: curved, Closed: true}}},
			"ring": {Attributes: document.Attributes{Content: document.Combined{
				Fill: &accent, Stroke: &stroke, Opacity: 50, Outline: [][]document.Vertex{curved, {{}, {Y: 7}}}, Drawn: document.Size{Width: 8, Height: 9},
				Back:  document.Source{Name: "土台", X: 1, Y: 2, Width: 3, Height: 4, Shape: document.Ellipse{Opacity: 100}},
				Front: document.Source{Name: "穴", X: 5, Shape: document.Rectangle{Fill: &accent, Opacity: 60}},
			}}},
			"photo":  {Attributes: document.Attributes{Content: document.Image{Asset: "asset", File: "写真.png"}}},
			"placed": {Attributes: document.Attributes{Content: document.Instance{Component: "button", Choice: []string{"通常"}, Hover: []string{"無効"}, Texts: map[document.TextRole]string{"label": "保存"}}}},
			"root":   {Attributes: document.Attributes{Content: document.Group{}}, Children: []document.ElementID{"panel"}},
			"panel":  {Attributes: document.Attributes{Content: document.Frame{Mode: document.Dark, Fill: &accent}}, Children: []document.ElementID{"label"}},
			"first":  {Attributes: document.Attributes{Content: document.Group{}}},
			"second": {Attributes: document.Attributes{Content: document.Group{}}},
			"third":  {Attributes: document.Attributes{Content: document.Group{}}},
			"label":  {Attributes: document.Attributes{Content: document.Text{Text: "文字", Role: "label", Color: document.Direct(document.Color{R: 1, G: 2, B: 3, A: 4}), FontSize: document.Direct(16.0), Font: "HiraginoSans-W3", LineHeight: &lineHeight, Align: document.AlignRight, AutoWidth: true}}},
			"plain":  {Attributes: document.Attributes{Content: document.Text{}}},
			"column": {Attributes: document.Attributes{WidthBy: document.HugContent, HeightBy: document.HugContent, Content: document.Frame{Layout: &document.Layout{
				Direction: document.Vertical,
				Wrap:      true,
				Columns:   3,
				Padding:   document.Padding{Top: document.Direct(1.0), Right: document.Direct(2.0), Bottom: document.Direct(3.0), Left: document.Direct(4.0)},
				Gap:       document.FromVariable[float64]("radius"),
				RowGap:    document.Direct(5.0),
			}, Scroll: document.ScrollVertical}}},
		},
		Components: map[document.ComponentID]document.Component{
			"button": {
				Axes:     []document.Axis{{Name: "状態", Options: []string{"通常", "無効"}}},
				Variants: []document.Variant{{Choice: []string{"通常"}, Root: "root"}, {Choice: []string{"無効"}, Root: "first"}},
			},
			"b": {Variants: []document.Variant{{Root: "second"}}},
			"a": {Variants: []document.Variant{{Root: "third"}}},
		},
		Colors:  map[document.VariableID]document.Variable[document.Color]{"accent": {Name: "紺", Light: document.Color{R: 5}, Dark: document.Color{A: 6}}},
		Numbers: map[document.VariableID]document.Variable[float64]{"radius": {Name: "角", Light: 7, Dark: 8}},
		Assets:  map[document.AssetID]document.Asset{"asset": {Type: document.JPEG, Width: 5, Height: 6}},
	}, 0)
	if err != nil {
		t.Fatal(err)
	}
	file, err := screen.NewDocuments(files, nil, nil).Get("file")
	if err != nil {
		t.Fatal(err)
	}

	const plain = `"name":"","x":0,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"children":null,`
	clicked := func(click string) string {
		return `"name":"","x":0,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"click":` + click + `,"children":null,`
	}
	const stroked = `"stroke":{"color":{"variable":"accent"},"width":2.5}`
	elements := map[document.ElementID]string{
		"group":  `{"name":"まとまり","x":1,"y":-2,"width":3,"height":4,"hidden":true,"locked":true,"children":["shape","photo","circle","rule","star","logo"],"group":{}}`,
		"shape":  `{` + clicked(`{"frame":"column","overlay":true,"effect":"fade","seconds":0.2}`) + `"rectangle":{"fill":{"variable":"accent"},` + stroked + `,"opacity":50,"cornerRadius":{"variable":"radius"}}}`,
		"circle": `{` + clicked(`{"effect":"slide","seconds":1}`) + `"ellipse":{"fill":{"variable":"accent"},` + stroked + `,"opacity":100}}`,
		"rule":   `{` + clicked(`{"frame":"panel","effect":"instant","seconds":0}`) + `"line":{` + stroked + `,"opacity":12.5,"rising":true}}`,
		"star":   `{` + plain + `"polygon":{"fill":{"variable":"accent"},` + stroked + `,"opacity":0,"sides":6}}`,
		"logo":   `{` + plain + `"path":{"fill":{"variable":"accent"},` + stroked + `,"opacity":50,"points":[{"x":1,"y":-2,"smooth":true},{"x":3,"y":0,"before":{"x":4.5,"y":0},"after":{"x":0,"y":6},"smooth":false}],"closed":true}}`,
		"ring": `{` + plain + `"combined":{"fill":{"variable":"accent"},` + stroked + `,"opacity":50,"outline":[[{"x":1,"y":-2,"smooth":true},{"x":3,"y":0,"before":{"x":4.5,"y":0},"after":{"x":0,"y":6},"smooth":false}],[{"x":0,"y":0,"smooth":false},{"x":0,"y":7,"smooth":false}]],"drawn":{"width":8,"height":9},` +
			`"back":{"name":"土台","x":1,"y":2,"width":3,"height":4,"hidden":false,"locked":false,"children":null,"ellipse":{"opacity":100}},` +
			`"front":{"name":"穴","x":5,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"children":null,"rectangle":{"fill":{"variable":"accent"},"opacity":60,"cornerRadius":{"direct":0}}}}}`,
		"photo":  `{` + plain + `"image":{"asset":"asset","type":"jpeg","file":"写真.png","width":5,"height":6}}`,
		"placed": `{` + plain + `"instance":{"component":"button","choice":["通常"],"hover":["無効"],"texts":{"label":"保存"}}}`,
		"root":   `{"name":"","x":0,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"children":["panel"],"group":{}}`,
		"panel":  `{"name":"","x":0,"y":0,"width":0,"height":0,"hidden":false,"locked":false,"children":["label"],"frame":{"mode":"dark","fill":{"variable":"accent"}}}`,
		"first":  `{` + plain + `"group":{}}`,
		"second": `{` + plain + `"group":{}}`,
		"third":  `{` + plain + `"group":{}}`,
		"label":  `{` + plain + `"text":{"text":"文字","role":"label","color":{"direct":{"r":1,"g":2,"b":3,"a":4}},"fontSize":{"direct":16},"font":"HiraginoSans-W3","lineHeight":{"direct":24},"align":"right","autoWidth":true}}`,
		"plain":  `{` + plain + `"text":{"text":"","role":"","color":{"direct":{"r":0,"g":0,"b":0,"a":0}},"fontSize":{"direct":0},"font":"","align":"","autoWidth":false}}`,
		"column": `{"name":"","x":0,"y":0,"width":0,"height":0,"widthBy":"hug","heightBy":"hug","hidden":false,"locked":false,"children":null,"frame":{"mode":"","layout":` +
			`{"direction":"vertical","wrap":true,"columns":3,"padding":{"top":{"direct":1},"right":{"direct":2},"bottom":{"direct":3},"left":{"direct":4}},"gap":{"variable":"radius"},"rowGap":{"direct":5}},"scroll":"vertical"}}`,
	}
	if len(file.Document.Elements) != len(elements) {
		t.Errorf("要素は %d 個、want %d", len(file.Document.Elements), len(elements))
	}
	for id, want := range elements {
		if got, err := json.Marshal(file.Document.Elements[id]); err != nil || string(got) != want {
			t.Errorf("要素 %s = %s, %v, want %s", id, got, err, want)
		}
	}
	file.Document.Elements = nil
	const want = `{"document":{"id":"file","name":"見本","mode":"dark",` +
		`"pages":[{"id":"p2","name":"","mode":"","children":["root","first","second","third"]},{"id":"p1","name":"一覧","mode":"light","children":["group","placed","plain","column","ring"]}],"elements":null,` +
		`"components":{"a":[{"choice":null,"root":"third"}],"b":[{"choice":null,"root":"second"}],"button":[{"choice":["通常"],"root":"root"},{"choice":["無効"],"root":"first"}]},"axes":{"button":["状態"]},` +
		`"colors":{"accent":{"name":"紺","light":{"r":5,"g":0,"b":0,"a":0},"dark":{"r":0,"g":0,"b":0,"a":6}}},` +
		`"numbers":{"radius":{"name":"角","light":7,"dark":8}}},"revision":0}`
	if got, err := json.Marshal(file); err != nil || string(got) != want {
		t.Errorf("Get() = %s, %v, want %s", got, err, want)
	}
}
