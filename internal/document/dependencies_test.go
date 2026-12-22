package document_test

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

func TestDocumentProcessingDependsOnlyOnItself(t *testing.T) {
	allowed := []string{"aigaki/internal/document", "aigaki/internal/session"}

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
