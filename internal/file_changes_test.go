package internal_test

import (
	"fmt"
	"go/ast"
	"go/constant"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const designfile = root + "infrastructure/designfile"

const changeFix = `リンクが普通のファイルに変わる、権限とタグが消える、無関係なファイルが消える、という間違いが起きたので、ファイルの置き換えと削除は internal/infrastructure/designfile だけで行う。直し方:
- デザインファイルの保存は、designfile.Write を呼ぶ。
- 新しいファイルを作るだけなら、os.OpenFile に os.O_CREATE|os.O_EXCL をその場で渡す。同じ名前のファイルがあれば失敗し、上書きしない。末尾に足すだけなら os.O_APPEND を渡す。
- ほかの置き換えと削除は、internal/infrastructure/designfile に関数を作って呼ぶ。リンク、権限、拡張属性、途中で替わったファイル、名前の似た無関係なファイルが残ることを、replace_test.go と同じように試験する。
- domain、usecase、adapter は designfile を参照できない。designfile の関数を引数で受け取り、cmd/app で渡す。domain にある手順は、usecase に移す。
- 利用者のファイルに触れない置き換えと削除で、designfile に置くと役割が合わないなら、人と決めてから internal/file_changes_test.go に場所を足す。`

var (
	changers     = []string{"os", "io/ioutil", "syscall", "golang.org/x/sys/unix", "C"}
	changing     = []string{"rename", "renameat", "renamexnp", "renameatxnp", "exchangedata", "remove", "removeall", "unlink", "unlinkat", "rmdir", "create", "writefile", "truncate", "ftruncate", "creat", "removefile", "removefileat", "copyfile"}
	flagArgument = map[string]int{
		"os.OpenFile":                  1,
		"syscall.Open":                 1,
		"golang.org/x/sys/unix.Open":   1,
		"golang.org/x/sys/unix.Openat": 2,
	}
)

type change struct {
	pkg, place, function string
}

func TestFilesAreChangedOnlyInDesignfile(t *testing.T) {
	inside, outside := 0, 0
	for _, c := range findChanges(t, "..") {
		if c.pkg == designfile {
			inside++
			continue
		}
		outside++
		t.Errorf("%s: %s は、利用者のファイルを置き換えるか消すおそれがある", c.place, c.function)
	}
	if outside > 0 {
		t.Error(changeFix)
	}
	if inside == 0 {
		t.Errorf("%s の置き換えと削除が 1 つも見つからず、何も調べられていない。保存の処理を移したなら、このテストの場所も変える", designfile)
	}
}

func TestChangesOutsideDesignfileAreReported(t *testing.T) {
	dir := module(t, map[string]string{
		"internal/infrastructure/designfile/save.go": "package designfile\n\nimport \"os\"\n\nvar f = os.Rename\n",
		"cmd/app/main.go":        "package main\n\nimport (\n\t_ \"aigaki\"\n\t_ \"aigaki/pkg/cleanup\"\n)\n\nfunc main() {}\n",
		"root.go":                "package aigaki\n\nimport \"os\"\n\nvar f = os.Truncate\n",
		"pkg/cleanup/cleanup.go": "//go:build !production\n\npackage cleanup\n\nimport \"os\"\n\nvar f = os.Remove\n",
		"pkg/cleanup/release.go": "//go:build production\n\npackage cleanup\n",
		"pkg/cleanup/cgo.go":     "package cleanup\n\n// #include <stdio.h>\nimport \"C\"\n\nfunc g() { C.remove(nil) }\n",
	})
	opened := filepath.Join(dir, "opened")
	command := exec.Command(os.Args[0], "-test.run=^TestFilesAreChangedOnlyInDesignfile$", "-test.testlogfile="+opened)
	command.Dir = filepath.Join(dir, "internal")
	command.Env = append(command.Environ(), "GOFLAGS="+os.Getenv("GOFLAGS")+" -tags=production", "CGO_ENABLED=0")
	output, _ := command.CombinedOutput()
	for _, want := range []string{"cleanup.go:7:12: os.Remove は", "root.go:5:12: os.Truncate は", "cgo.go:6:14: C.remove は", "cmd/app で渡す"} {
		if !strings.Contains(string(output), want) {
			t.Errorf("決めた場所の外の削除を調べた出力に「%s」がない\n%s", want, output)
		}
	}
	if strings.Contains(string(output), "os.Rename は") {
		t.Errorf("designfile の置き換えまで止めた\n%s", output)
	}
	log, err := os.ReadFile(opened)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(log), "/pkg/cleanup\n") {
		t.Errorf("cmd から参照するパッケージのフォルダを開いていないので、中のファイルが変わっても、go test が前の結果を使い回す\n%s", log)
	}
}

