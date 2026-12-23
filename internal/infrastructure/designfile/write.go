package designfile

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

var ErrOtherFile = errors.New("保存先が別のデザインファイルになっています")

func Write(path string, version session.Snapshot, original func(document.AssetID) (io.ReadCloser, error)) (err error) {
	savedAt := time.Now().UTC()
	items, err := encode(version, savedAt)
	if err != nil {
		return err
	}
	var current archive
	body, err := os.Open(path)
	if err == nil {
		defer body.Close()
		current, err = open(body)
		if err == nil && current.manifest.FileID != version.Document.ID() {
			err = ErrOtherFile
		}
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("保存先を確かめられません: %w", err)
	}

	folder, prefix := filepath.Dir(path), "."+filepath.Base(path)+".tmp-"
	if err := removeUnfinished(folder, prefix); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(folder, prefix+"*")
	if err != nil {
		return err
	}
	replaced := false
	defer func() {
		if !replaced {
			temporary.Close()
			err = errors.Join(err, os.Remove(temporary.Name()))
		}
	}()

	writer := zip.NewWriter(temporary)
	for _, item := range items {
		if err := current.put(writer, item, savedAt, original); err != nil {
			return fmt.Errorf("%s: %w", item.name, err)
		}
	}
	if err := writer.Close(); err != nil {
		return err
	}
	written, err := read(temporary)
	if err != nil {
		return fmt.Errorf("書いた内容を確かめられません: %w", err)
	}
	if written.Revision != version.Revision || !reflect.DeepEqual(written.Document.Contents(), version.Document.Contents()) {
		return errors.New("書いた内容が、保存する文書と違います")
	}
	if err := errors.Join(temporary.Sync(), temporary.Close()); err != nil {
		return err
	}
	if err := os.Rename(temporary.Name(), path); err != nil {
		return err
	}
	replaced = true
	return syncFolder(folder)
}

func removeUnfinished(folder, prefix string) error {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), prefix) {
			if err := os.Remove(filepath.Join(folder, entry.Name())); err != nil {
				return err
			}
		}
	}
	return nil
}

func (a archive) put(to *zip.Writer, item item, savedAt time.Time, original func(document.AssetID) (io.ReadCloser, error)) error {
	stored := a.files[item.name]
	if stored != nil && (item.json == nil || a.holds(item)) {
		return to.Copy(stored)
	}
	header := &zip.FileHeader{Name: item.name, Method: zip.Deflate, Modified: savedAt}
	content := io.NopCloser(bytes.NewReader(item.json))
	if item.json == nil {
		header.Method = zip.Store
		var err error
		if content, err = original(item.image); err != nil {
			return fmt.Errorf("画像の元データを読めません: %w", err)
		}
	}
	defer content.Close()
	w, err := to.CreateHeader(header)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, content)
	return err
}

func (a archive) holds(item item) bool {
	if a.files[item.name].UncompressedSize64 != uint64(len(item.json)) {
		return false
	}
	content, err := a.content(item.name)
	return err == nil && bytes.Equal(content, item.json)
}

func syncFolder(path string) error {
	folder, err := os.Open(path)
	if err != nil {
		return err
	}
	defer folder.Close()
	return folder.Sync()
}
