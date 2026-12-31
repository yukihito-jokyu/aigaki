package designfile_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
)

type images map[document.AssetID][]byte

func (i images) open(id document.AssetID) (io.ReadCloser, error) {
	content, found := i[id]
	if !found {
		return nil, fmt.Errorf("画像 %q: %w", id, os.ErrNotExist)
	}
	return io.NopCloser(bytes.NewReader(content)), nil
}

func snapshot(t testing.TB, contents document.Contents, revision int) session.Snapshot {
	t.Helper()
	doc, err := document.New(contents)
	if err != nil {
		t.Fatal(err)
	}
	return session.Snapshot{Document: doc, Revision: revision}
}

func write(t testing.TB, path string, version session.Snapshot, originals images) {
	t.Helper()
	if err := designfile.Write(path, version, originals.open); err != nil {
		t.Fatal(err)
	}
}

func opened[T any](path string, read func(*designfile.Opened) (T, error)) (T, error) {
	file, err := designfile.Open(path)
	if err != nil {
		var none T
		return none, err
	}
	defer file.Close()
	return read(file)
}

func image(path string, id document.AssetID, kind document.AssetType) ([]byte, error) {
	return opened(path, func(file *designfile.Opened) ([]byte, error) { return designfile.ReadImage(file, id, kind) })
}

func holds(t testing.TB, path string, want session.Snapshot, originals images) {
	t.Helper()
	got, err := opened(path, designfile.Read)
	if err != nil {
		t.Fatal(err)
	}
	if got.Revision != want.Revision || !reflect.DeepEqual(got.Document.Contents(), want.Document.Contents()) {
		t.Fatalf("読んだ文書が違う\n got %d %+v\nwant %d %+v", got.Revision, got.Document.Contents(), want.Revision, want.Document.Contents())
	}
	for id, asset := range want.Document.Contents().Assets {
		content, err := image(path, id, asset.Type)
		if err != nil || !bytes.Equal(content, originals[id]) {
			t.Fatalf("画像 %q が元データと違う: %d バイト, %v", id, len(content), err)
		}
	}
}

func alone(t testing.TB, path string) {
	t.Helper()
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != filepath.Base(path) {
		t.Errorf("本体のほかにファイルが残った: %v", entries)
	}
}

// 中身の CRC-32 が 0 になる 4 バイト。
var zeroCRC = []byte{0x9d, 0x0a, 0xd9, 0x6d}

