package appfolder

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const extension = ".aigaki"

var (
	ErrInUse      = errors.New("ほかのアプリが同じ保存先を使っています")
	ErrNotRegular = errors.New("普通のファイルではありません")
)

type Folder struct {
	documents string
	recovery  string
	lock      *os.File
	catalog   *sql.DB
}

func Path() (string, error) {
	if path := os.Getenv("AIGAKI_DATA_FOLDER"); path != "" {
		return path, nil
	}
	folder, err := os.UserConfigDir()
	return filepath.Join(folder, "dev.aigaki.app"), err
}

func Open(path string) (_ *Folder, err error) {
	documents := filepath.Join(path, "documents")
	if err := os.MkdirAll(documents, 0o700); err != nil {
		return nil, err
	}
	lock, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			lock.Close()
		}
	}()
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); errors.Is(err, syscall.EWOULDBLOCK) {
		return nil, ErrInUse
	} else if err != nil {
		return nil, err
	}
	catalog, err := openCatalog(filepath.Join(path, "catalog.sqlite"))
	if err != nil {
		return nil, fmt.Errorf("索引を開けません: %w", err)
	}
	if err := designfile.RemoveUnfinished(documents); err != nil {
		return nil, errors.Join(err, catalog.Close())
	}
	return &Folder{documents, filepath.Join(path, "recovery"), lock, catalog}, nil
}

func (f *Folder) Close() error {
	return errors.Join(f.catalog.Close(), f.lock.Close())
}

func (f *Folder) Path(id document.FileID) string {
	return filepath.Join(f.documents, string(id)+extension)
}

func (f *Folder) Bodies() ([]workspace.FoundBody, error) {
	entries, err := os.ReadDir(f.documents)
	if err != nil {
		return nil, err
	}
	var bodies []workspace.FoundBody
	for _, entry := range entries {
		name, found := strings.CutSuffix(entry.Name(), extension)
		id := document.FileID(name)
		if !found || !document.IsGenerated(id) {
			continue
		}
		info, err := os.Stat(f.Path(id))
		if errors.Is(err, fs.ErrNotExist) || err == nil && !info.Mode().IsRegular() {
			continue
		}
		if err != nil {
			return nil, err
		}
		body, err := f.summarize(id)
		if err != nil {
			body = workspace.Body{ID: id, Name: name, SavedAt: info.ModTime().UTC()}
		}
		bodies = append(bodies, workspace.FoundBody{Body: body, Unreadable: err != nil})
	}
	return bodies, nil
}

func (f *Folder) HasBody(id document.FileID) (bool, error) {
	if !document.IsGenerated(id) {
		return false, nil
	}
	_, err := os.Lstat(f.Path(id))
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

func readBody[T any](f *Folder, id document.FileID, read func(*designfile.Opened) (T, error)) (T, error) {
	body, err := designfile.Open(f.Path(id))
	if err != nil {
		var none T
		return none, err
	}
	defer body.Close()
	return read(body)
}

func (f *Folder) Load(id document.FileID) (session.Snapshot, error) {
	version, err := readBody(f, id, designfile.Read)
	if err == nil && version.Document.ID() != id {
		err = designfile.ErrOtherFile
	}
	return version, err
}

func (f *Folder) Image(from document.FileID, id document.AssetID, kind document.AssetType) (io.ReadCloser, error) {
	content, err := readBody(f, from, func(body *designfile.Opened) ([]byte, error) {
		if !designfile.Holds(body, id, kind) {
			return nil, fmt.Errorf("画像 %q: %w", id, workspace.ErrNotFound)
		}
		return designfile.ReadImage(body, id, kind)
	})
	return io.NopCloser(bytes.NewReader(content)), err
}

func (f *Folder) Save(version session.Snapshot, images workspace.Images) (workspace.Body, error) {
	id := version.Document.ID()
	if err := designfile.Write(f.Path(id), version, images); err != nil {
		return workspace.Body{}, err
	}
	return f.summarize(id)
}

func (f *Folder) LoadOutside(path string) (session.Snapshot, workspace.Images, io.Closer, error) {
	info, err := os.Stat(path)
	if err == nil && !info.Mode().IsRegular() {
		err = ErrNotRegular
	}
	if err != nil {
		return session.Snapshot{}, nil, nil, err
	}
	source, err := designfile.Open(path)
	if err != nil {
		return session.Snapshot{}, nil, nil, err
	}
	version, err := designfile.Read(source)
	if err != nil {
		return session.Snapshot{}, nil, nil, errors.Join(err, source.Close())
	}
	rows := version.Document.Contents().Assets
	images := func(id document.AssetID) (io.ReadCloser, error) {
		row := rows[id]
		content, err := designfile.ReadImage(source, id, row.Type)
		if err == nil {
			err = checkImage(id, row, content)
		}
		return io.NopCloser(bytes.NewReader(content)), err
	}
	return version, images, source, nil
}

func (f *Folder) summarize(id document.FileID) (workspace.Body, error) {
	summary, err := readBody(f, id, designfile.Summarize)
	if err == nil && summary.ID != id {
		err = designfile.ErrOtherFile
	}
	return workspace.Body(summary), err
}
