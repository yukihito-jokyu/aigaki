package appfolder_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"syscall"
	"testing"

	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func TestScreenReceivesWhyAndWhatIsStillSaved(t *testing.T) {
	a := startSaving(t, t.TempDir())
	id := a.imported(t, outsideID)
	body, documents := a.body(id), filepath.Dir(a.body(id))
	fail := func(failure error) func() {
		return func() { a.writing.intercept(func(session.Snapshot) error { return failure }) }
	}
	forbid := func(path string) func() { return func() { check(t, os.Chmod(path, 0o500&^0o400)) } }
	t.Cleanup(func() { os.Chmod(documents, 0o700) })
	for _, c := range []struct {
		name, want string
		block      func()
	}{
		{"空きがない", "space", fail(&fs.PathError{Op: "write", Path: body, Err: syscall.ENOSPC})},
		{"フォルダに書けない", "permission", func() { check(t, os.Chmod(documents, 0o500)) }},
		{"フォルダを読めない", "permission", forbid(documents)},
		{"本体を読めない", "permission", forbid(body)},
		{"見分けられない", "unknown", fail(errors.New("書いた内容が、保存する文書と違います"))},
	} {
		a.edit(t, id, c.name+"前の編集")
		a.until(t, id, "保存済み", saved)
		if save := a.shown(t, id); save.Reason != "" || save.SavedAt != 0 {
			t.Errorf("%s前の状態 = %+v, want 理由も日時もない", c.name, save)
		}
		bodies := must[[]workspace.FoundBody](t)(a.storage.Bodies())
		kept := bodies[slices.IndexFunc(bodies, func(b workspace.FoundBody) bool { return b.ID == id })]

		c.block()
		a.edit(t, id, c.name+"ときの編集")
		a.until(t, id, "保存失敗", failed)
		if save := a.shown(t, id); save.Reason != c.want || save.SavedAt != kept.SavedAt.UnixMilli() {
			t.Errorf("%sときの状態 = %+v, want 理由が %s、日時が %d", c.name, save, c.want, kept.SavedAt.UnixMilli())
		}
		a.writing.intercept(nil)
		check(t, os.Chmod(documents, 0o700))
		check(t, os.Chmod(body, 0o600))
	}

	check(t, a.storage.Close())
	if save := a.shown(t, id); save.SavedAt != 0 {
		t.Errorf("索引を読めないときの状態 = %+v, want 日時が 0", save)
	}
}
