package appfolder_test

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const outsideID document.FileID = "OUTSIDEAAAAAAAAAAAAAAAAAAA"

func picture(id document.AssetID) []byte {
	return append(pngOf(20, 10), "PNG の元データ "+id...)
}

func otherEnd(content []byte) []byte {
	other := bytes.Clone(content)
	other[len(other)-1] ^= 1
	return other
}

type app struct {
	*workspace.Workspace
	session *session.Session
	storage *appfolder.Folder
	path    string
}

func start(t testing.TB, path string) app {
	t.Helper()
	return startWith(t, path, func(f *appfolder.Folder) workspace.Storage { return f })
}

func startWith(t testing.TB, path string, wrap func(*appfolder.Folder) workspace.Storage) app {
	t.Helper()
	storage, err := appfolder.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	files := session.New(func(session.Change) {})
	w, err := workspace.Open(wrap(storage), files)
	if err != nil {
		t.Fatal(err)
	}
	a := app{w, files, storage, path}
	t.Cleanup(func() { a.storage.Close() })
	return a
}

func (a app) restart(t testing.TB) app {
	t.Helper()
	if err := a.storage.Close(); err != nil {
		t.Fatal(err)
	}
	return start(t, a.path)
}

func (a app) body(id document.FileID) string {
	return filepath.Join(a.path, "documents", string(id)+".aigaki")
}

func (a app) trashed(id document.FileID) string {
	return filepath.Join(a.path, "trash", filepath.Base(a.body(id)))
}

func (a app) trash(id document.FileID) error {
	return errors.Join(os.MkdirAll(filepath.Dir(a.trashed(id)), 0o700), os.Rename(a.body(id), a.trashed(id)))
}

func (a app) list(t testing.TB) workspace.Index {
	t.Helper()
	index, err := a.List()
	if err != nil {
		t.Fatal(err)
	}
	return index
}

func (a app) file(t testing.TB, id document.FileID) workspace.File {
	t.Helper()
	files := a.list(t).Files
	i := slices.IndexFunc(files, func(f workspace.File) bool { return f.ID == id })
	if i < 0 {
		t.Fatalf("一覧に %q がない: %+v", id, files)
	}
	return files[i]
}

func (a app) open(t testing.TB, id document.FileID) session.Snapshot {
	t.Helper()
	version := read(t, a.body(id))
	opened, err := a.session.Open(version.Document.Contents(), version.Revision)
	if err != nil {
		t.Fatal(err)
	}
	return opened
}

func must[T any](t testing.TB) func(T, error) T {
	return func(value T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
}

func check(t testing.TB, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func (a app) folders(t testing.TB) (signup, checkout workspace.FolderID) {
	t.Helper()
	shop := must[workspace.ProjectID](t)(a.CreateProject("オンラインストア"))
	signup = must[workspace.FolderID](t)(a.CreateFolder(shop, "会員登録"))
	checkout = must[workspace.FolderID](t)(a.CreateFolder(shop, "購入手続き"))
	return signup, checkout
}

func design(id document.FileID, name string) document.Contents {
	return document.Contents{
		ID:       id,
		Settings: document.Settings{Name: name, Mode: document.Dark, PageOrder: []document.PageID{"second", "first"}},
		Pages: map[document.PageID]document.Page{
			"first":  {Name: "入力", Children: []document.ElementID{"photo"}},
			"second": {Name: "確認"},
		},
		Elements: map[document.ElementID]document.Element{
			"photo": {Attributes: document.Attributes{Name: "写真", Width: 20, Height: 10, Content: document.Image{Asset: "photo"}}},
		},
		Components: map[document.ComponentID]document.Component{},
		Colors:     map[document.VariableID]document.Variable[document.Color]{},
		Numbers:    map[document.VariableID]document.Variable[float64]{"day": {Name: "day", Light: 30, Dark: 5}, "night": {Name: "night", Light: 5, Dark: 45}},
		Assets: map[document.AssetID]document.Asset{
			"photo": {Type: document.PNG, Width: 20, Height: 10},
			"logo":  {Type: document.PNG, Width: 20, Height: 10},
		},
	}
}

func write(t testing.TB, path string, contents document.Contents, revision int) {
	t.Helper()
	doc, err := document.New(contents)
	if err == nil {
		err = designfile.Write(path, session.Snapshot{Document: doc, Revision: revision}, func(id document.AssetID) (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(picture(id))), nil
		})
	}
	check(t, err)
}

func outside(t testing.TB, id document.FileID) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "持ち込み.aigaki")
	write(t, path, design(id, "旅のしおり"), 7)
	return path
}

func read(t testing.TB, path string) session.Snapshot {
	t.Helper()
	return must[session.Snapshot](t)(opened(path, designfile.Read))
}

func opened[T any](path string, read func(*designfile.Opened) (T, error)) (T, error) {
	file, err := designfile.Open(path)
	if err != nil {
		var none T
		return none, err
	}
	defer file.Close()
	return read(file)
}

func image(path string, id document.AssetID, kind document.AssetType) ([]byte, error) {
	return opened(path, func(file *designfile.Opened) ([]byte, error) { return designfile.ReadImage(file, id, kind) })
}

func holds(t testing.TB, path string, want document.Contents) {
	t.Helper()
	if got := read(t, path).Document.Contents(); !reflect.DeepEqual(got, want) {
		t.Errorf("%s の中身が違う\n got %+v\nwant %+v", filepath.Base(path), got, want)
	}
	for id, asset := range want.Assets {
		if content, err := image(path, id, asset.Type); err != nil || !bytes.Equal(content, picture(id)) {
			t.Errorf("画像 %q が元データと違う: %d バイト, %v", id, len(content), err)
		}
	}
}

func bytesOf(t testing.TB, path string) []byte {
	t.Helper()
	return must[[]byte](t)(os.ReadFile(path))
}

func (a app) matchesBodies(t testing.TB) {
	t.Helper()
	listed := map[document.FileID]workspace.Body{}
	for _, file := range a.list(t).Files {
		listed[file.ID] = file.Body
	}
	for _, entry := range must[[]os.DirEntry](t)(os.ReadDir(filepath.Join(a.path, "documents"))) {
		name, isBody := strings.CutSuffix(entry.Name(), ".aigaki")
		if !isBody {
			t.Errorf("documents に、本体でない %q が残っている", entry.Name())
			continue
		}
		summary := must[designfile.Summary](t)(opened(filepath.Join(a.path, "documents", entry.Name()), designfile.Summarize))
		if got, found := listed[document.FileID(name)]; !found || got != workspace.Body(summary) {
			t.Errorf("一覧の %+v が、本体の %+v と違う", got, summary)
		}
		delete(listed, document.FileID(name))
	}
	if len(listed) > 0 {
		t.Errorf("本体のないファイルが一覧にある: %+v", listed)
	}
}

func refuses(t testing.TB, what string, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Errorf("%s = %v, want %v", what, err, want)
	}
}

func damage(t testing.TB, path string, change func([]byte) []byte) {
	t.Helper()
	check(t, os.WriteFile(path, change(bytesOf(t, path)), 0o600))
}

func numbered(i int) string { return fmt.Sprintf("名前 %d", i) }
