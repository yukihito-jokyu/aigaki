package workspace

import (
	"errors"
	"fmt"
	"slices"

	"aigaki/internal/domain/document"
)

var ErrAmbiguous = errors.New("同じ名前のファイルが複数あります")

func (w *Workspace) FindFile(id document.FileID) (document.FileID, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	file, err := w.file(id)
	return file.ID, err
}

func (i Index) Places() map[FolderID][]string {
	projects, places := map[ProjectID]string{}, map[FolderID][]string{}
	for _, project := range i.Projects {
		projects[project.ID] = project.Name
	}
	for _, folder := range i.Folders {
		places[folder.ID] = []string{projects[folder.Project], folder.Name}
	}
	return places
}

func (w *Workspace) FileAt(path []string) (document.FileID, error) {
	index, err := w.List()
	if err != nil {
		return "", err
	}
	places := index.Places()
	var found []document.FileID
	for _, file := range index.Files {
		if place, placed := places[file.Folder]; placed && slices.Equal(append(place, file.Name), path) {
			found = append(found, file.ID)
		}
	}
	switch len(found) {
	case 0:
		return "", fmt.Errorf("ファイル: %w", ErrNotFound)
	case 1:
		return found[0], nil
	}
	return "", ErrAmbiguous
}

func (w *Workspace) CurrentFile() (document.FileID, error) {
	return w.session.Shown()
}
