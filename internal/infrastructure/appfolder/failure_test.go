package appfolder_test

import (
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

const (
	leftoverFix = `失敗を返す処理は、途中までの変更を残さない。残すと、やり直したときに同じものが 2 つできる。直し方:
- 失敗しうる確認と読み込みを、最初の書き込みより前に移す。
- 書き込みを 1 回にまとめる。本体を書く間に確定した編集は、書き直さずに、開いているファイルの未保存の編集にする。自動保存が書く。
- 開いているファイルを閉じるか変えるのは、失敗しうる処理が終わった後にする。先に閉じるなら、失敗したときに、session.Close が返す関数で元の位置に戻す。
- 保存失敗にするのは、本体を書けなかったファイルだけにする。StartSave で保存中にしたら、必ず FinishSave で終える。
- 残すと決めるなら、人と決めて、docs/design/files の設計書の「失敗したとき」に書き、failure_test.go の decided に理由と一緒に足す。`
	operationFix = "直し方: failure_test.go の operations に、この処理が成功する呼び出しを 1 行足す"
	callFix      = "直し方: failure_test.go の faulty に、この処理を try で包むメソッドを足し、operations のどれかから呼ばれるようにする"
)

const (
	listed     = "一覧の変化"
	added      = "増えたファイル"
	changed    = "変わったファイル"
	removed    = "消えたファイル"
	arranged   = "開いているファイルの並びの変化"
	edited     = "開いているファイルの中身の変化"
	saveState  = "保存の状態の変化"
	wrongState = "本体を書けたかどうかに合わない保存の状態"
	others     = "ほかの開いているファイルの変化"
	permitted  = "変わった許可"
)

const bodyWins = "名前と番号は本体が正しく、索引は写しである。次の起動で、索引が本体に合う（workspace.md）"

const saveIsShown = "本体を書けなければ保存失敗、書けたら保存済みにする（autosave.md）"

var decided = []struct {
	operation, call string
	left            []string
	reason          string
}{
	{"CreateFile", "Record", []string{added}, bodyWins},
	{"Import", "Record", []string{added}, bodyWins},
	{"SaveAs", "Record", []string{added}, bodyWins},
	{"Recover", "Record", []string{added}, bodyWins},
	{"Save", "Record", []string{changed}, bodyWins},
	{"RenameFile", "Record", []string{changed, edited, saveState}, bodyWins},
	{"RenameFile", "Save", []string{edited, saveState}, "開いているファイルの名前の変更は、未保存の編集として残し、保存失敗の画面で知らせる（workspace.md）"},
	{"Save", "", []string{saveState}, saveIsShown},
	{"CloseFile", "", []string{saveState}, saveIsShown},
	{"DeleteFile", "", []string{saveState}, saveIsShown},
	{"CloseFile", "", []string{listed, changed}, "閉じる間に編集が確定すると、保存をやり直す。やり直しが失敗しても、直前の本体を残す（autosave.md）"},
	{"DeleteFile", "", []string{listed, changed}, "保存していない編集は、ゴミ箱に移す前に本体に書く。移せなくても、書けた編集は残す（workspace.md）"},
}

type faulty struct {
	*appfolder.Folder
	during  func()
	failing int
	calls   []string
	called  map[string]bool
}

func (f *faulty) try(call string, run func() error) error {
	f.calls, f.called[call] = append(f.calls, call), true
	if len(f.calls) == f.failing {
		return syscall.ENOSPC
	}
	return run()
}

func (f *faulty) Index() (index workspace.Index, err error) {
	err = f.try("Index", func() error { index, err = f.Folder.Index(); return err })
	return index, err
}

func (f *faulty) AddProject(p workspace.Project) error {
	return f.try("AddProject", func() error { return f.Folder.AddProject(p) })
}

func (f *faulty) RenameProject(id workspace.ProjectID, name string) error {
	return f.try("RenameProject", func() error { return f.Folder.RenameProject(id, name) })
}

func (f *faulty) RemoveProject(id workspace.ProjectID) error {
	return f.try("RemoveProject", func() error { return f.Folder.RemoveProject(id) })
}

func (f *faulty) AddFolder(d workspace.Folder, holding ...document.FileID) error {
	return f.try("AddFolder", func() error { return f.Folder.AddFolder(d, holding...) })
}

func (f *faulty) RenameFolder(id workspace.FolderID, name string) error {
	return f.try("RenameFolder", func() error { return f.Folder.RenameFolder(id, name) })
}

func (f *faulty) RemoveFolder(id workspace.FolderID) error {
	return f.try("RemoveFolder", func() error { return f.Folder.RemoveFolder(id) })
}

func (f *faulty) Place(id document.FileID, folder workspace.FolderID) error {
	return f.try("Place", func() error { return f.Folder.Place(id, folder) })
}

func (f *faulty) Record(state workspace.State, bodies ...workspace.Body) error {
	return f.try("Record", func() error { return f.Folder.Record(state, bodies...) })
}

func (f *faulty) Bodies() (bodies []workspace.FoundBody, err error) {
	err = f.try("Bodies", func() error { bodies, err = f.Folder.Bodies(); return err })
	return bodies, err
}

func (f *faulty) HasBody(id document.FileID) (found bool, err error) {
	err = f.try("HasBody", func() error { found, err = f.Folder.HasBody(id); return err })
	return found, err
}

func (f *faulty) Load(id document.FileID) (version session.Snapshot, err error) {
	err = f.try("Load", func() error { version, err = f.Folder.Load(id); return err })
	return version, err
}

func (f *faulty) Image(from document.FileID, id document.AssetID, kind document.AssetType) (image io.ReadCloser, err error) {
	err = f.try("Image", func() error { image, err = f.Folder.Image(from, id, kind); return err })
	return image, err
}

func (f *faulty) LoadImage(path string) (asset document.Asset, content []byte, err error) {
	err = f.try("LoadImage", func() error { asset, content, err = f.Folder.LoadImage(path); return err })
	return asset, content, err
}

func (f *faulty) Save(version session.Snapshot, images workspace.Images) (body workspace.Body, err error) {
	if during := f.during; during != nil {
		f.during = nil
		during()
	}
	err = f.try("Save", func() error { body, err = f.Folder.Save(version, images); return err })
	return body, err
}

func (f *faulty) Copies() (copies []workspace.Copy, err error) {
	err = f.try("Copies", func() error { copies, err = f.Folder.Copies(); return err })
	return copies, err
}

func (f *faulty) SaveCopy(name workspace.CopyName, version session.Snapshot, images map[document.AssetID][]byte, at time.Time) error {
	return f.try("SaveCopy", func() error { return f.Folder.SaveCopy(name, version, images, at) })
}

func (f *faulty) CopyImage(name workspace.CopyName, id document.AssetID, kind document.AssetType) (image io.ReadCloser, err error) {
	err = f.try("CopyImage", func() error { image, err = f.Folder.CopyImage(name, id, kind); return err })
	return image, err
}

func (f *faulty) KeepCopy(name workspace.CopyName) error {
	return f.try("KeepCopy", func() error { return f.Folder.KeepCopy(name) })
}

func (f *faulty) RemoveCopy(name workspace.CopyName) error {
	return f.try("RemoveCopy", func() error { return f.Folder.RemoveCopy(name) })
}

func (f *faulty) LoadOutside(path string) (version session.Snapshot, images workspace.Images, source io.Closer, err error) {
	err = f.try("LoadOutside", func() error { version, images, source, err = f.Folder.LoadOutside(path); return err })
	return version, images, source, err
}

func (f *faulty) Permissions() (all []access.Permission, err error) {
	err = f.try("Permissions", func() error { all, err = f.Folder.Permissions(); return err })
	return all, err
}

func (f *faulty) SetPermission(p access.Permission) error {
	return f.try("SetPermission", func() error { return f.Folder.SetPermission(p) })
}

func (f *faulty) RemovePermission(q access.Question) error {
	return f.try("RemovePermission", func() error { return f.Folder.RemovePermission(q) })
}

type trial struct {
	app
	faults      *faulty
	permissions *access.Access
}

func TestFailuresLeaveNothingBehind(t *testing.T) {
	prepared := start(t, t.TempDir())
	signup, checkout := prepared.folders(t)
	shop := prepared.list(t).Projects[0].ID
	empty := must[workspace.ProjectID](t)(prepared.CreateProject("空のプロジェクト"))
	must[document.FileID](t)(prepared.Import(outside(t, outsideID), signup))
	prepared.open(t, outsideID)
	check(t, prepared.storage.SaveCopy(workspace.CopyName{File: outsideID, ID: "COPY"}, prepared.edit(t, outsideID, "コピーにだけある編集"), map[document.AssetID][]byte{"photo": picture("photo")}, time.Now()))
	first := must[document.FileID](t)(prepared.CreateFile(signup, "先に開くファイル"))
	last := must[document.FileID](t)(prepared.CreateFile(signup, "後に開くファイル"))
	question := access.Question{Source: "2DC432GLL2/codex", File: outsideID}
	check(t, prepared.storage.SetPermission(access.Permission{Question: question, Level: access.ReadOnly}))
	check(t, prepared.storage.Close())
	source := outside(t, "IMPORTEDAAAAAAAAAAAAAAAAAA")
	photo := imageFile(t, "写真.png", pngOf(3, 2))

	operations := map[string]func(a trial) error{
		"Set": func(a trial) error {
			return a.permissions.Set(access.Permission{Question: question, Level: access.Editable})
		},
		"Revoke":        func(a trial) error { return a.permissions.Revoke(question) },
		"Check":         func(a trial) error { return a.permissions.Check(question.Source, outsideID, access.ReadOnly) },
		"State":         func(a trial) error { _, err := a.permissions.State(); return err },
		"List":          func(a trial) error { _, err := a.List(); return err },
		"CreateProject": func(a trial) error { _, err := a.CreateProject("個人サイト"); return err },
		"CreateFolder":  func(a trial) error { _, err := a.CreateFolder(shop, "特集"); return err },
		"RenameProject": func(a trial) error { return a.RenameProject(shop, "後") },
		"DeleteProject": func(a trial) error { return a.DeleteProject(empty) },
		"RenameFolder":  func(a trial) error { return a.RenameFolder(signup, "後") },
		"DeleteFolder":  func(a trial) error { return a.DeleteFolder(checkout) },
		"DeleteFile": func(a trial) error {
			return a.DeleteFile(outsideID, func(id document.FileID) error { return a.faults.try("ゴミ箱", func() error { return a.trash(id) }) })
		},
		"CreateFile": func(a trial) error { _, err := a.CreateFile(checkout, "新規"); return err },
		"MoveFile":   func(a trial) error { return a.MoveFile(outsideID, checkout) },
		"OpenFile":   func(a trial) error { _, err := a.OpenFile(outsideID); return err },
		"ReadFile":   func(a trial) error { _, err := a.ReadFile(outsideID); return err },
		"CloseFile":  func(a trial) error { return a.CloseFile(outsideID) },
		"Save":       func(a trial) error { return a.Save(outsideID) },
		"RenameFile": func(a trial) error { return a.RenameFile(outsideID, "後") },
		"SaveAs":     func(a trial) error { _, err := a.SaveAs(outsideID, "別名"); return err },
		"Import":     func(a trial) error { _, err := a.Import(source, checkout); return err },
		"FindFile":   func(a trial) error { _, err := a.FindFile(outsideID); return err },
		"Discard":    func(a trial) error { a.Discard(nil); return nil },
		"Recover":    func(a trial) error { _, err := a.Recover("COPY"); return err },
		"FileAt": func(a trial) error {
			_, err := a.FileAt([]string{"オンラインストア", "会員登録", "旅のしおり"})
			return err
		},
		"CurrentFile": func(a trial) error {
			a.session.Show(outsideID)
			_, err := a.CurrentFile()
			return err
		},
		"AwaitDraft": func(a trial) error { return a.AwaitDraft() },
		"TakeImage":  func(a trial) error { _, _, err := a.TakeImage(outsideID, photo); return err },
		"Image":      func(a trial) error { _, err := a.Image(outsideID, "photo", document.PNG); return err },
	}
	situations := map[string]func(t *testing.T, a app) (during func()){
		"開いていない": func(*testing.T, app) func() { return nil },
		"未保存の編集がある": func(t *testing.T, a app) func() {
			a.open(t, outsideID)
			a.edit(t, outsideID, "未保存の編集")
			return nil
		},
		"本体を書く間に編集する": func(t *testing.T, a app) func() {
			a.open(t, outsideID)
			a.edit(t, outsideID, "未保存の編集")
			return func() { a.edit(t, outsideID, "本体を書く間の編集") }
		},
		"本体を書く間に閉じる": func(t *testing.T, a app) func() {
			a.open(t, outsideID)
			return func() { a.session.Close(outsideID) }
		},
	}

	var results sync.Mutex
	called, succeeded := map[string]bool{}, map[string]bool{}
	attempt := func(t *testing.T, operation, situation string, failing int) (reached bool) {
		folder := t.TempDir()
		check(t, os.CopyFS(folder, os.DirFS(prepared.path)))
		faults := &faulty{called: map[string]bool{}}
		a := startWith(t, folder, func(f *appfolder.Folder) workspace.Storage { faults.Folder = f; return faults })
		defer a.storage.Close()
		a.open(t, first)
		during := situations[situation](t, a)
		a.open(t, last)
		documents := filepath.Join(folder, "documents")
		permissions := access.New(faults, 0, func(int) {})
		index, bodies, allowed := a.list(t), tree(t, documents), must[[]access.Permission](t)(a.storage.Permissions())
		files, _ := a.session.Saves()
		if during != nil {
			faults.during = func() {
				during()
				files, _ = a.session.Saves()
			}
		}

		faults.calls, faults.failing = nil, failing
		err := operations[operation](trial{a, faults, permissions})
		calls := faults.calls
		faults.failing = 0
		results.Lock()
		maps.Copy(called, faults.called)
		if reached = len(calls) >= failing; !reached && err == nil {
			succeeded[operation] = true
		}
		results.Unlock()
		if err == nil {
			return reached
		}
		left := leftovers(bodies, tree(t, documents))
		if !reflect.DeepEqual(a.list(t), index) {
			left = append(left, listed)
		}
		now, _ := a.session.Saves()
		unwritten := reached && slices.Contains([]string{"Save", "Image"}, calls[failing-1])
		left = append(left, disturbed(files, now, unwritten)...)
		if !slices.Equal(must[[]access.Permission](t)(a.storage.Permissions()), allowed) {
			left = append(left, permitted)
		}
		for _, d := range decided {
			if d.operation == operation && (d.call == "" || reached && d.call == calls[failing-1]) {
				left = slices.DeleteFunc(left, func(kind string) bool { return slices.Contains(d.left, kind) })
			}
		}
		if len(left) > 0 {
			t.Errorf("%s（%s）が失敗を返したのに、%sが残った: %v\n保存先の呼び出し: %s",
				operation, situation, strings.Join(slices.Compact(left), "と"), err, strings.Join(calls, "、"))
		}
		return reached
	}
	t.Run("失敗させる", func(t *testing.T) {
		for operation := range operations {
			for situation := range situations {
				t.Run(operation+"（"+situation+"）", func(t *testing.T) {
					t.Parallel()
					for failing := 1; attempt(t, operation, situation, failing); failing++ {
					}
				})
			}
		}
	})
	if t.Failed() {
		t.Error(leftoverFix)
	}

	for _, usecase := range []reflect.Type{reflect.TypeFor[*workspace.Workspace](), reflect.TypeFor[*access.Access]()} {
		for method := range usecase.Methods() {
			results := method.Type.NumOut()
			if results > 0 && method.Type.Out(results-1) == reflect.TypeFor[error]() && !succeeded[method.Name] {
				t.Errorf("%s の %s が途中で失敗したときに、変更が残らないかを調べていない。%s", usecase, method.Name, operationFix)
			}
		}
	}
	for _, storage := range []reflect.Type{reflect.TypeFor[workspace.Storage](), reflect.TypeFor[access.Storage]()} {
		for method := range storage.Methods() {
			if !called[method.Name] {
				t.Errorf("%s の %s が失敗したときに、変更が残らないかを調べていない。%s", storage, method.Name, callFix)
			}
		}
	}
}

func TestFailedFirstFolderLeavesNothingBehind(t *testing.T) {
	for failing := 1; ; failing++ {
		faults := &faulty{called: map[string]bool{}}
		a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { faults.Folder = f; return faults })
		shop := must[workspace.ProjectID](t)(a.CreateProject("オンラインストア"))
		must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
		index := a.list(t)

		faults.calls, faults.failing = nil, failing
		_, err := a.CreateFolder(shop, "会員登録")
		faults.failing = 0
		if len(faults.calls) < failing {
			check(t, err)
			return
		}
		refuses(t, faults.calls[failing-1]+" が失敗した最初のフォルダ", err, syscall.ENOSPC)
		if left := a.list(t); !reflect.DeepEqual(left, index) {
			t.Errorf("最初のフォルダを作れなかったのに、一覧が変わった: %+v, want %+v\n%s", left, index, leftoverFix)
		}
	}
}

