package designfile

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math/rand/v2"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"syscall"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

var ErrOtherFile = errors.New("保存先が別のファイルになっています")

func Write(path string, version session.Snapshot, original func(document.AssetID) (io.ReadCloser, error)) error {
	return write(path, version, time.Now().UTC(), everyImage, original)
}

func WriteCopy(path string, version session.Snapshot, images map[document.AssetID][]byte, at time.Time) error {
	held := func(id document.AssetID) bool { return images[id] != nil }
	return write(path, version, at.UTC(), held, func(id document.AssetID) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(images[id])), nil
	})
}

func write(path string, version session.Snapshot, savedAt time.Time, needed func(document.AssetID) bool, original func(document.AssetID) (io.ReadCloser, error)) (err error) {
	items, err := encode(formatVersion, version, savedAt)
	if err != nil {
		return err
	}
	path, err = resolve(path)
	if err != nil {
		return fmt.Errorf("保存先を確かめられません: %w", err)
	}
	var current archive
	var opened fs.FileInfo
	body, err := os.Open(path)
	if err == nil {
		defer body.Close()
		current, err = open(body)
		if err == nil {
			opened, err = body.Stat()
		}
		if err == nil && current.manifest.FileID != version.Document.ID() {
			err = ErrOtherFile
		}
		if err == nil {
			err = current.checkRequired()
		}
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("保存先を確かめられません: %w", err)
	}

	name := sha256.Sum256([]byte(filepath.Base(path)))
	folder, prefix := filepath.Dir(path), fmt.Sprintf(".aigaki-%x.tmp-", name[:16])
	if err := removeUnfinished(folder, prefix, random); err != nil {
		return err
	}
	permissions := fs.FileMode(0o666)
	if opened != nil {
		permissions = 0o600
	}
	temporary, err := os.OpenFile(filepath.Join(folder, fmt.Sprintf("%s%016x", prefix, rand.Uint64())), os.O_RDWR|os.O_CREATE|os.O_EXCL, permissions)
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
		if item.json == nil && !needed(item.image) {
			continue
		}
		if err := current.put(writer, item, savedAt, original); err != nil {
			return fmt.Errorf("%s: %w", item.name, err)
		}
	}
	if err := writer.Close(); err != nil {
		return err
	}
	written, err := read(temporary, needed)
	if err != nil {
		return fmt.Errorf("書いた内容を確かめられません: %w", err)
	}
	if written.Revision != version.Revision || !reflect.DeepEqual(written.Document.Contents(), version.Document.Contents()) {
		return errors.New("書いた内容が、保存する文書と違います")
	}
	if opened != nil {
		permissions := opened.Mode().Perm()
		if err := temporary.Chown(-1, int(opened.Sys().(*syscall.Stat_t).Gid)); err != nil {
			permissions = permissions&^0o070 | permissions&0o007<<3
		}
		if err := errors.Join(copyAttributes(body, temporary), temporary.Chmod(permissions)); err != nil {
			return err
		}
	}
	if err := errors.Join(temporary.Sync(), temporary.Close()); err != nil {
		return err
	}
	if err := stillThere(path, opened); err != nil {
		return fmt.Errorf("保存の途中で保存先が変わりました: %w", err)
	}
	if err := os.Rename(temporary.Name(), path); err != nil {
		return err
	}
	replaced = true
	return syncFolder(folder)
}

func resolve(path string) (string, error) {
	target, err := filepath.EvalSymlinks(path)
	if errors.Is(err, fs.ErrNotExist) {
		if _, missing := os.Lstat(path); errors.Is(missing, fs.ErrNotExist) {
			return path, nil
		}
	}
	return target, err
}

func stillThere(path string, opened fs.FileInfo) error {
	now, err := os.Lstat(path)
	if opened == nil && errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err == nil && (opened == nil || !os.SameFile(opened, now)) {
		return ErrOtherFile
	}
	return err
}

var (
	random     = regexp.MustCompile(`^[0-9a-f]{16}$`)
	unfinished = regexp.MustCompile(`^\.aigaki-[0-9a-f]{32}\.tmp-[0-9a-f]{16}$`)
)

func RemoveUnfinished(folder string) error {
	return removeUnfinished(folder, "", unfinished)
}

func removeUnfinished(folder, prefix string, rest *regexp.Regexp) error {
	entries, err := os.ReadDir(folder)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		suffix, found := strings.CutPrefix(entry.Name(), prefix)
		if found && rest.MatchString(suffix) && entry.Type().IsRegular() {
			if err := os.Remove(filepath.Join(folder, entry.Name())); err != nil {
				return err
			}
		}
	}
	return nil
}

func RemoveSocket(path string) error {
	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) || err == nil && info.Mode().Type() != fs.ModeSocket {
		return nil
	}
	if err != nil {
		return err
	}
	return os.Remove(path)
}

func KeepCopy(path, kept string) error {
	return os.Rename(path, kept)
}

func RemoveCopy(path string) error {
	err := os.Remove(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

func SetAside(path string) error {
	return os.Rename(path, fmt.Sprintf("%s.broken-%016x", path, rand.Uint64()))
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
