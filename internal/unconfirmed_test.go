package internal_test

import (
	"cmp"
	"fmt"
	"go/ast"
	"go/types"
	"iter"
	"slices"
	"strings"
	"testing"
)

const unconfirmedFix = `読めなかった、確かめられなかったという失敗を、「ない」「違う」と同じに扱う間違いが起きた。編集を一度も提案しないまま消し、打った文字を捨てた。直し方:
- 失敗を return する。別のエラーに替えるなら、fmt.Errorf("…: %w", err) のように、元の失敗を包む。真偽値を返す関数なら、false のときにエラーを return する。一覧の 1 件だけなら、workspace.Copy の Failure のような項目に入れて残す。HTTP なら、ないときだけ 404 を返し、ほかは 500 を返す。「ない」とみなすのは、errors.Is(err, fs.ErrNotExist) のように、ないと分かったときだけにする。
- 失敗しても先へ進んでよいなら、internal/unconfirmed_test.go の tolerated に、理由と一緒に足す。使う人に見える動きは、設計書の「失敗したとき」にも書く。`

const workspaces = root + "usecase/workspace"

type tolerance struct {
	function, call, reason string
}

var tolerated = []tolerance{
	{"(" + designfile + ".archive).checkRequired", "(" + designfile + ".archive).version", "JSON が壊れた本体は、編集中の文書から書き直す（storage.md）"},
	{"(" + designfile + ".archive).holds", "(" + designfile + ".archive).content", "読めない項目は、写さずに書き直す（storage.md）"},
	{agentsocket + ".answer", agentsocket + ".peer", "相手を確かめ直せなければ、相手が変わったときと同じに断る（connection.md）"},
	{"(*" + workspaces + ".Workspace).SavedAt", "(" + workspaces + ".Storage).Index", "画面に「確かめられません」と出す（autosave.md）"},
	{"(*" + workspaces + ".Workspace).Unsaved", "(" + workspaces + ".Storage).Index", "名前はコピーから出し、日時は「確かめられません」と出す"},
	{"(*" + workspaces + ".Workspace).findUnsaved", "(" + workspaces + ".Storage).Copies", "起動は続ける。調べられなかったコピーの扱いは、まだ決めていない（autosave.md）。ファイルごとのフォルダを調べられない失敗は、Copies がログに書くだけなので、この試験では見つからない"},
	{"(*" + workspaces + ".Workspace).AutoSave", "(*" + workspaces + ".Workspace).save", "本体を書けない失敗は、session が覚え、画面に出る。索引を書けない失敗は、保存済みにする（autosave.md）"},
	{"(*" + workspaces + ".Workspace).SaveAll", "(*" + workspaces + ".Workspace).save", "本体を書けない失敗は、session が覚え、最後にまとめて調べる。索引を書けない失敗は、保存済みにする（autosave.md）"},
}

func TestFailuresAreToldApart(t *testing.T) {
	if problems := findUnconfirmed(t, "..", tolerated); problems != "" {
		t.Error(problems)
	}
}

