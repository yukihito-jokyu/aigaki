package appfolder_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"reflect"
	"slices"
	"strconv"
	"syscall"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func (a app) screen() *screen.Documents { return screen.NewDocuments(a.session, a.Workspace, nil) }

func TestScreenListsFoldersInOrder(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	shop := a.list(t).Projects[0].ID
	personal, empty := must[workspace.ProjectID](t)(a.CreateProject("個人サイト")), must[workspace.ProjectID](t)(a.CreateProject("空"))
	top := must[workspace.FolderID](t)(a.CreateFolder(personal, "トップ"))
	season := must[workspace.FolderID](t)(a.CreateFolder(shop, "季節"))
	id := must[document.FileID](t)(a.CreateFile(season, "商品画面"))
	saved := a.file(t, id).SavedAt.UnixMilli()

	library := must[screen.Library](t)(a.screen().Library())
	want := fmt.Sprintf(`{"projects":[{"id":%q,"name":"オンラインストア","folders":[`+
		`{"id":%q,"name":"会員登録"},{"id":%q,"name":"購入手続き"},{"id":%q,"name":"季節"}]},`+
		`{"id":%q,"name":"個人サイト","folders":[{"id":%q,"name":"トップ"}]},{"id":%q,"name":"空","folders":null}],`+
		`"files":[{"id":%q,"name":"商品画面","folder":%q,"revision":0,"savedAt":%d}]}`,
		shop, signup, checkout, season, personal, top, empty, id, season, saved)
	if got := must[[]byte](t)(json.Marshal(library)); string(got) != want {
		t.Errorf("Library()\n got %s\nwant %s", got, want)
	}
}

func TestStrayFilesGoToTheFirstFolder(t *testing.T) {
	const stray, late, returned document.FileID = "STRAYAAAAAAAAAAAAAAAAAAAAA", "LATEAAAAAAAAAAAAAAAAAAAAAA", "RETURNEDAAAAAAAAAAAAAAAAAA"
	a := start(t, t.TempDir())
	write(t, a.body(stray), design(stray, "置き先のないファイル"), 0)
	write(t, a.body(returned), design(returned, "最初のフォルダを作った後に戻ったファイル"), 0)
	a = a.restart(t)
	check(t, a.DeleteFile(returned, a.trash))
	if file := a.file(t, stray); file.Folder != "" {
		t.Errorf("フォルダがないときの置き先 = %q", file.Folder)
	}
	empty := must[workspace.ProjectID](t)(a.CreateProject("フォルダのないプロジェクト"))
	shop := must[workspace.ProjectID](t)(a.CreateProject("オンラインストア"))
	first := must[workspace.FolderID](t)(a.CreateFolder(shop, "最初に作ったフォルダ"))
	if file := a.file(t, stray); file.Folder != first {
		t.Errorf("最初のフォルダを作った後の置き先 = %q, want %q", file.Folder, first)
	}
	top := must[workspace.FolderID](t)(a.CreateFolder(empty, "画面の先頭のフォルダ"))
	write(t, a.body(late), design(late, "後から見つかったファイル"), 0)
	a.putBack(t, returned)
	a = a.restart(t)
	for id, want := range map[document.FileID]workspace.FolderID{stray: first, late: top, returned: top} {
		if file := a.file(t, id); file.Folder != want {
			t.Errorf("%s の置き先 = %q, want %q", file.Name, file.Folder, want)
		}
	}
}

func TestOpeningKeepsTheEditedFileUntilTheOtherOpens(t *testing.T) {
	const broken document.FileID = "BROKENAAAAAAAAAAAAAAAAAAAA"
	full := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { full.Folder = f; return full })
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	other := must[document.FileID](t)(a.CreateFile(signup, "別のファイル"))
	must[document.FileID](t)(a.Import(outside(t, broken), signup))
	check(t, os.WriteFile(a.body(broken), []byte("ZIP ではない"), 0o600))
	documents := a.screen()
	edits := func(when string, want ...document.FileID) {
		t.Helper()
		var got []document.FileID
		for _, file := range a.session.List() {
			got = append(got, file.Document.ID())
		}
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Errorf("%sの、開いているファイル = %v, want %v", when, got, want)
		}
	}

	check(t, documents.OpenFile(id))
	edited := must[session.Snapshot](t)(a.session.Apply(id, 0, document.DeleteElements{IDs: []document.ElementID{"photo"}}))
	if err := documents.OpenFile(broken); err == nil {
		t.Error("壊れたファイルを開けた")
	}
	edits("壊れたファイルを選んだ後", id)
	check(t, documents.OpenFile(id))
	if now := must[session.Snapshot](t)(a.session.Get(id)); now.Revision != edited.Revision {
		t.Errorf("開いているファイルをもう一度選んだ後の番号 = %d, want %d", now.Revision, edited.Revision)
	}

	check(t, documents.OpenFile(other))
	full.err = syscall.ENOSPC
	if err := documents.CloseOthers(other); !errors.Is(err, syscall.ENOSPC) {
		t.Errorf("保存できないファイルを閉じる処理 = %v", err)
	}
	edits("保存できなかった後", id, other)
	full.err = nil
	check(t, documents.CloseOthers(other))
	edits("保存できた後", other)
	holds(t, a.body(id), edited.Document.Contents())
}

