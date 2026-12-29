package designfile_test

import (
	"bytes"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
)

type dated struct {
	session.Snapshot
	at time.Time
}

func readCopy(path string) (dated, error) {
	return opened(path, func(file *designfile.Opened) (dated, error) {
		version, at, err := designfile.ReadCopy(file)
		return dated{version, at}, err
	})
}

func TestCopyHoldsOnlyTheGivenImages(t *testing.T) {
	path := filepath.Join(t.TempDir(), "copy.aigaki")
	for revision, name := range []string{"前", "後"} {
		version, originals := named(t, name, revision)
		at := time.Date(2026, 12, 24, 14, 41, revision, 123, time.FixedZone("JST", 9*60*60))
		if err := designfile.WriteCopy(path, version, images{"png": originals["png"]}, at); err != nil {
			t.Fatal(err)
		}
		got, err := readCopy(path)
		if err != nil {
			t.Fatal(err)
		}
		if got.Revision != revision || !got.at.Equal(at) || !reflect.DeepEqual(got.Document.Contents(), version.Document.Contents()) {
			t.Errorf("読んだコピー = %+v, want %d 番、%v の %+v", got, revision, at, version.Document.Contents())
		}
		var held []string
		for _, entry := range unpack(t, path) {
			if strings.HasPrefix(entry.header.Name, "assets/") {
				held = append(held, entry.header.Name)
			}
		}
		if content, err := image(path, "png", document.PNG); err != nil || !bytes.Equal(content, originals["png"]) || !slices.Equal(held, []string{"assets/png.png"}) {
			t.Errorf("コピーの画像 = %v, %d バイト, %v, want 渡した assets/png.png だけ", held, len(content), err)
		}
		if _, err := opened(path, designfile.Read); err == nil {
			t.Error("画像の足りないコピーを、本体として読めた")
		}
		alone(t, path)
	}

	complete, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for length := range complete {
		if err := os.WriteFile(path, complete[:length], 0o600); err != nil {
			t.Fatal(err)
		}
		if got, err := readCopy(path); err == nil {
			t.Fatalf("%d バイトのうち %d バイトだけのコピーを読めた: %+v", len(complete), length, got)
		}
	}
	complete[bytes.Index(complete, []byte("PNG の元データ"))] ^= 1
	if err := os.WriteFile(path, complete, 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := readCopy(path); err == nil {
		t.Errorf("画像の壊れたコピーを読めた: %+v", got)
	}
}

func TestOnlyTheNamedCopyIsMarkedOrRemoved(t *testing.T) {
	folder := t.TempDir()
	path := func(name string) string { return filepath.Join(folder, name) }
	for _, name := range []string{"a.aigaki", "b.aigaki", "c.kept.aigaki"} {
		if err := os.WriteFile(path(name), []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := designfile.KeepCopy(path("a.aigaki"), path("a.kept.aigaki")); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := designfile.RemoveCopy(path("b.aigaki")); err != nil {
			t.Errorf("コピーを消す処理 = %v, want もうなくても成功する", err)
		}
	}
	if err := os.Chmod(folder, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(folder, 0o700) })
	if err := designfile.RemoveCopy(path("c.kept.aigaki")); !errors.Is(err, os.ErrPermission) {
		t.Errorf("消せないコピーを消す処理 = %v, want %v", err, os.ErrPermission)
	}

	left := map[string]string{}
	entries, err := os.ReadDir(folder)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		content, err := os.ReadFile(path(entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		left[entry.Name()] = string(content)
	}
	if want := map[string]string{"a.kept.aigaki": "a.aigaki", "c.kept.aigaki": "c.kept.aigaki"}; !maps.Equal(left, want) {
		t.Errorf("残ったファイル = %v, want %v", slices.Sorted(maps.Keys(left)), want)
	}
}
