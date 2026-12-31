package session_test

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

type version struct {
	document document.Document
	contents document.Contents
}

type editor struct {
	*rand.Rand
	next int
}

func inOrder(c document.Contents) []document.ElementID {
	var ids []document.ElementID
	var visit func([]document.ElementID)
	visit = func(children []document.ElementID) {
		for _, id := range children {
			ids = append(ids, id)
			visit(c.Elements[id].Children)
		}
	}
	for _, page := range c.Settings.PageOrder {
		visit(c.Pages[page].Children)
	}
	return ids
}

func pick[K any](e *editor, ids []K) K {
	return ids[e.IntN(len(ids))]
}

func (e *editor) id() document.ElementID {
	e.next++
	return document.ElementID(fmt.Sprintf("e%d", e.next))
}

func (e *editor) parent(c document.Contents) (document.Parent, int) {
	if len(c.Elements) == 0 || e.IntN(3) == 0 {
		id := pick(e, c.Settings.PageOrder)
		return document.InPage(id), e.IntN(len(c.Pages[id].Children) + 1)
	}
	id := pick(e, inOrder(c))
	return document.InElement(id), e.IntN(len(c.Elements[id].Children) + 1)
}

func (e *editor) attributes(c document.Contents, content document.Content) document.Attributes {
	attributes := document.Attributes{Name: fmt.Sprint(e.IntN(1000)), X: float64(e.IntN(100)), Locked: e.IntN(12) == 0, Content: content}
	if len(c.Elements) > 0 && e.IntN(2) == 0 {
		attributes.Click = document.GoTo{Frame: pick(e, inOrder(c)), Transition: document.Transition{Effect: document.Fade}}
	}
	return attributes
}

func (e *editor) operations(c document.Contents) (string, []document.Operation) {
	if e.IntN(5) == 0 {
		return e.pageOperation(c)
	}
	kind := e.IntN(14)
	if len(c.Elements) == 0 || kind < 3 {
		parent, index := e.parent(c)
		content := []document.Content{document.Frame{}, document.Group{}, document.Rectangle{}}[e.IntN(3)]
		return "作成", []document.Operation{document.CreateElement{ID: e.id(), Parent: parent, Index: index, Attributes: e.attributes(c, content)}}
	}
	if kind == 13 {
		parent, index := e.parent(c)
		asset := document.AssetID(fmt.Sprint(e.IntN(1000)))
		return "画像を置く", []document.Operation{
			document.AddAsset{ID: asset, Asset: document.Asset{Type: document.PNG, Width: 1, Height: 1}},
			document.CreateElement{ID: e.id(), Parent: parent, Index: index, Attributes: e.attributes(c, document.Image{Asset: asset})},
		}
	}
	id := pick(e, inOrder(c))
	switch {
	case kind < 5:
		attributes := e.attributes(c, c.Elements[id].Content)
		if c.Elements[id].Locked {
			attributes = c.Elements[id].Attributes
			attributes.Locked = false
		}
		return "変更", []document.Operation{document.UpdateElement{ID: id, Attributes: attributes}}
	case kind < 7:
		parent, index := e.parent(c)
		return "移動", []document.Operation{document.MoveElements{IDs: []document.ElementID{id}, Parent: parent, Index: index}}
	case kind < 10:
		return e.layerOperation(c, id)
	case kind < 11:
		if len(c.Elements) > 60 {
			return "複製", nil
		}
		return "複製", []document.Operation{document.DuplicateElements{As: map[document.ElementID]document.ElementID{id: e.id()}}}
	default:
		var operations []document.Operation
		for _, other := range inOrder(c) {
			if link, ok := c.Elements[other].Click.(document.GoTo); ok && link.Frame == id {
				attributes := c.Elements[other].Attributes
				attributes.Click = nil
				operations = append(operations, document.UpdateElement{ID: other, Attributes: attributes})
			}
		}
		return "削除", append(operations, document.DeleteElements{IDs: []document.ElementID{id}})
	}
}

