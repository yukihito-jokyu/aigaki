package screen

import "aigaki/internal/domain/document"

const CommandChosen = "command:chosen"

type Save struct {
	Document    Document `json:"document"`
	Revision    int      `json:"revision"`
	Saved       int      `json:"saved"`
	State       string   `json:"state"`
	Alert       int      `json:"alert"`
	StoppedQuit bool     `json:"stoppedQuit"`
}

type Saves struct {
	Files    []Save `json:"files"`
	Sequence int    `json:"sequence"`
}

func (d *Documents) Saves() Saves {
	files, sequence := d.session.Saves()
	saves := Saves{Sequence: sequence}
	for _, file := range files {
		saves.Files = append(saves.Files, Save{Document{file.Document.ID(), file.Document.Name()}, file.Revision, file.Saved, string(file.State), file.Alert, file.StoppedQuit})
	}
	return saves
}

func (d *Documents) Save(id document.FileID) error {
	return d.workspace.Save(id)
}

func (d *Documents) SaveAs(id document.FileID, name string) (document.FileID, error) {
	copied, err := d.workspace.SaveAs(id, name)
	if err != nil {
		return "", err
	}
	return copied.Document.ID(), nil
}

func (d *Documents) KeepEditing() {
	d.session.KeepEditing()
}

func (d *Documents) Discard(ids []document.FileID) {
	d.workspace.Discard(ids)
}

func (d *Documents) Undo(id document.FileID, revision int) error {
	_, err := d.session.Undo(id, revision)
	return err
}

func (d *Documents) Redo(id document.FileID, revision int) error {
	_, err := d.session.Redo(id, revision)
	return err
}
