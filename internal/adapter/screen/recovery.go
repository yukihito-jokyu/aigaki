package screen

import (
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/workspace"
)

type Unsaved struct {
	ID           workspace.CopyID `json:"id"`
	Name         string           `json:"name"`
	RestoredName string           `json:"restoredName"`
	SavedAt      int64            `json:"savedAt"`
	CopiedAt     int64            `json:"copiedAt"`
}

func (d *Documents) Unsaved() []Unsaved {
	var all []Unsaved
	for _, u := range d.workspace.Unsaved() {
		all = append(all, Unsaved{u.ID, u.Name, u.RestoredName, milliseconds(u.SavedAt), milliseconds(u.CopiedAt)})
	}
	return all
}

func (d *Documents) Recover(id workspace.CopyID) (document.FileID, error) {
	return d.workspace.Recover(id)
}

func milliseconds(at time.Time) int64 {
	if at.IsZero() {
		return 0
	}
	return at.UnixMilli()
}
