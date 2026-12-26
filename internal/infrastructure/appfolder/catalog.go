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
	"aigaki/internal/usecase/access"
	"aigaki/internal/usecase/workspace"
)

const (
	catalogDriver  = "aigaki-catalog"
	catalogVersion = 2
	places         = `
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
) STRICT;`
	permissions = `
CREATE TABLE permissions (
	source TEXT NOT NULL,
	file   TEXT NOT NULL REFERENCES files,
	level  TEXT NOT NULL CHECK (level IN ('denied', 'readOnly', 'editable')),
	PRIMARY KEY (source, file)
) STRICT;
PRAGMA user_version = 2;`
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
	return catalog, transact(catalog, func(tx *sql.Tx) error {
		var version int
		if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
			return err
		}
		if version > catalogVersion {
			return fmt.Errorf("%w: %d", ErrCatalogVersion, version)
		}
		var result string
		if err := tx.QueryRow("PRAGMA integrity_check(1)").Scan(&result); err != nil {
			return err
		}
		if result != "ok" {
			return fmt.Errorf("%w: %s", errBroken, result)
		}
		if version == 0 {
			if _, err := tx.Exec(places); err != nil {
				return err
			}
		}
		if version < catalogVersion {
			_, err := tx.Exec(permissions)
			return err
		}
		return nil
	})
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

func (f *Folder) Index() (index workspace.Index, err error) {
	err = transact(f.catalog, func(tx *sql.Tx) (err error) {
		index.Projects, err = query(tx, "SELECT id, name FROM projects ORDER BY rowid", func(rows *sql.Rows) (p workspace.Project, err error) {
			return p, rows.Scan(&p.ID, &p.Name)
		})
		if err != nil {
			return err
		}
		index.Folders, err = query(tx, "SELECT id, project, coalesce(parent, ''), name FROM folders ORDER BY rowid", func(rows *sql.Rows) (d workspace.Folder, err error) {
			return d, rows.Scan(&d.ID, &d.Project, &d.Parent, &d.Name)
		})
		if err != nil {
			return err
		}
		index.Files, err = query(tx, "SELECT id, coalesce(folder, ''), state, name, revision, saved_at FROM files ORDER BY rowid", func(rows *sql.Rows) (file workspace.File, err error) {
			var savedAt string
			if err := rows.Scan(&file.ID, &file.Folder, &file.State, &file.Name, &file.Revision, &savedAt); err != nil {
				return file, err
			}
			file.SavedAt, err = time.Parse(time.RFC3339Nano, savedAt)
			return file, err
		})
		return err
	})
	return index, err
}

func query[T any](tx *sql.Tx, statement string, scan func(*sql.Rows) (T, error)) ([]T, error) {
	rows, err := tx.Query(statement)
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

func (f *Folder) RenameProject(id workspace.ProjectID, name string) error {
	_, err := f.catalog.Exec("UPDATE projects SET name = ? WHERE id = ?", name, id)
	return err
}

func (f *Folder) RemoveProject(id workspace.ProjectID) error {
	_, err := f.catalog.Exec("DELETE FROM projects WHERE id = ?", id)
	return err
}

func (f *Folder) AddFolder(d workspace.Folder, holding ...document.FileID) error {
	return transact(f.catalog, func(tx *sql.Tx) error {
		if _, err := tx.Exec("INSERT INTO folders (id, project, parent, name) VALUES (?, ?, nullif(?, ''), ?)", d.ID, d.Project, d.Parent, d.Name); err != nil {
			return err
		}
		for _, id := range holding {
			if _, err := tx.Exec("UPDATE files SET folder = ? WHERE id = ?", d.ID, id); err != nil {
				return err
			}
		}
		return nil
	})
}

func (f *Folder) MoveFolder(id, parent workspace.FolderID) error {
	_, err := f.catalog.Exec("UPDATE folders SET parent = nullif(?, '') WHERE id = ?", parent, id)
	return err
}

func (f *Folder) RenameFolder(id workspace.FolderID, name string) error {
	_, err := f.catalog.Exec("UPDATE folders SET name = ? WHERE id = ?", name, id)
	return err
}

func (f *Folder) RemoveFolder(id workspace.FolderID) error {
	return transact(f.catalog, func(tx *sql.Tx) error {
		if _, err := tx.Exec("UPDATE files SET folder = NULL WHERE folder = ?", id); err != nil {
			return err
		}
		_, err := tx.Exec("DELETE FROM folders WHERE id = ?", id)
		return err
	})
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

func (f *Folder) Permissions() (all []access.Permission, err error) {
	err = transact(f.catalog, func(tx *sql.Tx) (err error) {
		all, err = query(tx, "SELECT source, file, level FROM permissions ORDER BY rowid", func(rows *sql.Rows) (p access.Permission, err error) {
			return p, rows.Scan(&p.Source, &p.File, &p.Level)
		})
		return err
	})
	return all, err
}

func (f *Folder) SetPermission(p access.Permission) error {
	_, err := f.catalog.Exec(`INSERT INTO permissions (source, file, level) VALUES (?, ?, ?)
		ON CONFLICT (source, file) DO UPDATE SET level = excluded.level`, p.Source, p.File, p.Level)
	return err
}

func (f *Folder) RemovePermission(q access.Question) error {
	_, err := f.catalog.Exec("DELETE FROM permissions WHERE source = ? AND file = ?", q.Source, q.File)
	return err
}

func stamp(t time.Time) string {
	return t.UTC().Format(time.RFC3339Nano)
}
