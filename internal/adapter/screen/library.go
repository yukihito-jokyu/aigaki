package screen

import (
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/workspace"
)

type Mac interface {
	ChooseFile() (path string, err error)
	ChooseImage() (received string, err error)
	Received(received string) (paths []string)
	Reveal(document.FileID) error
	Trash(document.FileID) error
}

type Library struct {
	Projects []Project `json:"projects"`
	Files    []File    `json:"files"`
}

type Project struct {
	ID      workspace.ProjectID `json:"id"`
	Name    string              `json:"name"`
	Folders []Folder            `json:"folders"`
}

type Folder struct {
	ID    workspace.FolderID `json:"id"`
	Name  string             `json:"name"`
	Depth int                `json:"depth"`
}

type File struct {
	ID       document.FileID    `json:"id"`
	Name     string             `json:"name"`
	Folder   workspace.FolderID `json:"folder"`
	Revision int                `json:"revision"`
	SavedAt  int64              `json:"savedAt"`
}

func (d *Documents) Library() (Library, error) {
	index, err := d.workspace.List()
	if err != nil {
		return Library{}, err
	}
	var library Library
	depths := map[workspace.FolderID]int{}
	for _, project := range index.Projects {
		shown := Project{ID: project.ID, Name: project.Name}
		for _, folder := range index.Folders {
			if folder.Project != project.ID {
				continue
			}
			if folder.Parent != "" {
				depths[folder.ID] = depths[folder.Parent] + 1
			}
			shown.Folders = append(shown.Folders, Folder{folder.ID, folder.Name, depths[folder.ID]})
		}
		library.Projects = append(library.Projects, shown)
	}
	for _, file := range index.Files {
		library.Files = append(library.Files, File{file.ID, file.Name, file.Folder, file.Revision, file.SavedAt.UnixMilli()})
	}
	return library, nil
}

func (d *Documents) CreateProject(name string) error {
	_, err := d.workspace.CreateProject(name)
	return err
}

func (d *Documents) RenameProject(id workspace.ProjectID, name string) error {
	return d.workspace.RenameProject(id, name)
}

func (d *Documents) DeleteProject(id workspace.ProjectID) error {
	return d.workspace.DeleteProject(id)
}

func (d *Documents) CreateFolder(project workspace.ProjectID, parent workspace.FolderID, name string) (workspace.FolderID, error) {
	return d.workspace.CreateFolder(project, parent, name)
}

func (d *Documents) RenameFolder(id workspace.FolderID, name string) error {
	return d.workspace.RenameFolder(id, name)
}

func (d *Documents) DeleteFolder(id workspace.FolderID) error {
	return d.workspace.DeleteFolder(id)
}

func (d *Documents) CreateFile(folder workspace.FolderID, name string) (document.FileID, error) {
	return d.workspace.CreateFile(folder, name)
}

func (d *Documents) RenameFile(id document.FileID, name string) error {
	err := d.workspace.RenameFile(id, name)
	if file, notOpen := d.session.Get(id); notOpen == nil && file.Document.Name() == name {
		return nil
	}
	return err
}

func (d *Documents) MoveFile(id document.FileID, to workspace.FolderID) error {
	return d.workspace.MoveFile(id, to)
}

func (d *Documents) DeleteFile(id document.FileID) error {
	return d.workspace.DeleteFile(id, d.mac.Trash)
}

func (d *Documents) ReadFile(id document.FileID) (ContentsSnapshot, error) {
	file, err := d.workspace.ReadFile(id)
	if err != nil {
		return ContentsSnapshot{}, err
	}
	return ContentsSnapshot{contents(file.Document), file.Revision}, nil
}

func (d *Documents) OpenFile(id document.FileID) error {
	_, err := d.workspace.OpenFile(id)
	return err
}

func (d *Documents) CloseOthers(kept document.FileID) error {
	for _, file := range d.session.List() {
		if id := file.Document.ID(); id != kept {
			if err := d.workspace.CloseFile(id); err != nil {
				return err
			}
		}
	}
	d.session.Show(kept)
	return nil
}

func (d *Documents) ChooseFile() (string, error) {
	return d.mac.ChooseFile()
}

func (d *Documents) ImportFile(path string, folder workspace.FolderID) error {
	_, err := d.workspace.Import(path, folder)
	return err
}

func (d *Documents) RevealFile(id document.FileID) error {
	return d.mac.Reveal(id)
}
