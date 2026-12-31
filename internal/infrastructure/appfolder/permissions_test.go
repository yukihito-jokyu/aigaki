package appfolder_test

import (
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/session"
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
	folder := func(project workspace.ProjectID, name string) workspace.FolderID {
		return must[workspace.FolderID](t)(a.CreateFolder(project, name))
	}
	member, home, signup := folder(shop, "会員"), folder(site, "トップ"), folder(shop, "登録/確認")
	permissions := access.New(a.storage, 0, func(int) {})
	shownBy := screen.NewAccess(permissions, a.Workspace)
	var asked []document.FileID
	for _, to := range []workspace.FolderID{member, signup, home, member} {
		id := must[document.FileID](t)(a.CreateFile(to, "画面"))
		permissions.Check(codex, id, access.ReadOnly)
		asked = append(asked, id)
	}
	check(t, a.storage.Place(asked[3], ""))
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
	inMember, inSignup, inHome := []string{"店", "会員"}, []string{"店", "登録/確認"}, []string{"店/会員", "トップ"}
	expect("確認が出た後", inMember, inSignup, inHome, nil)
	check(t, a.MoveFile(asked[1], member))
	expect("移した後", inMember, inMember, inHome, nil)
	check(t, a.RenameFolder(member, "会員登録"))
	check(t, a.RenameProject(site, "サイト"))
	expect("プロジェクトとフォルダの名前を変えた後", []string{"店", "会員登録"}, []string{"店", "会員登録"}, []string{"サイト", "トップ"}, nil)
}

func TestPermissionStaysWithTheFile(t *testing.T) {
	a := startSaving(t, t.TempDir())
	a.imported(t, outsideID)
	folder, _ := a.folders(t)
	check(t, a.MoveFile(outsideID, folder))
	files := mac{}
	p := placing{a.app, screen.NewDocuments(a.session, a.Workspace, files), files}
	asked := func(moment string, id document.FileID, want error) {
		t.Helper()
		if err := access.New(a.storage, 0, func(int) {}).Check(codex, id, access.ReadOnly); !errors.Is(err, want) {
			t.Errorf("%sの依頼 = %v, want %v", moment, err, want)
		}
	}
	check(t, a.storage.SetPermission(allowing(codex, outsideID, access.ReadOnly)))

	p.place(t, screen.ImagePlace{Page: "second"}, imageFile(t, "写真.jpg", jpegOf(3, 2)))
	must[int](t)(p.screen.CreatePage(outsideID, p.now(t).Revision, "added"))
	must[int](t)(p.screen.DeletePage(outsideID, p.now(t).Revision, "first", false))
	check(t, p.screen.RenameFile(outsideID, "新しい名前"))
	a.until(t, outsideID, "保存済み", saved)
	asked("画像を置き、ページを足して消し、名前を変えた後", must[document.FileID](t)(a.FileAt([]string{"オンラインストア", "会員登録", "新しい名前"})), nil)

	copied := must[session.Snapshot](t)(a.SaveAs(outsideID, "別名")).Document.ID()
	asked("別名で保存したファイルへ", copied, access.ErrUnanswered)
	asked("別名で保存した後の、元のファイルへ", outsideID, nil)

	must[session.Snapshot](t)(a.OpenFile(outsideID))
	a.writing.intercept(noSpace)
	a.edit(t, outsideID, "保存できない編集")
	a.until(t, outsideID, "保存失敗", failed)
	a.writing.stop()
	a.storage.Close()
	a = startSaving(t, a.path)
	recovered := must[document.FileID](t)(a.Recover(a.Unsaved()[0].ID))
	asked("復元したファイルへ", recovered, access.ErrUnanswered)
	asked("復元した後の、元のファイルへ", outsideID, nil)
}
