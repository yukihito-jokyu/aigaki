package appfolder_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"aigaki/internal/infrastructure/appfolder"
)

func TestDataFolder(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("AIGAKI_DATA_FOLDER", "")
	folder, err := appfolder.Path()
	if want := filepath.Join(home, "Library/Application Support/dev.aigaki.app"); err != nil || folder != want {
		t.Errorf("保存先 = %q, %v, want %q", folder, err, want)
	}
	plist, err := os.ReadFile("../../../build/darwin/Info.plist")
	if err != nil || !strings.Contains(string(plist), "<string>"+filepath.Base(folder)+"</string>") {
		t.Errorf("保存先の %q が、Info.plist のアプリ識別子と違う: %v", filepath.Base(folder), err)
	}

	given := t.TempDir()
	t.Setenv("AIGAKI_DATA_FOLDER", given)
	if folder, err := appfolder.Path(); err != nil || folder != given {
		t.Errorf("外から渡した保存先 = %q, %v, want %q", folder, err, given)
	}
}