func sample() (document.Contents, images) {
	lineHeight := document.Direct(24.0)
	brand := document.FromVariable[document.Color]("brand")
	link := func(id document.ElementID) document.Action {
		return document.GoTo{Frame: id, Overlay: true, Transition: document.Transition{Effect: document.Slide, Duration: 300 * time.Millisecond}}
	}
	element := func(name string, content document.Content, children ...document.ElementID) document.Element {
		return document.Element{Attributes: document.Attributes{Name: name, X: 1.5, Y: -2, Width: 390, Height: 844, Content: content}, Children: children}
	}
	red := document.Stroke{Color: document.Direct(document.Color{R: 255, A: 128}), Width: 3}
	open := element("開く", document.Rectangle{Fill: &brand, Stroke: &red, Opacity: 12.5, CornerRadius: document.FromVariable[float64]("radius")})
	open.Click = link("settings")
	open.Children = []document.ElementID{"badge"}
	circle := element("丸", document.Ellipse{Stroke: &red, Opacity: 0})
	circle.Click = document.CloseOverlay{Transition: document.Transition{Effect: document.Fade, Duration: 200 * time.Millisecond}}
	settings := element("画面", document.Frame{Mode: document.Light, Layout: &document.Layout{
		Direction: document.Grid,
		Wrap:      true,
		Columns:   3,
		Padding:   document.Padding{Top: document.Direct(1.0), Right: document.Direct(2.0), Bottom: document.Direct(3.0), Left: document.FromVariable[float64]("radius")},
		Gap:       document.Direct(4.0),
		RowGap:    document.FromVariable[float64]("radius"),
	}, Scroll: document.ScrollVertical}, "title2")
	settings.WidthBy, settings.HeightBy = document.HugContent, document.HugContent
	title2 := element("見出し", document.Text{Text: "設定", FontSize: document.Direct(16.0)})
	title2.WidthBy = document.FillParent
	return document.Contents{
		ID:       "file",
		Settings: document.Settings{Name: "注文画面", Mode: document.Light, PageOrder: []document.PageID{"page2", "page1"}},
		Pages: map[document.PageID]document.Page{
			"page1": {Name: "設定", Mode: document.Dark, Children: []document.ElementID{"settings", "normal"}},
			"page2": {Name: "ログイン", Children: []document.ElementID{"login", "button", "disabled"}},
		},
		Elements: map[document.ElementID]document.Element{
			"login":    element("画面", document.Frame{Fill: &brand}, "title1", "group"),
			"title1":   element("見出し", document.Text{Text: "ログイン", FontSize: document.Direct(16.0), Font: "HiraginoSans-W6", LineHeight: &lineHeight, Align: document.AlignCenter, AutoWidth: true}),
			"group":    element("まとまり", document.Group{}, "photo1", "photo2", "open", "circle", "rule", "star", "straight", "curved", "ring"),
			"photo1":   element("写真", document.Image{Asset: "png", File: "写真.png"}),
			"photo2":   element("写真", document.Image{Asset: "jpeg"}),
			"open":     open,
			"circle":   circle,
			"rule":     element("罫線", document.Line{Stroke: document.Stroke{Color: brand, Width: 1.5}, Opacity: 100, Rising: true}),
			"star":     element("星", document.Polygon{Fill: &brand, Opacity: 100, Sides: 5}),
			"badge":    element("印", document.Text{Text: "新着", FontSize: document.Direct(12.0)}),
			"straight": element("開いた線", document.Path{Stroke: &red, Opacity: 100, Points: []document.Vertex{{}, {X: 2.5, Y: 4}}}),
			"curved": element("閉じた図形", document.Path{Fill: &brand, Opacity: 50, Closed: true, Points: []document.Vertex{
				{X: 1, Before: &document.Point{X: 1, Y: 2}}, {X: 9, After: &document.Point{X: 9, Y: 2}},
				{X: 5, Y: 6, Before: &document.Point{X: 7, Y: 6}, After: &document.Point{X: 3, Y: 6}, Smooth: true},
			}}),
			"ring": element("合わせた形", document.Combined{
				Fill: &brand, Stroke: &red, Opacity: 50, Drawn: document.Size{Width: 390, Height: 400},
				Outline: [][]document.Vertex{
					{{X: 1, Before: &document.Point{X: 1, Y: 2}}, {X: 9, After: &document.Point{X: 9, Y: 2}}, {X: 5, Y: 6}},
					{{X: 3, Y: 1}, {X: 4, Y: 3}, {X: 5, Y: 1}},
				},
				Back:  document.Source{Name: "開く", X: 1.5, Y: -2, Width: 390, Height: 844, Shape: open.Content.(document.Shape)},
				Front: document.Source{Name: "丸", Width: 3, Height: 4, Shape: document.Ellipse{Fill: &brand, Opacity: 0}},
			}),
			"button":   element("ボタン", document.Instance{Component: "button", Choice: []string{"通常"}, Hover: []string{"無効"}, Texts: map[document.TextRole]string{"label": "保存", "note": "役割のない文字"}}),
			"settings": settings,
			"title2":   title2,
			"normal":   element("原本", document.Group{}, "panel"),
			"panel":    element("面", document.Frame{}, "label", "note"),
			"note":     element("説明", document.Text{Text: "ボタンの説明"}),
			"label":    element("文言", document.Text{Text: "ボタン", Role: "label", Color: brand}),
			"disabled": element("原本", document.Group{}),
		},
		Components: map[document.ComponentID]document.Component{"button": {
			Axes:     []document.Axis{{Name: "状態", Options: []string{"通常", "無効"}}},
			Variants: []document.Variant{{Choice: []string{"通常"}, Root: "normal"}, {Choice: []string{"無効"}, Root: "disabled"}},
		}},
		Colors:  map[document.VariableID]document.Variable[document.Color]{"brand": {Name: "color.primary", Light: document.Color{G: 128, A: 255}, Dark: document.Color{R: 255, A: 255}}},
		Numbers: map[document.VariableID]document.Variable[float64]{"radius": {Name: "radius", Light: 4, Dark: 8}},
		Assets: map[document.AssetID]document.Asset{
			"png":  {Type: document.PNG, Width: 20, Height: 10},
			"jpeg": {Type: document.JPEG, Width: 30, Height: 40},
		},
	}, images{"png": bytes.Repeat([]byte("PNG の元データ"), 20), "jpeg": zeroCRC}
}

