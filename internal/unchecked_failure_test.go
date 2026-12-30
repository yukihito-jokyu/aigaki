package internal_test

import (
	"fmt"
	"go/ast"
	"go/token"
	"go/types"
	"maps"
	"regexp"
	"slices"
	"strings"
	"testing"
)

const uncheckedFix = `読めない復旧用コピーが 1 つあるだけで、アプリが起動の途中で落ちる間違いが起きた。値とエラーを返す関数が失敗すると、値は空なので、中のポインタをたどると panic する。直し方:
- 関数を呼んだらすぐ、if err != nil { return ... } で抜け、その後で値を使うか、ほかの関数に渡す。if err == nil && ... { ... } の後ろは、失敗したときも通る。
- 失敗しても先へ進む処理なら、値を使う所を if err == nil { ... } の中に移す。
- エラーを確かめる前に、同じ変数を次の関数のエラーで上書きしない。`

func TestContentsAreUsedAfterCheckingFailure(t *testing.T) {
	if problems := findUnchecked(t, ".."); problems != "" {
		t.Error(problems)
	}
}

func TestUncheckedFailuresAreFound(t *testing.T) {
	const helpers = `package p

import (
	"errors"
	"log"
	"os"
	"time"
)

type table struct{ rows *[]string }

type version struct {
	table    table
	revision int
	pages    []string
	names    map[string]string
	sum      [1]byte
}

type list struct {
	pages []string
	at    time.Time
}

type source struct{ from interface{ Close() error } }

type copied version

var errNone, _ = errors.New(""), log.Prefix

func (t table) size() int                   { return len(*t.rows) }
func (l list) size() int                    { return len(l.pages) }
func (s source) close() error               { return s.from.Close() }
func show(version)                          {}
func size(t table) int                      { return t.size() }
func load() (v version, err error)          { return }
func find() (v version, ok bool, err error) { return }
func pages() (l list, err error)            { return }
func open() (*os.File, error)               { return os.Open("") }
func undo() (back func(), err error)        { return }
func connect() (s source, err error)        { return }
func other() (n int, err error)             { return }

`
	cases := []struct {
		name, source, want string
	}{
		{"エラーを見ない", `v, err := load(); v.table.size(); return err`, "v"},
		{"エラーを捨てる", `v, _ := load(); v.table.size(); return nil`, "v"},
		{"エラーを見ても、先へ進む", `v, err := load(); if err != nil { log.Print(err) }; v.table.size(); return nil`, "v"},
		{"失敗したときだけ使う", `f, err := open(); if err != nil { f.Name() }; return nil`, "f"},
		{"確かめる前に defer で使う", `f, err := open(); defer f.Close(); if err != nil { return err }; return nil`, "f"},
		{"確かめる前に、関数の中で使う", `f, err := open(); defer func() { f.Close() }(); if err != nil { return err }; return nil`, "f"},
		{"エラーを、次の関数のエラーで上書きする", `v, err := load(); n, err := other(); if err != nil { return err }; v.table.size(); _ = n; return nil`, "v"},
		{"返った関数を呼ぶ", `back, err := undo(); back(); return err`, "back"},
		{"エラーを nil に戻して、先へ進む", `v, err := load(); if errors.Is(err, os.ErrNotExist) { err = nil }; if err != nil { return err }; v.table.size(); return nil`, "v"},
		{"片方の枝だけで、エラーを上書きする", `v, err := load(); n := 0; if v.revision == 0 { n, err = other() }; if err != nil { return err }; v.table.size(); return n`, "v"},
		{"インターフェースのメソッドを呼ぶ", `info, err := os.Stat(""); info.Size(); return err`, "info"},
		{"インターフェースを持つ構造体のメソッドを呼ぶ", `s, err := connect(); s.close(); return err`, "s"},
		{"構造体と、その中の構造体を、関数に渡す", `v, err := load(); show(v); return errors.Join(err, errors.New(string(rune(size(v.table)))))`, "v v"},
		{"添字で読む", `v, err := load(); _ = v.pages[0]; _ = v.pages[:1]; return err`, "v v"},
		{"ポインタの先を読む", `f, err := open(); _ = *f; return err`, "f"},
		{"else の中で使う", `v, err := load(); if err == nil { return nil } else { v.table.size() }; return err`, "v"},
		{"決まったエラーだけを見て使う", `v, err := load(); if err == errNone { v.table.size() }; return err`, "v"},
		{"中身を nil と比べる", `info, err := os.Stat(""); if info.Sys() != nil { return nil }; return err`, "info"},
		{"成功したか、または、の中で使う", `v, err := load(); if err == nil || v.revision == 0 { v.table.size() }; return err`, "v"},
		{"または、の後ろで使う", `v, err := load(); if err == nil || v.table.size() > 0 { return nil }; return err`, "v"},
		{"switch の、失敗したときの枝で使う", `v, err := load(); switch { case err == nil: return nil; default: v.table.size() }; return err`, "v"},
		{"switch の、条件が並ぶ枝で使う", `v, err := load(); switch { case v.revision == 0, err == nil: v.table.size() }; return err`, "v"},
		{"switch の枝で失敗を記録して、先へ進む", `v, err := load(); switch { case err != nil: log.Print(err) }; v.table.size(); return nil`, "v"},
		{"switch の、どの枝にも入らなかった後で使う", `v, err := load(); switch { case err == nil: return nil }; v.table.size(); return err`, "v"},
		{"switch で分ける値に使う", `v, err := load(); switch v.table.size() { }; return err`, "v"},
		{"型で分ける switch の値に使う", `v, err := load(); switch any(v.table.size()).(type) { }; return err`, "v"},
		{"型で分ける switch の枝で使う", `v, err := load(); switch any(v.revision).(type) { case int: v.table.size() }; return err`, "v"},
		{"select の枝で使う", `v, err := load(); select { case <-time.After(0): v.table.size() }; return err`, "v"},
		{"select の枝で受け取り、その後で使う", `var v version; var err error; select { case <-time.After(0): v, err = load() }; v.table.size(); return err`, "v"},
		{"名前を付けた繰り返しの中で使う", `again: for { v, err := load(); v.table.size(); if err != nil { continue again }; return nil }`, "v"},
		{"繰り返しの、次の回で使う", `f, err := open(); if err != nil { return err }; for range 3 { f.Name(); f, err = open() }; return err`, "f"},
		{"continue で進んだ次の回で使う", `f, err := open(); if err != nil { return err }; for range 3 { f.Name(); f, err = open(); if err != nil { continue }; f.Name() }; return err`, "f"},
		{"繰り返しの最初の文で使う", `v, err := load(); for n := v.table.size(); n > 0; n-- { }; return err`, "v"},
		{"失敗したら、中に繰り返しがある繰り返しを抜け、その後で使う", `var v version; var err error; for { if v, err = load(); err != nil { break }; for range v.pages { }; v.table.size() }; v.table.size(); return err`, "v"},
		{"繰り返しの条件で使う", `v, err := load(); for v.table.size() > 0 { }; return err`, "v"},
		{"1 回も回らないことがある繰り返しの後で使う", `v, err := load(); for range v.pages { if err != nil { return err } }; v.table.size(); return nil`, "v"},
		{"繰り返しを抜けた後で使う", `var v version; var err error; for range 3 { if v, err = load(); err != nil { break } }; v.table.size(); return err`, "v"},

		{"失敗したら抜ける", `v, err := load(); if err != nil { return err }; v.table.size(); return nil`, ""},
		{"失敗したらアプリを終える", `v, err := load(); if err != nil { log.Fatal(err) }; v.table.size(); return nil`, ""},
		{"成功したときだけ使う", `v, err := load(); if err == nil && v.table.size() > 0 { v.table.size() }; if !(err != nil) { v.table.size() }; return err`, ""},
		{"失敗したか、中身を見て抜ける", `v, err := load(); if err != nil || v.table.size() == 0 { return err }; v.table.size(); return nil`, ""},
		{"決まったエラーを言い換えてから抜ける", `v, err := load(); if errors.Is(err, os.ErrNotExist) { err = errNone }; if err != nil { return err }; v.table.size(); return nil`, ""},
		{"値が nil でないと確かめる", `f, err := open(); if f != nil { f.Close() }; return err`, ""},
		{"一緒に返った真偽値で確かめる", `v, ok, err := find(); if ok { v.table.size() }; return err`, ""},
		{"成功したかを変数に入れて確かめる", `v, err := load(); large := err == nil && v.table.size() > 0; if large { v.table.size() }; return err`, ""},
		{"条件ではない式の中で確かめる", `v, err := load(); return err != nil || v.table.size() == 0`, ""},
		{"失敗したら、代わりの値を使う", `v, err := load(); if err != nil { v = version{} }; v.table.size(); return nil`, ""},
		{"値とエラーを並べて代入する", `v, err := version{}, errNone; v.table.size(); return err`, ""},
		{"抜けた後ろの、来ない所で使う", `return nil; v, err := load(); v.table.size(); return err`, ""},
		{"switch の default で確かめる", `v, err := load(); switch { case errors.Is(err, os.ErrNotExist): return nil; default: if err != nil { return err } }; v.table.size(); return nil`, ""},
		{"switch で確かめる", `v, err := load(); switch { case err != nil: return err; case v.table.size() > 0: return nil }; v.table.size(); return nil`, ""},
		{"成功するまで繰り返す", `var v version; var err error; for { if v, err = load(); err == nil { break } }; v.table.size(); return nil`, ""},
		{"失敗した回を飛ばす", `for range 3 { v, err := load(); if err != nil { continue }; v.table.size() }; return nil`, ""},
		{"空でも落ちない読み方", `v, err := load(); for range v.pages { }; _ = v.names[""]; _ = v.sum[0]; _ = v.revision; l, _ := pages(); l.size(); l.at.IsZero(); return err`, ""},
		{"構造体を写すだけ", `v, err := load(); all := append([]version{}, v); all[0] = version(copied(v)); return err`, ""},
		{"ポインタと、ポインタのない構造体を、関数に渡す", `f, err := open(); log.Print(f); l, err := pages(); log.Print(l); return err`, ""},
		{"エラーではなく、あるかどうかと一緒に返る値", `all := map[int]version{}; v, found := all[0]; v.table.size(); return found`, ""},
		{"変数ではない所に受け取った値は、まだ見つけない", `var h struct{ v version; err error }; h.v, h.err = load(); h.v.table.size(); var err error; h.v, err = load(); h.v.table.size(); errors.New("").Error(); return err`, ""},
		{"値とエラーをそのまま返す", `return func() (version, error) { v, err := load(); return v, err }`, ""},
	}
	sources := map[string]string{
		"cmd/app/main.go":         "package main\n\nfunc main() {}\n",
		"internal/tagged/case.go": "//go:build production\n\n" + helpers + "var f = func() any { v, err := load(); v.table.size(); return err }\n",
		"internal/domain/document/document.go": `package document

type FileID string
type AssetID string
type Asset struct{ Type string }
type Contents struct{ Assets map[AssetID]Asset }
type Document struct {
	id     FileID
	assets *map[AssetID]Asset
}
type Snapshot struct{ Document Document }

func (d Document) ID() FileID         { return d.id }
func (d Document) Contents() Contents { return Contents{*d.assets} }
`,
		"internal/usecase/workspace/recovery.go": `package workspace

import (
	"aigaki/internal/domain/document"
	"time"
)

type CopyName struct{ File document.FileID }
type Copy struct {
	CopyName CopyName
	Snapshot document.Snapshot
	SavedAt  time.Time
	Held     map[document.AssetID]bool
	Failure  error
}
`,
		"internal/infrastructure/designfile/read.go": `package designfile

import (
	"aigaki/internal/domain/document"
	"errors"
	"os"
	"time"
)

var ErrOtherFile = errors.New("")

func Open(path string) (*os.File, error)                                     { return os.Open(path) }
func ReadCopy(*os.File) (version document.Snapshot, at time.Time, err error) { return }
func Holds(from *os.File, id document.AssetID, kind string) bool             { return true }
`,
		"internal/infrastructure/appfolder/recovery.go": `package appfolder

import (
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/workspace"
)

type Folder struct{}

func (f *Folder) copyPath(workspace.CopyName) string { return "" }

func (f *Folder) readCopy(name workspace.CopyName) workspace.Copy {
	opened, err := designfile.Open(f.copyPath(name))
	if err != nil {
		return workspace.Copy{CopyName: name, Failure: err}
	}
	defer opened.Close()
	version, at, err := designfile.ReadCopy(opened)
	if err == nil && version.Document.ID() != name.File {
		err = designfile.ErrOtherFile
	}
	held := map[document.AssetID]bool{}
	for id, asset := range version.Document.Contents().Assets {
		held[id] = designfile.Holds(opened, id, asset.Type)
	}
	return workspace.Copy{CopyName: name, Snapshot: version, SavedAt: at, Held: held, Failure: err}
}
`,
	}
	for i, c := range cases {
		sources[fmt.Sprintf("internal/case%d/case.go", i)] = helpers + "func f() any {\n" + c.source + "\n}\n"
	}

	problems := findUnchecked(t, module(t, sources))
	found := map[string]string{}
	for _, match := range regexp.MustCompile(`/(case\d+|appfolder|tagged)/\w+\.go:(\d+):\d+: (\w+) の中身を`).FindAllStringSubmatch(problems, -1) {
		if match[1] == "appfolder" {
			match[3] += ":" + match[2]
		}
		found[match[1]] = strings.TrimSpace(found[match[1]] + " " + match[3])
	}
	if got := found["appfolder"]; got != "version:24" {
		t.Errorf("読めない復旧用コピーで落ちたときのコード: 見つけた値と行 = %q, want 落ちた行の version:24 だけ", got)
	}
	if got := found["tagged"]; got != "v" {
		t.Errorf("production のタグが付いたファイルの、関数の外に書いた関数: エラーを確かめる前に使っている値 = %q, want v", got)
	}
	for i, c := range cases {
		if got := found[fmt.Sprintf("case%d", i)]; got != c.want {
			t.Errorf("%s: エラーを確かめる前に使っている値 = %q, want %q", c.name, got, c.want)
		}
	}
	if !strings.Contains(problems, "関数を呼んだらすぐ、if err != nil { return ... } で抜け") {
		t.Error("エラーを確かめる前に値を使うコードを止めた出力に、直し方がない")
	}
	if t.Failed() {
		t.Log(problems)
	}
}

