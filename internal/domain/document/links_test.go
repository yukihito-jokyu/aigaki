package document_test

import (
	"errors"
	"math"
	"reflect"
	"testing"
	"time"

	"aigaki/internal/domain/document"
)

func linked() document.Contents {
	contents := sample()
	link := func(id document.ElementID, change func(*document.Attributes)) {
		contents.Elements[id] = document.Element{Attributes: attributes(contents, id, change), Children: contents.Elements[id].Children}
	}
	overlay := document.GoTo{Frame: "detail", Overlay: true, Transition: document.Transition{Effect: document.Slide, Duration: time.Second}}
	link("title", func(a *document.Attributes) { a.Click, a.Locked = goTo("detail"), true })
	link("photo", func(a *document.Attributes) { a.Click, a.Hidden = overlay, true })
	link("button", func(a *document.Attributes) { a.Click = goTo("inner") })
	link("label", func(a *document.Attributes) {
		a.Click = document.CloseOverlay{Transition: document.Transition{Effect: document.Fade}}
	})
	contents.Elements["inner"] = document.Element{Attributes: frame("中の画面")}
	detail := contents.Elements["detail"]
	detail.Children = ids{"inner"}
	contents.Elements["detail"] = detail
	return contents
}

func TestLinksToDeletedFramesAreDroppedOnlyWhenAllowed(t *testing.T) {
	for name, c := range map[string]struct {
		allowed        document.Operation
		refused        []document.Operation
		gone, unlinked ids
		change         func(*document.Contents)
	}{
		"要素の削除": {
			document.DeleteElements{IDs: ids{"detail"}, WithLinks: true},
			[]document.Operation{document.DeleteElements{IDs: ids{"detail"}}, document.DeleteElements{IDs: ids{"detail"}, WithTexts: true}},
			ids{"detail", "inner"}, ids{"title", "photo", "open", "button"},
			func(c *document.Contents) { c.Pages["page1"] = document.Page{Name: "画面", Children: ids{"list"}} },
		},
		"ページの削除": {
			document.DeletePage{ID: "page1", WithLinks: true},
			[]document.Operation{document.DeletePage{ID: "page1"}},
			ids{"list", "detail", "inner", "title", "card", "photo", "home", "open"}, ids{"button"},
			func(c *document.Contents) {
				delete(c.Pages, "page1")
				c.Settings.PageOrder = []document.PageID{"page2"}
			},
		},
	} {
		t.Run(name, func(t *testing.T) {
			want := linked()
			c.change(&want)
			for _, id := range c.unlinked {
				row := want.Elements[id]
				row.Click = nil
				want.Elements[id] = row
			}
			for _, id := range c.gone {
				delete(want.Elements, id)
			}
			if got := applyAndUndo(t, linked(), c.allowed); !reflect.DeepEqual(got, want) {
				t.Errorf("消した後 = %+v, want %+v", got.Elements, want.Elements)
			}
			for _, operation := range c.refused {
				refuse(t, linked(), document.ErrReference, 0, operation)
			}
		})
	}
	refuse(t, linked(), document.ErrReference, 0, document.DeleteElements{IDs: ids{"label"}, WithLinks: true})
}

func TestEveryActionTakesKnownEffectsUpToTenSeconds(t *testing.T) {
	try := func(effect document.Effect, duration time.Duration, reason error) {
		t.Helper()
		transition := document.Transition{Effect: effect, Duration: duration}
		for _, action := range []document.Action{document.GoTo{Frame: "detail", Transition: transition}, document.GoTo{Frame: "detail", Overlay: true, Transition: transition}, document.CloseOverlay{Transition: transition}} {
			contents := sample()
			contents.Elements["open"] = document.Element{Attributes: attributes(contents, "open", func(a *document.Attributes) { a.Click = action })}
			if _, err := document.New(contents); !errors.Is(err, reason) {
				t.Errorf("%+v = %v, want %v", action, err, reason)
			}
		}
	}
	for _, effect := range []document.Effect{document.Instant, document.Fade, document.Slide} {
		for duration, reason := range map[time.Duration]error{0: nil, 1: nil, 200 * time.Millisecond: nil, 10 * time.Second: nil, -1: document.ErrValue, 10*time.Second + 1: document.ErrValue, math.MinInt64: document.ErrValue, math.MaxInt64: document.ErrValue} {
			try(effect, duration, reason)
		}
	}
	for _, effect := range []document.Effect{"", "zoom"} {
		try(effect, 0, document.ErrValue)
	}
}

func TestFramesScrollOnlyInKnownDirections(t *testing.T) {
	for scroll, reason := range map[document.Scroll]error{document.NoScroll: nil, document.ScrollVertical: nil, document.ScrollHorizontal: nil, "both": document.ErrValue} {
		contents := sample()
		contents.Elements["list"] = document.Element{Attributes: attributes(contents, "list", func(a *document.Attributes) { a.Content = document.Frame{Scroll: scroll} }), Children: contents.Elements["list"].Children}
		if _, err := document.New(contents); !errors.Is(err, reason) {
			t.Errorf("スクロール %q = %v, want %v", scroll, err, reason)
		}
	}
}