type maker struct {
	*rand.Rand
	document.Contents
	images images
	next   int
	colors []document.VariableID
	number []document.VariableID
	asset  []document.AssetID
	frames []document.ElementID
	placed []document.ElementID
}

func one[T any](m *maker, values ...T) T {
	return values[m.IntN(len(values))]
}

func (m *maker) text() string {
	return one(m, "", "見出し", "\x00\x01\x1f\x7f", "\u2028\u2029\ufeff\ufffd", "<&>\"\\/\r\n\t", "e\u0301 と é", "👩‍👩‍👧", "\U0010ffff", "null", fmt.Sprint(m.Uint64()))
}

func (m *maker) id() string {
	m.next++
	return fmt.Sprintf("%s-%d", one(m, "id", "../..", "/絶対", `a\b`, "a b%2F", "null", ".", "改\n行"), m.next)
}

func (m *maker) size() float64 {
	return one(m, 0, 0.1+0.2, 1.0/3, math.SmallestNonzeroFloat64, math.MaxFloat64, 1<<53+2, 390, m.Float64(), m.ExpFloat64()*1e6)
}

func (m *maker) color() document.Color {
	c := m.Uint32()
	return document.Color{R: uint8(c), G: uint8(c >> 8), B: uint8(c >> 16), A: uint8(c >> 24)}
}

func (m *maker) paint() document.Value[document.Color] {
	if len(m.colors) > 0 && m.IntN(2) == 0 {
		return document.FromVariable[document.Color](one(m, m.colors...))
	}
	return document.Direct(m.color())
}

func (m *maker) fill() *document.Value[document.Color] {
	if m.IntN(3) == 0 {
		return nil
	}
	fill := m.paint()
	return &fill
}

func (m *maker) stroke() *document.Stroke {
	if m.IntN(3) == 0 {
		return nil
	}
	return &document.Stroke{Color: m.paint(), Width: m.size()}
}

func (m *maker) opacity() float64 {
	return one(m, 0, 100, 0.1+0.2, 100*m.Float64())
}

func (m *maker) length() document.Value[float64] {
	if len(m.number) > 0 && m.IntN(2) == 0 {
		return document.FromVariable[float64](one(m, m.number...))
	}
	return document.Direct(m.size())
}

func (m *maker) points() []document.Vertex {
	points := make([]document.Vertex, 2+m.IntN(4))
	handle := func() *document.Point {
		if m.IntN(2) == 0 {
			return nil
		}
		return &document.Point{X: -m.size(), Y: m.size()}
	}
	for i := range points {
		points[i] = document.Vertex{X: m.size(), Y: -m.size(), Before: handle(), After: handle(), Smooth: m.IntN(2) == 0}
	}
	return points
}

func (m *maker) combined(depth int) document.Combined {
	made := document.Combined{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), Drawn: document.Size{Width: 1 + m.size(), Height: 1 + m.size()}}
	for range 1 + m.IntN(3) {
		made.Outline = append(made.Outline, m.points())
	}
	for _, from := range []*document.Source{&made.Back, &made.Front} {
		shapes := []document.Shape{
			document.Rectangle{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), CornerRadius: m.length()},
			document.Ellipse{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity()},
			document.Polygon{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), Sides: 3 + m.IntN(58)},
			document.Path{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), Points: m.points(), Closed: true},
		}
		if depth > 0 {
			shapes = append(shapes, m.combined(depth-1))
		}
		*from = document.Source{Name: m.text(), X: -m.size(), Y: m.size(), Width: m.size(), Height: m.size(), Shape: one(m, shapes...)}
	}
	return made
}

func (m *maker) lineHeight() *document.Value[float64] {
	if m.IntN(3) == 0 {
		return nil
	}
	height := m.length()
	return &height
}