func TestFileChangesAreFound(t *testing.T) {
	cases := []struct {
		name, source string
		want         []string
	}{
		{"os の関数", `import "os"; func f() { os.Rename("", ""); os.Remove(""); os.RemoveAll(""); os.Create(""); os.WriteFile("", nil, 0); os.Truncate("", 0) }`,
			[]string{"os.Rename", "os.Remove", "os.RemoveAll", "os.Create", "os.WriteFile", "os.Truncate"}},
		{"別名の import と、値として渡す関数", `import files "os"; var f = files.Remove`, []string{"os.Remove"}},
		{"os.File と os.Root のメソッド", `import "os"; func f(a *os.File, b struct{ *os.Root }) { a.Truncate(0); b.Rename("", ""); b.OpenFile("", os.O_RDWR, 0) }`,
			[]string{"os.Truncate", "os.Rename", "os.OpenFile"}},
		{"既存のファイルに書ける開き方", `import "os"; func f(flag int) { os.OpenFile("", os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0); os.OpenFile("", os.O_RDWR, 0); os.OpenFile("", os.O_WRONLY|os.O_APPEND|os.O_TRUNC, 0); os.OpenFile("", flag, 0) }; var g = os.OpenFile`,
			[]string{"os.OpenFile", "os.OpenFile", "os.OpenFile", "os.OpenFile", "os.OpenFile"}},
		{"新しく作る、読む、末尾に足す", `import "os"; func f() { os.OpenFile("", os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0); os.OpenFile("", os.O_RDONLY, 0); os.OpenFile("", os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0); os.CreateTemp("", ""); os.Open(""); os.Mkdir("", 0) }`, nil},
		{"io/ioutil", `import "io/ioutil"; func f() { ioutil.WriteFile("", nil, 0) }`, []string{"io/ioutil.WriteFile"}},
		{"syscall", `import "syscall"; func f() { syscall.Unlink(""); syscall.Open("", syscall.O_WRONLY, 0); syscall.Open("", syscall.O_RDONLY, 0) }`,
			[]string{"syscall.Unlink", "syscall.Open"}},
		{"golang.org/x/sys/unix", `import "golang.org/x/sys/unix"; func f() { unix.RenamexNp("", "", 0); unix.Openat(0, "", unix.O_WRONLY, 0); unix.Openat(0, "", unix.O_CREAT|unix.O_EXCL|unix.O_WRONLY, 0) }`,
			[]string{"golang.org/x/sys/unix.RenamexNp", "golang.org/x/sys/unix.Openat"}},
		{"cgo", "// #include <stdio.h>\nimport \"C\"; func f() { C.renamex_np(nil, nil, 0); C.puts(nil) }", []string{"C.renamex_np"}},
		{"cgo だけにある関数", "// #include <copyfile.h>\n// #include <fcntl.h>\n// #include <removefile.h>\nimport \"C\"; func f() { C.creat(nil, 0); C.removefile(nil, nil, 0); C.removefileat(0, nil, nil, 0); C.copyfile(nil, nil, nil, 0) }",
			[]string{"C.creat", "C.removefile", "C.removefileat", "C.copyfile"}},
		{"フラグの位置がずれるメソッド式", `import "os"; func f(r *os.Root) { (*os.Root).OpenFile(r, "new", os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0) }`, []string{"os.OpenFile"}},
		{"同じ名前の、ファイルに関わらない関数", `type list struct{}; func (list) Remove(string) {}; func f() { list{}.Remove("") }`, nil},
	}
	sources := map[string]string{"cmd/tagged/case.go": "//go:build production\n\npackage p\n\nimport \"os\"\n\nvar f = os.Remove\n"}
	for i, c := range cases {
		sources[fmt.Sprintf("internal/case%d/case.go", i)] = "package p\n" + c.source
	}

	found := map[string][]string{}
	for _, c := range findChanges(t, module(t, sources)) {
		found[c.pkg] = append(found[c.pkg], c.function)
	}
	for i, c := range cases {
		if got := found[fmt.Sprintf("%scase%d", root, i)]; !slices.Equal(got, c.want) {
			t.Errorf("%s: 見つけた処理 = %q, want %q", c.name, got, c.want)
		}
	}
	if got := found["aigaki/cmd/tagged"]; !slices.Equal(got, []string{"os.Remove"}) {
		t.Errorf("cmd にある、production のタグが付いたファイル: 見つけた処理 = %q", got)
	}
}

func module(t *testing.T, sources map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for _, name := range []string{"go.mod", "go.sum"} {
		content, err := os.ReadFile(filepath.Join("..", name))
		if err != nil {
			t.Fatal(err)
		}
		write(t, filepath.Join(dir, name), string(content))
	}
	for name, source := range sources {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		write(t, path, source)
	}
	return dir
}

func findChanges(t *testing.T, dir string) []change {
	t.Helper()
	var found []change
	for _, build := range builds {
		for _, p := range load(t, dir, build.flags) {
			for _, c := range p.changes() {
				if !slices.Contains(found, c) {
					found = append(found, c)
				}
			}
		}
	}
	return found
}

type source struct {
	pkg       string
	files     []*ast.File
	info      *types.Info
	positions *token.FileSet
}

