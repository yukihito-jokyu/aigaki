package session_test

import (
	"errors"
	"slices"
	"strconv"
	"sync"
	"testing"

	"aigaki/internal/document"
	"aigaki/internal/session"
)

func rename(name string) func(document.Document) (document.Document, error) {
	return func(doc document.Document) (document.Document, error) {
		doc.Name = name
		return doc, nil
	}
}

func TestCommitAdvancesOnlyTheChangedFile(t *testing.T) {
	var changes []session.Change
	s := session.New(func(c session.Change) { changes = append(changes, c) },
		document.Document{ID: "a", Name: "A"}, document.Document{ID: "b", Name: "B"})

	if err := s.Commit("a", rename("A2")); err != nil {
		t.Fatal(err)
	}

	want := []session.Snapshot{
		{Document: document.Document{ID: "a", Name: "A2"}, Revision: 1},
		{Document: document.Document{ID: "b", Name: "B"}, Revision: 0},
	}
	if got := s.List(); !slices.Equal(got, want) {
		t.Errorf("List() = %v, want %v", got, want)
	}
	if want := []session.Change{{FileID: "a", Revision: 1}}; !slices.Equal(changes, want) {
		t.Errorf("通知 = %v, want %v", changes, want)
	}
}

func TestFailedCommitChangesNothing(t *testing.T) {
	notified := false
	s := session.New(func(session.Change) { notified = true }, document.Document{ID: "a", Name: "A"})
	refused := errors.New("refused")

	err := s.Commit("a", func(document.Document) (document.Document, error) {
		return document.Document{ID: "a", Name: "途中"}, refused
	})

	if !errors.Is(err, refused) {
		t.Errorf("Commit() = %v, want %v", err, refused)
	}
	if got, _ := s.Get("a"); got != (session.Snapshot{Document: document.Document{ID: "a", Name: "A"}}) {
		t.Errorf("Get() = %v", got)
	}
	if notified {
		t.Error("失敗した変更が通知された")
	}
}

func TestUnknownFileIsAnError(t *testing.T) {
	s := session.New(func(session.Change) {})
	if _, err := s.Get("x"); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("Get() = %v", err)
	}
	if err := s.Commit("x", rename("X")); !errors.Is(err, session.ErrNotOpen) {
		t.Errorf("Commit() = %v", err)
	}
}

func TestConcurrentCommitsAreNotifiedInOrder(t *testing.T) {
	const n = 200
	var changes []session.Change
	s := session.New(func(c session.Change) { changes = append(changes, c) }, document.Document{ID: "a"})

	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			if err := s.Commit("a", rename(strconv.Itoa(i))); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()

	if len(changes) != n {
		t.Fatalf("通知は %d 件, want %d", len(changes), n)
	}
	for i, c := range changes {
		if c.Revision != i+1 {
			t.Fatalf("%d 件目の通知の番号 = %d", i+1, c.Revision)
		}
	}
	if got, _ := s.Get("a"); got.Revision != n {
		t.Errorf("Revision = %d, want %d", got.Revision, n)
	}
}
