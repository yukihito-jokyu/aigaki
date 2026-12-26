package screen

import "aigaki/internal/domain/document"

type NewFrame struct {
	ID     document.ElementID `json:"id"`
	Page   document.PageID    `json:"page"`
	Name   string             `json:"name"`
	X      float64            `json:"x"`
	Y      float64            `json:"y"`
	Width  float64            `json:"width"`
	Height float64            `json:"height"`
}

type FrameChange struct {
	Name   *string  `json:"name,omitempty"`
	Width  *float64 `json:"width,omitempty"`
	Height *float64 `json:"height,omitempty"`
	Fill   *Color   `json:"fill,omitempty"`
}

func (d *Documents) CreateFrame(id document.FileID, revision int, frame NewFrame) (int, error) {
	return d.edit(id, revision, func(now document.Contents) document.Operation {
		white := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255})
		return document.CreateElement{
			ID:     frame.ID,
			Parent: document.InPage(frame.Page),
			Index:  len(now.Pages[frame.Page].Children),
			Attributes: document.Attributes{
				Name: frame.Name, X: frame.X, Y: frame.Y, Width: frame.Width, Height: frame.Height,
				Content: document.Frame{Fill: &white},
			},
		}
	})
}

func (d *Documents) ChangeFrame(id document.FileID, revision int, frame document.ElementID, change FrameChange) (int, error) {
	return d.edit(id, revision, func(now document.Contents) document.Operation {
		to := now.Elements[frame].Attributes
		content, _ := to.Content.(document.Frame)
		if change.Name != nil {
			to.Name = *change.Name
		}
		if change.Width != nil {
			to.Width = *change.Width
		}
		if change.Height != nil {
			to.Height = *change.Height
		}
		if change.Fill != nil {
			fill := document.Direct(document.Color(*change.Fill))
			content.Fill = &fill
		}
		to.Content = content
		return document.UpdateElement{ID: frame, Attributes: to}
	})
}

func (d *Documents) edit(id document.FileID, revision int, change func(now document.Contents) document.Operation) (int, error) {
	file, err := d.session.Get(id)
	if err != nil {
		return 0, err
	}
	changed, err := d.session.Apply(id, revision, change(file.Document.Contents()))
	return changed.Revision, err
}