func (e *editor) layerOperation(c document.Contents, id document.ElementID) (string, []document.Operation) {
	if _, group := c.Elements[id].Content.(document.Group); group {
		return "グループの解除", []document.Operation{document.UngroupElements{IDs: []document.ElementID{id}}}
	}
	if e.IntN(4) == 0 {
		return "グループ化", []document.Operation{document.GroupElements{IDs: []document.ElementID{id}, As: e.id()}}
	}
	return "順番の変更", []document.Operation{document.StepElements{IDs: []document.ElementID{id}, Forward: e.IntN(2) == 0}}
}

func (e *editor) pageOperation(c document.Contents) (string, []document.Operation) {
	id := pick(e, c.Settings.PageOrder)
	e.next++
	added := document.PageID(fmt.Sprintf("p%d", e.next))
	switch e.IntN(5) {
	case 0:
		return "ページの追加", []document.Operation{document.CreatePage{ID: added, Name: fmt.Sprint(e.next)}}
	case 1:
		return "ページの名前の変更", []document.Operation{document.RenamePage{ID: id, Name: fmt.Sprint(e.next)}}
	case 2:
		return "ページの移動", []document.Operation{document.MovePage{ID: id, Index: e.IntN(len(c.Settings.PageOrder))}}
	case 3:
		if len(c.Elements) > 60 {
			return "ページの複製", nil
		}
		return "ページの複製", []document.Operation{document.DuplicatePage{ID: id, As: added, Name: fmt.Sprint(e.next)}}
	default:
		return "ページの削除", []document.Operation{document.DeletePage{ID: id, WithLinks: e.IntN(2) == 0}}
	}
}

func sound(c document.Contents) error {
	parents := map[document.ElementID]int{}
	var visit func(ids []document.ElementID, depth int) error
	visit = func(ids []document.ElementID, depth int) error {
		if depth > len(c.Elements) {
			return fmt.Errorf("親子が循環している")
		}
		for _, id := range ids {
			element, found := c.Elements[id]
			if !found {
				return fmt.Errorf("子 %s がない", id)
			}
			parents[id]++
			if link, ok := element.Click.(document.GoTo); ok {
				if _, ok := c.Elements[link.Frame].Content.(document.Frame); !ok {
					return fmt.Errorf("%s の行き先 %s がフレームでない", id, link.Frame)
				}
			}
			if err := visit(element.Children, depth+1); err != nil {
				return err
			}
		}
		return nil
	}
	for _, page := range c.Pages {
		if err := visit(page.Children, 0); err != nil {
			return err
		}
	}
	for id := range c.Elements {
		if parents[id] != 1 {
			return fmt.Errorf("%s が %d か所にある", id, parents[id])
		}
	}
	return nil
}

