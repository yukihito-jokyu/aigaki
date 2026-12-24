package appfolder

import (
	"errors"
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
			copied, err := f.readCopy(workspace.CopyName{File: file, ID: workspace.CopyID(id), Kept: marked})
			if err != nil {
				log.Printf("復旧用コピー %s を読めません: %v", filepath.Join(path, entry.Name()), err)
				continue
			}
			copies = append(copies, copied)
		}
	}
	return copies, nil
}

func (f *Folder) readCopy(name workspace.CopyName) (workspace.Copy, error) {
	opened, err := designfile.Open(f.copyPath(name))
	if err != nil {
		return workspace.Copy{}, err
	}
	defer opened.Close()
	version, at, err := designfile.ReadCopy(opened)
	if err == nil && version.Document.ID() != name.File {
		err = designfile.ErrOtherFile
	}
	return workspace.Copy{CopyName: name, Snapshot: version, SavedAt: at}, err
}

func (f *Folder) SaveCopy(name workspace.CopyName, version session.Snapshot, at time.Time) error {
	path := f.copyPath(name)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return designfile.WriteCopy(path, version, at)
}

func (f *Folder) KeepCopy(name workspace.CopyName) error {
	marked := name
	marked.Kept = true
	return designfile.KeepCopy(f.copyPath(name), f.copyPath(marked))
}

func (f *Folder) RemoveCopy(name workspace.CopyName) error {
	return designfile.RemoveCopy(f.copyPath(name))
}