func findUnchecked(t *testing.T, dir string) string {
	t.Helper()
	var problems []string
	for _, build := range builds {
		for _, s := range load(t, dir, build.flags) {
			f := flow{source: s, report: func(problem string) {
				if !slices.Contains(problems, problem) {
					problems = append(problems, problem)
				}
			}}
			for _, file := range s.files {
				for _, declaration := range file.Decls {
					if function, ok := declaration.(*ast.FuncDecl); ok {
						f.step(function.Body, unchecked{})
					} else {
						f.read(declaration, unchecked{})
					}
				}
			}
		}
	}
	if len(problems) == 0 {
		return ""
	}
	return strings.Join(append(problems, uncheckedFix), "\n")
}

type unchecked map[types.Object]types.Object

var unreachable unchecked

func (now unchecked) without(id types.Object) unchecked {
	left := maps.Clone(now)
	maps.DeleteFunc(left, func(value, failure types.Object) bool { return value == id || failure == id })
	return left
}

func join(a, b unchecked) unchecked {
	if a == nil {
		return b
	}
	both := maps.Clone(a)
	for value, failure := range b {
		if other, ok := both[value]; ok && other != failure {
			failure = value
		}
		both[value] = failure
	}
	return both
}

type flow struct {
	source
	report            func(string)
	breaks, continues unchecked
}

