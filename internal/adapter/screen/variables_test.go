package screen_test

import (
	"errors"
	"math"
	"reflect"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func withVariables() document.Contents {
	contents := laidOut()
	contents.Colors["ink"] = document.Variable[document.Color]{Name: "紺", Light: document.Color{B: 90, A: 255}, Dark: document.Color{B: 200, A: 255}}
	contents.Numbers["size"] = document.Variable[float64]{Name: "角", Light: 4, Dark: 8}
	return contents
}

type binding struct {
	id     document.ElementID
	change screen.ElementChange
	want   document.Content
}

func bindings(color, number document.VariableID) map[string]binding {
	ink, size := &screen.Value[screen.Color]{Variable: &color}, &screen.Value[float64]{Variable: &number}
	fill, length := document.FromVariable[document.Color](color), document.FromVariable[float64](number)
	accent, inked := document.Stroke{Color: document.FromVariable[document.Color]("accent"), Width: 1}, document.Stroke{Color: fill, Width: 1}
	four, points := document.Direct(4.0), make([]document.Vertex, 2)
	spaced := func(change func(*document.Layout)) document.Content {
		layout := column()
		change(layout)
		return document.Frame{Layout: layout}
	}
	return map[string]binding{
		"フレームの塗り":   {"detail", screen.ElementChange{Fill: ink}, document.Frame{Mode: document.Dark, Fill: &fill}},
		"長方形の塗り":    {"linked", screen.ElementChange{Fill: ink}, document.Rectangle{Fill: &fill, Stroke: &accent, Opacity: 60, CornerRadius: four}},
		"楕円の塗り":     {"circle", screen.ElementChange{Fill: ink}, document.Ellipse{Fill: &fill, Opacity: 100}},
		"多角形の塗り":    {"star", screen.ElementChange{Fill: ink}, document.Polygon{Fill: &fill, Stroke: &accent, Opacity: 100, Sides: 5}},
		"パスの塗り":     {"logo", screen.ElementChange{Fill: ink}, document.Path{Fill: &fill, Stroke: &accent, Opacity: 100, Points: points}},
		"合わせた形の塗り":  {"ring", screen.ElementChange{Fill: ink}, ring(&fill, &accent, 100)},
		"文字の色":      {"text", screen.ElementChange{Fill: ink}, document.Text{Text: "注文", Color: fill, FontSize: document.Direct(16.0)}},
		"長方形の線の色":   {"linked", screen.ElementChange{StrokeColor: ink}, document.Rectangle{Fill: &red, Stroke: &inked, Opacity: 60, CornerRadius: four}},
		"楕円の線の色":    {"circle", screen.ElementChange{AddStroke: &screen.Stroke{Width: 1}, StrokeColor: ink}, document.Ellipse{Fill: &red, Stroke: &inked, Opacity: 100}},
		"多角形の線の色":   {"star", screen.ElementChange{StrokeColor: ink}, document.Polygon{Stroke: &inked, Opacity: 100, Sides: 5}},
		"パスの線の色":    {"logo", screen.ElementChange{StrokeColor: ink}, document.Path{Stroke: &inked, Opacity: 100, Points: points}},
		"合わせた形の線の色": {"ring", screen.ElementChange{StrokeColor: ink}, ring(nil, &inked, 100)},
		"直線の色":      {"rule", screen.ElementChange{StrokeColor: ink}, document.Line{Stroke: inked, Opacity: 100}},
		"角丸":        {"linked", screen.ElementChange{CornerRadius: size}, document.Rectangle{Fill: &red, Stroke: &accent, Opacity: 60, CornerRadius: length}},
		"文字の大きさ":    {"text", screen.ElementChange{FontSize: size}, document.Text{Text: "注文", Color: red, FontSize: length}},
		"間隔":        {"nested", screen.ElementChange{Gap: size}, spaced(func(to *document.Layout) { to.Gap = length })},
		"グリッドの行間":   {"nested", screen.ElementChange{RowGap: size}, spaced(func(to *document.Layout) { to.RowGap = length })},
		"上の余白":      {"nested", screen.ElementChange{PadTop: size}, spaced(func(to *document.Layout) { to.Padding.Top = length })},
		"右の余白":      {"nested", screen.ElementChange{PadRight: size}, spaced(func(to *document.Layout) { to.Padding.Right = length })},
		"下の余白":      {"nested", screen.ElementChange{PadBottom: size}, spaced(func(to *document.Layout) { to.Padding.Bottom = length })},
		"左の余白":      {"nested", screen.ElementChange{PadLeft: size}, spaced(func(to *document.Layout) { to.Padding.Left = length })},
	}
}

func assigned(contents document.Contents, bound binding) {
	row := contents.Elements[bound.id]
	row.Content = bound.want
	contents.Elements[bound.id] = row
}

func TestVariablesAreAssignedToEveryColorAndLength(t *testing.T) {
	for item, bound := range bindings("ink", "size") {
		checkEditOf(t, item, withVariables,
			func(d *screen.Documents) (int, error) {
				return d.ChangeElements("file", 0, changes{bound.id: bound.change}, nil)
			},
			func(want document.Contents) { assigned(want, bound) })
	}
	for item, bound := range bindings("size", "ink") {
		refuseVariableEdit(t, "種類が違う"+item, document.ErrType, func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{bound.id: bound.change}, nil)
		})
	}
}