func TestNextStartFinishesAFailedOne(t *testing.T) {
	const found document.FileID = "FOUNDAAAAAAAAAAAAAAAAAAAAA"
	for failing := 1; ; failing++ {
		a := start(t, t.TempDir())
		a.folders(t)
		must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
		check(t, os.Remove(a.body(outsideID)))
		write(t, a.body(found), design(found, "本体だけ"), 4)

		faults := &faulty{Folder: a.storage, failing: failing, called: map[string]bool{}}
		_, err := workspace.Open(faults, a.session)
		if len(faults.calls) < failing {
			check(t, err)
			return
		}
		if faults.calls[failing-1] == "Copies" {
			check(t, err)
			continue
		}
		refuses(t, faults.calls[failing-1]+" が失敗した起動", err, syscall.ENOSPC)
		a.restart(t).matchesBodies(t)
	}
}

func disturbed(before, after []session.Save, unwritten bool) (left []string) {
	if !slices.EqualFunc(before, after, func(a, b session.Save) bool { return a.Document.ID() == b.Document.ID() }) {
		return []string{arranged}
	}
	for i, old := range before {
		now := after[i]
		if now.Document.ID() != outsideID {
			if !reflect.DeepEqual(old, now) {
				left = append(left, others)
			}
			continue
		}
		if !reflect.DeepEqual(old.Snapshot, now.Snapshot) {
			left = append(left, edited)
		}
		old.Snapshot = now.Snapshot
		want := session.Idle
		if unwritten {
			want = session.Failed
		}
		altered := !reflect.DeepEqual(old, now)
		if altered {
			left = append(left, saveState)
		}
		if now.State == session.Saving || altered && (now.State != want || (now.Failure != nil) != unwritten) {
			left = append(left, wrongState)
		}
	}
	return left
}

func leftovers(before, after map[string]string) (left []string) {
	for path, content := range after {
		if old, found := before[path]; !found {
			left = append(left, added)
		} else if old != content {
			left = append(left, changed)
		}
	}
	for path := range before {
		if _, found := after[path]; !found {
			left = append(left, removed)
		}
	}
	return left
}

func tree(t testing.TB, folder string) map[string]string {
	t.Helper()
	files := map[string]string{}
	check(t, filepath.WalkDir(folder, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		content, err := os.ReadFile(path)
		if err != nil {
			content = []byte(err.Error())
		}
		files[path] = string(content)
		return nil
	}))
	return files
}
