package internal_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const root = "aigaki/internal/"

type layer struct {
	name     string
	inner    []string
	external bool
	fix      string
}

var layers = []layer{
	{
		name: "domain",
		fix:  "文書のルールに要る値は引数で受け取り、手順は usecase に移す",
	},
	{
		name:  "usecase",
		inner: []string{"domain"},
		fix:   "外側の処理は関数の引数として受け取り、cmd/app で渡す",
	},
	{
		name:  "adapter",
		inner: []string{"domain", "usecase"},
		fix:   "Wails や保存先を使う処理は infrastructure に移し、cmd/app でつなぐ",
	},
	{
		name:     "infrastructure",
		inner:    []string{"domain", "usecase", "adapter"},
		external: true,
		fix:      "画面のファイルなど internal の外にあるものは、cmd/app から引数で受け取る",
	},
}

var builds = []struct {
	name  string
	flags []string
}{
	{"タグなし", []string{"-tags="}},
	{"production タグ", []string{"-tags=production"}},
}

func (l layer) contains(pkg string) bool {
	return pkg == root+l.name || strings.HasPrefix(pkg, root+l.name+"/")
}

func (l layer) allowed() string {
	names := []string{"標準ライブラリ"}
	if l.external {
		names = append(names, "外部のライブラリ")
	}
	return strings.Join(append(names, l.inner...), "、")
}

func layerOf(pkg string) (layer, bool) {
	i := slices.IndexFunc(layers, func(l layer) bool { return l.contains(pkg) })
	if i < 0 {
		return layer{}, false
	}
	return layers[i], true
}

func (l layer) mayImport(pkg string, standard bool) bool {
	if standard || l.contains(pkg) {
		return true
	}
	if to, ok := layerOf(pkg); ok {
		return slices.Contains(l.inner, to.name)
	}
	return l.external && !strings.HasPrefix(pkg, "aigaki/")
}

func TestInternalHoldsOnlyLayers(t *testing.T) {
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() && !slices.ContainsFunc(layers, func(l layer) bool { return l.name == name }) {
			t.Errorf("internal/%s は層の表にない。中身を domain、usecase、adapter、infrastructure のどれかの下に移す。層を増やすなら、人と決めてから internal/dependencies_test.go の表と設計書に足す", name)
		}
		if !entry.IsDir() && filepath.Ext(name) == ".go" && !strings.HasSuffix(name, "_test.go") {
			t.Errorf("internal/%s はどの層にも入っていない。domain、usecase、adapter、infrastructure のどれかの下に移す", name)
		}
	}
}

func TestLayersDependOnlyInward(t *testing.T) {
	// go test は、テストが開いたファイルだけをキャッシュの判定に使い、go list が読むファイルは見ない。
	err := filepath.WalkDir(".", func(path string, _ fs.DirEntry, err error) error {
		if err != nil || filepath.Ext(path) != ".go" {
			return err
		}
		_, err = os.ReadFile(path)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, build := range builds {
		t.Run(build.name, func(t *testing.T) {
			packages := list(t, ".", slices.Concat(build.flags, []string{"-deps", "./..."}))
			for _, l := range layers {
				if !slices.ContainsFunc(packages, func(p listed) bool { return l.contains(p.ImportPath) }) {
					t.Errorf("internal/%s のパッケージを 1 つも調べられていない", l.name)
				}
			}
			standard := map[string]bool{}
			for _, p := range packages {
				standard[p.ImportPath] = p.Standard
			}
			for _, p := range packages {
				from, ok := layerOf(p.ImportPath)
				if !ok {
					continue
				}
				for _, imported := range p.Imports {
					if !from.mayImport(imported, standard[imported]) {
						t.Errorf("%s の %s が %s を参照している。%s が参照してよいのは%sだけである。直し方: %s",
							from.name, p.ImportPath, describe(imported), from.name, from.allowed(), from.fix)
					}
				}
			}
		})
	}
}

func describe(pkg string) string {
	if l, ok := layerOf(pkg); ok {
		return fmt.Sprintf("%s の %s", l.name, pkg)
	}
	return pkg
}

type listed struct {
	ImportPath   string
	Standard     bool
	Imports      []string
	Dir          string
	GoFiles      []string
	CgoFiles     []string
	CFiles       []string
	CXXFiles     []string
	CgoLDFLAGS   []string
	CgoPkgConfig []string
	EmbedFiles   []string
	Export       string
}

func list(t *testing.T, dir string, args []string) []listed {
	t.Helper()
	args = slices.Concat([]string{"list", "-json=ImportPath,Standard,Imports,Dir,GoFiles,CgoFiles,CFiles,CXXFiles,CgoLDFLAGS,CgoPkgConfig,EmbedFiles,Export"}, args)
	command := exec.Command("go", args...)
	command.Dir = dir
	command.Env = append(command.Environ(), "CGO_ENABLED=1")
	var stderr bytes.Buffer
	command.Stderr = &stderr
	out, err := command.Output()
	if err != nil {
		t.Fatalf("go %s: %v\n%s", strings.Join(args, " "), err, &stderr)
	}
	var packages []listed
	for decoder := json.NewDecoder(bytes.NewReader(out)); ; {
		var p listed
		if err := decoder.Decode(&p); errors.Is(err, io.EOF) {
			return packages
		} else if err != nil {
			t.Fatal(err)
		}
		packages = append(packages, p)
	}
}
