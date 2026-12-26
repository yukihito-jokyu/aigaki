package screen_test

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func must[T any](t *testing.T) func(T, error) T {
	return func(value T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
}

func openPage(t *testing.T, elements map[document.ElementID]document.Element, children ...document.ElementID) (*session.Session, *screen.Documents) {
	t.Helper()
	files := session.New(func(session.Change) {})
	must[session.Snapshot](t)(files.Open(document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light, PageOrder: []document.PageID{"page"}},
		Pages:    map[document.PageID]document.Page{"page": {Children: children}},
		Elements: elements,
	}, 0))
	return files, screen.NewDocuments(files, nil, nil)
}

func contentsOf(t *testing.T, files *session.Session) document.Contents {
	t.Helper()
	return must[session.Snapshot](t)(files.Get("file")).Document.Contents()
}

func TestNewFrameIsPlacedInFrontAndUndoneOnce(t *testing.T) {
	old := map[document.ElementID]document.Element{"old": {Attributes: document.Attributes{Content: document.Frame{}}}}
	files, documents := openPage(t, old, "old")
	revision := must[int](t)(documents.CreateFrame("file", 0, screen.NewFrame{ID: "new", Page: "page", Name: "画面1", X: -10, Y: 20, Width: 390, Height: 844}))
	if revision != 1 {
		t.Errorf("変更番号 = %d, want 1", revision)
	}

	white := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255})
	want := document.Attributes{Name: "画面1", X: -10, Y: 20, Width: 390, Height: 844, Content: document.Frame{Fill: &white}}
	placed := contentsOf(t, files)
	if got := placed.Elements["new"].Attributes; !reflect.DeepEqual(got, want) {
		t.Errorf("置いたフレーム = %+v, want %+v", got, want)
	}
	if got := placed.Pages["page"].Children; !slices.Equal(got, []document.ElementID{"old", "new"}) {
		t.Errorf("重なりの順 = %v。新しいフレームが一番手前にない", got)
	}

	if _, err := documents.Undo("file", revision); err != nil {
		t.Fatal(err)
	}
	if got := contentsOf(t, files).Elements; !reflect.DeepEqual(got, old) {
		t.Errorf("1 回取り消した後の要素 = %+v, want %+v", got, old)
	}
}

func TestFrameChangeKeepsEverythingElse(t *testing.T) {
	before := document.Direct(document.Color{R: 1, G: 2, B: 3, A: 4})
	after := document.Direct(document.Color{R: 5, G: 6, B: 7, A: 8})
	frame := func(change func(*document.Attributes)) document.Attributes {
		attributes := document.Attributes{
			Name: "前", X: 1, Y: 2, Width: 100, Height: 200,
			Click:   document.GoTo{Frame: "frame", Transition: document.Transition{Effect: document.Instant}},
			Content: document.Frame{Mode: document.Dark, Fill: &before},
		}
		change(&attributes)
		return attributes
	}
	name, width, height := "後", 0.0, 12.5
	for _, c := range []struct {
		item   string
		change screen.FrameChange
		want   document.Attributes
	}{
		{"名前", screen.FrameChange{Name: &name}, frame(func(a *document.Attributes) { a.Name = "後" })},
		{"幅", screen.FrameChange{Width: &width}, frame(func(a *document.Attributes) { a.Width = 0 })},
		{"高さ", screen.FrameChange{Height: &height}, frame(func(a *document.Attributes) { a.Height = 12.5 })},
		{"背景色", screen.FrameChange{Fill: &screen.Color{R: 5, G: 6, B: 7, A: 8}}, frame(func(a *document.Attributes) {
			a.Content = document.Frame{Mode: document.Dark, Fill: &after}
		})},
	} {
		inside := document.Element{Attributes: document.Attributes{X: 10, Y: 20, Width: 80, Height: 160, Content: document.Rectangle{}}}
		original := map[document.ElementID]document.Element{
			"frame":  {Attributes: frame(func(*document.Attributes) {}), Children: []document.ElementID{"inside"}},
			"inside": inside,
		}
		files, documents := openPage(t, original, "frame")
		revision := must[int](t)(documents.ChangeFrame("file", 0, "frame", c.change))
		changed := contentsOf(t, files).Elements
		if got := changed["frame"].Attributes; !reflect.DeepEqual(got, c.want) {
			t.Errorf("%sを変えたフレーム = %+v, want %+v", c.item, got, c.want)
		}
		if got := changed["inside"]; !reflect.DeepEqual(got, inside) {
			t.Errorf("%sを変えたら、中の要素が %+v になった, want %+v", c.item, got, inside)
		}
		if _, err := documents.Undo("file", revision); err != nil {
			t.Fatal(err)
		}
		if got := contentsOf(t, files).Elements; !reflect.DeepEqual(got, original) {
			t.Errorf("%sの変更を 1 回取り消した後 = %+v, want %+v", c.item, got, original)
		}
	}
}

func TestRefusedFrameEditChangesNothing(t *testing.T) {
	elements := map[document.ElementID]document.Element{
		"frame":  {Attributes: document.Attributes{Name: "前", Content: document.Frame{}}},
		"locked": {Attributes: document.Attributes{Locked: true, Content: document.Frame{}}},
		"shape":  {Attributes: document.Attributes{Content: document.Rectangle{}}},
	}
	name, negative := "後", -1.0
	rename := screen.FrameChange{Name: &name}
	for _, c := range []struct {
		reason string
		run    func(*screen.Documents) (int, error)
		want   error
	}{
		{"古い番号で変える", func(d *screen.Documents) (int, error) { return d.ChangeFrame("file", 0, "frame", rename) }, session.ErrRevisionConflict},
		{"古い番号で置く", func(d *screen.Documents) (int, error) {
			return d.CreateFrame("file", 0, screen.NewFrame{ID: "new", Page: "page"})
		}, session.ErrRevisionConflict},
		{"ロック中である", func(d *screen.Documents) (int, error) { return d.ChangeFrame("file", 1, "locked", rename) }, document.ErrLocked},
		{"フレームではない", func(d *screen.Documents) (int, error) { return d.ChangeFrame("file", 1, "shape", rename) }, document.ErrType},
		{"フレームがない", func(d *screen.Documents) (int, error) { return d.ChangeFrame("file", 1, "none", rename) }, document.ErrNotFound},
		{"大きさが負である", func(d *screen.Documents) (int, error) {
			return d.ChangeFrame("file", 1, "frame", screen.FrameChange{Width: &negative})
		}, document.ErrValue},
		{"ファイルを開いていない", func(d *screen.Documents) (int, error) { return d.ChangeFrame("closed", 1, "frame", rename) }, session.ErrNotOpen},
	} {
		files, documents := openPage(t, elements, "frame", "locked", "shape")
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", c.reason, err, c.want)
		}
		if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 1 || !reflect.DeepEqual(after.Document.Contents(), before) {
			t.Errorf("%s: 断ったのに、番号 %d の %+v になった", c.reason, after.Revision, after.Document.Contents())
		}
	}
}
