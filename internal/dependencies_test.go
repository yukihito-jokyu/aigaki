package internal_test

import (
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestDocumentProcessingDependsOnlyOnItself(t *testing.T) {
	roots := []string{"aigaki/internal/domain/document", "aigaki/internal/usecase/session"}

	// go test は、テストが開いたファイルだけをキャッシュの判定に使い、go list が読むファイルは見ない。
	for _, dir := range []string{"domain", "usecase"} {
		err := filepath.WalkDir(dir, func(path string, _ fs.DirEntry, err error) error {
			if err != nil || filepath.Ext(path) != ".go" {
				return err
			}
			_, err = os.ReadFile(path)
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}

	for _, flags := range [][]string{nil, {"-tags=production"}} {
		args := slices.Concat([]string{"list", "-deps", "-f", "{{if not .Standard}}{{.ImportPath}}{{end}}"}, flags, []string{"./domain/...", "./usecase/..."})
		out, err := exec.Command("go", args...).Output()
		if err != nil {
			t.Fatalf("go list %v: %v", flags, err)
		}
		found := strings.Fields(string(out))
		for _, pkg := range roots {
			if !slices.Contains(found, pkg) {
				t.Errorf("go list %v で %s を調べられていない", flags, pkg)
			}
		}
		for _, pkg := range found {
			if !slices.ContainsFunc(roots, func(root string) bool { return pkg == root || strings.HasPrefix(pkg, root+"/") }) {
				t.Errorf("go list %v で文書処理が %s を参照している", flags, pkg)
			}
		}
	}
}
