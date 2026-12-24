package screen

import (
	"errors"
	"io"
	"math"
	"net/http"
	"path/filepath"
	"strings"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/workspace"
)

const (
	FilesDropped = "files:dropped"
	ImageRoute   = "/images"
	apart        = 16
)

type Drop struct {
	Received string `json:"received"`
	X        int    `json:"x"`
	Y        int    `json:"y"`
}

type ImagePlace struct {
	Page   document.PageID     `json:"page"`
	Parent *document.ElementID `json:"parent,omitempty"`
	X      float64             `json:"x"`
	Y      float64             `json:"y"`
}

type TakenImages struct {
	Revision int                  `json:"revision"`
	Placed   []document.ElementID `json:"placed"`
	Refused  []RefusedImage       `json:"refused"`
}

type RefusedImage struct {
	File   string `json:"file"`
	Reason string `json:"reason"`
}

type taken struct {
	id    document.AssetID
	asset document.Asset
	file  string
}

func (d *Documents) ChooseImage() (string, error) {
	return d.mac.ChooseImage()
}

func (d *Documents) PlaceImages(id document.FileID, revision int, received string, at ImagePlace) (TakenImages, error) {
	images, refused := d.take(id, received)
	result := TakenImages{Refused: refused}
	var err error
	result.Revision, err = d.edit(id, revision, func(now document.Contents) []document.Operation {
		parent, siblings := document.InPage(at.Page), now.Pages[at.Page].Children
		room := document.Attributes{Width: math.Inf(1), Height: math.Inf(1)}
		if at.Parent != nil {
			frame := now.Elements[*at.Parent]
			parent, siblings, room = document.InElement(*at.Parent), frame.Children, frame.Attributes
		}
		var operations []document.Operation
		for i, image := range images {
			width, height := float64(image.asset.Width), float64(image.asset.Height)
			scale := min(1, room.Width/width, room.Height/height)
			width, height = cents(width*scale), cents(height*scale)
			element := document.NewID[document.ElementID]()
			result.Placed = append(result.Placed, element)
			operations = append(operations, document.AddAsset{ID: image.id, Asset: image.asset}, document.CreateElement{
				ID:     element,
				Parent: parent,
				Index:  len(siblings) + i,
				Attributes: document.Attributes{
					Name: layerName(image.file),
					X:    math.Round(at.X-width/2) + float64(apart*i), Y: math.Round(at.Y-height/2) + float64(apart*i),
					Width: width, Height: height,
					Content: document.Image{Asset: image.id, File: image.file},
				},
			})
		}
		return operations
	})
	return result, err
}

func (d *Documents) ReplaceImage(id document.FileID, revision int, received string, element document.ElementID) (TakenImages, error) {
	images, refused := d.take(id, received)
	changed, err := d.edit(id, revision, func(now document.Contents) []document.Operation {
		var operations []document.Operation
		for _, image := range images {
			to := now.Elements[element].Attributes
			to.Height = cents(to.Width * float64(image.asset.Height) / float64(image.asset.Width))
			to.Content = document.Image{Asset: image.id, File: image.file}
			operations = append(operations, document.AddAsset{ID: image.id, Asset: image.asset}, document.UpdateElement{ID: element, Attributes: to})
		}
		return operations
	})
	return TakenImages{Revision: changed, Refused: refused}, err
}

func (d *Documents) take(into document.FileID, received string) (images []taken, refused []RefusedImage) {
	for _, path := range d.mac.Received(received) {
		file := filepath.Base(path)
		id, asset, err := d.workspace.TakeImage(into, path)
		if err != nil {
			refused = append(refused, RefusedImage{file, refusal(err)})
			continue
		}
		images = append(images, taken{id, asset, file})
	}
	return images, refused
}

func refusal(err error) string {
	switch {
	case errors.Is(err, workspace.ErrImageType):
		return "type"
	case errors.Is(err, workspace.ErrImageBroken):
		return "broken"
	case errors.Is(err, workspace.ErrImageTooLarge):
		return "large"
	}
	return "unreadable"
}

func layerName(file string) string {
	if name := strings.TrimSuffix(file, filepath.Ext(file)); name != "" {
		return name
	}
	return file
}

func cents(length float64) float64 {
	return math.Round(length*100) / 100
}

func (d *Documents) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	asked := r.URL.Query()
	image, err := d.workspace.Image(document.FileID(asked.Get("file")), document.AssetID(asked.Get("asset")), document.AssetType(asked.Get("type")))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer image.Close()
	io.Copy(w, image)
}
