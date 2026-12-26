package designfile_test

import (
	"errors"
	"io/fs"
	"path/filepath"
	"syscall"
	"testing"

	"aigaki/internal/infrastructure/designfile"
)

func TestTrashExplainsWhyItFailed(t *testing.T) {
	if err := designfile.Trash(filepath.Join(t.TempDir(), "ない.aigaki")); err == nil {
		t.Error("ないファイルをゴミ箱に移せた")
	}
	for _, c := range []struct {
		name       string
		code       int
		permission bool
		space      bool
	}{{"権限がない", 513, true, false}, {"空きがない", 640, false, true}, {"そのほか", 4, false, false}} {
		err := designfile.TrashFailure(c.code, c.name)
		if err == nil || errors.Is(err, fs.ErrPermission) != c.permission || errors.Is(err, syscall.ENOSPC) != c.space {
			t.Errorf("%sときの失敗 = %v", c.name, err)
		}
	}
}
