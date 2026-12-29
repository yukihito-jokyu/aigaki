package session

import (
	"errors"
	"slices"
	"sync"
	"time"

	"aigaki/internal/domain/document"
)

var (
	ErrNotOpen          = errors.New("ファイルが開かれていません")
	ErrAlreadyOpen      = errors.New("ファイルはすでに開かれています")
	ErrRevisionConflict = errors.New("文書が変更されています")
	ErrRevision         = errors.New("変更番号が範囲の外です")
	ErrNothingToUndo    = errors.New("取り消す変更がありません")
	ErrNothingToRedo    = errors.New("やり直す変更がありません")
	ErrUnsaved          = errors.New("保存していない変更があります")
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
	Sequence int
}

type SaveState string

const (
	Idle   SaveState = "idle"
	Saving SaveState = "saving"
	Failed SaveState = "failed"
)

type Save struct {
	Snapshot
	State       SaveState
	Saved       int
	Alert       int
	Failure     error
	StoppedQuit bool
	Copied      int
	CopiedAt    time.Time
	CopyFailure error
	From        document.FileID
	attempted   int
}

type Session struct {
	notify func(Change)

	mu         sync.Mutex
	files      []*file
	shown      document.FileID
	unissued   map[document.FileID]int
	quitting   bool
	returned   int
	sequence   int
	unsent     []Change
	delivering bool
}

type file struct {
	Save
	undo []document.Patch
	redo []document.Patch
	clip document.Copied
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
	s.files = append(s.files, &file{Save: Save{Snapshot: opened, State: Idle, Saved: opened.Revision, attempted: opened.Revision}})
	return opened, nil
}

func (s *Session) Close(id document.FileID) (reopen func(), err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	closing, err := s.find(id)
	if err != nil {
		return nil, err
	}
	if closing.Saved != closing.Revision {
		return nil, ErrUnsaved
	}
	at := slices.Index(s.files, closing)
	s.close(id, closing)
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.files = slices.Insert(s.files, min(at, len(s.files)), closing)
	}, nil
}

func (s *Session) Discard(ids []document.FileID) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, id := range ids {
		if file, err := s.find(id); err == nil && file.State == Failed {
			s.close(id, file)
		}
	}
}

func (s *Session) close(id document.FileID, closing *file) {
	s.unissued[id] = closing.Revision + 1
	s.files = slices.DeleteFunc(s.files, func(f *file) bool { return f == closing })
}

func (s *Session) Switch(from document.FileID, base int, to document.Contents) (Snapshot, error) {
	defer s.deliver()
	s.mu.Lock()
	defer s.mu.Unlock()
	closing, err := s.find(from)
	edited := err == nil && closing.Revision != base
	if edited {
		id, name := to.ID, to.Settings.Name
		to = closing.Document.Contents()
		to.ID, to.Settings.Name = id, name
	}
	doc, err := document.New(to)
	if err != nil {
		return Snapshot{}, err
	}
	if _, err := s.open(doc, 0); err != nil {
		return Snapshot{}, err
	}
	opened := s.files[len(s.files)-1]
	if edited {
		opened.Revision++
		opened.From = from
	}
	if closing != nil {
		s.close(from, closing)
	}
	s.shown = to.ID
	s.changed(opened)
	return opened.Snapshot, nil
}

func (s *Session) Show(id document.FileID) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.find(id); err == nil {
		s.shown = id
	}
}

func (s *Session) Shown() (document.FileID, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err := s.find(s.shown)
	return s.shown, err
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

func (s *Session) Remember(id document.FileID, base int, change func(document.Document, document.Copied) document.Copied) (document.Copied, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return document.Copied{}, err
	}
	if base != file.Revision {
		return document.Copied{}, ErrRevisionConflict
	}
	file.clip = change(file.Document, file.clip)
	return file.clip, nil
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
		s.changed(file)
	}
	return file.Snapshot, nil
}

func (s *Session) StartSave(id document.FileID, asked bool) (version Snapshot, due bool, err error) {
	defer s.deliver()
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return Snapshot{}, false, err
	}
	due = file.Saved != file.Revision && (asked || file.attempted != file.Revision)
	if due {
		file.State, file.attempted = Saving, file.Revision
		s.changed(file)
	}
	return file.Snapshot, due, nil
}

func (s *Session) FinishSave(id document.FileID, asked bool, failure error) {
	defer s.deliver()
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return
	}
	s.changed(file)
	file.Failure = failure
	if failure == nil {
		file.State, file.Saved, file.Alert, file.StoppedQuit = Idle, file.attempted, 0, false
		return
	}
	file.State = Failed
	file.StoppedQuit = file.StoppedQuit || s.quitting
	if asked || file.Alert == 0 {
		file.Alert = s.sequence
	}
}

func (s *Session) FinishCopy(id document.FileID, revision int, at time.Time, failure error) {
	defer s.deliver()
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return
	}
	s.changed(file)
	file.CopyFailure = failure
	if failure == nil {
		file.Copied, file.CopiedAt = revision, at
	}
}

func (s *Session) AskToQuit() (quit int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.returned
}

func (s *Session) KeepQuitting(quit int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.quitting = quit == s.returned
	return s.quitting
}

func (s *Session) StopQuitting() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.quitting = false
}

func (s *Session) KeepEditing() {
	defer s.deliver()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.returned++
	s.quitting = false
	for _, file := range s.files {
		if file.StoppedQuit {
			file.StoppedQuit = false
			s.changed(file)
		}
	}
}

func (s *Session) Saves() (files []Save, sequence int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, file := range s.files {
		files = append(files, file.Save)
	}
	return files, s.sequence
}

func (s *Session) changed(file *file) {
	s.sequence++
	s.unsent = append(s.unsent, Change{file.Document.ID(), file.Revision, s.sequence})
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
