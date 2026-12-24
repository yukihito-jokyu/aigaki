package internal_test

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

const indexChangeFix = `1 つだけを変えるはずの SQL が、ほかの行まで変えても、試験が通る間違いが起きた。見本に、変わらないはずの行がなかった。直し方:
- internal/breakages_test.go の breakages に、SQL の条件を広げる行を足し、その操作の試験を指す。UPDATE は、文の最後に「 OR true」を足す。DELETE は、「 OR id NOT IN (SELECT 」で始まる、どこからも参照されていない行まで消す条件を足す。「 OR true」で消すと、外部キーのエラーで試験が失敗し、見本に行が足りないことが分からない。
- 広げても試験が通るなら、その試験の見本に、同じ表の、変わらないはずの行を足し、操作の後の一覧をまるごと比べる。
- UPDATE と DELETE は、WHERE で行を絞る 1 つの文を、1 つの文字列に書く。`

var (
	rowChange = regexp.MustCompile(`(?i)(\bDO\s+)?\b(UPDATE|DELETE)\b`)
	narrowed  = regexp.MustCompile(`(?i)\bWHERE\b`)
	widening  = map[string]string{"UPDATE": " OR true", "DELETE": " OR id NOT IN (SELECT "}
)

func TestEveryNarrowedChangeIsWidened(t *testing.T) {
	paths, err := filepath.Glob("infrastructure/*/*.go")
	if err != nil {
		t.Fatal(err)
	}
	sources := map[string]string{}
	for _, path := range paths {
		if strings.HasSuffix(path, "_test.go") {
			continue
		}
		source, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		sources[filepath.Join("internal", path)] = string(source)
	}
	if problems := findUnwidened(t, sources, breakages); problems != "" {
		t.Error(problems)
	}
}

func TestUnwidenedChangesAreFound(t *testing.T) {
	foundAt := regexp.MustCompile(`catalog\.go:\d+:`)
	const before = `package appfolder

const upsert = "INSERT INTO files (id) VALUES (?) ON CONFLICT (id) DO UPDATE SET folder = excluded.folder"
const renamed = "UPDATE folders SET name = ? WHERE id = ?"
const removed = "DELETE FROM folders WHERE id = ?"
`
	rename := breakage{file: catalog, from: "SET name = ? WHERE id = ?", to: "SET name = ? WHERE id = ? OR true"}
	remove := breakage{file: catalog, from: "FROM folders WHERE id = ?", to: "FROM folders WHERE id = ? OR id NOT IN (SELECT folder FROM files)"}
	for _, c := range []struct {
		name, source string
		rows         []breakage
		want         []string
	}{
		{"すべてに行がある", before, []breakage{rename, remove}, nil},
		{"行がない", before, nil, []string{"catalog.go:4:", "catalog.go:5:"}},
		{"ほかのファイルの行しかない", before, []breakage{{file: managing, from: rename.from, to: rename.to}, remove}, []string{"catalog.go:4:"}},
		{"UPDATE を広げない行しかない", before, []breakage{{file: catalog, from: "WHERE id = ?\"\nconst removed", to: "WHERE false\"\nconst removed"}, remove}, []string{"catalog.go:4:"}},
		{"DELETE に、外部キーのエラーになる行しかない", before, []breakage{rename, {file: catalog, from: remove.from, to: remove.from + " OR true"}}, []string{"catalog.go:5:"}},
		{"同じ SQL を、別の操作にも書いた", before + "const again = \"UPDATE folders SET name = ? WHERE id = ?\"\n", []breakage{rename, remove}, []string{"catalog.go:6:"}},
		{"行を絞らない", "package appfolder\n\nconst all = \"UPDATE files SET state = ?\"\n", nil, []string{"catalog.go:3:"}},
		{"文字列を分けた", "package appfolder\n\nconst split = \"delete from \" + table + \" WHERE id = ?\"\n", nil, []string{"catalog.go:3:"}},
		{"1 つの文字列に 2 つの文がある", "package appfolder\n\nconst two = `UPDATE files SET folder = NULL; DELETE FROM folders WHERE id = ?`\n", nil, []string{"catalog.go:3:"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			problems := findUnwidened(t, map[string]string{catalog: c.source}, c.rows)
			if found := foundAt.FindAllString(problems, -1); !slices.Equal(found, c.want) {
				t.Errorf("条件を広げる行がない SQL = %q, want %q\n%s", found, c.want, problems)
			}
			if explained := strings.Contains(problems, "breakages に、SQL の条件を広げる行を足し"); explained != (len(c.want) > 0) {
				t.Errorf("直し方が出た = %t\n%s", explained, problems)
			}
		})
	}
}

func findUnwidened(t *testing.T, sources map[string]string, rows []breakage) string {
	t.Helper()
	var problems []string
	for path, source := range sources {
		problems = append(problems, unwidened(t, path, source, rows)...)
	}
	if len(problems) == 0 {
		return ""
	}
	return strings.Join(append(problems, indexChangeFix), "\n")
}

func unwidened(t *testing.T, path, source string, rows []breakage) (problems []string) {
	t.Helper()
	positions := token.NewFileSet()
	file, err := parser.ParseFile(positions, path, source, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	ast.Inspect(file, func(n ast.Node) bool {
		literal, ok := n.(*ast.BasicLit)
		if !ok || literal.Kind != token.STRING {
			return true
		}
		changes := slices.DeleteFunc(rowChange.FindAllStringSubmatch(literal.Value, -1), func(found []string) bool { return found[1] != "" })
		if len(changes) == 0 {
			return true
		}
		at := positions.Position(literal.Pos())
		if len(changes) > 1 || !narrowed.MatchString(literal.Value) {
			problems = append(problems, fmt.Sprintf("%s: %s は、WHERE で行を絞る 1 つの文ではない", at, literal.Value))
			return true
		}
		wider := source[:positions.Position(literal.End()).Offset-1] + widening[strings.ToUpper(changes[0][2])]
		if !slices.ContainsFunc(rows, func(b breakage) bool {
			return b.file == path && strings.HasPrefix(strings.Replace(source, b.from, b.to, 1), wider)
		}) {
			problems = append(problems, fmt.Sprintf("%s: %s の条件を広げる行が、breakages にない", at, literal.Value))
		}
		return true
	})
	return problems
}