func (f *flow) steps(list []ast.Stmt, now unchecked) unchecked {
	for _, s := range list {
		now = f.step(s, now)
	}
	return now
}

func (f *flow) step(s ast.Stmt, now unchecked) unchecked {
	if now == nil {
		return now
	}
	switch s := s.(type) {
	case *ast.BlockStmt:
		return f.steps(s.List, now)
	case *ast.IfStmt:
		yes, no := f.split(s.Cond, f.step(s.Init, now))
		return join(f.step(s.Body, yes), f.step(s.Else, no))
	case *ast.ForStmt:
		return f.loop(s.Cond, s.Body, f.step(s.Init, now))
	case *ast.RangeStmt:
		return f.loop(s.X, s.Body, now)
	case *ast.SwitchStmt:
		f.read(s.Tag, now)
		return f.choose(s.Body, now)
	case *ast.TypeSwitchStmt:
		f.read(s.Assign, now)
		return f.choose(s.Body, now)
	case *ast.SelectStmt:
		return f.choose(s.Body, now)
	case *ast.LabeledStmt:
		return f.step(s.Stmt, now)
	}
	f.read(s, now)
	switch s := s.(type) {
	case *ast.AssignStmt:
		return f.assign(s.Lhs, s.Rhs, now)
	case *ast.BranchStmt:
		if s.Tok == token.BREAK {
			f.breaks = join(f.breaks, now)
		} else {
			f.continues = join(f.continues, now)
		}
		return unreachable
	case *ast.ReturnStmt:
		return unreachable
	case *ast.ExprStmt:
		if call, ok := s.X.(*ast.CallExpr); ok && types.ExprString(call.Fun) == "log.Fatal" {
			return unreachable
		}
	}
	return now
}

