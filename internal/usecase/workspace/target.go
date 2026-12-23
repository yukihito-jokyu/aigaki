package workspace

import (
	"errors"
	"fmt"
	"slices"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

var ErrAmbiguous = errors.New("同じ名前のファイルが複数あります")

func (w *Workspace) FindFile(id document.FileID) (document.FileID, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	file, err := w.file(id)
	return file.ID, err
}

func (w *Workspace) FileAt(path []string) (document.FileID, error) {
	index, err := w.List()
	if err != nil {
		return "", err
	}
	projects, folders := map[ProjectID]string{}, map[FolderID]Folder{}
	for _, project := range index.Projects {
		projects[project.ID] = project.Name
	}
	for _, folder := range index.Folders {
		folders[folder.ID] = folder
	}
	var found []document.FileID
	for _, file := range index.Files {
		folder, placed := folders[file.Folder]
		if !placed {
			continue
		}
		project := projects[folder.Project]
		names := []string{file.Name}
		for ; folder.ID != ""; folder = folders[folder.Parent] {
			names = append(names, folder.Name)
		}
		names = append(names, project)
		slices.Reverse(names)
		if slices.Equal(names, path) {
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
	open := w.session.List()
	if len(open) == 0 {
		return "", session.ErrNotOpen
	}
	return open[0].Document.ID(), nil
}
