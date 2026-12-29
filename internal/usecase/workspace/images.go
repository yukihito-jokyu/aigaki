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
	"aigaki/internal/usecase/session"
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

type taken struct {
	images map[document.AssetID]original
	inBody map[document.AssetID]document.Asset
}

type originals struct {
	mu    sync.Mutex
	files map[document.FileID]*taken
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
	maps.DeleteFunc(w.originals.files, func(id document.FileID, _ *taken) bool {
		_, err := w.session.Get(id)
		return err != nil
	})
}

func (w *Workspace) startSave(files *session.Session, id document.FileID, asked bool) (version session.Snapshot, due bool, err error) {
	w.originals.mu.Lock()
	defer w.originals.mu.Unlock()
	version, due, err = files.StartSave(id, asked)
	if file := w.originals.files[id]; due && file != nil {
		used := version.Document.Contents().Assets
		maps.DeleteFunc(file.inBody, func(id document.AssetID, _ document.Asset) bool {
			_, kept := used[id]
			return !kept
		})
	}
	return version, due, err
}

func (o *originals) saved(id document.FileID, body document.Document) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if file := o.files[id]; file != nil {
		file.inBody = body.Contents().Assets
	}
}

func (o *originals) unsaved(from document.Document) map[document.AssetID][]byte {
	o.mu.Lock()
	defer o.mu.Unlock()
	images := map[document.AssetID][]byte{}
	file := o.files[from.ID()]
	if file == nil {
		return images
	}
	for id := range from.Contents().Assets {
		_, held := file.inBody[id]
		if image, taken := file.images[id]; taken && !held {
			images[id] = image.content
		}
	}
	return images
}

func (o *originals) add(to document.FileID, images map[document.AssetID]original) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.files == nil {
		o.files = map[document.FileID]*taken{}
	}
	if o.files[to] == nil {
		o.files[to] = &taken{images: map[document.AssetID]original{}}
	}
	maps.Copy(o.files[to].images, images)
}

func (o *originals) find(from document.FileID, id document.AssetID) (image original, found bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if file := o.files[from]; file != nil {
		image, found = file.images[id]
	}
	return image, found
}

func (o *originals) share(from, to document.FileID, inBody map[document.AssetID]document.Asset) {
	o.add(from, nil)
	o.mu.Lock()
	defer o.mu.Unlock()
	o.files[to] = &taken{o.files[from].images, inBody}
}
