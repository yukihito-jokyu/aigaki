package internal_test

import (
	"fmt"
	"go/ast"
	"go/constant"
	"go/types"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const appfolder = root + "infrastructure/appfolder"

const singleReadFix = `同じファイルや索引を何度かに分けて読むと、間に変わった内容が混ざる。前の版の文書に後の版の画像が入る間違いと、一覧にないフォルダを指すファイルが一覧に出る間違いが起きたので、開いてよい関数を決め、1 つの関数が開くのは 1 回だけにする。直し方:
- アプリが管理する本体は、appfolder の readBody に、読む関数を 1 つ渡す。文書、画像、名前のうち 2 つ以上が要るなら、その関数の中で、同じ *designfile.Opened から読む。
- 外から受け取ったファイルは、appfolder の LoadOutside で開く。文書と画像が同じ版から返る。
- designfile にまだない読み方は、場所ではなく *designfile.Opened を受け取る関数として足す。
- 索引は、transact を 1 回だけ呼び、渡された *sql.Tx から、要る表をすべて読む。*sql.DB から直接読まない。
- usecase は、workspace.Storage を通して読む。
- ほかの種類のファイルを読むか、索引の処理を増やすなら、1 回だけ開いて全部を済ませる関数を 1 つ作り、internal/single_read_test.go の openers に足す。`

var (
	openings = []string{
		"os.Open", "os.OpenFile", "os.ReadFile", "os.DirFS", "os.OpenRoot", "os.OpenInRoot", "io/ioutil.ReadFile", "archive/zip.OpenReader",
		designfile + ".Open", appfolder + ".readBody",
		"(*database/sql.DB).Begin", "(*database/sql.DB).BeginTx", "(*database/sql.DB).Conn", "(*database/sql.DB).Prepare", "(*database/sql.DB).PrepareContext",
		"(*database/sql.DB).Query", "(*database/sql.DB).QueryContext", "(*database/sql.DB).QueryRow", "(*database/sql.DB).QueryRowContext",
		appfolder + ".transact",
	}
	openers = []string{
		designfile + ".Open",
		designfile + ".write",
		designfile + ".syncFolder",
		appfolder + ".Open",
		appfolder + ".readBody",
		"(*" + appfolder + ".Folder).Load",
		"(*" + appfolder + ".Folder).Image",
		"(*" + appfolder + ".Folder).summarize",
		"(*" + appfolder + ".Folder).LoadOutside",
		"(*" + appfolder + ".Folder).readCopy",
		"(*" + appfolder + ".Folder).CopyImage",
		"(*" + appfolder + ".Folder).LoadImage",
		appfolder + ".transact",
		appfolder + ".prepareCatalog",
		"(*" + appfolder + ".Folder).Index",
		"(*" + appfolder + ".Folder).AddFolder",
		"(*" + appfolder + ".Folder).RemoveFolder",
		"(*" + appfolder + ".Folder).Record",
		"(*" + appfolder + ".Folder).Permissions",
	}
)

func TestEachReadOpensOnce(t *testing.T) {
	finished := false
	defer func() {
		if !finished {
			t.Log("上のエラーが *designfile.Opened か *sql.Tx を求めているなら、分けて読むコードである。" + singleReadFix)
		}
	}()
	problems := findSplitReads(t, "..")
	finished = true
	if problems != "" {
		t.Error(problems)
	}
}

func TestTypeErrorsExplainHowToReadOnce(t *testing.T) {
	dir := module(t, map[string]string{
		"cmd/app/main.go": "package main\n\nfunc main() {}\n",
		"internal/infrastructure/designfile/read.go":  "package designfile\n\nimport \"os\"\n\ntype Opened struct{ file *os.File }\n\nfunc Read(*Opened) {}\n",
		"internal/infrastructure/appfolder/folder.go": "package appfolder\n\nimport \"aigaki/internal/infrastructure/designfile\"\n\nfunc load(path string) { designfile.Read(path) }\n",
	})
	command := exec.Command(os.Args[0], "-test.run=^TestEachReadOpensOnce$")
	command.Dir = filepath.Join(dir, "internal")
	output, _ := command.CombinedOutput()
	for _, want := range []string{"cannot use path (variable of type string) as *designfile.Opened value", "appfolder の LoadOutside で開く"} {
		if !strings.Contains(string(output), want) {
			t.Errorf("場所を渡して型が合わないときの出力に「%s」がない\n%s", want, output)
		}
	}
}

func TestSplitReadsAreFound(t *testing.T) {
	problems := findSplitReads(t, module(t, map[string]string{
		"cmd/app/main.go": "package main\n\nfunc main() {}\n",
		"internal/infrastructure/designfile/read.go": `package designfile

import "os"

type Opened struct{ file *os.File }

func Open(path string) *Opened {
	file, _ := os.Open(path)
	return &Opened{file}
}

func ReadImage(path string) { os.Open(path) }

func write(path string) {
	os.Open(path)
	os.OpenFile(path+".tmp", os.O_RDWR|os.O_CREATE|os.O_EXCL, 0o600)
}
`,
		"internal/infrastructure/appfolder/folder.go": `package appfolder

import (
	"database/sql"

	"aigaki/internal/infrastructure/designfile"
)

type Folder struct{ catalog *sql.DB }

func readBody(path string, read func(*designfile.Opened)) { read(designfile.Open(path)) }

func (f *Folder) Load(path string) {
	readBody(path, func(*designfile.Opened) {})
	readBody(path, func(*designfile.Opened) {})
}

func (f *Folder) LoadOutside(path string) (*designfile.Opened, func() *designfile.Opened) {
	return designfile.Open(path), func() *designfile.Opened { return designfile.Open(path) }
}

func image(path string) { designfile.Open(path) }

func transact(catalog *sql.DB, change func(*sql.Tx)) {
	tx, _ := catalog.Begin()
	change(tx)
}

func (f *Folder) Index() {
	transact(f.catalog, func(tx *sql.Tx) {
		tx.Query("SELECT * FROM projects")
		tx.Query("SELECT * FROM folders")
	})
}

func query(catalog *sql.DB, statement string) { catalog.Query(statement) }

func queryAlone(catalog *sql.DB, statement string) {
	transact(catalog, func(tx *sql.Tx) { tx.Query(statement) })
}
`,
		"internal/usecase/files/files.go": `package files

import "os"

var read = os.ReadFile

func existing(path string) { os.OpenFile(path, os.O_RDONLY, 0) }

func unknown(path string, flag int) { os.OpenFile(path, flag, 0) }
`,
	}))
	for _, want := range []string{
		"/designfile/read.go:12:34: " + designfile + ".ReadImage は、os.Open で開いてよい関数ではない",
		"(*" + appfolder + ".Folder).LoadOutside は、" + designfile + ".Open を含めて 2 回開いている",
		"(*" + appfolder + ".Folder).Load は、" + appfolder + ".readBody を含めて 2 回開いている",
		appfolder + ".image は、" + designfile + ".Open で開いてよい関数ではない",
		appfolder + ".query は、(*database/sql.DB).Query で開いてよい関数ではない",
		appfolder + ".queryAlone は、" + appfolder + ".transact で開いてよい関数ではない",
		"関数の外 は、os.ReadFile で開いてよい関数ではない",
		"aigaki/internal/usecase/files.existing は、os.OpenFile で開いてよい関数ではない",
		"aigaki/internal/usecase/files.unknown は、os.OpenFile で開いてよい関数ではない",
		"openers にある " + appfolder + ".Open は、何も開いていない",
		"渡された *sql.Tx から、要る表をすべて読む",
	} {
		if !strings.Contains(problems, want) {
			t.Errorf("分けて読むコードを調べた結果に「%s」がない", want)
		}
	}
	for _, function := range []string{designfile + ".Open は", designfile + ".write は", appfolder + ".readBody は", appfolder + ".transact は", ".Folder).Index は"} {
		if strings.Contains(problems, function) {
			t.Errorf("1 回だけ開く「%s」まで止めた", function)
		}
	}
	if t.Failed() {
		t.Log(problems)
	}
}

type opening struct {
	place, function, by string
}

func findSplitReads(t *testing.T, dir string) string {
	t.Helper()
	var problems []string
	report := func(problem string) {
		if !slices.Contains(problems, problem) {
			problems = append(problems, problem)
		}
	}
	for _, build := range builds {
		var found []opening
		times := map[string]int{}
		for _, s := range load(t, dir, build.flags) {
			for _, o := range s.openings() {
				found = append(found, o)
				times[o.function]++
			}
		}
		for _, o := range found {
			if !slices.Contains(openers, o.function) {
				report(fmt.Sprintf("%s: %s は、%s で開いてよい関数ではない", o.place, o.function, o.by))
			} else if times[o.function] > 1 {
				report(fmt.Sprintf("%s: %s は、%s を含めて %d 回開いている", o.place, o.function, o.by, times[o.function]))
			}
		}
		for _, function := range openers {
			if times[function] == 0 {
				report(fmt.Sprintf("openers にある %s は、何も開いていない。名前を変えたなら openers も変え、開くのをやめたなら openers から消す", function))
			}
		}
	}
	if len(problems) == 0 {
		return ""
	}
	return strings.Join(append(problems, singleReadFix), "\n")
}

func (s source) openings() []opening {
	var found []opening
	for _, file := range s.files {
		for _, declaration := range file.Decls {
			function := "関数の外"
			if f, ok := declaration.(*ast.FuncDecl); ok {
				function = s.info.Defs[f.Name].(*types.Func).FullName()
			}
			creates := map[*ast.Ident]bool{}
			ast.Inspect(declaration, func(n ast.Node) bool {
				switch n := n.(type) {
				case *ast.CallExpr:
					if id := called(n); id != nil && id.Name == "OpenFile" && len(n.Args) > 1 {
						flag, _ := constant.Int64Val(constant.ToInt(s.info.Types[n.Args[1]].Value))
						creates[id] = int(flag)&os.O_CREATE != 0
					}
				case *ast.Ident:
					if f, ok := s.info.Uses[n].(*types.Func); ok && slices.Contains(openings, f.FullName()) && !creates[n] {
						found = append(found, opening{s.at(n), function, f.FullName()})
					}
				}
				return true
			})
		}
	}
	return found
}