func TestCurrentFileIsTheOneOnScreen(t *testing.T) {
	const broken document.FileID = "BROKENAAAAAAAAAAAAAAAAAAAA"
	a := startSaving(t, t.TempDir())
	documents := a.screen()
	for _, id := range []document.FileID{outsideID, quitOtherID, broken} {
		must[document.FileID](t)(a.Import(outside(t, id), ""))
	}
	check(t, os.WriteFile(a.body(broken), []byte("ZIP ではない"), 0o600))
	unsaved := func(ids ...document.FileID) {
		a.writing.intercept(func(version session.Snapshot) error {
			if slices.Contains(ids, version.Document.ID()) {
				return syscall.ENOSPC
			}
			return nil
		})
	}
	is := func(when string, want document.FileID) {
		t.Helper()
		if got, err := a.CurrentFile(); err != nil || got != want {
			t.Errorf("%sの、現在のファイル = %q, %v, want %q", when, got, err, want)
		}
	}
	isNone := func(when string) {
		t.Helper()
		_, err := a.CurrentFile()
		refuses(t, when+"の、現在のファイル", err, session.ErrNotOpen)
	}
	choose := func(id document.FileID) error {
		t.Helper()
		check(t, documents.OpenFile(id))
		if err := documents.CloseOthers(id); err != nil {
			return err
		}
		documents.Show(id)
		return nil
	}

	isNone("起動した直後")
	if open := a.session.List(); len(open) != 0 {
		t.Errorf("起動した直後に現在のファイルを尋ねた後の、開いているファイル = %+v", open)
	}
	check(t, choose(quitOtherID))
	check(t, choose(outsideID))
	is("ファイルを切り替えた後", outsideID)
	if err := documents.OpenFile(broken); err == nil {
		t.Error("壊れたファイルを開けた")
	}
	is("選んだファイルを開けず、一覧に留まった後", outsideID)

	check(t, documents.OpenFile(quitOtherID))
	is("ファイルを開く途中で、別の画面を選んだ後", outsideID)
	check(t, documents.CloseOthers(quitOtherID))
	isNone("前のファイルを閉じる途中で、別の画面を選んだ後")
	check(t, choose(outsideID))

	unsaved(outsideID)
	a.edit(t, outsideID, "保存できない編集")
	refuses(t, "保存できないファイルを閉じる処理", choose(quitOtherID), syscall.ENOSPC)
	is("前のファイルを保存できず、一覧に留まった後", outsideID)
	copied := must[document.FileID](t)(documents.SaveAs(quitOtherID, "写し"))
	is("別名で保存した後", copied)
	refuses(t, "写しに移るときに、保存できないファイルを閉じる処理", documents.CloseOthers(copied), syscall.ENOSPC)
	is("前のファイルを保存できないまま、写しに移った後", copied)
	documents.KeepEditing()
	is("「編集に戻る」を選び、まだ画面が替わらないとき", copied)
	documents.Show(outsideID)
	is("保存できないファイルの編集に戻った後", outsideID)
	check(t, choose(outsideID))
	is("開いているファイルを選び直した後", outsideID)

	unsaved()
	check(t, choose(quitOtherID))
	is("前のファイルを保存できた後", quitOtherID)
	documents.Show(outsideID)
	is("もう閉じたファイルの編集に戻ろうとした後", quitOtherID)
	is("開いていないファイルを別名で保存した後", must[document.FileID](t)(documents.SaveAs(outsideID, "閉じたファイルの写し")))
	check(t, choose(quitOtherID))

	check(t, documents.OpenFile(outsideID))
	unsaved(outsideID, quitOtherID)
	a.edit(t, outsideID, "画面に出ていないファイルの編集")
	a.edit(t, quitOtherID, "保存せずに閉じる編集")
	a.until(t, quitOtherID, "保存失敗", failed)
	documents.Discard([]document.FileID{quitOtherID})
	isNone("画面のファイルを保存せずに閉じた後")
}