func (f *flow) loop(cond ast.Expr, body ast.Stmt, now unchecked) unchecked {
	breaks, continues := f.breaks, f.continues
	defer func() { f.breaks, f.continues = breaks, continues }()
	f.breaks, f.continues = nil, nil
	var out unchecked
	for range 2 {
		yes, no := f.split(cond, now)
		end := f.step(body, yes)
		now, out = join(end, f.continues), join(out, no)
	}
	return join(out, f.breaks)
}

func (f *flow) choose(body *ast.BlockStmt, now unchecked) unchecked {
	var out unchecked
	for _, s := range body.List {
		switch clause := s.(type) {
		case *ast.CommClause:
			out = join(out, f.steps(clause.Body, now))
		case *ast.CaseClause:
			var enter unchecked
			if clause.List == nil {
				enter, now = now, unreachable
			}
			for _, e := range clause.List {
				yes, no := f.split(e, now)
				enter, now = join(enter, yes), no
			}
			out = join(out, f.steps(clause.Body, enter))
		}
	}
	return join(out, now)
}

func (f *flow) assign(to, from []ast.Expr, now unchecked) unchecked {
	left := maps.Clone(now)
	for _, e := range to {
		delete(left, f.object(e))
	}
	if len(from) != 1 {
		return left
	}
	last := f.object(to[len(to)-1])
	if last == nil {
		return left
	}
	if len(to) == 1 && !isIdent(from[0], "nil") {
		yes, _ := f.split(from[0], now)
		for _, failure := range now {
			if !slices.Contains(slices.Collect(maps.Values(yes)), failure) {
				left[last] = failure
			}
		}
		return left
	}
	if !types.Identical(last.Type(), types.Universe.Lookup("error").Type()) {
		return left
	}
	for value, failure := range left {
		if failure == last {
			left[value] = value
		}
	}
	for _, e := range to[:len(to)-1] {
		if value := f.object(e); value != nil {
			left[value] = last
		}
	}
	return left
}

