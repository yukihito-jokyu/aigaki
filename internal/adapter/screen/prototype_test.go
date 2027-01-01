package screen_test

import (
	"errors"
	"reflect"
	"testing"
	"time"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
)

func prototyped() document.Contents {
	contents := everyKind()
	set := func(id document.ElementID, change func(*document.Attributes)) {
		row := contents.Elements[id]
		change(&row.Attributes)
		contents.Elements[id] = row
	}
	contents.Elements["pressed"] = document.Element{Attributes: document.Attributes{Name: "ボタン（押した）", Content: document.Group{}}}
	contents.Pages["parts"] = document.Page{Children: ids{"original", "pressed"}}
	contents.Components["button"] = document.Component{
		Axes:     []document.Axis{{Name: "状態", Options: []string{"通常", "押した"}}},
		Variants: []document.Variant{{Choice: []string{"通常"}, Root: "original"}, {Choice: []string{"押した"}, Root: "pressed"}},
	}
	set("button", func(a *document.Attributes) {
		a.Content = document.Instance{Component: "button", Choice: []string{"通常"}, Hover: []string{"押した"}}
	})
	set("detail", func(a *document.Attributes) {
		a.Content = document.Frame{Mode: document.Dark, Fill: &red, Layout: column(), Scroll: document.ScrollHorizontal}
	})
	set("far", func(a *document.Attributes) { a.Click = goTo("nested") })
	set("logo", func(a *document.Attributes) { a.Click, a.Locked = goTo("detail"), true })
	return contents
}

func TestPrototypeSettingsChangeOneByOne(t *testing.T) {
	frame, other, vertical, still, sideways := document.ElementID("detail"), document.ElementID("nested"), "vertical", "", "horizontal"
	scrolling := func(scroll document.Scroll) func(*document.Attributes) {
		return func(a *document.Attributes) {
			frame := a.Content.(document.Frame)
			frame.Scroll = scroll
			a.Content = frame
		}
	}
	placed := func(choice, hover []string) func(*document.Attributes) {
		return func(a *document.Attributes) {
			a.Content = document.Instance{Component: "button", Choice: choice, Hover: hover}
		}
	}
	acting := func(action document.Action) func(*document.Attributes) {
		return func(a *document.Attributes) { a.Click = action }
	}
	for _, c := range []struct {
		item    string
		changes changes
		want    map[document.ElementID]func(*document.Attributes)
	}{
		{"画面へ移動", changes{"front": {Click: &screen.Click{Frame: &frame, Effect: "instant"}}, "linked": {Click: &screen.Click{Frame: &other, Effect: "fade", Seconds: 0.2}}}, map[document.ElementID]func(*document.Attributes){
			"front":  acting(document.GoTo{Frame: "detail", Transition: document.Transition{Effect: document.Instant}}),
			"linked": acting(document.GoTo{Frame: "nested", Transition: document.Transition{Effect: document.Fade, Duration: 200 * time.Millisecond}}),
		}},
		{"上に重ねて開く", changes{"front": {Click: &screen.Click{Frame: &frame, Overlay: true, Effect: "slide", Seconds: 10}}}, map[document.ElementID]func(*document.Attributes){
			"front": acting(document.GoTo{Frame: "detail", Overlay: true, Transition: document.Transition{Effect: document.Slide, Duration: 10 * time.Second}}),
		}},
		{"重ねた画面を閉じる", changes{"front": {Click: &screen.Click{Effect: "slide", Seconds: 1.1}}}, map[document.ElementID]func(*document.Attributes){
			"front": acting(document.CloseOverlay{Transition: document.Transition{Effect: document.Slide, Duration: 1100 * time.Millisecond}}),
		}},
		{"動作を外す", changes{"far": {NoClick: true}, "linked": {NoClick: true}, "front": {NoClick: true}}, map[document.ElementID]func(*document.Attributes){"far": acting(nil), "linked": acting(nil)}},
		{"ホバーの組み合わせ", changes{"button": {Hover: []string{"通常"}}}, map[document.ElementID]func(*document.Attributes){"button": placed([]string{"通常"}, []string{"通常"})}},
		{"ホバーを外す", changes{"button": {NoHover: true}}, map[document.ElementID]func(*document.Attributes){"button": placed([]string{"通常"}, nil)}},
		{"ホバーのある部品の組み合わせ", changes{"button": {Choice: []string{"押した"}}}, map[document.ElementID]func(*document.Attributes){"button": placed([]string{"押した"}, []string{"押した"})}},
		{"縦のスクロール", changes{"detail": {Scroll: &vertical}, "nested": {Scroll: &vertical}}, map[document.ElementID]func(*document.Attributes){"detail": scrolling(document.ScrollVertical), "nested": scrolling(document.ScrollVertical)}},
		{"横のスクロール", changes{"nested": {Scroll: &sideways}}, map[document.ElementID]func(*document.Attributes){"nested": scrolling(document.ScrollHorizontal)}},
		{"スクロールしない", changes{"detail": {Scroll: &still}}, map[document.ElementID]func(*document.Attributes){"detail": scrolling(document.NoScroll)}},
		{"スクロールするフレームの自動配置", changes{"detail": {NoLayout: true}}, map[document.ElementID]func(*document.Attributes){"detail": func(a *document.Attributes) {
			a.Content = document.Frame{Mode: document.Dark, Fill: &red, Scroll: document.ScrollHorizontal}
		}}},
	} {
		checkEditOf(t, c.item, prototyped,
			func(d *screen.Documents) (int, error) { return d.ChangeElements("file", 0, c.changes, nil) },
			func(want document.Contents) {
				for id, change := range c.want {
					row := want.Elements[id]
					change(&row.Attributes)
					want.Elements[id] = row
				}
			})
	}
}