func TestFilesAreReadWithoutOpening(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), signup))
	documents := a.screen()
	look := func() string { return must[screen.ContentsSnapshot](t)(documents.ReadFile(id)).Document.Name }
	if name := look(); name != "旅のしおり" || len(a.session.List()) != 0 {
		t.Errorf("開かずに読んだ名前 = %q, 開いているファイル = %d", name, len(a.session.List()))
	}
	a.open(t, id)
	must[session.Snapshot](t)(a.session.Apply(id, 0, document.RenameFile{Name: "未保存の名前"}))
	if name := look(); name != "未保存の名前" {
		t.Errorf("編集中のファイルを読んだ名前 = %q", name)
	}
}

func TestRenamingFailsOnlyWhenTheNameIsNotTaken(t *testing.T) {
	full := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { full.Folder = f; return full })
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "元"))
	documents := a.screen()

	full.err = syscall.ENOSPC
	refuses(t, "開いていないファイルの、保存できない名前の変更", documents.RenameFile(id, "後"), syscall.ENOSPC)
	a.open(t, id)
	check(t, documents.RenameFile(id, "後"))
	if now := documents.Saves().Files[0]; now.Document.Name != "後" || now.State != "failed" || now.Alert == 0 {
		t.Errorf("開いているファイルの名前を変えて保存できなかった状態 = %+v, want 名前が変わり、保存失敗を知らせる", now)
	}
	refuses(t, "空白だけの名前", documents.RenameFile(id, " "), workspace.ErrName)
}

func TestScreenReceivesWhyAFileCannotBeUsed(t *testing.T) {
	full := &failing{}
	a := startWith(t, t.TempDir(), func(f *appfolder.Folder) workspace.Storage { full.Folder = f; return full })
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "一覧のファイル"))
	source := outside(t, outsideID)
	documents := a.screen()
	open := func() error { return documents.OpenFile(id) }
	bringIn := func() error { return documents.ImportFile(source, signup) }
	for _, c := range []struct {
		name, want string
		block      func()
		run        func() error
	}{
		{"読む権限のないファイルを開く", "permission", func() { check(t, os.Chmod(a.body(id), 0)) }, open},
		{"壊れたファイルを開く", "unknown", func() {
			check(t, os.Chmod(a.body(id), 0o600))
			check(t, os.WriteFile(a.body(id), []byte("ZIP ではない"), 0o600))
		}, open},
		{"空きがないときに取り込む", "space", func() { full.err = syscall.ENOSPC }, bringIn},
		{"読む権限のないファイルを取り込む", "permission", func() { full.err = nil; check(t, os.Chmod(source, 0)) }, bringIn},
		{"壊れたファイルを取り込む", "unknown", func() {
			check(t, os.Chmod(source, 0o600))
			check(t, os.WriteFile(source, []byte("ZIP ではない"), 0o600))
		}, bringIn},
	} {
		c.block()
		err := c.run()
		if err == nil {
			t.Errorf("%s処理が成功した", c.name)
		} else if got := string(screen.MarshalError(err)); got != strconv.Quote(c.want) {
			t.Errorf("%sときの理由 = %s, want %q", c.name, got, c.want)
		}
	}
}

