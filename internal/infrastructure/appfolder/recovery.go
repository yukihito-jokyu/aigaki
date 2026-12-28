package appfolder

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const kept = ".kept"

func (f *Folder) copyPath(name workspace.CopyName) string {
	mark := ""
	if name.Kept {
		mark = kept
	}
	return filepath.Join(f.recovery, string(name.File), string(name.ID)+mark+extension)
}

func (f *Folder) Copies() ([]workspace.Copy, error) {
	folders, err := os.ReadDir(f.recovery)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var copies []workspace.Copy
	for _, folder := range folders {
		file := document.FileID(folder.Name())
		if !document.IsGenerated(file) {
			continue
		}
		path := filepath.Join(f.recovery, folder.Name())
		entries, err := os.ReadDir(path)
		if err := errors.Join(err, designfile.RemoveUnfinished(path)); err != nil {
			log.Printf("%s を調べられません: %v", path, err)
		}
		for _, entry := range entries {
			name, found := strings.CutSuffix(entry.Name(), extension)
			if !found {
				continue
			}
			id, marked := strings.CutSuffix(name, kept)
			copies = append(copies, f.readCopy(workspace.CopyName{File: file, ID: workspace.CopyID(id), Kept: marked}))
		}
	}
	return copies, nil
}

func (f *Folder) readCopy(name workspace.CopyName) workspace.Copy {
	opened, err := designfile.Open(f.copyPath(name))
	if err != nil {
		return workspace.Copy{CopyName: name, Failure: err}
	}
	defer opened.Close()
	version, at, err := designfile.ReadCopy(opened)
	if err == nil && version.Document.ID() != name.File {
		err = designfile.ErrOtherFile
	}
	held := map[document.AssetID]bool{}
	for id, asset := range version.Document.Contents().Assets {
		held[id] = designfile.Holds(opened, id, asset.Type)
	}
	return workspace.Copy{CopyName: name, Snapshot: version, SavedAt: at, Held: held, Failure: err}
}

func (f *Folder) CopyImage(name workspace.CopyName, id document.AssetID, kind document.AssetType) (io.ReadCloser, error) {
	opened, err := designfile.Open(f.copyPath(name))
	if err != nil {
		return nil, err
	}
	defer opened.Close()
	content, err := designfile.ReadImage(opened, id, kind)
	return io.NopCloser(bytes.NewReader(content)), err
}

func (f *Folder) SaveCopy(name workspace.CopyName, version session.Snapshot, images map[document.AssetID][]byte, at time.Time) error {
	path := f.copyPath(name)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return designfile.WriteCopy(path, version, images, at)
}

func (f *Folder) KeepCopy(name workspace.CopyName) error {
	marked := name
	marked.Kept = true
	return designfile.KeepCopy(f.copyPath(name), f.copyPath(marked))
}

func (f *Folder) RemoveCopy(name workspace.CopyName) error {
	return designfile.RemoveCopy(f.copyPath(name))
}