func (m *maker) layout() *document.Layout {
	if m.IntN(2) == 0 {
		return nil
	}
	return &document.Layout{
		Direction: one(m, document.Vertical, document.Horizontal, document.Grid),
		Wrap:      m.IntN(2) == 0,
		Columns:   1 + m.IntN(4),
		Padding:   document.Padding{Top: m.length(), Right: m.length(), Bottom: m.length(), Left: m.length()},
		Gap:       m.length(),
		RowGap:    m.length(),
	}
}

func (m *maker) sizing(frame *document.Element) {
	if m.IntN(2) == 0 {
		frame.WidthBy = document.HugContent
		return
	}
	for _, id := range frame.Children {
		child := m.Elements[id]
		if _, shape := child.Content.(document.Rectangle); shape {
			child.WidthBy, child.HeightBy = one(m, document.Fixed, document.FillParent), one(m, document.Fixed, document.FillParent)
			m.Elements[id] = child
		}
	}
}

func (m *maker) mode() document.Mode {
	return one(m, document.Inherit, document.Light, document.Dark)
}

func (m *maker) children(count, depth int, component document.ComponentID) []document.ElementID {
	var ids []document.ElementID
	for range count {
		ids = append(ids, m.element(depth, component))
	}
	return ids
}

func (m *maker) element(depth int, component document.ComponentID) document.ElementID {
	id := document.ElementID(m.id())
	e := document.Element{Attributes: document.Attributes{
		Name: m.text(), X: -m.size(), Y: m.size(), Width: m.size(), Height: m.size(),
		Hidden: m.IntN(2) == 0, Locked: m.IntN(2) == 0,
	}}
	kinds := []document.Content{
		document.Frame{Mode: m.mode(), Fill: m.fill(), Layout: m.layout(), Scroll: one(m, document.NoScroll, document.ScrollVertical, document.ScrollHorizontal)},
		document.Group{},
		document.Rectangle{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), CornerRadius: m.length()},
		document.Ellipse{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity()},
		document.Line{Stroke: document.Stroke{Color: m.paint(), Width: m.size()}, Opacity: m.opacity(), Rising: m.IntN(2) == 0},
		document.Polygon{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), Sides: 3 + m.IntN(58)},
		document.Path{Fill: m.fill(), Stroke: m.stroke(), Opacity: m.opacity(), Points: m.points(), Closed: m.IntN(2) == 0},
		m.combined(2),
		document.Text{Text: m.text(), Role: document.TextRole(m.text()), Color: m.paint(), FontSize: m.length(), Font: m.text(),
			LineHeight: m.lineHeight(), Align: one(m, document.AlignLeft, document.AlignCenter, document.AlignRight), AutoWidth: m.IntN(2) == 0},
	}
	if len(m.asset) > 0 {
		kinds = append(kinds, document.Image{Asset: one(m, m.asset...), File: m.text()})
	}
	if component == "" && len(m.Components) > 0 {
		id := one(m, slices.Sorted(maps.Keys(m.Components))...)
		instance := document.Instance{Component: id, Choice: one(m, m.Components[id].Variants...).Choice, Texts: map[document.TextRole]string{"文言": m.text()}}
		if m.IntN(2) == 0 {
			instance.Hover = one(m, m.Components[id].Variants...).Choice
		}
		kinds = append(kinds, instance)
	}
	e.Content = one(m, kinds...)
	switch content := e.Content.(type) {
	case document.Frame:
		m.frames = append(m.frames, id)
		e.Children = m.children(m.IntN(4)*min(depth, 1), depth-1, component)
		if content.Layout != nil {
			m.sizing(&e)
		}
	case document.Group, document.Rectangle, document.Ellipse, document.Polygon:
		e.Children = m.children(m.IntN(4)*min(depth, 1), depth-1, component)
	}
	m.Elements[id] = e
	m.placed = append(m.placed, id)
	return id
}

