package appfolder

import (
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"time"

	"github.com/mattn/go-sqlite3"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/workspace"
)

const (
	catalogDriver  = "aigaki-catalog"
	catalogVersion = 1
	schema         = `
CREATE TABLE projects (
	id   TEXT PRIMARY KEY,
	name TEXT NOT NULL
) STRICT;
CREATE TABLE folders (
	id      TEXT PRIMARY KEY,
	project TEXT NOT NULL REFERENCES projects,
	parent  TEXT REFERENCES folders,
	name    TEXT NOT NULL
) STRICT;
CREATE TABLE files (
	id       TEXT PRIMARY KEY,
	folder   TEXT REFERENCES folders,
	state    TEXT NOT NULL CHECK (state IN ('pending', 'present', 'missing')),
	name     TEXT NOT NULL,
	revision INTEGER NOT NULL,
	saved_at TEXT NOT NULL
) STRICT;
PRAGMA user_version = 1;`
)

var (
	ErrCatalogVersion = errors.New("この版の索引には対応していません")
	errBroken         = errors.New("索引が壊れています")
)

func init() {
	sql.Register(catalogDriver, &sqlite3.SQLiteDriver{ConnectHook: func(c *sqlite3.SQLiteConn) error {
		// SQLite の fsync は、macOS ではドライブの中のキャッシュまでは書き出さない。書き出す F_FULLFSYNC は fullfsync で有効になる。
		_, err := c.Exec("PRAGMA fullfsync = ON; PRAGMA synchronous = EXTRA; PRAGMA foreign_keys = ON", nil)
		return err
	}})
}

func openCatalog(path string) (*sql.DB, error) {
	catalog, err := prepareCatalog(path)
	if !isBroken(err) {
		return catalog, err
	}
	if err := designfile.SetAside(path); err != nil {
		return nil, err
	}
	return prepareCatalog(path)
}

func prepareCatalog(path string) (_ *sql.DB, err error) {
	catalog, err := sql.Open(catalogDriver, (&url.URL{Scheme: "file", Path: path}).String())
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			catalog.Close()
		}
	}()
	var version int
	if err := catalog.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return nil, err
	}
	if version > catalogVersion {
		return nil, fmt.Errorf("%w: %d", ErrCatalogVersion, version)
	}
	var result string
	if err := catalog.QueryRow("PRAGMA integrity_check(1)").Scan(&result); err != nil {
		return nil, err
	}
	if result != "ok" {
		return nil, fmt.Errorf("%w: %s", errBroken, result)
	}
	if version == 0 {
		return catalog, transact(catalog, func(tx *sql.Tx) error {
			_, err := tx.Exec(schema)
			return err
		})
	}
	return catalog, nil
}

func isBroken(err error) bool {
	var failure sqlite3.Error
	return errors.Is(err, errBroken) || errors.As(err, &failure) && (failure.Code == sqlite3.ErrCorrupt || failure.Code == sqlite3.ErrNotADB)
}

func transact(catalog *sql.DB, change func(*sql.Tx) error) error {
	tx, err := catalog.Begin()
	if err != nil {
		return err
	}
	if err := change(tx); err != nil {
		return errors.Join(err, tx.Rollback())
	}
	return tx.Commit()
}

func (f *Folder) Index() (workspace.Index, error) {
	projects, err := query(f.catalog, "SELECT id, name FROM projects ORDER BY rowid", func(rows *sql.Rows) (p workspace.Project, err error) {
		return p, rows.Scan(&p.ID, &p.Name)
	})
	if err != nil {
		return workspace.Index{}, err
	}
	folders, err := query(f.catalog, "SELECT id, project, coalesce(parent, ''), name FROM folders ORDER BY rowid", func(rows *sql.Rows) (d workspace.Folder, err error) {
		return d, rows.Scan(&d.ID, &d.Project, &d.Parent, &d.Name)
	})
	if err != nil {
		return workspace.Index{}, err
	}
	files, err := query(f.catalog, "SELECT id, coalesce(folder, ''), state, name, revision, saved_at FROM files ORDER BY rowid", func(rows *sql.Rows) (file workspace.File, err error) {
		var savedAt string
		if err := rows.Scan(&file.ID, &file.Folder, &file.State, &file.Name, &file.Revision, &savedAt); err != nil {
			return file, err
		}
		file.SavedAt, err = time.Parse(time.RFC3339Nano, savedAt)
		return file, err
	})
	return workspace.Index{Projects: projects, Folders: folders, Files: files}, err
}

func query[T any](catalog *sql.DB, statement string, scan func(*sql.Rows) (T, error)) ([]T, error) {
	rows, err := catalog.Query(statement)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var all []T
	for rows.Next() {
		row, err := scan(rows)
		if err != nil {
			return nil, err
		}
		all = append(all, row)
	}
	return all, rows.Err()
}

func (f *Folder) AddProject(p workspace.Project) error {
	_, err := f.catalog.Exec("INSERT INTO projects (id, name) VALUES (?, ?)", p.ID, p.Name)
	return err
}

func (f *Folder) AddFolder(d workspace.Folder) error {
	_, err := f.catalog.Exec("INSERT INTO folders (id, project, parent, name) VALUES (?, ?, nullif(?, ''), ?)", d.ID, d.Project, d.Parent, d.Name)
	return err
}

func (f *Folder) MoveFolder(id, parent workspace.FolderID) error {
	_, err := f.catalog.Exec("UPDATE folders SET parent = nullif(?, '') WHERE id = ?", parent, id)
	return err
}

func (f *Folder) Place(id document.FileID, folder workspace.FolderID) error {
	_, err := f.catalog.Exec(`INSERT INTO files (id, folder, state, name, revision, saved_at) VALUES (?, nullif(?, ''), ?, '', 0, ?)
		ON CONFLICT (id) DO UPDATE SET folder = excluded.folder`, id, folder, workspace.Pending, stamp(time.Time{}))
	return err
}

func (f *Folder) Record(state workspace.State, bodies ...workspace.Body) error {
	if len(bodies) == 0 {
		return nil
	}
	return transact(f.catalog, func(tx *sql.Tx) error {
		for _, b := range bodies {
			_, err := tx.Exec(`INSERT INTO files (id, state, name, revision, saved_at) VALUES (?, ?, ?, ?, ?)
				ON CONFLICT (id) DO UPDATE SET state = excluded.state, name = excluded.name, revision = excluded.revision, saved_at = excluded.saved_at`,
				b.ID, state, b.Name, b.Revision, stamp(b.SavedAt))
			if err != nil {
				return err
			}
		}
		return nil
	})
}

func stamp(t time.Time) string {
	return t.UTC().Format(time.RFC3339Nano)
}
