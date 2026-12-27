package appfolder_test

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/mattn/go-sqlite3"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/workspace"
)

// 表の形は、フォルダの中にフォルダを作れたアプリの索引を、sqlite3 の .dump で写したままである。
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

func TestInterruptedUpgradeLeavesOneVersion(t *testing.T) {
	driver := must[*sql.DB](t)(sql.Open("aigaki-catalog", "")).Driver().(*sqlite3.SQLiteDriver)
	connect := driver.ConnectHook
	t.Cleanup(func() { driver.ConnectHook = connect })
	for allowed, stopped := 0, true; stopped; allowed++ {
		folder := t.TempDir()
		catalog := filepath.Join(folder, "catalog.sqlite")
		check(t, writeIndex(catalog, nestedIndex))
		commits := 0
		driver.ConnectHook = func(c *sqlite3.SQLiteConn) error {
			c.RegisterCommitHook(func() int {
				commits++
				return max(0, commits-allowed)
			})
			return connect(c)
		}
		opened, err := appfolder.Open(folder)
		if err == nil && commits > allowed {
			t.Errorf("%d 回だけ確定して止まったのに、起動した。直し方: 確定の失敗を返す", allowed)
		}
		if stopped = err != nil; !stopped {
			check(t, opened.Close())
		}
		want := "版 3、親の列 false"
		if allowed == 0 {
			want = "版 1、親の列 true"
		}
		index := must[*sql.DB](t)(sql.Open("sqlite3", catalog))
		var version int
		var parent bool
		check(t, index.QueryRow("SELECT user_version, EXISTS (SELECT 1 FROM pragma_table_info('folders') WHERE name = 'parent') FROM pragma_user_version").Scan(&version, &parent))
		check(t, index.Close())
		if got := fmt.Sprintf("版 %d、親の列 %t", version, parent); got != want {
			t.Errorf("%d 回だけ確定して止まった後の索引 = %s, want %s", allowed, got, want)
		}
		driver.ConnectHook = connect
		check(t, start(t, folder).storage.Close())
	}
}