func random(seed uint64) (document.Contents, images) {
	m := &maker{Rand: rand.New(rand.NewPCG(seed, 9)), images: images{}}
	m.Contents = document.Contents{
		ID:         "file",
		Settings:   document.Settings{Name: m.text(), Mode: one(m, document.Light, document.Dark)},
		Pages:      map[document.PageID]document.Page{},
		Elements:   map[document.ElementID]document.Element{},
		Components: map[document.ComponentID]document.Component{},
		Colors:     map[document.VariableID]document.Variable[document.Color]{},
		Numbers:    map[document.VariableID]document.Variable[float64]{},
		Assets:     map[document.AssetID]document.Asset{},
	}
	for range m.IntN(3) {
		id := document.VariableID(m.id())
		m.Colors[id] = document.Variable[document.Color]{Name: m.text(), Light: m.color(), Dark: m.color()}
		m.colors = append(m.colors, id)
	}
	for range m.IntN(3) {
		id := document.VariableID(m.id())
		m.Numbers[id] = document.Variable[float64]{Name: m.text(), Light: m.size(), Dark: m.size()}
		m.number = append(m.number, id)
	}
	for range m.IntN(3) {
		id := document.AssetID(m.id())
		m.Assets[id] = document.Asset{Type: one(m, document.PNG, document.JPEG), Width: 1 + m.IntN(math.MaxInt), Height: 1 + m.IntN(5000)}
		content := make([]byte, m.IntN(2000))
		for i := range content {
			content[i] = byte(m.Uint32())
		}
		m.images[id] = one(m, content, zeroCRC)
		m.asset = append(m.asset, id)
	}
	var originals []document.ElementID
	for range m.IntN(3) {
		id := document.ComponentID(m.id())
		root, label := document.ElementID(m.id()), document.ElementID(m.id())
		m.Elements[label] = document.Element{Attributes: document.Attributes{Content: document.Text{Role: "文言"}}}
		m.Elements[root] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: append(m.children(m.IntN(3), 1, id), label)}
		component := document.Component{Variants: []document.Variant{{Root: root}}}
		if m.IntN(2) == 0 {
			component.Axes = []document.Axis{{Name: m.text(), Options: []string{"", "\x00", "b"}}, {Name: "空", Options: []string{"x"}}}
			other := document.ElementID(m.id())
			m.Elements[other] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: m.children(1, 1, id)}
			component.Variants = []document.Variant{{Choice: []string{"", "x"}, Root: root}, {Choice: []string{"\x00", "x"}, Root: other}}
		}
		m.Components[id] = component
		for _, variant := range component.Variants {
			originals = append(originals, variant.Root)
		}
	}
	for range 1 + m.IntN(3) {
		id := document.PageID(m.id())
		m.Settings.PageOrder = append(m.Settings.PageOrder, id)
		m.Pages[id] = document.Page{Name: m.text(), Mode: m.mode(), Children: append(m.children(m.IntN(5), 3, ""), originals...)}
		originals = nil
	}
	for _, id := range m.placed {
		transition := document.Transition{Effect: one(m, document.Instant, document.Fade, document.Slide), Duration: time.Duration(m.Int64N(int64(document.LongestTransition) + 1))}
		actions := []document.Action{nil, document.CloseOverlay{Transition: transition}}
		if len(m.frames) > 0 {
			actions = append(actions, document.GoTo{Frame: one(m, m.frames...), Overlay: m.IntN(2) == 0, Transition: transition})
		}
		e := m.Elements[id]
		e.Click = one(m, actions...)
		m.Elements[id] = e
	}
	return m.Contents, m.images
}

type entry struct {
	header  zip.FileHeader
	content []byte
}

func unpack(t testing.TB, path string) []entry {
	t.Helper()
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	var entries []entry
	for _, f := range r.File {
		content, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		all, err := io.ReadAll(content)
		if err = errors.Join(err, content.Close()); err != nil {
			t.Fatal(err)
		}
		entries = append(entries, entry{f.FileHeader, all})
	}
	return entries
}

func pack(t testing.TB, path string, entries []entry) {
	t.Helper()
	var packed bytes.Buffer
	w := zip.NewWriter(&packed)
	for _, e := range entries {
		to, err := w.CreateHeader(&zip.FileHeader{Name: e.header.Name, Method: e.header.Method, Comment: e.header.Comment})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := to.Write(e.content); err != nil {
			t.Fatal(err)
		}
	}
	if err := errors.Join(w.Close(), os.WriteFile(path, packed.Bytes(), 0o600)); err != nil {
		t.Fatal(err)
	}
}
