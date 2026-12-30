package appfolder

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func (f *Folder) copyPath(name workspace.CopyName) string {
	return filepath.Join(f.recovery, string(name.File), string(name.ID)+extension)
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
	var missed error
	for _, folder := range folders {
		file := document.FileID(folder.Name())
		if !document.IsGenerated(file) {
			continue
		}
		path := filepath.Join(f.recovery, folder.Name())
		entries, err := os.ReadDir(path)
		if err := errors.Join(err, designfile.RemoveUnfinished(path)); err != nil {
			missed = errors.Join(missed, err)
		}
		for _, entry := range entries {
			if id, found := strings.CutSuffix(entry.Name(), extension); found {
				copies = append(copies, f.readCopy(workspace.CopyName{File: file, ID: workspace.CopyID(id)}))
			}
		}
	}
	return copies, missed
}

func (f *Folder) readCopy(name workspace.CopyName) workspace.Copy {
	opened, err := designfile.Open(f.copyPath(name))
	if err != nil {
		return workspace.Copy{CopyName: name, Failure: err}
	}
	defer opened.Close()
	version, at, err := designfile.ReadCopy(opened)
	if err != nil {
		return workspace.Copy{CopyName: name, Failure: err}
	}
	if version.Document.ID() != name.File {
		return workspace.Copy{CopyName: name, Failure: designfile.ErrOtherFile}
	}
	held := map[document.AssetID]bool{}
	for id, asset := range version.Document.Contents().Assets {
		held[id] = designfile.Holds(opened, id, asset.Type)
	}
	return workspace.Copy{CopyName: name, Snapshot: version, SavedAt: at, Held: held}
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

func (f *Folder) RemoveCopy(name workspace.CopyName) error {
	return designfile.RemoveCopy(f.copyPath(name))
}
