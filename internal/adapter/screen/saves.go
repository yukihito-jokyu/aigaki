package screen

import (
	"encoding/json"
	"errors"
	"io/fs"
	"syscall"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const CommandChosen = "command:chosen"

type Save struct {
	Document    Document `json:"document"`
	Revision    int      `json:"revision"`
	Saved       int      `json:"saved"`
	State       string   `json:"state"`
	Alert       int      `json:"alert"`
	Reason      string   `json:"reason"`
	SavedAt     int64    `json:"savedAt"`
	StoppedQuit bool     `json:"stoppedQuit"`
	CopiedAt    int64    `json:"copiedAt"`
	CopyFailed  bool     `json:"copyFailed"`
}

type Saves struct {
	Files    []Save `json:"files"`
	Sequence int    `json:"sequence"`
}

func (d *Documents) Saves() Saves {
	files, sequence := d.session.Saves()
	saves := Saves{Sequence: sequence}
	for _, file := range files {
		save := Save{
			Document:    Document{file.Document.ID(), file.Document.Name()},
			Revision:    file.Revision,
			Saved:       file.Saved,
			State:       string(file.State),
			Alert:       file.Alert,
			StoppedQuit: file.StoppedQuit,
		}
		if file.Failure != nil {
			save.Reason = reason(file.Failure)
			save.SavedAt = milliseconds(d.workspace.SavedAt(file.Document.ID()))
			save.CopyFailed = file.CopyFailure != nil
			if file.Copied > file.Saved {
				save.CopiedAt = milliseconds(file.CopiedAt)
			}
		}
		saves.Files = append(saves.Files, save)
	}
	return saves
}

func reason(failure error) string {
	switch {
	case errors.Is(failure, session.ErrUnsaved):
		return "unsaved"
	case errors.Is(failure, workspace.ErrNotEmpty):
		return "notEmpty"
	case errors.Is(failure, syscall.ENOSPC):
		return "space"
	case errors.Is(failure, fs.ErrPermission):
		return "permission"
	case errors.Is(failure, workspace.ErrDraft):
		return "draft"
	}
	return "unknown"
}

func MarshalError(failure error) []byte {
	var unsized *document.UnsizedError
	if errors.As(failure, &unsized) {
		code, _ := json.Marshal(Unsized{unsized.Parent, unsized.Child, string(unsized.Side)})
		return code
	}
	code, _ := json.Marshal(reason(failure))
	return code
}

func (d *Documents) Save(id document.FileID) error {
	return d.workspace.Save(id)
}

func (d *Documents) SaveAs(id document.FileID, name string) (document.FileID, error) {
	if err := d.workspace.AwaitDraft(); err != nil {
		return "", err
	}
	copied, err := d.workspace.SaveAs(id, name)
	if err != nil {
		return "", err
	}
	return copied.Document.ID(), nil
}

func (d *Documents) KeepEditing() {
	d.session.KeepEditing()
}

func (d *Documents) Show(id document.FileID) {
	d.session.Show(id)
}

func (d *Documents) Discard(ids []document.FileID) {
	d.workspace.Discard(ids)
}

func (d *Documents) SetDraft(state string) {
	d.workspace.SetDraft(workspace.DraftState(state))
}

type Step struct {
	Revision int               `json:"revision"`
	Changed  []document.PageID `json:"changed"`
}

func (d *Documents) Undo(id document.FileID, revision int) (Step, error) {
	return d.step(id, revision, d.session.Undo)
}

func (d *Documents) Redo(id document.FileID, revision int) (Step, error) {
	return d.step(id, revision, d.session.Redo)
}

func (d *Documents) step(id document.FileID, revision int, write func(document.FileID, int) (session.Snapshot, error)) (Step, error) {
	before, err := d.session.Get(id)
	if err != nil {
		return Step{}, err
	}
	after, err := write(id, revision)
	if err != nil {
		return Step{}, err
	}
	return Step{after.Revision, document.ChangedPages(before.Document, after.Document)}, nil
}
