package workspace

import (
	"errors"
	"fmt"
	"io"
	"log"
	"reflect"
	"slices"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

const CopyInterval = 10 * time.Second

type CopyID string

type CopyName struct {
	File document.FileID
	ID   CopyID
	Kept bool
}

type Copy struct {
	CopyName
	session.Snapshot
	SavedAt time.Time
	Held    map[document.AssetID]bool
	Failure error
}

type written struct {
	CopyName
	revision int
}

type Unsaved struct {
	ID           CopyID
	Name         string
	RestoredName string
	SavedAt      time.Time
	CopiedAt     time.Time
}

func (w *Workspace) KeepCopies(ticks <-chan time.Time) {
	for range ticks {
		w.protect(anyFile)
	}
}

func anyFile(session.Save) bool { return true }

func (w *Workspace) failedAndNotTried(file session.Save) bool {
	return file.State == session.Failed && file.Revision != w.copies[file.Document.ID()].revision
}

func (w *Workspace) protect(due func(session.Save) bool) {
	w.copying.Lock()
	defer w.copying.Unlock()
	files, _ := w.session.Saves()
	for _, file := range files {
		if file.Revision > max(file.Saved, file.Copied) && due(file) {
			w.copy(file.Snapshot)
		}
	}
	for id, copied := range w.copies {
		if slices.ContainsFunc(files, func(f session.Save) bool {
			return f.Document.ID() == id && f.Saved < copied.revision || f.From == id && f.Revision > max(f.Saved, f.Copied)
		}) {
			continue
		}
		if err := w.storage.RemoveCopy(copied.CopyName); err != nil {
			log.Printf("ファイル %s の復旧用コピーを消せません: %v", id, err)
			continue
		}
		delete(w.copies, id)
	}
}

func (w *Workspace) copy(version session.Snapshot) {
	id := version.Document.ID()
	copied, found := w.copies[id]
	if !found {
		copied.CopyName = CopyName{File: id, ID: document.NewID[CopyID]()}
	}
	copied.revision = version.Revision
	w.copies[id] = copied
	at := time.Now()
	err := w.storage.SaveCopy(copied.CopyName, version, w.originals.unsaved(version.Document), at)
	if err != nil {
		log.Printf("ファイル %s の復旧用コピーを作れません: %v", id, err)
	}
	w.session.FinishCopy(id, version.Revision, at, err)
}

func (w *Workspace) findUnsaved() {
	copies, err := w.storage.Copies()
	if err != nil {
		log.Printf("復旧用コピーを調べられません: %v", err)
	}
	for _, copied := range copies {
		failure := copied.Failure
		if failure == nil {
			body, err := w.storage.Load(copied.File)
			contents, saved := copied.Document.Contents(), document.Contents{}
			if err == nil {
				saved = body.Document.Contents()
			}
			if err == nil && (reflect.DeepEqual(contents, saved) || !copied.Kept && body.Revision > copied.Revision) {
				if err := w.storage.RemoveCopy(copied.CopyName); err != nil {
					log.Printf("ファイル %s の復旧用コピーを消せません: %v", copied.File, err)
				}
				continue
			}
			if !copied.hasImages(saved) {
				failure = errors.Join(errors.New("本体に画像がありません"), err)
			}
		}
		if !copied.Kept {
			if err := w.storage.KeepCopy(copied.CopyName); err != nil {
				log.Printf("ファイル %s の復旧用コピーに印を付けられません: %v", copied.File, err)
			} else {
				copied.Kept = true
			}
		}
		if failure != nil {
			log.Printf("ファイル %s の復旧用コピーは、まだ復元できません: %v", copied.File, failure)
			continue
		}
		w.unsaved = append(w.unsaved, copied)
	}
}

func (c Copy) hasImages(saved document.Contents) bool {
	for id := range c.Document.Contents().Assets {
		if _, found := saved.Assets[id]; !found && !c.Held[id] {
			return false
		}
	}
	return true
}

func (w *Workspace) Unsaved() []Unsaved {
	w.mu.Lock()
	defer w.mu.Unlock()
	index, _ := w.storage.Index()
	var all []Unsaved
	for _, copied := range w.unsaved {
		original := index.original(copied)
		all = append(all, Unsaved{copied.ID, original.Name, restoredName(original), original.SavedAt, copied.SavedAt})
	}
	return all
}

func (w *Workspace) keepForCopies(id document.FileID, kept, held map[document.AssetID]document.Asset) {
	for _, copied := range w.unsaved {
		if copied.File != id {
			continue
		}
		for id := range copied.Document.Contents().Assets {
			if asset, found := held[id]; found {
				kept[id] = asset
			}
		}
	}
}

func (w *Workspace) Recover(id CopyID) (document.FileID, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	at := slices.IndexFunc(w.unsaved, func(c Copy) bool { return c.ID == id })
	if at < 0 {
		return "", fmt.Errorf("復旧用コピー: %w", ErrNotFound)
	}
	copied := w.unsaved[at]
	index, err := w.storage.Index()
	if err != nil {
		return "", err
	}
	original := index.original(copied)
	contents := copied.Document.Contents()
	contents.ID, contents.Settings.Name = document.NewID[document.FileID](), restoredName(original)
	images := func(id document.AssetID) (io.ReadCloser, error) {
		kind := contents.Assets[id].Type
		if copied.Held[id] {
			return w.storage.CopyImage(copied.CopyName, id, kind)
		}
		return w.Image(copied.File, id, kind)
	}
	if err := w.register(contents, original.Folder, images); err != nil {
		return "", err
	}
	if err := w.storage.RemoveCopy(copied.CopyName); err != nil {
		log.Printf("ファイル %s の復旧用コピーを消せません: %v", copied.File, err)
	}
	w.unsaved = slices.Delete(w.unsaved, at, at+1)
	return contents.ID, nil
}

func (i Index) original(copied Copy) File {
	file, err := i.file(copied.File)
	if err != nil {
		file.Name = copied.Document.Name()
	}
	if folders := i.shownOrder(); file.Folder == "" && len(folders) > 0 {
		file.Folder = folders[0].ID
	}
	return file
}

func restoredName(original File) string {
	return original.Name + " 復旧"
}
