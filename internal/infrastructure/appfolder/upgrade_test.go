package appfolder_test

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/workspace"
)

// フォルダの中にフォルダを作れたアプリの索引を、sqlite3 の .dump で写し、識別子だけを読める名前に変えた。
const (
	nestedIndex = `
CREATE TABLE projects (
	id   TEXT PRIMARY KEY,
	name TEXT NOT NULL
) STRICT;
INSERT INTO projects VALUES('SHOP','オンラインストア');
INSERT INTO projects VALUES('SITE','個人サイト');
CREATE TABLE folders (
	id      TEXT PRIMARY KEY,
	project TEXT NOT NULL REFERENCES projects,
	parent  TEXT REFERENCES folders,
	name    TEXT NOT NULL
) STRICT;
INSERT INTO folders VALUES('SEASON','SHOP',NULL,'季節');
INSERT INTO folders VALUES('MEMBER','SHOP',NULL,'会員登録');
INSERT INTO folders VALUES('INNER','SHOP','SEASON','季節');
INSERT INTO folders VALUES('TOP','SITE',NULL,'トップ');
INSERT INTO folders VALUES('WINTER','SHOP','INNER','冬');
INSERT INTO folders VALUES('CONFIRM','SHOP','MEMBER','確認');
CREATE TABLE files (
	id       TEXT PRIMARY KEY,
	folder   TEXT REFERENCES folders,
	state    TEXT NOT NULL CHECK (state IN ('pending', 'present', 'missing')),
	name     TEXT NOT NULL,
	revision INTEGER NOT NULL,
	saved_at TEXT NOT NULL
) STRICT;
INSERT INTO files VALUES('OUTERLISTAAAAAAAAAAAAAAAAA','SEASON','present','一覧',0,'2026-12-26T06:26:07.645936Z');
INSERT INTO files VALUES('INNERLISTAAAAAAAAAAAAAAAAA','INNER','present','一覧',0,'2026-12-26T06:26:07.822926Z');
INSERT INTO files VALUES('COATAAAAAAAAAAAAAAAAAAAAAA','WINTER','present','コート',0,'2026-12-26T06:26:08.009694Z');
INSERT INTO files VALUES('TRASHEDAAAAAAAAAAAAAAAAAAA','WINTER','missing','手袋',0,'2026-12-26T06:26:08.144848Z');
PRAGMA user_version = 1;
`
	nestedPermissions = `
CREATE TABLE permissions (
	source TEXT NOT NULL,
	file   TEXT NOT NULL REFERENCES files,
	level  TEXT NOT NULL CHECK (level IN ('denied', 'readOnly', 'editable')),
	PRIMARY KEY (source, file)
) STRICT;
INSERT INTO permissions VALUES('2DC432GLL2/codex','COATAAAAAAAAAAAAAAAAAAAAAA','editable');
PRAGMA user_version = 2;
`
)

func writeIndex(catalog, statements string) error {
	index, err := sql.Open("sqlite3", catalog)
	if err != nil {
		return err
	}
	_, err = index.Exec(statements)
	return errors.Join(err, index.Close())
}

func TestNestedFoldersMoveToTheirProject(t *testing.T) {
	const outer, inner, coat, trashed document.FileID = "OUTERLISTAAAAAAAAAAAAAAAAA", "INNERLISTAAAAAAAAAAAAAAAAA", "COATAAAAAAAAAAAAAAAAAAAAAA", "TRASHEDAAAAAAAAAAAAAAAAAAA"
	allowed := allowing(codex, coat, access.Editable)
	for _, previous := range []struct {
		name, index string
		permissions []access.Permission
	}{
		{"許可の表がない版", nestedIndex, nil},
		{"許可の表がある版", nestedIndex + nestedPermissions, []access.Permission{allowed}},
	} {
		t.Run(previous.name, func(t *testing.T) {
			a := app{path: t.TempDir()}
			check(t, writeIndex(filepath.Join(a.path, "catalog.sqlite"), previous.index))
			check(t, os.Mkdir(filepath.Join(a.path, "documents"), 0o700))
			for id, name := range map[document.FileID]string{outer: "一覧", inner: "一覧", coat: "コート"} {
				write(t, a.body(id), design(id, name), 0)
			}
			projects := []workspace.Project{{ID: "SHOP", Name: "オンラインストア"}, {ID: "SITE", Name: "個人サイト"}}
			folders := []workspace.Folder{
				{ID: "SEASON", Project: "SHOP", Name: "季節"}, {ID: "MEMBER", Project: "SHOP", Name: "会員登録"},
				{ID: "INNER", Project: "SHOP", Name: "季節"}, {ID: "WINTER", Project: "SHOP", Name: "冬"},
				{ID: "CONFIRM", Project: "SHOP", Name: "確認"}, {ID: "TOP", Project: "SITE", Name: "トップ"},
			}
			places := map[document.FileID]workspace.FolderID{outer: "SEASON", inner: "INNER", coat: "WINTER"}
			has := func(moment string) {
				t.Helper()
				index := a.list(t)
				got := map[document.FileID]workspace.FolderID{}
				for _, file := range index.Files {
					got[file.ID] = file.Folder
				}
				if !reflect.DeepEqual(index.Projects, projects) || !reflect.DeepEqual(index.Folders, folders) || !reflect.DeepEqual(got, places) {
					t.Errorf("%sの一覧 = %+v\nwant %+v %+v %v", moment, index, projects, folders, places)
				}
				if permissions := must[[]access.Permission](t)(a.storage.Permissions()); !reflect.DeepEqual(permissions, previous.permissions) {
					t.Errorf("%sの許可 = %v, want %v", moment, permissions, previous.permissions)
				}
			}

			a = start(t, a.path)
			has("前の版の索引を開いた後")
			write(t, a.body(trashed), design(trashed, "手袋"), 0)
			places[trashed] = "WINTER"
			a = a.restart(t)
			has("ゴミ箱から戻して起動し直した後")

			check(t, a.DeleteFolder("MEMBER"))
			folders = append(folders[:1:1], folders[2:]...)
			check(t, a.storage.SetPermission(allowed))
			previous.permissions = []access.Permission{allowed}
			a = a.restart(t)
			has("中にフォルダがあった空のフォルダを削除した後")
		})
	}
}
