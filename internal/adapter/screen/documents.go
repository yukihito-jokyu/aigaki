package screen

import (
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const DocumentChanged = "document:changed"

type Document struct {
	ID   document.FileID `json:"id"`
	Name string          `json:"name"`
}

type Snapshot struct {
	Document Document `json:"document"`
	Revision int      `json:"revision"`
}

type Change struct {
	FileID   document.FileID `json:"fileId"`
	Revision int             `json:"revision"`
	Sequence int             `json:"sequence"`
}

type Documents struct {
	session   *session.Session
	workspace *workspace.Workspace
}

func NewDocuments(session *session.Session, workspace *workspace.Workspace) *Documents {
	return &Documents{session, workspace}
}

func (d *Documents) List() []Snapshot {
	var files []Snapshot
	for _, file := range d.session.List() {
		files = append(files, shown(file))
	}
	return files
}

func (d *Documents) Get(id document.FileID) (Snapshot, error) {
	file, err := d.session.Get(id)
	if err != nil {
		return Snapshot{}, err
	}
	return shown(file), nil
}

func shown(file session.Snapshot) Snapshot {
	return Snapshot{Document{file.Document.ID(), file.Document.Name()}, file.Revision}
}
