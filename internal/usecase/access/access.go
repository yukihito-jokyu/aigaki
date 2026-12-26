package access

import (
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"

	"aigaki/internal/domain/document"
)

var (
	ErrDenied     = errors.New("人が、このファイルを許可していません")
	ErrReadOnly   = errors.New("人が、このファイルを閲覧のみにしています")
	ErrUnanswered = errors.New("人が、まだこのファイルを許可していません")
)

type Source string

type Product struct {
	Team, Identifier, Name string
}

var Products = []Product{
	{"2DC432GLL2", "codex", "Codex"},
	{"Q6L2SF6YDW", "com.anthropic.claude-code", "Claude Code"},
}

func (p Product) Source() Source { return Source(p.Team + "/" + p.Identifier) }

type Level string

const (
	Denied   Level = "denied"
	ReadOnly Level = "readOnly"
	Editable Level = "editable"
)

type Question struct {
	Source Source
	File   document.FileID
}

type Permission struct {
	Question
	Level Level
}

type State struct {
	Questions   []Question
	Permissions []Permission
	Sequence    int
}

type Storage interface {
	Permissions() ([]Permission, error)
	SetPermission(Permission) error
	RemovePermission(Question) error
}

type Access struct {
	storage Storage
	limit   time.Duration
	notify  func(sequence int)
	stopped chan struct{}

	mu       sync.Mutex
	waiting  []waiting
	revoked  map[Question]int
	sequence int
}

type waiting struct {
	Question
	answered chan struct{}
}

func New(storage Storage, limit time.Duration, notify func(sequence int)) *Access {
	return &Access{storage: storage, limit: limit, notify: notify, stopped: make(chan struct{}), revoked: map[Question]int{}}
}

func (a *Access) Check(source Source, file document.FileID, need Level) error {
	q, limit := Question{source, file}, time.After(a.limit)
	started := a.revocations(q)
	for {
		answered, err := a.check(q, need, started)
		if answered == nil {
			return err
		}
		select {
		case <-answered:
		case <-limit:
			return ErrUnanswered
		case <-a.stopped:
			return ErrUnanswered
		}
	}
}

func (a *Access) revocations(q Question) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.revoked[q]
}

func (a *Access) check(q Question, need Level, started int) (answered chan struct{}, err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.revoked[q] != started {
		return nil, ErrDenied
	}
	permissions, err := a.storage.Permissions()
	if err != nil {
		return nil, fmt.Errorf("許可を読めませんでした: %w", err)
	}
	if i := slices.IndexFunc(permissions, func(p Permission) bool { return p.Question == q }); i >= 0 {
		return nil, permissions[i].Level.allow(need)
	}
	if i := slices.IndexFunc(a.waiting, func(w waiting) bool { return w.Question == q }); i >= 0 {
		return a.waiting[i].answered, nil
	}
	answered = make(chan struct{})
	a.waiting = append(a.waiting, waiting{q, answered})
	a.changed()
	return answered, nil
}

func (l Level) allow(need Level) error {
	switch {
	case l == Editable, l == ReadOnly && need == ReadOnly:
		return nil
	case l == ReadOnly:
		return ErrReadOnly
	}
	return ErrDenied
}

func (a *Access) Set(p Permission) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.storage.SetPermission(p); err != nil {
		return err
	}
	a.wake(p.Question)
	return nil
}

func (a *Access) Revoke(q Question) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.storage.RemovePermission(q); err != nil {
		return err
	}
	a.revoked[q]++
	a.wake(q)
	return nil
}

func (a *Access) wake(q Question) {
	a.waiting = slices.DeleteFunc(a.waiting, func(w waiting) bool {
		if w.Question == q {
			close(w.answered)
		}
		return w.Question == q
	})
	a.changed()
}

func (a *Access) State() (State, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	permissions, err := a.storage.Permissions()
	state := State{Permissions: permissions, Sequence: a.sequence}
	for _, w := range a.waiting {
		state.Questions = append(state.Questions, w.Question)
	}
	return state, err
}

func (a *Access) Stop() {
	close(a.stopped)
}

func (a *Access) changed() {
	a.sequence++
	go a.notify(a.sequence)
}