func refuseVariableEdit(t *testing.T, reason string, want error, run func(*screen.Documents) (int, error)) {
	t.Helper()
	files, documents := openContents(t, withVariables())
	must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
	before := contentsOf(t, files)
	if _, err := run(documents); !errors.Is(err, want) {
		t.Errorf("%s: %v, want %v", reason, err, want)
	}
	if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 1 || !reflect.DeepEqual(after.Document.Contents(), before) {
		t.Errorf("%s: 断ったのに、番号 %d の %+v になった", reason, after.Revision, after.Document.Contents())
	}
	must[screen.Step](t)(documents.Undo("file", 1))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, withVariables()) {
		t.Errorf("%s: 断った変更が履歴に残り、1 回取り消した後が %+v になった", reason, got)
	}
}

func TestVariablesAreAddedAndChangedInOneChange(t *testing.T) {
	name, twelve, color := "後", 12.5, screen.Color{R: 1, G: 2, B: 3, A: 4}
	red := document.Color{R: 1, G: 2, B: 3, A: 4}
	added := bindings("new", "size")
	for item, c := range map[string]struct {
		run  func(*screen.Documents) (int, error)
		want func(document.Contents)
	}{
		"色を足す": {func(d *screen.Documents) (int, error) {
			return d.CreateVariable("file", 0, screen.NewVariable{ID: "new", Name: "色1", Color: &color}, nil)
		}, func(want document.Contents) {
			want.Colors["new"] = document.Variable[document.Color]{Name: "色1", Light: red, Dark: red}
		}},
		"数値を足す": {func(d *screen.Documents) (int, error) {
			return d.CreateVariable("file", 0, screen.NewVariable{ID: "new", Name: "数値1", Number: 16}, nil)
		}, func(want document.Contents) {
			want.Numbers["new"] = document.Variable[float64]{Name: "数値1", Light: 16, Dark: 16}
		}},
		"色を足して、複数の要素に割り当てる": {func(d *screen.Documents) (int, error) {
			return d.CreateVariable("file", 0, screen.NewVariable{ID: "new", Name: "色1", Color: &color}, changes{"detail": added["フレームの塗り"].change, "rule": added["直線の色"].change})
		}, func(want document.Contents) {
			want.Colors["new"] = document.Variable[document.Color]{Name: "色1", Light: red, Dark: red}
			assigned(want, added["フレームの塗り"])
			assigned(want, added["直線の色"])
		}},
		"色の名前": {func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "ink", screen.VariableChange{Name: &name})
		}, func(want document.Contents) {
			want.Colors["ink"] = document.Variable[document.Color]{Name: "後", Light: document.Color{B: 90, A: 255}, Dark: document.Color{B: 200, A: 255}}
		}},
		"色のライトの値": {func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "ink", screen.VariableChange{Color: &screen.ModeValues[screen.Color]{Light: &color}})
		}, func(want document.Contents) {
			want.Colors["ink"] = document.Variable[document.Color]{Name: "紺", Light: red, Dark: document.Color{B: 200, A: 255}}
		}},
		"色のダークの値": {func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "ink", screen.VariableChange{Color: &screen.ModeValues[screen.Color]{Dark: &color}})
		}, func(want document.Contents) {
			want.Colors["ink"] = document.Variable[document.Color]{Name: "紺", Light: document.Color{B: 90, A: 255}, Dark: red}
		}},
		"数値の名前": {func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "size", screen.VariableChange{Name: &name})
		}, func(want document.Contents) {
			want.Numbers["size"] = document.Variable[float64]{Name: "後", Light: 4, Dark: 8}
		}},
		"数値のライトの値": {func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "size", screen.VariableChange{Number: &screen.ModeValues[float64]{Light: &twelve}})
		}, func(want document.Contents) {
			want.Numbers["size"] = document.Variable[float64]{Name: "角", Light: 12.5, Dark: 8}
		}},
		"数値のダークの値": {func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "size", screen.VariableChange{Number: &screen.ModeValues[float64]{Dark: &twelve}})
		}, func(want document.Contents) {
			want.Numbers["size"] = document.Variable[float64]{Name: "角", Light: 4, Dark: 12.5}
		}},
		"使っていない色を消す": {func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 0, "ink", nil)
		}, func(want document.Contents) { delete(want.Colors, "ink") }},
		"使っていない数値を消す": {func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 0, "size", nil)
		}, func(want document.Contents) { delete(want.Numbers, "size") }},
	} {
		checkEditOf(t, item, withVariables, c.run, c.want)
	}
}

