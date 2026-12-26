package workspace

import "time"

type DraftState string

const (
	NoDraft      DraftState = "none"
	HeldDraft    DraftState = "held"
	RefusedDraft DraftState = "refused"
)

const draftPatience = 2 * time.Second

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

func (w *Workspace) ConfirmDraft(ask func()) (ok bool) {
	held := w.heldDraft()
	if held == nil {
		return true
	}
	ask()
	select {
	case <-held.settled:
		return !held.refused
	case <-time.After(draftPatience):
		w.SetDraft(NoDraft)
		return true
	}
}
