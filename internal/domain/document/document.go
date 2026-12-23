package document

type FileID string

type Document struct {
	ID   FileID `json:"id"`
	Name string `json:"name"`
}