func change(contents document.Contents, id document.ElementID, change func(*document.Element)) {
	row := contents.Elements[id]
	change(&row)
	contents.Elements[id] = row
}

func TestVariablesInUseAreReplacedByTheirValuesInOneChange(t *testing.T) {
	ink, size := document.FromVariable[document.Color]("ink"), document.FromVariable[float64]("size")
	night, day, eight, four := document.Direct(document.Color{B: 200, A: 255}), document.Direct(document.Color{B: 90, A: 255}), document.Direct(8.0), document.Direct(4.0)
	written := func(letters, height document.Value[float64]) document.Text {
		return document.Text{Text: "注文", Color: red, FontSize: letters, LineHeight: &height}
	}
	accent := document.Stroke{Color: document.FromVariable[document.Color]("accent"), Width: 1}
	used := func() document.Contents {
		contents := withVariables()
		change(contents, "far", func(row *document.Element) { row.Content = document.Rectangle{Fill: &ink, CornerRadius: size} })
		change(contents, "part", func(row *document.Element) { row.Content = document.Rectangle{Fill: &ink, Stroke: &accent} })
		change(contents, "front", func(row *document.Element) { row.Content, row.Hidden = document.Rectangle{Fill: &ink}, true })
		change(contents, "text", func(row *document.Element) { row.Content = written(size, size) })
		change(contents, "nested", func(row *document.Element) {
			layout := column()
			layout.Gap, layout.Padding.Left = size, size
			row.Content, row.Locked = document.Frame{Layout: layout}, true
		})
		return contents
	}
	light, dark := screen.VariableUse{Mode: "light"}, screen.VariableUse{Mode: "dark"}
	checkEditOf(t, "色", used, func(d *screen.Documents) (int, error) {
		return d.DeleteVariable("file", 0, "ink", map[document.ElementID]screen.VariableUse{"far": dark, "part": light, "front": light})
	}, func(want document.Contents) {
		delete(want.Colors, "ink")
		change(want, "far", func(row *document.Element) { row.Content = document.Rectangle{Fill: &night, CornerRadius: size} })
		change(want, "part", func(row *document.Element) { row.Content = document.Rectangle{Fill: &day, Stroke: &accent} })
		change(want, "front", func(row *document.Element) { row.Content = document.Rectangle{Fill: &day} })
	})
	checkEditOf(t, "数値と、文字の幅と高さ", used, func(d *screen.Documents) (int, error) {
		sized := screen.VariableUse{Mode: "dark", Size: &screen.Size{Width: 12.5, Height: 9}}
		return d.DeleteVariable("file", 0, "size", map[document.ElementID]screen.VariableUse{"far": sized, "text": sized, "nested": light})
	}, func(want document.Contents) {
		delete(want.Numbers, "size")
		change(want, "far", func(row *document.Element) { row.Content = document.Rectangle{Fill: &ink, CornerRadius: eight} })
		change(want, "text", func(row *document.Element) { row.Content, row.Width, row.Height = written(eight, eight), 12.5, 9 })
		change(want, "nested", func(row *document.Element) {
			layout := column()
			layout.Gap, layout.Padding.Left = four, four
			row.Content = document.Frame{Layout: layout}
		})
	})
}

func TestVariablesAreNotDeletedWhileAnyUseIsLeft(t *testing.T) {
	refuse := func(item string, variable document.VariableID, id document.ElementID, content document.Content, more document.Attributes) {
		used := withVariables()
		row := used.Elements[id]
		row.Content, row.Hidden, row.Locked = content, more.Hidden, more.Locked
		used.Elements[id] = row
		files, documents := openContents(t, used)
		others := map[document.ElementID]screen.VariableUse{"screen": {Mode: "light"}}
		if _, err := documents.DeleteVariable("file", 0, variable, others); !errors.Is(err, document.ErrReference) || !reflect.DeepEqual(contentsOf(t, files), used) {
			t.Errorf("%s: %v, want %v。その後は %+v", item, err, document.ErrReference, contentsOf(t, files))
		}
	}
	for item, bound := range bindings("ink", "size") {
		variable := document.VariableID("size")
		if bound.change.Fill != nil || bound.change.StrokeColor != nil {
			variable = "ink"
		}
		refuse(item, variable, bound.id, bound.want, document.Attributes{})
	}
	size, ink := document.FromVariable[float64]("size"), document.FromVariable[document.Color]("ink")
	painted := document.Rectangle{Fill: &ink}
	refuse("文字の行間", "size", "text", document.Text{Text: "注文", Color: red, FontSize: document.Direct(16.0), LineHeight: &size}, document.Attributes{})
	refuse("ほかのページ", "ink", "far", painted, document.Attributes{})
	refuse("原本の中", "ink", "part", painted, document.Attributes{})
	refuse("非表示", "ink", "front", painted, document.Attributes{Hidden: true})
	refuse("ロック中", "ink", "front", painted, document.Attributes{Locked: true})
}

