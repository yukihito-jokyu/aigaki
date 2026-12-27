package appfolder_test

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/workspace"
)

const codex, claude access.Source = "2DC432GLL2/codex", "Q6L2SF6YDW/com.anthropic.claude-code"

func allowing(source access.Source, file document.FileID, level access.Level) access.Permission {
	return access.Permission{Question: access.Question{Source: source, File: file}, Level: level}
}

func TestPermissionsSurviveARestart(t *testing.T) {
	a := start(t, t.TempDir())
	signup, checkout := a.folders(t)
	one, two := must[document.FileID](t)(a.CreateFile(signup, "A")), must[document.FileID](t)(a.CreateFile(signup, "B"))
	for _, p := range []access.Permission{
		allowing(codex, one, access.Editable), allowing(claude, one, access.Editable), allowing(codex, two, access.Denied), allowing(codex, one, access.ReadOnly),
	} {
		check(t, a.storage.SetPermission(p))
	}
	check(t, a.MoveFile(one, checkout))
	want := []access.Permission{allowing(codex, one, access.ReadOnly), allowing(claude, one, access.Editable), allowing(codex, two, access.Denied)}
	for _, moment := range []string{"書いた後", "再起動した後"} {
		if got := must[[]access.Permission](t)(a.storage.Permissions()); !slices.Equal(got, want) {
			t.Errorf("%sの許可 = %v, want %v", moment, got, want)
		}
		a = a.restart(t)
	}
}

func TestRemovedPermissionLeavesTheOthers(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	one, two := must[document.FileID](t)(a.CreateFile(signup, "A")), must[document.FileID](t)(a.CreateFile(signup, "B"))
	removed, others := allowing(codex, one, access.Editable), []access.Permission{allowing(claude, one, access.Editable), allowing(codex, two, access.ReadOnly)}
	for _, p := range append(others, removed) {
		check(t, a.storage.SetPermission(p))
	}
	for _, moment := range []string{"消した", "再起動してもう一度消した"} {
		check(t, a.storage.RemovePermission(removed.Question))
		if got := must[[]access.Permission](t)(a.storage.Permissions()); !slices.Equal(got, others) {
			t.Errorf("%s後の許可 = %v, want %v", moment, got, others)
		}
		a = a.restart(t)
	}
}

func TestOnlyKnownFilesAndLevelsArePermitted(t *testing.T) {
	a := start(t, t.TempDir())
	id := must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
	for _, p := range []access.Permission{allowing(codex, "NONE", access.Editable), allowing(codex, id, ""), allowing(codex, id, "all")} {
		if err := a.storage.SetPermission(p); err == nil {
			t.Errorf("%v を書けた", p)
		}
	}
	if got := must[[]access.Permission](t)(a.storage.Permissions()); len(got) != 0 {
		t.Errorf("断った後の許可 = %v", got)
	}
}

func TestPreviousIndexGainsPermissions(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	id := must[document.FileID](t)(a.CreateFile(signup, "画面"))
	want := a.list(t)
	check(t, a.storage.Close())
	catalog := must[*sql.DB](t)(sql.Open("sqlite3", filepath.Join(a.path, "catalog.sqlite")))
	_, err := catalog.Exec("DROP TABLE permissions; PRAGMA user_version = 1")
	check(t, err)
	check(t, catalog.Close())

	a = start(t, a.path)
	if got := a.list(t); !slices.Equal(got.Files, want.Files) || !slices.Equal(got.Folders, want.Folders) || !slices.Equal(got.Projects, want.Projects) {
		t.Errorf("前の版の索引を開いた後の一覧 = %+v, want %+v", got, want)
	}
	check(t, a.storage.SetPermission(allowing(codex, id, access.Editable)))
	if got := must[[]access.Permission](t)(a.restart(t).storage.Permissions()); !slices.Equal(got, []access.Permission{allowing(codex, id, access.Editable)}) {
		t.Errorf("前の版の索引に書いた許可 = %v", got)
	}
}

