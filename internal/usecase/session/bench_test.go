package session_test

import (
	"fmt"
	"strconv"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func BenchmarkThousandElements(b *testing.B) {
	c := document.Contents{
		ID:       "a",
		Settings: document.Settings{Mode: document.Light},
		Pages:    map[document.PageID]document.Page{},
		Elements: map[document.ElementID]document.Element{},
	}
	id := func(page, i int) document.ElementID { return document.ElementID(fmt.Sprintf("%d-%d", page, i)) }
	for page := range 10 {
		pageID := document.PageID(strconv.Itoa(page))
		c.Settings.PageOrder = append(c.Settings.PageOrder, pageID)
		c.Pages[pageID] = document.Page{Children: []document.ElementID{id(page, 0)}}
		frame := document.Element{Attributes: document.Attributes{Content: document.Frame{}}}
		for i := 1; i < 100; i++ {
			frame.Children = append(frame.Children, id(page, i))
			c.Elements[id(page, i)] = document.Element{Attributes: named(strconv.Itoa(i))}
		}
		c.Elements[id(page, 0)] = frame
	}

	run := func(name string, operations func(i int) []document.Operation, after func(*session.Session, int) int) {
		b.Run(name, func(b *testing.B) {
			s := session.New(func(session.Change) {})
			if _, err := s.Open(c, 0); err != nil {
				b.Fatal(err)
			}
			revision, i := 0, 0
			for b.Loop() {
				i++
				got, err := s.Apply("a", revision, operations(i)...)
				if err != nil || got.Revision != revision+1 {
					b.Fatal(got.Revision, err)
				}
				revision = after(s, got.Revision)
			}
		})
	}
	keep := func(_ *session.Session, revision int) int { return revision }
	one := func(i int) []document.Operation {
		return []document.Operation{document.UpdateElement{ID: id(i%10, 1+i%99), Attributes: named("新" + strconv.Itoa(i))}}
	}
	run("1件の変更", one, keep)
	run("1件の変更と取り消し", one, func(s *session.Session, revision int) int {
		got, err := s.Undo("a", revision)
		if err != nil {
			b.Fatal(err)
		}
		return got.Revision
	})
	run("100操作の変更", func(i int) []document.Operation {
		var operations []document.Operation
		for n := range 100 {
			operations = append(operations, one(i*100+n)...)
		}
		return operations
	}, keep)
	b.Run("中身の写し", func(b *testing.B) {
		doc, err := document.New(c)
		if err != nil {
			b.Fatal(err)
		}
		for b.Loop() {
			if len(doc.Contents().Elements) != 1000 {
				b.Fatal("要素が足りない")
			}
		}
	})
}