func (s source) at(n ast.Node) string {
	return s.positions.Position(n.Pos()).String()
}

func load(t *testing.T, dir string, flags []string) []source {
	t.Helper()
	// go test は、テストが開いたファイルとフォルダだけをキャッシュの判定に使い、go list が読むものは見ない。
	// パッケージのフォルダは下でも開くが、増えたパッケージはここで開かないと見つからない。
	for _, folder := range []string{"internal", "cmd"} {
		if err := filepath.WalkDir(filepath.Join(dir, folder), func(_ string, _ fs.DirEntry, err error) error { return err }); err != nil {
			t.Fatal(err)
		}
	}
	var own []listed
	outside := map[string]bool{}
	for _, p := range list(t, dir, slices.Concat(flags, []string{"-deps", "./cmd/...", "./internal/..."})) {
		if strings.HasPrefix(p.ImportPath+"/", "aigaki/") {
			own = append(own, p)
			if _, err := os.ReadDir(p.Dir); err != nil {
				t.Fatal(err)
			}
			for _, imported := range p.Imports {
				if imported != "C" && !strings.HasPrefix(imported+"/", "aigaki/") {
					outside[imported] = true
				}
			}
		}
	}
	exports := map[string]string{}
	args := slices.Concat(flags, []string{"-export"})
	for pkg := range outside {
		args = append(args, pkg)
	}
	for _, p := range list(t, dir, args) {
		exports[p.ImportPath] = p.Export
	}
	positions := token.NewFileSet()
	imports := checked{importer.ForCompiler(positions, "gc", func(path string) (io.ReadCloser, error) {
		return os.Open(exports[path])
	}), map[string]*types.Package{}}
	var sources []source
	for _, p := range own {
		sources = append(sources, imports.check(t, positions, p))
	}
	return sources
}

type checked struct {
	outside types.Importer
	own     map[string]*types.Package
}

func (c checked) Import(path string) (*types.Package, error) {
	if pkg := c.own[path]; pkg != nil {
		return pkg, nil
	}
	return c.outside.Import(path)
}

func (c checked) check(t *testing.T, positions *token.FileSet, p listed) source {
	t.Helper()
	var files []*ast.File
	for _, name := range slices.Concat(p.GoFiles, p.CgoFiles) {
		file, err := parser.ParseFile(positions, filepath.Join(p.Dir, name), nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		files = append(files, file)
	}
	info := &types.Info{Defs: map[*ast.Ident]types.Object{}, Uses: map[*ast.Ident]types.Object{}, Types: map[ast.Expr]types.TypeAndValue{}}
	config := types.Config{Importer: c, FakeImportC: true}
	pkg, err := config.Check(p.ImportPath, positions, files, info)
	if err != nil {
		t.Fatalf("%s の型を調べられない: %v", p.ImportPath, err)
	}
	c.own[p.ImportPath] = pkg
	return source{p.ImportPath, files, info, positions}
}

func (s source) changes() []change {
	info := s.info
	var found []change
	harmless := map[*ast.Ident]bool{}
	report := func(id *ast.Ident, from string) {
		name := from + "." + id.Name
		plain := strings.ToLower(strings.ReplaceAll(id.Name, "_", ""))
		_, opens := flagArgument[name]
		if slices.Contains(changers, from) && (slices.Contains(changing, plain) || opens && !harmless[id]) {
			found = append(found, change{s.pkg, s.at(id), name})
		}
	}
	for _, file := range s.files {
		ast.Inspect(file, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.CallExpr:
				id := called(n)
				if f, ok := info.Uses[id].(*types.Func); ok && f.Pkg() != nil {
					i, opens := flagArgument[f.Pkg().Path()+"."+f.Name()]
					harmless[id] = opens && i < len(n.Args) && keepsContent(info.Types[n.Args[i]].Value)
				}
			case *ast.SelectorExpr:
				if x, ok := n.X.(*ast.Ident); ok {
					if from, ok := info.Uses[x].(*types.PkgName); ok && from.Imported().Path() == "C" {
						report(n.Sel, "C")
					}
				}
			case *ast.Ident:
				if f, ok := info.Uses[n].(*types.Func); ok && f.Pkg() != nil {
					report(n, f.Pkg().Path())
				}
			}
			return true
		})
	}
	return found
}

func called(call *ast.CallExpr) *ast.Ident {
	switch f := call.Fun.(type) {
	case *ast.Ident:
		return f
	case *ast.SelectorExpr:
		return f.Sel
	}
	return nil
}

func keepsContent(flag constant.Value) bool {
	if flag == nil || flag.Kind() != constant.Int {
		return false
	}
	value, _ := constant.Int64Val(flag)
	has := func(bits int) bool { return int(value)&bits == bits }
	switch {
	case has(os.O_CREATE | os.O_EXCL):
		return true
	case has(os.O_TRUNC):
		return false
	}
	return has(os.O_APPEND) || !has(os.O_WRONLY) && !has(os.O_RDWR)
}