func TestScreenShowsAndChangesPermissions(t *testing.T) {
	a := start(t, t.TempDir())
	signup, _ := a.folders(t)
	shown, gone := must[document.FileID](t)(a.CreateFile(signup, "画面")), must[document.FileID](t)(a.CreateFile(signup, "消える"))
	permissions := access.New(a.storage, 0, func(int) {})
	shownBy := screen.NewAccess(permissions, a.Workspace)
	expect := func(moment, questions, decided, sequence string) {
		t.Helper()
		got := string(must[[]byte](t)(json.Marshal(must[screen.Permissions](t)(shownBy.Permissions()))))
		if want := `{"questions":` + questions + `,"decided":` + decided + `,"sequence":` + sequence + `}`; got != want {
			t.Errorf("%sの画面 = %s, want %s", moment, got, want)
		}
	}
	row := func(product, source, level string) string {
		return `{"source":"` + source + `","product":"` + product + `","file":{"id":"` + string(shown) + `","name":"画面"},"place":["オンラインストア","会員登録"],"level":"` + level + `"}`
	}
	expect("はじめ", "null", "null", "0")
	permissions.Check(codex, shown, access.ReadOnly)
	permissions.Check("OTHER/unknown", shown, access.ReadOnly)
	expect("確認が出た後", "["+row("Codex", string(codex), "")+"]", "null", "2")
	check(t, shownBy.Set(codex, shown, "denied"))
	check(t, shownBy.Set(claude, shown, "readOnly"))
	check(t, shownBy.Set(codex, gone, "editable"))
	check(t, os.Remove(a.body(gone)))
	a.storage.Close()
	storage := must[*appfolder.Folder](t)(appfolder.Open(a.path))
	defer storage.Close()
	reopened := must[*workspace.Workspace](t)(workspace.Open(storage, a.session))
	permissions = access.New(storage, 0, func(int) {})
	shownBy = screen.NewAccess(permissions, reopened)
	expect("本体が 1 つ消えた後", "null", "["+row("Codex", string(codex), "denied")+","+row("Claude Code", string(claude), "readOnly")+"]", "0")
	check(t, shownBy.Revoke(claude, shown))
	expect("解除した後", "null", "["+row("Codex", string(codex), "denied")+"]", "1")
	if err := shownBy.Set(codex, shown, "all"); err == nil {
		t.Error("ない段階を選べた")
	}
	check(t, shownBy.ServiceShutdown())
}

func TestQuestionShowsWhereTheFileIs(t *testing.T) {
	a := start(t, t.TempDir())
	shop, site := must[workspace.ProjectID](t)(a.CreateProject("店")), must[workspace.ProjectID](t)(a.CreateProject("店/会員"))
	folder := func(project workspace.ProjectID, parent workspace.FolderID, name string) workspace.FolderID {
		return must[workspace.FolderID](t)(a.CreateFolder(project, parent, name))
	}
	member, home := folder(shop, "", "会員"), folder(site, "", "トップ")
	signup := folder(shop, member, "登録/確認")
	phone := folder(shop, signup, "スマホ")
	permissions := access.New(a.storage, 0, func(int) {})
	shownBy := screen.NewAccess(permissions, a.Workspace)
	var asked []document.FileID
	for _, to := range []workspace.FolderID{member, signup, phone, home, member} {
		id := must[document.FileID](t)(a.CreateFile(to, "画面"))
		permissions.Check(codex, id, access.ReadOnly)
		asked = append(asked, id)
	}
	check(t, a.storage.Place(asked[4], ""))
	expect := func(moment string, want ...[]string) {
		t.Helper()
		var got [][]string
		for _, question := range must[screen.Permissions](t)(shownBy.Permissions()).Questions {
			got = append(got, question.Place)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%sの場所 = %q, want %q", moment, got, want)
		}
	}
	inMember, inSignup := []string{"店", "会員"}, []string{"店", "会員", "登録/確認"}
	inPhone, inHome := []string{"店", "会員", "登録/確認", "スマホ"}, []string{"店/会員", "トップ"}
	expect("確認が出た後", inMember, inSignup, inPhone, inHome, nil)
	check(t, a.MoveFile(asked[0], phone))
	expect("移した後", inPhone, inSignup, inPhone, inHome, nil)
	check(t, a.RenameFolder(member, "会員登録"))
	check(t, a.RenameProject(site, "サイト"))
	expect("プロジェクトとフォルダの名前を変えた後",
		[]string{"店", "会員登録", "登録/確認", "スマホ"}, []string{"店", "会員登録", "登録/確認"}, []string{"店", "会員登録", "登録/確認", "スマホ"}, []string{"サイト", "トップ"}, nil)
}