func TestFailuresTakenForAnswersAreFound(t *testing.T) {
	cases := []struct {
		name, source string
		want         []string
	}{
		{"読めないコピーを、ログに書いて飛ばす（#13）", `import ("log"; "os"); func read(p string) ([]byte, error) { return os.ReadFile(p) }; func copies(ps []string) (all [][]byte) { for _, p := range ps { b, err := read(p); if err != nil { log.Printf("読めません: %v", err); continue }; all = append(all, b) }; return all }`, []string{root + "case0.read"}},
		{"読めない本体を、空とみなす（#13）", `import "log"; type storage interface{ Load(string) ([]byte, error) }; func find(s storage) []byte { body, err := s.Load(""); saved := []byte{}; if err == nil { saved = body }; log.Print("画像がありません: ", err); return saved }`, []string{"(" + root + "case1.storage).Load"}},
		{"確定できたかを見ずに、保存へ進む（#26）", `type draft struct{}; func (draft) confirm() bool { return false }; func (draft) await() error { return nil }; func save(d draft) { d.confirm(); _ = d.await() }`, []string{"(" + root + "case2.draft).confirm", "(" + root + "case2.draft).await"}},
		{"どの失敗も 404 で答える（#159）", `import ("net/http"; "os"); func serve(w http.ResponseWriter, r *http.Request) { b, err := os.ReadFile(r.URL.Path); if err != nil { http.NotFound(w, r); return }; w.Write(b) }`, []string{"os.ReadFile"}},
		{"読めたかどうかを、あるかどうかとして返すか、捨てる", `import "os"; func has(p string) bool { _, err := os.Stat(p); return err == nil }; func size(p string) int64 { info, _ := os.Stat(p); return info.Size() }`, []string{"os.Stat", "os.Stat"}},
		{"理由を確かめるか、返すか、項目に残すか、channel で渡す", `import ("errors"; "io/fs"; "os"); type item struct{ unreadable bool }; func has(p string) (bool, error) { _, err := os.Stat(p); if errors.Is(err, fs.ErrNotExist) { return false, nil }; return err == nil, err }
func list(p string) item { _, err := os.Stat(p); return item{unreadable: err != nil} }; func named(p string) (b []byte, err error) { b, err = os.ReadFile(p); return }; func send(p string, failed chan error) { _, err := os.Stat(p); if err != nil { failed <- err } }`, nil},
		{"前の失敗を見ずに、次の読む処理で上書きする", `import "os"; func f() error { _, err := os.ReadFile("a"); if err != nil { return nil }; _, err = os.ReadFile("b"); return err }`, []string{"os.ReadFile"}},
		{"外を読まずに、手元で探すか計算する", `import ("errors"; "strconv"); func find(all []string) (int, error) { if len(all) > 0 { return 0, nil }; return 0, errors.New("ありません") }; func f(all []string) int { at, err := find(all); if err != nil { return 0 }; v, err := strconv.Atoi(all[at]); if err != nil { return 0 }; return v }`, nil},
	}
	sources := map[string]string{"cmd/app/main.go": "package main\n\nfunc main() {}\n"}
	for i, c := range cases {
		sources[fmt.Sprintf("internal/case%d/case.go", i)] = "package p\n" + c.source
	}
	found := map[string][]string{}
	checked := load(t, module(t, sources), builds[0].flags)
	for _, s := range checked {
		for _, d := range s.doubts(reachOutside(checked)) {
			found[s.pkg] = append(found[s.pkg], d.call)
		}
	}
	for i, c := range cases {
		if got := found[fmt.Sprintf("%scase%d", root, i)]; !slices.Equal(got, c.want) {
			t.Errorf("%s: 見つけた呼び出し = %q, want %q", c.name, got, c.want)
		}
	}
}

func TestLostFailuresExplainTheFix(t *testing.T) {
	problems := findUnconfirmed(t, module(t, map[string]string{
		"cmd/app/main.go":   "package main\n\nfunc main() {}\n",
		"internal/p/one.go": "package p\n\nimport \"os\"\n\nfunc f() (a, b any) {\n\ta, _ = os.Stat(\"a\")\n\tb, _ = os.Stat(\"b\")\n\treturn a, b\n}\n",
	}), []tolerance{{root + "p.f", "os.Stat", ""}, {root + "p.gone", "os.Stat", ""}})
	for want, count := range map[string]int{"one.go:6:": 0, "one.go:7:2: " + root + "p.f は、os.Stat の失敗を": 1, "tolerated にある " + root + "p.gone": 1, "直し方:\n- 失敗を return する": 1} {
		if strings.Count(problems, want) != count {
			t.Errorf("結果に「%s」が %d 回ない: %s", want, count, problems)
		}
	}
}

func findUnconfirmed(t *testing.T, dir string, tolerated []tolerance) string {
	t.Helper()
	var problems []string
	for _, build := range builds {
		left := slices.Clone(tolerated)
		sources := load(t, dir, build.flags)
		outside := reachOutside(sources)
		for _, s := range sources {
			for _, d := range s.doubts(outside) {
				if at := slices.IndexFunc(left, func(a tolerance) bool { return a.function == d.function && a.call == d.call }); at >= 0 {
					left = slices.Delete(left, at, at+1)
					continue
				}
				problems = append(problems, fmt.Sprintf("%s: %s は、%s の失敗を、捨てるか、nil と比べるか、ログに書くだけで、後の処理に伝えない", d.place, d.function, d.call))
			}
		}
		for _, a := range left {
			problems = append(problems, fmt.Sprintf("tolerated にある %s は、%s の失敗を、もう見逃していない。名前を変えたなら tolerated も変え、直したなら tolerated から消す", a.function, a.call))
		}
	}
	if len(problems) == 0 {
		return ""
	}
	slices.Sort(problems)
	return strings.Join(append(slices.Compact(problems), unconfirmedFix), "\n")
}

type reaching map[string]bool

func reachOutside(sources []source) reaching {
	found := reaching{}
	for before := -1; before < len(found); {
		before = len(found)
		for _, s := range sources {
			for f, function := range s.functions() {
				ast.Inspect(function, func(n ast.Node) bool {
					if call, ok := n.(*ast.CallExpr); ok && endsWith(f, isError) && found.has(s, call) {
						found[f.FullName()] = true
					}
					return true
				})
			}
		}
	}
	return found
}

