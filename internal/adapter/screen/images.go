package screen

import (
	"errors"
	"io"
	"io/fs"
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
	Images  []Image        `json:"images"`
	Refused []RefusedImage `json:"refused"`
}

type RefusedImage struct {
	File   string `json:"file"`
	Reason string `json:"reason"`
}

type SeenImage struct {
	Asset  document.AssetID `json:"asset"`
	File   string           `json:"file"`
	Turned bool             `json:"turned"`
}

type PlacedImages struct {
	Revision int                  `json:"revision"`
	Placed   []document.ElementID `json:"placed"`
}

func (d *Documents) ChooseImage() (string, error) {
	return d.mac.ChooseImage()
}

func (d *Documents) TakeImages(into document.FileID, received string) (taken TakenImages) {
	for _, path := range d.mac.Received(received) {
		file := filepath.Base(path)
		id, asset, err := d.workspace.TakeImage(into, path)
		if err != nil {
			taken.Refused = append(taken.Refused, RefusedImage{file, refusal(err)})
			continue
		}
		taken.Images = append(taken.Images, Image{id, string(asset.Type), file, asset.Width, asset.Height})
	}
	return taken
}

func (d *Documents) PlaceImages(id document.FileID, revision int, images []SeenImage, at ImagePlace, laid map[document.ElementID]Rect) (PlacedImages, error) {
	var result PlacedImages
	var err error
	result.Revision, err = d.editLaid(id, revision, laid, func(now document.Contents) []document.Operation {
		parent, siblings := document.InPage(at.Page), now.Pages[at.Page].Children
		room := document.Attributes{Width: math.Inf(1), Height: math.Inf(1)}
		if at.Parent != nil {
			frame := now.Elements[*at.Parent]
			parent, siblings, room = document.InElement(*at.Parent), frame.Children, laidAt(frame.Attributes, laid, *at.Parent)
			if content, ok := frame.Content.(document.Frame); ok && content.Layout != nil {
				pad := content.Layout.Padding
				room.Width = roomIn(now, room.Width, room.WidthBy, pad.Left, pad.Right)
				room.Height = roomIn(now, room.Height, room.HeightBy, pad.Top, pad.Bottom)
			}
		}
		var operations []document.Operation
		for i, image := range images {
			asset := d.asset(id, now, image)
			width, height := float64(asset.Width), float64(asset.Height)
			scale := min(1, room.Width/width, room.Height/height)
			width, height = cents(width*scale), cents(height*scale)
			element := document.NewID[document.ElementID]()
			result.Placed = append(result.Placed, element)
			operations = append(operations, document.AddAsset{ID: image.Asset, Asset: asset}, document.CreateElement{
				ID:     element,
				Parent: parent,
				Index:  len(siblings) + i,
				Attributes: document.Attributes{
					Name: layerName(image.File),
					X:    math.Round(at.X-width/2) + float64(apart*i), Y: math.Round(at.Y-height/2) + float64(apart*i),
					Width: width, Height: height,
					Content: document.Image{Asset: image.Asset, File: image.File},
				},
			})
		}
		return operations
	})
	return result, err
}

func roomIn(now document.Contents, length float64, by document.Sizing, pads ...document.Value[float64]) float64 {
	for _, pad := range pads {
		direct, _ := pad.Direct()
		if id, bound := pad.Variable(); bound {
			direct = max(now.Numbers[id].Light, now.Numbers[id].Dark)
		}
		length -= direct
	}
	if by == document.HugContent || length <= 0 {
		return math.Inf(1)
	}
	return length
}

func (d *Documents) ReplaceImage(id document.FileID, revision int, image SeenImage, element document.ElementID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		asset := d.asset(id, now, image)
		to := now.Elements[element].Attributes
		to.Height = cents(to.Width * float64(asset.Height) / float64(asset.Width))
		to.Content = document.Image{Asset: image.Asset, File: image.File}
		return []document.Operation{document.AddAsset{ID: image.Asset, Asset: asset}, document.UpdateElement{ID: element, Attributes: to}}
	})
}

func (d *Documents) asset(file document.FileID, now document.Contents, image SeenImage) document.Asset {
	if row, held := now.Assets[image.Asset]; held {
		return row
	}
	asset := d.workspace.Taken(file, image.Asset)
	if image.Turned {
		return asset.Turned()
	}
	return asset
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
	file, kind := document.FileID(asked.Get("file")), document.AssetType(asked.Get("type"))
	if !document.IsGenerated(file) || kind != document.PNG && kind != document.JPEG {
		http.NotFound(w, r)
		return
	}
	image, err := d.workspace.Image(file, document.AssetID(asked.Get("asset")), kind)
	if errors.Is(err, workspace.ErrNotFound) || errors.Is(err, fs.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer image.Close()
	w.Header().Set("Content-Type", "image/"+string(kind))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	io.Copy(w, image)
}
