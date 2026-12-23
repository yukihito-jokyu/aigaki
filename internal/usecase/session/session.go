package session

import (
	"errors"
	"slices"
	"sync"

	"aigaki/internal/domain/document"
)

var (
	ErrNotOpen          = errors.New("ファイルが開かれていません")
	ErrAlreadyOpen      = errors.New("ファイルはすでに開かれています")
	ErrRevisionConflict = errors.New("文書が変更されています")
	ErrRevision         = errors.New("変更番号が範囲の外です")
	ErrNothingToUndo    = errors.New("取り消す変更がありません")
	ErrNothingToRedo    = errors.New("やり直す変更がありません")
)

// JavaScript の数が正確に表せる最大の整数。画面は変更番号を JavaScript の数で受け取る。
const maxRevision = 1<<53 - 1

type Snapshot struct {
	Document document.Document
	Revision int
}

type Change struct {
	FileID   document.FileID
	Revision int
}

type Session struct {
	notify func(Change)

	mu         sync.Mutex
	files      []*file
	unissued   map[document.FileID]int
	unsent     []Change
	delivering bool
}

type file struct {
	Snapshot
	undo []document.Patch
	redo []document.Patch
}

func New(notify func(Change)) *Session {
	return &Session{notify: notify, unissued: map[document.FileID]int{}}
}

func (s *Session) Open(contents document.Contents, revision int) (Snapshot, error) {
	doc, err := document.New(contents)
	if err != nil {
		return Snapshot{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.open(doc, revision)
}

func (s *Session) open(doc document.Document, revision int) (Snapshot, error) {
	if _, err := s.find(doc.ID()); err == nil {
		return Snapshot{}, ErrAlreadyOpen
	}
	opened := Snapshot{doc, max(revision, s.unissued[doc.ID()])}
	if revision < 0 || opened.Revision >= maxRevision {
		return Snapshot{}, ErrRevision
	}
	s.files = append(s.files, &file{Snapshot: opened})
	return opened, nil
}

func (s *Session) Close(id document.FileID) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	closing, err := s.find(id)
	if err != nil {
		return Snapshot{}, err
	}
	s.close(id, closing)
	return closing.Snapshot, nil
}

func (s *Session) close(id document.FileID, closing *file) {
	s.unissued[id] = closing.Revision + 1
	s.files = slices.DeleteFunc(s.files, func(f *file) bool { return f == closing })
}

func (s *Session) Switch(from document.FileID, base int, to document.Contents, revision int) (Snapshot, error) {
	doc, err := document.New(to)
	if err != nil {
		return Snapshot{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	closing, err := s.find(from)
	if err != nil {
		return Snapshot{}, err
	}
	if closing.Revision != base {
		return Snapshot{}, ErrRevisionConflict
	}
	opened, err := s.open(doc, revision)
	if err != nil {
		return Snapshot{}, err
	}
	s.close(from, closing)
	return opened, nil
}

func (s *Session) List() []Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	snapshots := make([]Snapshot, len(s.files))
	for i, file := range s.files {
		snapshots[i] = file.Snapshot
	}
	return snapshots
}

func (s *Session) Get(id document.FileID) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return Snapshot{}, err
	}
	return file.Snapshot, nil
}

func (s *Session) Apply(id document.FileID, base int, operations ...document.Operation) (Snapshot, error) {
	return s.commit(id, base, func(f *file) (document.Document, bool, error) {
		next, patch, err := f.Document.Apply(operations...)
		if err != nil || patch.Empty() {
			return next, false, err
		}
		f.undo = append(f.undo, patch)
		f.redo = nil
		return next, true, nil
	})
}

func (s *Session) Undo(id document.FileID, base int) (Snapshot, error) {
	return s.commit(id, base, func(f *file) (document.Document, bool, error) {
		return f.step(&f.undo, &f.redo, document.Patch.Undo, ErrNothingToUndo)
	})
}

func (s *Session) Redo(id document.FileID, base int) (Snapshot, error) {
	return s.commit(id, base, func(f *file) (document.Document, bool, error) {
		return f.step(&f.redo, &f.undo, document.Patch.Redo, ErrNothingToRedo)
	})
}

func (f *file) step(from, to *[]document.Patch, write func(document.Patch, document.Document) (document.Document, error), none error) (document.Document, bool, error) {
	last := len(*from) - 1
	if last < 0 {
		return document.Document{}, false, none
	}
	patch := (*from)[last]
	next, err := write(patch, f.Document)
	if err != nil {
		return document.Document{}, false, err
	}
	*from = (*from)[:last]
	*to = append(*to, patch)
	return next, true, nil
}

func (s *Session) commit(id document.FileID, base int, change func(*file) (next document.Document, changed bool, err error)) (Snapshot, error) {
	committed, err := s.replace(id, base, change)
	if err != nil {
		return Snapshot{}, err
	}
	s.deliver()
	return committed, nil
}

func (s *Session) replace(id document.FileID, base int, change func(*file) (document.Document, bool, error)) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return Snapshot{}, err
	}
	if base != file.Revision {
		return Snapshot{}, ErrRevisionConflict
	}
	edited := *file
	next, changed, err := change(&edited)
	if err != nil {
		return Snapshot{}, err
	}
	if changed {
		edited.Snapshot = Snapshot{next, file.Revision + 1}
		if edited.Revision >= maxRevision {
			return Snapshot{}, ErrRevision
		}
		*file = edited
		s.unsent = append(s.unsent, Change{id, file.Revision})
	}
	return file.Snapshot, nil
}

func (s *Session) deliver() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.delivering {
		return
	}
	s.delivering = true
	defer func() { s.delivering = false }()
	for len(s.unsent) > 0 {
		next := s.unsent[0]
		s.unsent = s.unsent[1:]
		s.send(next)
	}
}

func (s *Session) send(change Change) {
	s.mu.Unlock()
	defer s.mu.Lock()
	s.notify(change)
}

func (s *Session) find(id document.FileID) (*file, error) {
	i := slices.IndexFunc(s.files, func(f *file) bool { return f.Document.ID() == id })
	if i < 0 {
		return nil, ErrNotOpen
	}
	return s.files[i], nil
}
