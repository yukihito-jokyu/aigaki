package screen

import (
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

type Documents struct {
	session *session.Session
}

func NewDocuments(session *session.Session) *Documents {
	return &Documents{session: session}
}

func (d *Documents) List() []session.Snapshot {
	return d.session.List()
}

func (d *Documents) Get(id document.FileID) (session.Snapshot, error) {
	return d.session.Get(id)
}