func (f *flow) object(e ast.Expr) types.Object {
	if id, ok := e.(*ast.Ident); ok {
		return f.info.ObjectOf(id)
	}
	return nil
}

func (f *flow) split(cond ast.Expr, now unchecked) (yes, no unchecked) {
	if cond == nil {
		return now, unreachable
	}
	switch e := ast.Unparen(cond).(type) {
	case *ast.Ident:
		if failure, ok := now[f.info.ObjectOf(e)]; ok {
			return now.without(failure), now
		}
	case *ast.UnaryExpr:
		yes, no = f.split(e.X, now)
		return no, yes
	case *ast.BinaryExpr:
		switch id := f.object(e.X); {
		case e.Op == token.LAND:
			both, first := f.split(e.X, now)
			yes, second := f.split(e.Y, both)
			return yes, join(first, second)
		case e.Op == token.LOR:
			first, neither := f.split(e.X, now)
			second, no := f.split(e.Y, neither)
			return join(first, second), no
		case id != nil && isIdent(e.Y, "nil"):
			if _, value := now[id]; value == (e.Op == token.NEQ) {
				return now.without(id), now
			}
			return now, now.without(id)
		}
	}
	f.read(cond, now)
	return now, now
}

func (f *flow) read(n ast.Node, now unchecked) {
	if n == nil {
		return
	}
	ast.Inspect(n, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncLit:
			f.steps(n.Body.List, now)
			return false
		case *ast.BinaryExpr:
			if n.Op == token.LAND || n.Op == token.LOR {
				f.split(n, now)
				return false
			}
		case *ast.SelectorExpr:
			f.use(n.X, n.Sel, now)
		case *ast.IndexExpr:
			f.use(n.X, nil, now)
		case *ast.SliceExpr:
			f.use(n.X, nil, now)
		case *ast.StarExpr:
			f.use(n.X, nil, now)
		case *ast.CallExpr:
			if _, ok := f.info.Uses[called(n)].(*types.Var); ok {
				f.use(n.Fun, nil, now)
			}
			if f.info.Types[n.Fun].IsValue() {
				for _, given := range n.Args {
					if t := f.info.TypeOf(given); t != nil && holdsNil(t) {
						f.use(given, nil, now)
					}
				}
			}
		}
		return true
	})
}

func (f *flow) use(e ast.Expr, member *ast.Ident, now unchecked) {
	root := e
	for {
		selector, ok := root.(*ast.SelectorExpr)
		if !ok {
			break
		}
		root = selector.X
	}
	value := f.object(root)
	if now[value] == nil {
		return
	}
	switch t := f.info.TypeOf(e); t.Underlying().(type) {
	case *types.Pointer, *types.Interface:
	case *types.Map, *types.Array:
		return
	default:
		if _, method := f.info.Uses[member].(*types.Func); member != nil && !(method && holdsNil(t)) {
			return
		}
	}
	f.report(fmt.Sprintf("%s: %s の中身を、一緒に返ったエラーが nil と分かる前に使っている", f.at(e), value.Name()))
}

func holdsNil(t types.Type) bool {
	inside, ok := t.Underlying().(*types.Struct)
	if !ok || t.String() == "time.Time" {
		return false
	}
	for field := range inside.Fields() {
		switch field.Type().Underlying().(type) {
		case *types.Pointer, *types.Interface:
			return true
		}
		if holdsNil(field.Type()) {
			return true
		}
	}
	return false
}
