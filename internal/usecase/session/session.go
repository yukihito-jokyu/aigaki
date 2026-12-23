package session

import (
	"errors"
	"slices"
	"sync"

	"aigaki/internal/domain/document"
)

var ErrNotOpen = errors.New("ファイルが開かれていません")

type Snapshot struct {
	Document document.Document `json:"document"`
	Revision int               `json:"revision"`
}

type Change struct {
	FileID   document.FileID `json:"fileId"`
	Revision int             `json:"revision"`
}

type Session struct {
	notify func(Change)

	mu    sync.Mutex
	files []Snapshot
}

func New(notify func(Change), docs ...document.Document) *Session {
	s := &Session{notify: notify}
	for _, doc := range docs {
		s.files = append(s.files, Snapshot{Document: doc})
	}
	return s
}

func (s *Session) List() []Snapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.files)
}

func (s *Session) Get(id document.FileID) (Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return Snapshot{}, err
	}
	return *file, nil
}

func (s *Session) Commit(id document.FileID, edit func(document.Document) (document.Document, error)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	file, err := s.find(id)
	if err != nil {
		return err
	}
	next, err := edit(file.Document)
	if err != nil {
		return err
	}
	file.Document = next
	file.Revision++
	s.notify(Change{FileID: id, Revision: file.Revision})
	return nil
}

func (s *Session) find(id document.FileID) (*Snapshot, error) {
	i := slices.IndexFunc(s.files, func(f Snapshot) bool { return f.Document.ID == id })
	if i < 0 {
		return nil, ErrNotOpen
	}
	return &s.files[i], nil
}
