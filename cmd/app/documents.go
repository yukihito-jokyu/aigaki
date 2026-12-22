package main

import (
	"aigaki/internal/document"
	"aigaki/internal/session"
)

type Documents struct {
	session *session.Session
}

type Document struct {
	ID   document.FileID `json:"id"`
	Name string          `json:"name"`
}

type Snapshot struct {
	Document Document `json:"document"`
	Revision int      `json:"revision"`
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
