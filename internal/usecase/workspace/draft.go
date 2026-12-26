package workspace

import (
	"errors"
	"time"
)

type DraftState string

const (
	NoDraft      DraftState = "none"
	HeldDraft    DraftState = "held"
	RefusedDraft DraftState = "refused"
)

const draftPatience = 2 * time.Second

var ErrDraft = errors.New("確定していない値があります")

type draft struct {
	settled chan struct{}
	refused bool
}

func (w *Workspace) SetDraft(state DraftState) {
	w.draftMu.Lock()
	defer w.draftMu.Unlock()
	switch held := state == HeldDraft; {
	case held && w.draft == nil:
		w.draft = &draft{settled: make(chan struct{})}
	case !held && w.draft != nil:
		w.draft.refused = state == RefusedDraft
		close(w.draft.settled)
		w.draft = nil
	}
}

func (w *Workspace) heldDraft() *draft {
	w.draftMu.Lock()
	defer w.draftMu.Unlock()
	return w.draft
}

func (d *draft) settles() bool {
	select {
	case <-d.settled:
		return true
	case <-time.After(draftPatience):
		return false
	}
}

func (w *Workspace) ConfirmDraft(ask func()) (ok bool) {
	held := w.heldDraft()
	if held == nil {
		return true
	}
	ask()
	if !held.settles() {
		w.SetDraft(NoDraft)
		return true
	}
	return !held.refused
}

func (w *Workspace) AwaitDraft() error {
	if held := w.heldDraft(); held != nil && (!held.settles() || held.refused) {
		return ErrDraft
	}
	return nil
}
