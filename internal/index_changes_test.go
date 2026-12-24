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

const indexChangeFix = `行を絞る SQL が、ほかの行まで変えても、試験が通る間違いが起きた。見本に、変わらないはずの行がなかった。直し方:
- internal/breakages_test.go の breakages に、SQL の条件を「 OR true」などで広げる行を足し、その操作の試験を指す。from は SQL の文字列の最後で終え、to はその後ろに条件を足す。SQL の条件の後ろには、「;」、改行、RETURNING、連結を置かない。
- 「 OR true」が外部キーなどのエラーになるなら、エラーにならない行だけに広げる（例: 「 OR id NOT IN (SELECT project FROM folders)」）。エラーで止まると、見本に行が足りないことが分からない。副問い合わせの結果に NULL が混ざると、何も広がらない。
- 広げても試験が通るなら、その試験の見本に、同じ表の、変わらないはずの行を足し、操作の後の一覧をまるごと比べる。
- UPDATE と DELETE は、WHERE で行を絞る 1 つの文を、1 つの文字列に書く。`

var (
	rowChange = regexp.MustCompile(`(?i)\b(UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b`)
	narrowed  = regexp.MustCompile(`(?i)\bWHERE\b`)
	sqlError  = regexp.MustCompile(`constraint failed|syntax error|incomplete input|unrecognized token|no such (column|table|function)|sub-select returns|misuse of aggregate|not enough args`)
)

func (b breakage) widens() bool { return strings.HasPrefix(b.to, b.from+" OR ") }

func (b breakage) stoppedBySQL(output string) bool { return b.widens() && sqlError.MatchString(output) }

func TestEveryNarrowedChangeIsWidened(t *testing.T) {
	paths, err := filepath.Glob("infrastructure/*/*.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range paths {
		if strings.HasSuffix(path, "_test.go") {
			continue
		}
		source, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if problems := findUnwidened(t, filepath.Join("internal", path), string(source), breakages); problems != "" {
			t.Error(problems)
		}
	}
}

func TestUnwidenedChangesAreFound(t *testing.T) {
	const before = `package appfolder

const others = "ON CONFLICT (id) DO UPDATE SET folder = excluded.folder" + "ON DELETE CASCADE" + "update failed"
const renamed = "UPDATE folders SET name = ? WHERE id = ?"
const removed = "DELETE FROM folders WHERE id = ?"
`
	widen := func(file, from string) breakage { return breakage{file: file, from: from, to: from + " OR true"} }
	rename, remove := widen(catalog, "SET name = ? WHERE id = ?"), widen(catalog, "FROM folders WHERE id = ?")
	inside := breakage{file: catalog, from: rename.from + "\"", to: rename.to + "\""}
	for _, c := range []struct {
		name, source string
		rows         []breakage
		want         string
	}{
		{"すべてに行がある", before, []breakage{rename, remove}, ""},
		{"行がない", before, nil, "go:4: go:5:"},
		{"ほかのファイルの行しかない", before, []breakage{widen(managing, rename.from), remove}, "go:4:"},
		{"from が SQL の最後で終わらない行しかない", before, []breakage{inside, remove}, "go:4:"},
		{"同じ SQL を、別の操作にも書いた", before + "const again = \"UPDATE folders SET name = ? WHERE id = ?\"\n", []breakage{rename, remove}, "go:6:"},
		{"行を絞らない", "package appfolder\nconst all = \"UPDATE files SET state = ?\"\n", []breakage{widen(catalog, "state = ?")}, "go:2:"},
		{"文字列を分けた", "package appfolder\nconst split = \"delete from \" + table + \" WHERE id = ?\"\n", []breakage{widen(catalog, "delete from ")}, "go:2:"},
		{"1 つの文字列に 2 つの文がある", "package appfolder\nconst two = `UPDATE files SET folder = NULL; DELETE FROM folders WHERE id = ?`\n", []breakage{widen(catalog, "WHERE id = ?")}, "go:2:"},
	} {
		t.Run(c.name, func(t *testing.T) {
			problems := findUnwidened(t, catalog, c.source, c.rows)
			found := strings.Join(regexp.MustCompile(`go:\d+:`).FindAllString(problems, -1), " ")
			if found != c.want || strings.Contains(problems, "条件を「 OR true」などで広げる行を足し") != (c.want != "") {
				t.Errorf("条件を広げる行がない SQL = %q, want %q と直し方\n%s", found, c.want, problems)
			}
		})
	}
}

func TestWideningStoppedBySQLIsFound(t *testing.T) {
	const from = "DELETE FROM projects WHERE id = ?"
	for _, wider := range []string{" OR true", " OR missing", " OR id IN missing", " OR )", " OR (true", " OR #", " OR missing()", " OR id IN (SELECT id, name FROM projects)", " OR count(id)", " OR id = ?"} {
		t.Run(wider, func(t *testing.T) {
			t.Parallel()
			b := breakage{file: catalog, from: from, to: from + wider, test: "TestOnlyEmptyPlacesAreDeleted"}
			if output := runGo(t, b.file, b, b.apply(t)); !b.stoppedBySQL(output) {
				t.Errorf("SQL のエラーで止まったことを見つけない。直し方: internal/index_changes_test.go の sqlError に、いまのエラーの文を足す\n%s", output)
			}
		})
	}
}

func findUnwidened(t *testing.T, path, source string, rows []breakage) string {
	t.Helper()
	positions := token.NewFileSet()
	file, err := parser.ParseFile(positions, path, source, parser.SkipObjectResolution)
	if err != nil {
		t.Fatal(err)
	}
	var problems []string
	ast.Inspect(file, func(n ast.Node) bool {
		literal, ok := n.(*ast.BasicLit)
		if !ok {
			return true
		}
		changes := len(rowChange.FindAllString(literal.Value, -1))
		wider := source[:positions.Position(literal.End()).Offset-1] + " OR "
		if changes > 1 || changes == 1 && !narrowed.MatchString(literal.Value) {
			problems = append(problems, fmt.Sprintf("%s: %s は、WHERE で行を絞る 1 つの文ではない", positions.Position(n.Pos()), literal.Value))
		} else if changes == 1 && !slices.ContainsFunc(rows, func(b breakage) bool {
			return b.file == path && b.widens() && strings.HasPrefix(strings.Replace(source, b.from, b.to, 1), wider)
		}) {
			problems = append(problems, fmt.Sprintf("%s: %s の条件を広げる行が、breakages にない", positions.Position(n.Pos()), literal.Value))
		}
		return true
	})
	if len(problems) == 0 {
		return ""
	}
	return strings.Join(append(problems, indexChangeFix), "\n")
}
