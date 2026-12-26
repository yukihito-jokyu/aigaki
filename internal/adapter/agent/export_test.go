package agent

import (
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/access"
)

func AddChange(run func(*App, document.FileID) Response) (remove func()) {
	before := Operations
	Operations = append(before[:len(before):len(before)], Operation{"test.change", "", access.Editable, run})
	return func() { Operations = before }
}
