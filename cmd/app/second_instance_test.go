package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSecondInstanceHandlerNeverWaits(t *testing.T) {
	const name = "OnSecondInstanceLaunch"
	const fix = "Wails はメインスレッドで次の起動の知らせを渡すので、この処理が UnMinimise などでメインスレッドの完了を待つと、互いに待ち合ってアプリが固まる。" +
		name + ": func(...) { ... } とその場に書き、中身はすべて application.InvokeAsync(func() { ... }) か go func() { ... }() の中に移す"

	mod, err := os.ReadFile("../../go.mod")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(mod), "github.com/wailsapp/wails/v3 v3.1.0\n") {
		t.Errorf("Wails の版が、このテストを書いたときの v3.1.0 から変わっている。メインスレッドが受け渡しを待つ処理が %s のほかに増えていないかを Wails のソースで確かめ、増えていればこのテストの対象に加えてから、ここの版を書き換える", name)
	}

	found := 0
	for _, root := range []string{"..", "../../internal"} {
		err := filepath.WalkDir(root, func(path string, _ fs.DirEntry, err error) error {
			if err != nil || filepath.Ext(path) != ".go" {
				return err
			}
			files := token.NewFileSet()
			file, err := parser.ParseFile(files, path, nil, parser.SkipObjectResolution)
			if err != nil {
				return err
			}
			ast.Inspect(file, func(n ast.Node) bool {
				if field, ok := n.(*ast.KeyValueExpr); ok && isIdent(field.Key, name) {
					found++
					if handler, ok := field.Value.(*ast.FuncLit); ok {
						for _, stmt := range handler.Body.List {
							if !returnsAtOnce(stmt) {
								t.Errorf("%s: %s の中で、終わりを待つおそれのある処理を直接動かしている。%s", files.Position(stmt.Pos()), name, fix)
							}
						}
						return false
					}
				}
				if id, ok := n.(*ast.Ident); ok && id.Name == name {
					t.Errorf("%s: %s の中身をこの場で確かめられない。%s", files.Position(id.Pos()), name, fix)
				}
				return true
			})
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if found == 0 {
		t.Errorf("%s が見つからず、何も調べられていない。二重起動の処理をなくしたなら、このテストも消す", name)
	}
}

func returnsAtOnce(stmt ast.Stmt) bool {
	var call *ast.CallExpr
	switch s := stmt.(type) {
	case *ast.GoStmt:
		call = s.Call
	case *ast.ExprStmt:
		c, ok := s.X.(*ast.CallExpr)
		if !ok {
			return false
		}
		if f, ok := c.Fun.(*ast.SelectorExpr); !ok || !isIdent(f.X, "application") || f.Sel.Name != "InvokeAsync" {
			return false
		}
		call = c
	default:
		return false
	}
	evaluatedBeforeCall := append([]ast.Expr{call.Fun}, call.Args...)
	atOnce := true
	for _, expr := range evaluatedBeforeCall {
		ast.Inspect(expr, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.FuncLit:
				return false
			case *ast.CallExpr:
				atOnce = false
			case *ast.UnaryExpr:
				atOnce = atOnce && n.Op != token.ARROW
			}
			return true
		})
	}
	return atOnce
}

func isIdent(expr ast.Expr, name string) bool {
	id, ok := expr.(*ast.Ident)
	return ok && id.Name == name
}
