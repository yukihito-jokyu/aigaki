package document_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestDocumentProcessingDependsOnlyOnItself(t *testing.T) {
	allowed := []string{"aigaki/internal/document", "aigaki/internal/session"}

	// go test は、テストが開いたファイルだけをキャッシュの判定に使い、go list が読むファイルは見ない。
	for _, dir := range []string{".", "../session"} {
		files, err := filepath.Glob(filepath.Join(dir, "*.go"))
		if err != nil {
			t.Fatal(err)
		}
		for _, file := range files {
			if _, err := os.ReadFile(file); err != nil {
				t.Fatal(err)
			}
		}
	}

	args := append([]string{"list", "-deps", "-f", "{{if not .Standard}}{{.ImportPath}}{{end}}"}, allowed...)
	out, err := exec.Command("go", args...).Output()
	if err != nil {
		t.Fatalf("go list: %v", err)
	}
	found := strings.Fields(string(out))
	for _, pkg := range allowed {
		if !slices.Contains(found, pkg) {
			t.Errorf("%s を調べられていない", pkg)
		}
	}
	for _, pkg := range found {
		if !slices.Contains(allowed, pkg) {
			t.Errorf("文書処理が %s を参照している", pkg)
		}
	}
}
