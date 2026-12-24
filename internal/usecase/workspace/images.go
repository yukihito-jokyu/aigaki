package workspace

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"maps"
	"sync"

	"aigaki/internal/domain/document"
)

var (
	ErrImageType     = errors.New("PNG か JPEG ではありません")
	ErrImageBroken   = errors.New("画像が途中で切れているか、壊れています")
	ErrImageTooLarge = errors.New("画像が大きすぎます")
)

type original struct {
	asset   document.Asset
	content []byte
}

type originals struct {
	mu    sync.Mutex
	files map[document.FileID]map[document.AssetID]original
}

func ImageID(content []byte) document.AssetID {
	return document.AssetID(fmt.Sprintf("%x", sha256.Sum256(content)))
}

func (w *Workspace) TakeImage(into document.FileID, path string) (document.AssetID, document.Asset, error) {
	asset, content, err := w.storage.LoadImage(path)
	if err != nil {
		return "", document.Asset{}, err
	}
	id := ImageID(content)
	w.originals.add(into, map[document.AssetID]original{id: {asset, content}})
	return id, asset, nil
}

func (w *Workspace) Taken(into document.FileID, id document.AssetID) document.Asset {
	image, _ := w.originals.find(into, id)
	return image.asset
}

func (w *Workspace) Image(from document.FileID, id document.AssetID, kind document.AssetType) (io.ReadCloser, error) {
	if image, taken := w.originals.find(from, id); taken {
		return io.NopCloser(bytes.NewReader(image.content)), nil
	}
	return w.storage.Image(from, id, kind)
}

func (w *Workspace) images(from document.Document) Images {
	assets := from.Contents().Assets
	return func(id document.AssetID) (io.ReadCloser, error) {
		return w.Image(from.ID(), id, assets[id].Type)
	}
}

func (w *Workspace) dropClosedOriginals() {
	w.originals.mu.Lock()
	defer w.originals.mu.Unlock()
	maps.DeleteFunc(w.originals.files, func(id document.FileID, _ map[document.AssetID]original) bool {
		_, err := w.session.Get(id)
		return err != nil
	})
}

func (o *originals) add(to document.FileID, images map[document.AssetID]original) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.files == nil {
		o.files = map[document.FileID]map[document.AssetID]original{}
	}
	if o.files[to] == nil {
		o.files[to] = map[document.AssetID]original{}
	}
	maps.Copy(o.files[to], images)
}

func (o *originals) find(from document.FileID, id document.AssetID) (original, bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	image, taken := o.files[from][id]
	return image, taken
}

func (o *originals) share(from, to document.FileID) {
	o.add(from, nil)
	o.mu.Lock()
	defer o.mu.Unlock()
	o.files[to] = o.files[from]
}
