package designfile_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
)

func TestSavingThroughALinkKeepsTheLink(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	real, link := filepath.Join(t.TempDir(), "real.aigaki"), filepath.Join(t.TempDir(), "link.aigaki")
	write(t, real, saved, originals)
	if err := os.Symlink(real, link); err != nil {
		t.Fatal(err)
	}
	linkFolder := filepath.Dir(link)
	t.Cleanup(func() { os.Chmod(linkFolder, 0o700) })
	if err := os.Chmod(linkFolder, 0o500); err != nil {
		t.Fatal(err)
	}
	write(t, link, next, nil)
	if to, err := os.Readlink(link); err != nil || to != real {
		t.Errorf("リンク先 = %q, %v", to, err)
	}
	holds(t, real, next, originals)
	alone(t, link)
	alone(t, real)
}

func TestSavingThroughABrokenLinkFails(t *testing.T) {
	version, originals := named(t, "前", 1)
	link := filepath.Join(t.TempDir(), "link.aigaki")
	if err := os.Symlink("ない.aigaki", link); err != nil {
		t.Fatal(err)
	}
	if err := designfile.Write(link, version, originals.open); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("リンク先がない保存 = %v", err)
	}
	if to, err := os.Readlink(link); err != nil || to != "ない.aigaki" {
		t.Errorf("リンク先 = %q, %v", to, err)
	}
	alone(t, link)
}

func permissions(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestNewFileHasOrdinaryPermissions(t *testing.T) {
	version, originals := named(t, "前", 1)
	path, ordinary := filepath.Join(t.TempDir(), "file.aigaki"), filepath.Join(t.TempDir(), "ordinary")
	write(t, path, version, originals)
	if f, err := os.Create(ordinary); err != nil || f.Close() != nil {
		t.Fatal(err)
	}
	if got, want := permissions(t, path), permissions(t, ordinary); got != want {
		t.Errorf("新しいファイルの権限 = %o, want %o", got, want)
	}
}

func TestSavingKeepsPermissionsAndAttributes(t *testing.T) {
	version, originals := named(t, "前", 1)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, version, originals)
	attributes := map[string]string{
		"com.apple.metadata:_kMDItemUserTags": "62706c6973743030a101545265640a36080a00000000000001010000000000000002000000000000000000000000000000000f",
		"aigaki.test":                         "00ff",
	}
	xattr := func(args ...string) string {
		t.Helper()
		out, err := exec.Command("xattr", append(args, path)...).CombinedOutput()
		if err != nil {
			t.Fatalf("xattr %v: %v\n%s", args, err, out)
		}
		return string(bytes.ToLower(bytes.Join(bytes.Fields(out), nil)))
	}
	for name, value := range attributes {
		xattr("-wx", name, value)
	}
	for _, want := range []os.FileMode{0o640, 0o666, 0o600, 0o444} {
		if err := os.Chmod(path, want); err != nil {
			t.Fatal(err)
		}
		version.Revision++
		write(t, path, version, nil)
		if got := permissions(t, path); got != want {
			t.Errorf("保存の後の権限 = %o, want %o", got, want)
		}
		for name, value := range attributes {
			if got := xattr("-px", name); got != value {
				t.Errorf("保存の後の %s = %s, want %s", name, got, value)
			}
		}
	}
	holds(t, path, version, originals)
}