func TestSecondsAreShownAsTyped(t *testing.T) {
	_, documents := openContents(t, prototyped())
	frame, revision := document.ElementID("detail"), 0
	for hundredths := range 1001 {
		typed := float64(hundredths) / 100
		revision = must[int](t)(documents.ChangeElements("file", revision, changes{
			"front": {Click: &screen.Click{Effect: "fade", Seconds: typed}}, "linked": {Click: &screen.Click{Frame: &frame, Effect: "fade", Seconds: typed}},
		}, nil))
		shown := must[screen.ContentsSnapshot](t)(documents.Get("file")).Document.Elements
		if closes, moves := shown["front"].Click.Seconds, shown["linked"].Click.Seconds; closes != typed || moves != typed {
			t.Errorf("%v 秒と打つと、閉じる動作は %v、移動は %v と出る。直し方: internal/adapter/screen/contents.go の seconds で、ナノ秒の数を 1 回だけ割る。Duration.Seconds は、秒と端数を足すので、最後の桁がずれる", typed, closes, moves)
		}
	}
}

func TestRefusedPrototypeSettingsChangeNothing(t *testing.T) {
	frame, none, box, both := document.ElementID("detail"), document.ElementID("none"), document.ElementID("front"), "both"
	click := func(id document.ElementID, click screen.Click) changes { return changes{id: {Click: &click}} }
	for _, c := range []struct {
		reason  string
		changes changes
		want    error
	}{
		{"もうないフレームへ移動する", click("front", screen.Click{Frame: &none, Effect: "fade"}), document.ErrReference},
		{"フレームでない要素へ移動する", click("far", screen.Click{Frame: &box, Effect: "fade"}), document.ErrType},
		{"知らない見せ方", click("front", screen.Click{Frame: &frame, Effect: "zoom"}), document.ErrValue},
		{"負の時間", click("front", screen.Click{Frame: &frame, Effect: "fade", Seconds: -0.1}), document.ErrValue},
		{"10 秒を超える時間", click("front", screen.Click{Effect: "fade", Seconds: 10.1}), document.ErrValue},
		{"ナノ秒で表せない時間", click("front", screen.Click{Effect: "fade", Seconds: 1e300}), document.ErrValue},
		{"ロック中の要素の動作", changes{"logo": {NoClick: true}}, document.ErrLocked},
		{"登録していないホバー", changes{"button": {Hover: []string{"無効"}}}, document.ErrReference},
		{"部品でない要素のホバー", changes{"front": {Hover: []string{"通常"}}}, document.ErrType},
		{"知らないスクロール", changes{"detail": {Scroll: &both}}, document.ErrValue},
		{"フレームでない要素のスクロール", changes{"group": {Scroll: new(string)}}, document.ErrType},
	} {
		files, documents := openContents(t, prototyped())
		if _, err := documents.ChangeElements("file", 0, c.changes, nil); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", c.reason, err, c.want)
		}
		if got := contentsOf(t, files); !reflect.DeepEqual(got, prototyped()) {
			t.Errorf("%s: 断ったのに、%+v になった", c.reason, got)
		}
	}
}

func TestDeletingALinkedScreenAlsoDropsTheLinksInOneChange(t *testing.T) {
	for _, c := range []struct {
		name           string
		run            func(d *screen.Documents, withLinks bool) (int, error)
		gone, unlinked ids
		pages          map[document.PageID]document.Page
	}{
		{"要素の削除", func(d *screen.Documents, withLinks bool) (int, error) {
			return d.DeleteElements("file", 0, ids{"detail", "button"}, nil, false, withLinks)
		}, ids{"detail", "button"}, ids{"linked", "logo"}, map[document.PageID]document.Page{
			"page": {Children: ids{"screen", "front"}}, "other": {Children: ids{"far", "logo", "ring"}}, "parts": {Children: ids{"original", "pressed"}},
		}},
		{"ページの削除", func(d *screen.Documents, withLinks bool) (int, error) {
			return d.DeletePage("file", 0, "page", withLinks)
		}, ids{"screen", "circle", "rule", "star", "linked", "group", "text", "nested", "photo", "detail", "button", "front"}, ids{"far", "logo"}, map[document.PageID]document.Page{
			"other": {Children: ids{"far", "logo", "ring"}}, "parts": {Children: ids{"original", "pressed"}},
		}},
	} {
		want := prototyped().Elements
		for _, id := range c.unlinked {
			row := want[id]
			row.Click = nil
			want[id] = row
		}
		for _, id := range c.gone {
			delete(want, id)
		}
		files, documents := openContents(t, prototyped())
		if _, err := c.run(documents, false); !errors.Is(err, document.ErrReference) || !reflect.DeepEqual(contentsOf(t, files), prototyped()) {
			t.Errorf("%s: 動作も外してよいことを渡さない削除 = %v, 文書 = %+v", c.name, err, contentsOf(t, files))
		}
		revision := must[int](t)(c.run(documents, true))
		if got := contentsOf(t, files); revision != 1 || !reflect.DeepEqual(got.Elements, want) || !reflect.DeepEqual(got.Pages, c.pages) {
			t.Errorf("%s: 番号 %d の %+v, want 番号 1 の %+v", c.name, revision, got, want)
		}
		undone := must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, prototyped()) {
			t.Errorf("%s: 1 回取り消した後 = %+v, want %+v", c.name, got, prototyped())
		}
		must[screen.Step](t)(documents.Redo("file", undone.Revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got.Elements, want) {
			t.Errorf("%s: やり直した後 = %+v, want %+v", c.name, got.Elements, want)
		}
	}
}