func (r reaching) has(s source, call *ast.CallExpr) bool {
	f, known := s.info.Uses[called(call)].(*types.Func)
	if known && isOwn(f) && (f.Signature().Recv() == nil || !types.IsInterface(f.Signature().Recv().Type())) {
		return r[f.Origin().FullName()]
	}
	results, ok := s.info.Types[call].Type.(*types.Tuple)
	return ok && results.Len() > 1 && isError(results.At(results.Len()-1).Type()) && !(known && slices.Contains([]string{"encoding/json", "strconv", "time"}, f.Pkg().Path()))
}

type doubt struct {
	place, function, call string
}

func (s source) doubts(outside reaching) []doubt {
	var found []doubt
	for f, function := range s.functions() {
		ast.Inspect(function, func(n ast.Node) bool {
			var call *ast.CallExpr
			lost := false
			switch n := n.(type) {
			case *ast.ExprStmt:
				call, _ = n.X.(*ast.CallExpr)
				lost = call != nil && s.answers(call)
			case *ast.AssignStmt:
				call, _ = n.Rhs[0].(*ast.CallExpr)
				_, several := s.info.Types[n.Rhs[0]].Type.(*types.Tuple)
				lost = call != nil && (several && outside.has(s, call) && s.loses(function, n) || !several && isIdent(n.Lhs[0], "_") && s.answers(call))
			}
			if lost {
				name := types.ExprString(call.Fun)
				if to, ok := s.info.Uses[called(call)].(*types.Func); ok {
					name = to.Origin().FullName()
				}
				found = append(found, doubt{s.at(n), f.FullName(), name})
			}
			return true
		})
	}
	return found
}

func (s source) functions() iter.Seq2[*types.Func, *ast.FuncDecl] {
	return func(yield func(*types.Func, *ast.FuncDecl) bool) {
		for _, file := range s.files {
			for _, declaration := range file.Decls {
				if f, ok := declaration.(*ast.FuncDecl); ok && f.Body != nil && !yield(s.info.Defs[f.Name].(*types.Func), f) {
					return
				}
			}
		}
	}
}

func (s source) answers(call *ast.CallExpr) bool {
	f, ok := s.info.Uses[called(call)].(*types.Func)
	return ok && isOwn(f) && endsWith(f, func(t types.Type) bool { return isError(t) || types.Identical(t, types.Typ[types.Bool]) })
}

func (s source) loses(f *ast.FuncDecl, read *ast.AssignStmt) bool {
	id, ok := read.Lhs[len(read.Lhs)-1].(*ast.Ident)
	if !ok || id.Name == "_" {
		return ok
	}
	failure := cmp.Or(s.info.Defs[id], s.info.Uses[id])
	lost, end := failure.Pos() > f.Body.Pos(), f.End()
	ast.PreorderStack(f.Body, nil, func(n ast.Node, above []ast.Node) bool {
		if block, ok := n.(*ast.BlockStmt); ok && slices.Contains(block.List, ast.Stmt(read)) {
			for _, next := range slices.Backward(block.List[slices.Index(block.List, ast.Stmt(read))+1:]) {
				if again, ok := next.(*ast.AssignStmt); ok && slices.ContainsFunc(again.Lhs, func(e ast.Expr) bool { id, ok := e.(*ast.Ident); return ok && s.info.Uses[id] == failure }) {
					end = again.End()
				}
			}
		}
		if id, ok := n.(*ast.Ident); ok && read.End() < id.Pos() && id.Pos() < end && s.info.Uses[id] == failure && s.passesOn(id, above) {
			lost = false
		}
		return true
	})
	return lost
}

func (s source) passesOn(failure *ast.Ident, above []ast.Node) bool {
	if slices.ContainsFunc(above, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		return ok && strings.HasPrefix(types.ExprString(call.Fun), "log.Print")
	}) {
		return false
	}
	for i, n := range slices.Backward(above) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			return !slices.Contains(n.Lhs, ast.Expr(failure))
		case *ast.CallExpr, *ast.CompositeLit:
			return true
		case *ast.BinaryExpr:
			if i == len(above)-1 && !s.info.Types[n.X].IsNil() && !s.info.Types[n.Y].IsNil() {
				return true
			}
		case *ast.IfStmt, *ast.CaseClause, *ast.ForStmt:
			return false
		case *ast.ReturnStmt:
			return i == len(above)-1
		case ast.Stmt:
			return true
		}
	}
	return true
}

func endsWith(f *types.Func, kind func(types.Type) bool) bool {
	results := f.Signature().Results()
	return results.Len() > 0 && kind(results.At(results.Len()-1).Type())
}

func isOwn(f *types.Func) bool {
	return f.Pkg() != nil && strings.HasPrefix(f.Pkg().Path()+"/", "aigaki/")
}

func isError(t types.Type) bool {
	return types.Identical(t, types.Universe.Lookup("error").Type())
}