func TestFramesSurviveReopening(t *testing.T) {
	a := start(t, t.TempDir())
	folder, _ := a.folders(t)
	file := must[document.FileID](t)(a.screen().CreateFile(folder, "無題"))
	if err := a.screen().OpenFile(file); err != nil {
		t.Fatal(err)
	}
	page := must[screen.ContentsSnapshot](t)(a.screen().Get(file)).Document.Pages[0].ID
	white, red := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255}), document.Direct(document.Color{R: 200, G: 30, B: 40, A: 255})
	want := map[document.ElementID]document.Attributes{
		"phone":   {Name: "スマホ", Width: 390, Height: 844, Content: document.Frame{Fill: &white}},
		"website": {Name: "Webサイト", X: 400, Width: 1440, Height: 900, Content: document.Frame{Fill: &white}},
		"square":  {Name: "正方形", Y: -900, Width: 800, Height: 800, Content: document.Frame{Fill: &white}},
	}
	revision := 0
	for id, frame := range want {
		revision = must[int](t)(a.screen().CreateElement(file, revision, screen.NewElement{
			ID: id, Page: page, Name: frame.Name, X: frame.X, Y: frame.Y, Width: frame.Width, Height: frame.Height,
			Frame: &screen.Frame{Fill: &screen.Value[screen.Color]{Direct: &screen.Color{R: 255, G: 255, B: 255, A: 255}}},
		}))
	}
	name, width, height := "変えた名前", 512.5, 640.0
	must[int](t)(a.screen().ChangeElements(file, revision, map[document.ElementID]screen.ElementChange{"phone": {Name: &name, Width: &width, Height: &height, Fill: &screen.Value[screen.Color]{Direct: &screen.Color{R: 200, G: 30, B: 40, A: 255}}}}, nil))
	want["phone"] = document.Attributes{Name: name, Width: width, Height: height, Content: document.Frame{Fill: &red}}
	if err := a.CloseFile(file); err != nil {
		t.Fatal(err)
	}

	a = a.restart(t)
	reopened := must[session.Snapshot](t)(a.OpenFile(file)).Document.Contents().Elements
	if len(reopened) != len(want) {
		t.Errorf("開き直した後の要素は %d 個, want %d", len(reopened), len(want))
	}
	for id, frame := range want {
		if got := reopened[id].Attributes; !reflect.DeepEqual(got, frame) {
			t.Errorf("開き直した後の %s = %+v, want %+v", id, got, frame)
		}
	}
}

func TestModesSurviveReopening(t *testing.T) {
	a := start(t, t.TempDir())
	folder, _ := a.folders(t)
	file := must[document.FileID](t)(a.screen().CreateFile(folder, "無題"))
	if err := a.screen().OpenFile(file); err != nil {
		t.Fatal(err)
	}
	page := must[screen.ContentsSnapshot](t)(a.screen().Get(file)).Document.Pages[0].ID
	revision := 0
	for _, id := range []document.ElementID{"A", "B"} {
		revision = must[int](t)(a.screen().CreateElement(file, revision, screen.NewElement{ID: id, Page: page, Frame: &screen.Frame{}}))
	}
	for _, want := range []struct{ file, page, a, b string }{
		{"light", "dark", "", "light"},
		{"dark", "light", "dark", ""},
		{"dark", "", "light", "dark"},
	} {
		revision = must[int](t)(a.screen().ChangeFileMode(file, revision, want.file))
		revision = must[int](t)(a.screen().ChangePageMode(file, revision, page, want.page))
		must[int](t)(a.screen().ChangeElements(file, revision, map[document.ElementID]screen.ElementChange{"A": {Mode: &want.a}, "B": {Mode: &want.b}}, nil))
		if err := a.CloseFile(file); err != nil {
			t.Fatal(err)
		}
		a = a.restart(t)
		reopened := must[session.Snapshot](t)(a.OpenFile(file))
		revision = reopened.Revision
		got := reopened.Document.Contents()
		mode := func(id document.ElementID) string { return string(got.Elements[id].Content.(document.Frame).Mode) }
		if string(got.Settings.Mode) != want.file || string(got.Pages[page].Mode) != want.page || mode("A") != want.a || mode("B") != want.b {
			t.Errorf("開き直した後のモードが、ファイル %q、ページ %q、A %q、B %q, want %+v", got.Settings.Mode, got.Pages[page].Mode, mode("A"), mode("B"), want)
		}
	}
}

