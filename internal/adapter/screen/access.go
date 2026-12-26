package screen

import (
	"slices"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/workspace"
)

const AccessChanged = "access:changed"

type Permissions struct {
	Questions []Permission `json:"questions"`
	Decided   []Permission `json:"decided"`
	Sequence  int          `json:"sequence"`
}

type Permission struct {
	Source  access.Source `json:"source"`
	Product string        `json:"product"`
	File    Document      `json:"file"`
	Place   []string      `json:"place"`
	Level   string        `json:"level"`
}

type Access struct {
	access    *access.Access
	workspace *workspace.Workspace
}

func NewAccess(access *access.Access, workspace *workspace.Workspace) *Access {
	return &Access{access, workspace}
}

func (a *Access) Permissions() (Permissions, error) {
	state, err := a.access.State()
	if err != nil {
		return Permissions{}, err
	}
	index, err := a.workspace.List()
	if err != nil {
		return Permissions{}, err
	}
	places := index.Places()
	shown := Permissions{Sequence: state.Sequence}
	for _, q := range state.Questions {
		shown.Questions = appendListed(shown.Questions, index, places, access.Permission{Question: q})
	}
	for _, p := range state.Permissions {
		shown.Decided = appendListed(shown.Decided, index, places, p)
	}
	return shown, nil
}

func appendListed(to []Permission, index workspace.Index, places map[workspace.FolderID][]string, p access.Permission) []Permission {
	file := slices.IndexFunc(index.Files, func(f workspace.File) bool { return f.ID == p.File })
	product := slices.IndexFunc(access.Products, func(product access.Product) bool { return product.Source() == p.Source })
	if file < 0 || product < 0 {
		return to
	}
	return append(to, Permission{p.Source, access.Products[product].Name, Document{p.File, index.Files[file].Name}, places[index.Files[file].Folder], string(p.Level)})
}

func (a *Access) Set(source access.Source, file document.FileID, level string) error {
	return a.access.Set(access.Permission{Question: access.Question{Source: source, File: file}, Level: access.Level(level)})
}

func (a *Access) Revoke(source access.Source, file document.FileID) error {
	return a.access.Revoke(access.Question{Source: source, File: file})
}

func (a *Access) ServiceShutdown() error {
	a.access.Stop()
	return nil
}