func TestOnlyUnfinishedSavesAreRemoved(t *testing.T) {
	version, originals := named(t, "前", 1)
	folder := t.TempDir()
	path := filepath.Join(folder, "file.aigaki")
	const unfinished = ".file.aigaki.tmp-0123456789abcdef"
	files := []string{
		unfinished + "0",
		unfinished + ".txt",
		"a" + unfinished,
		".file.aigaki.tmp-personal-notes",
		".file.aigaki.tmp-012345678",
		".file.aigaki.tmp-ABCDEF0123456789",
		".other.aigaki.tmp-0123456789abcdef",
		"file.aigaki.tmp-0123456789abcdef",
	}
	for _, name := range append(files, unfinished) {
		if err := os.WriteFile(filepath.Join(folder, name), []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	directory, link := filepath.Join(folder, ".file.aigaki.tmp-000000000000000d"), filepath.Join(folder, ".file.aigaki.tmp-000000000000000e")
	if err := errors.Join(os.Mkdir(directory, 0o700), os.Symlink(files[0], link)); err != nil {
		t.Fatal(err)
	}
	write(t, path, version, originals)

	for _, name := range files {
		if content, err := os.ReadFile(filepath.Join(folder, name)); err != nil || string(content) != name {
			t.Errorf("利用者のファイルが変わった: %q, %v", content, err)
		}
	}
	for _, kept := range []string{directory, link} {
		if _, err := os.Lstat(kept); err != nil {
			t.Error(err)
		}
	}
	if _, err := os.Lstat(filepath.Join(folder, unfinished)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("書きかけの一時ファイルが残った: %v", err)
	}
}

func TestFileReplacedWhileSavingIsNotOverwritten(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	next = withPhoto(t, next)
	contents := saved.Document.Contents()
	contents.ID = "other"
	other := snapshot(t, contents, 1)
	for name, existing := range map[string]bool{"本体がある": true, "本体がない": false} {
		t.Run(name, func(t *testing.T) {
			path, arriving := filepath.Join(t.TempDir(), "file.aigaki"), filepath.Join(t.TempDir(), "other.aigaki")
			if existing {
				write(t, path, saved, originals)
			}
			write(t, arriving, other, originals)
			moved := false
			err := designfile.Write(path, next, func(id document.AssetID) (io.ReadCloser, error) {
				if id != "added" {
					return originals.open(id)
				}
				moved = true
				return io.NopCloser(bytes.NewReader(nil)), os.Rename(arriving, path)
			})
			if !moved || !errors.Is(err, designfile.ErrOtherFile) {
				t.Errorf("置き換わった保存先への保存 = %v", err)
			}
			holds(t, path, other, originals)
			alone(t, path)
		})
	}
}

func TestFileRemovedWhileSavingIsNotRecreated(t *testing.T) {
	saved, originals := named(t, "前", 1)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	err := designfile.Write(path, withPhoto(t, saved), func(document.AssetID) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(nil)), os.Remove(path)
	})
	if !errors.Is(err, os.ErrNotExist) {
		t.Errorf("本体がなくなった保存 = %v", err)
	}
	if entries, err := os.ReadDir(filepath.Dir(path)); err != nil || len(entries) != 0 {
		t.Errorf("ファイルが残った: %v, %v", entries, err)
	}
}

func flip(t *testing.T, path, name string) []byte {
	t.Helper()
	r, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	content, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range r.File {
		if f.Name == name {
			at, err := f.DataOffset()
			if err != nil {
				t.Fatal(err)
			}
			content[at+int64(f.CompressedSize64)/2] ^= 0xff
		}
	}
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatal(err)
	}
	return content
}

func TestSavingRepairsBrokenPages(t *testing.T) {
	const page = "pages/page1.json"
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	for name, damage := range map[string]func(path string){
		"ページがない":                       func(path string) { pack(t, path, without(page)(unpack(t, path))) },
		"ページが JSON でない":                func(path string) { pack(t, path, replaceIn(page, `{`, ``)(unpack(t, path))) },
		"ページの 1 バイトが変わった":              func(path string) { flip(t, path, page) },
		"document.json の 1 バイトが変わった":   func(path string) { flip(t, path, "document.json") },
		"components.json の 1 バイトが変わった": func(path string) { flip(t, path, "components.json") },
		"variables.json の 1 バイトが変わった":  func(path string) { flip(t, path, "variables.json") },
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "file.aigaki")
			write(t, path, saved, originals)
			damage(path)
			if _, err := designfile.Read(path); err == nil {
				t.Fatal("壊した本体を読めた")
			}
			write(t, path, next, nil)
			holds(t, path, next, originals)
		})
	}
}

func TestBrokenImageIsNotCopied(t *testing.T) {
	saved, originals := named(t, "前", 1)
	next, _ := named(t, "後", 2)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, saved, originals)
	damaged := flip(t, path, "assets/png.png")
	if err := designfile.Write(path, next, originals.open); !errors.Is(err, zip.ErrChecksum) {
		t.Errorf("壊れた画像を写す保存 = %v", err)
	}
	if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, damaged) {
		t.Errorf("失敗した保存が本体を変えた: %v", err)
	}
	alone(t, path)
}
