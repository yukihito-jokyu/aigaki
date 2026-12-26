package appfolder

import (
	"database/sql"
	"fmt"
	"slices"
	"testing"

	"aigaki/internal/usecase/workspace"
)

func TestCatalogWritesReachTheDisk(t *testing.T) {
	f, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	for pragma, want := range map[string]int{"fullfsync": 1, "synchronous": 3, "foreign_keys": 1} {
		var got int
		if err := f.catalog.QueryRow("PRAGMA " + pragma).Scan(&got); err != nil || got != want {
			t.Errorf("%s = %d, %v, want %d", pragma, got, err, want)
		}
	}
}

func TestIndexIsReadAtOneMoment(t *testing.T) {
	f, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	for i := range 30 {
		written := make(chan error, 1)
		go func() {
			written <- transact(f.catalog, func(tx *sql.Tx) error {
				_, err := tx.Exec(fmt.Sprintf(`INSERT INTO projects VALUES ('p%[1]d', '');
					INSERT INTO folders VALUES ('d%[1]d', 'p%[1]d', NULL, '');
					INSERT INTO files VALUES ('f%[1]d', 'd%[1]d', 'present', '', 0, '2026-12-23T00:00:00Z')`, i))
				return err
			})
		}()
		for len(written) == 0 {
			index, err := f.Index()
			if err != nil {
				t.Fatal(err)
			}
			for _, d := range index.Folders {
				if !slices.ContainsFunc(index.Projects, func(p workspace.Project) bool { return p.ID == d.Project }) {
					t.Fatalf("フォルダ %q のプロジェクト %q が、同じ索引にない", d.ID, d.Project)
				}
			}
			for _, file := range index.Files {
				if !slices.ContainsFunc(index.Folders, func(d workspace.Folder) bool { return d.ID == file.Folder }) {
					t.Fatalf("ファイル %q のフォルダ %q が、同じ索引にない", file.ID, file.Folder)
				}
			}
		}
		if err := <-written; err != nil {
			t.Fatal(err)
		}
	}
}

func TestFolderIsNotLeftWhenStraysCannotBePlaced(t *testing.T) {
	f, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	_, err = f.catalog.Exec(`INSERT INTO projects VALUES ('p', '');
		INSERT INTO files VALUES ('stray', NULL, 'present', '', 0, '2026-12-23T00:00:00Z');
		CREATE TRIGGER refuse BEFORE UPDATE ON files BEGIN SELECT RAISE(ABORT, ''); END`)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.AddFolder(workspace.Folder{ID: "d", Project: "p"}, "stray"); err == nil {
		t.Fatal("ファイルを入れられないのに、フォルダを作れた")
	}
	if index, err := f.Index(); err != nil || len(index.Folders) != 0 {
		t.Errorf("失敗した後に残ったフォルダ = %+v, %v", index.Folders, err)
	}
}