func TestRefusedVariableEditsChangeNothing(t *testing.T) {
	name, broken, one, color := "後", math.NaN(), 1.0, screen.Color{}
	colors, number := screen.ModeValues[screen.Color]{Light: &color}, screen.ModeValues[float64]{Light: &one}
	change := func(id document.VariableID, change screen.VariableChange) func(*screen.Documents) (int, error) {
		return func(d *screen.Documents) (int, error) { return d.ChangeVariable("file", 1, id, change) }
	}
	create := func(variable screen.NewVariable, changes changes) func(*screen.Documents) (int, error) {
		return func(d *screen.Documents) (int, error) { return d.CreateVariable("file", 1, variable, changes) }
	}
	for reason, c := range map[string]struct {
		want error
		run  func(*screen.Documents) (int, error)
	}{
		"ない変数の名前":         {document.ErrNotFound, change("none", screen.VariableChange{Name: &name})},
		"ない変数の色":          {document.ErrNotFound, change("none", screen.VariableChange{Color: &colors})},
		"ない変数の数":          {document.ErrNotFound, change("none", screen.VariableChange{Number: &number})},
		"色の変数に数":          {document.ErrNotFound, change("ink", screen.VariableChange{Number: &number})},
		"数値の変数に色":         {document.ErrNotFound, change("size", screen.VariableChange{Color: &colors})},
		"色の変数に色と数":        {document.ErrNotFound, change("ink", screen.VariableChange{Color: &colors, Number: &number})},
		"数値の変数に色と数":       {document.ErrNotFound, change("size", screen.VariableChange{Color: &colors, Number: &number})},
		"有限でないライトの数":      {document.ErrValue, change("size", screen.VariableChange{Number: &screen.ModeValues[float64]{Light: &broken}})},
		"有限でないダークの数":      {document.ErrValue, change("size", screen.VariableChange{Number: &screen.ModeValues[float64]{Dark: &broken}})},
		"色の変数と同じ識別子の色":    {document.ErrDuplicateID, create(screen.NewVariable{ID: "ink", Color: &color}, nil)},
		"数値の変数と同じ識別子の数":   {document.ErrDuplicateID, create(screen.NewVariable{ID: "size"}, nil)},
		"数値の変数と同じ識別子の色":   {document.ErrDuplicateID, create(screen.NewVariable{ID: "size", Color: &color}, nil)},
		"色の変数と同じ識別子の数":    {document.ErrDuplicateID, create(screen.NewVariable{ID: "ink"}, nil)},
		"識別子のない変数":        {document.ErrValue, create(screen.NewVariable{Color: &color}, nil)},
		"割り当てる要素の 1 つがない": {document.ErrNotFound, create(screen.NewVariable{ID: "new", Color: &color}, changes{"rule": bindings("new", "")["直線の色"].change, "none": {}})},
		"古い番号で足す": {session.ErrRevisionConflict, func(d *screen.Documents) (int, error) {
			return d.CreateVariable("file", 0, screen.NewVariable{ID: "new"}, nil)
		}},
		"ない変数を消す": {document.ErrNotFound, func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 1, "none", nil)
		}},
		"古い番号で消す": {session.ErrRevisionConflict, func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 0, "ink", nil)
		}},
		"ない要素の変数を置き換える": {document.ErrNotFound, func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 1, "ink", map[document.ElementID]screen.VariableUse{"screen": {Mode: "light"}, "none": {Mode: "light"}})
		}},
		"どちらのモードの値かを決めずに置き換える": {document.ErrValue, func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 1, "ink", map[document.ElementID]screen.VariableUse{"screen": {}})
		}},
		"古い番号で変える": {session.ErrRevisionConflict, func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "ink", screen.VariableChange{Name: &name})
		}},
	} {
		refuseVariableEdit(t, reason, c.want, c.run)
	}
}