func TestRandomEditsStaySoundAndReversible(t *testing.T) {
	succeeded, refused, reopened := map[string]int{}, 0, 0
	for seed := range uint64(60) {
		e := &editor{Rand: rand.New(rand.NewPCG(seed, 8))}
		s := start(t)
		first := contents("a")
		first.Settings.PageOrder = append(first.Settings.PageOrder, "page2")
		first.Pages["page2"] = document.Page{}
		opened := must(t)(s.Open(first, 0))
		history := []version{{opened.Document, first}}
		all := slices.Clone(history)
		position, revision, notified := 0, 0, 0
		issued := []session.Snapshot{opened}
		byRevision := map[int]document.Contents{0: first}
		record := func(got session.Snapshot) {
			t.Helper()
			contents := got.Document.Contents()
			if earlier, used := byRevision[got.Revision]; used && !reflect.DeepEqual(earlier, contents) {
				t.Fatalf("種 %d: 番号 %d を、別の中身に使い回した", seed, got.Revision)
			}
			byRevision[got.Revision] = contents
			issued = append(issued, got)
		}

		check := func(got session.Snapshot, err error, want int) {
			t.Helper()
			revision++
			notified++
			position = want
			if err != nil {
				t.Fatalf("種 %d、番号 %d: %v", seed, revision, err)
			}
			if got.Revision != revision || !reflect.DeepEqual(got.Document.Contents(), history[position].contents) {
				t.Fatalf("種 %d、番号 %d: 履歴の %d 番と一致しない", seed, revision, position)
			}
			record(got)
		}
		for range 150 {
			if e.IntN(50) == 0 {
				saveAndClose(t, s.Session, "a")
				notified = len(s.changes)
				saved := pick(e, issued)
				first := saved.Document.Contents()
				opened := must(t)(s.Open(first, saved.Revision))
				record(opened)
				old := pick(e, issued[:len(issued)-1])
				if _, err := s.Apply("a", old.Revision, document.DeleteElements{IDs: []document.ElementID{"missing"}}); !errors.Is(err, session.ErrRevisionConflict) {
					t.Fatalf("種 %d: 閉じる前の番号 %d の変更 = %v", seed, old.Revision, err)
				}
				history = []version{{opened.Document, first}}
				all = append(all, history[0])
				position, revision = 0, opened.Revision
				reopened++
			}
			before := s.state(t, "a")
			switch action := e.IntN(10); {
			case action == 0 && position > 0:
				got, err := s.Undo("a", revision)
				check(got, err, position-1)
				continue
			case action == 1 && position < len(history)-1:
				got, err := s.Redo("a", revision)
				check(got, err, position+1)
				continue
			}
			kind, operations := e.operations(before.contents)
			got, err := s.Apply("a", revision, operations...)
			after := s.state(t, "a")
			if err != nil || got.Revision == revision {
				if err != nil {
					refused++
				}
				if !reflect.DeepEqual(before, after) {
					t.Fatalf("種 %d、番号 %d: 反映しない%sで、文書、番号、通知のどれかが変わった", seed, revision, kind)
				}
				continue
			}
			succeeded[kind]++
			revision++
			notified++
			record(got)
			if err := sound(after.contents); err != nil {
				t.Fatalf("種 %d、番号 %d の%s: %v", seed, revision, kind, err)
			}
			if after.revision != revision || after.notified != notified || reflect.DeepEqual(before.contents, after.contents) {
				t.Fatalf("種 %d の%s: 番号 %d、通知 %d 件, want 番号 %d、通知 %d 件", seed, kind, after.revision, after.notified, revision, notified)
			}
			made := version{got.Document, after.contents}
			history = append(history[:position+1:position+1], made)
			all = append(all, made)
			position++
		}

		for position < len(history)-1 {
			got, err := s.Redo("a", revision)
			check(got, err, position+1)
		}
		for position > 0 {
			got, err := s.Undo("a", revision)
			check(got, err, position-1)
		}
		for position < len(history)-1 {
			got, err := s.Redo("a", revision)
			check(got, err, position+1)
		}
		for i, version := range all {
			if !reflect.DeepEqual(version.document.Contents(), version.contents) {
				t.Fatalf("種 %d: 確定した %d 番目の文書が、後から変わった", seed, i)
			}
		}
	}

	for _, kind := range []string{"作成", "画像を置く", "変更", "移動", "複製", "削除", "グループ化", "グループの解除", "順番の変更", "ページの追加", "ページの名前の変更", "ページの移動", "ページの複製", "ページの削除"} {
		if succeeded[kind] < 100 {
			t.Errorf("成功した%sが %d 件しかない", kind, succeeded[kind])
		}
	}
	if refused < 100 {
		t.Errorf("拒まれた変更が %d 件しかない", refused)
	}
	if reopened < 50 {
		t.Errorf("開き直しが %d 回しかない", reopened)
	}
	t.Logf("成功 %v、拒否 %d、開き直し %d", succeeded, refused, reopened)
}