func TestVariablesSurviveReopening(t *testing.T) {
	a := start(t, t.TempDir())
	folder, _ := a.folders(t)
	file := must[document.FileID](t)(a.screen().CreateFile(folder, "無題"))
	if err := a.screen().OpenFile(file); err != nil {
		t.Fatal(err)
	}
	page := must[screen.ContentsSnapshot](t)(a.screen().Get(file)).Document.Pages[0].ID
	brand, radius, name, length := document.VariableID("brand"), document.VariableID("radius"), "変えた名前", 12.5
	color, number := document.FromVariable[document.Color](brand), document.FromVariable[float64](radius)
	revision := 0
	for _, edit := range []func() (int, error){
		func() (int, error) {
			return a.screen().CreateElement(file, revision, screen.NewElement{ID: "card", Page: page, Rectangle: &screen.Rectangle{CornerRadius: screen.Value[float64]{Direct: new(float64)}}})
		},
		func() (int, error) {
			return a.screen().CreateVariable(file, revision, screen.NewVariable{ID: brand, Name: "色1", Color: &screen.Color{R: 200, A: 255}}, map[document.ElementID]screen.ElementChange{"card": {Fill: &screen.Value[screen.Color]{Variable: &brand}}})
		},
		func() (int, error) {
			return a.screen().CreateVariable(file, revision, screen.NewVariable{ID: radius, Name: "角"}, map[document.ElementID]screen.ElementChange{"card": {CornerRadius: &screen.Value[float64]{Variable: &radius}}})
		},
		func() (int, error) {
			return a.screen().ChangeVariable(file, revision, brand, screen.VariableChange{Name: &name})
		},
		func() (int, error) {
			return a.screen().ChangeVariable(file, revision, radius, screen.VariableChange{Number: &screen.ModeValues[float64]{Dark: &length}})
		},
	} {
		revision = must[int](t)(edit())
	}
	if err := a.CloseFile(file); err != nil {
		t.Fatal(err)
	}

	a = a.restart(t)
	reopened := must[session.Snapshot](t)(a.OpenFile(file)).Document.Contents()
	red := document.Color{R: 200, A: 255}
	if want := map[document.VariableID]document.Variable[document.Color]{brand: {Name: name, Light: red, Dark: red}}; !reflect.DeepEqual(reopened.Colors, want) {
		t.Errorf("開き直した後の色の変数 = %+v, want %+v", reopened.Colors, want)
	}
	if want := map[document.VariableID]document.Variable[float64]{radius: {Name: "角", Dark: length}}; !reflect.DeepEqual(reopened.Numbers, want) {
		t.Errorf("開き直した後の数値の変数 = %+v, want %+v", reopened.Numbers, want)
	}
	if got, want := reopened.Elements["card"].Content, (document.Rectangle{Fill: &color, CornerRadius: number}); !reflect.DeepEqual(got, want) {
		t.Errorf("開き直した後の割り当て = %+v, want %+v", got, want)
	}
}

func TestPagesSurviveReopening(t *testing.T) {
	a := start(t, t.TempDir())
	folder, _ := a.folders(t)
	file := must[document.FileID](t)(a.screen().CreateFile(folder, "無題"))
	if err := a.screen().OpenFile(file); err != nil {
		t.Fatal(err)
	}
	first := must[screen.ContentsSnapshot](t)(a.screen().Get(file)).Document.Pages[0].ID
	revision := 0
	edit := func(changed int, err error) {
		t.Helper()
		revision = must[int](t)(changed, err)
	}
	place := func(page document.PageID, frame document.ElementID) {
		t.Helper()
		edit(a.screen().CreateElement(file, revision, screen.NewElement{ID: frame, Page: page, Name: string(frame), Width: 390, Height: 844, Frame: &screen.Frame{}}))
	}
	place(first, "入力")
	edit(a.screen().CreatePage(file, revision, "added"))
	place("added", "確認")
	edit(a.screen().RenamePage(file, revision, "added", "確認のページ"))
	edit(a.screen().MovePage(file, revision, "added", -1))
	edit(a.screen().DuplicatePage(file, revision, "added", "copy"))
	edit(a.screen().DeletePage(file, revision, first, false))
	if err := a.CloseFile(file); err != nil {
		t.Fatal(err)
	}

	a = a.restart(t)
	listed := must[screen.ContentsSnapshot](t)(a.screen().ReadFile(file)).Document
	reopened := must[session.Snapshot](t)(a.OpenFile(file)).Document.Contents()
	if want := []document.PageID{"added", "copy"}; !slices.Equal(reopened.Settings.PageOrder, want) {
		t.Fatalf("開き直した後のページ = %v, want %v", reopened.Settings.PageOrder, want)
	}
	if listed.Pages[0].ID != "added" {
		t.Errorf("一覧の見た目に使う最初のページ = %s, want added", listed.Pages[0].ID)
	}
	if added, copied := reopened.Pages["added"], reopened.Pages["copy"]; added.Name != "確認のページ" || copied.Name != "確認のページ コピー" ||
		!slices.Equal(added.Children, []document.ElementID{"確認"}) || len(copied.Children) != 1 || copied.Children[0] == "確認" {
		t.Errorf("開き直した後のページ = %+v と %+v", added, copied)
	}
	copied := reopened.Pages["copy"].Children[0]
	if len(reopened.Elements) != 2 || reopened.Elements["確認"].Name != "確認" || !reflect.DeepEqual(reopened.Elements[copied], reopened.Elements["確認"]) {
		t.Errorf("開き直した後の要素 = %+v", reopened.Elements)
	}
}
