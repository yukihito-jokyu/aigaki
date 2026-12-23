package document_test

import (
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
	"math"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"aigaki/internal/domain/document"
)

const (
	numberFix = "check.go で、この項目を c.length に渡す。渡しているなら、c.length が、直接の値と、変数のライトとダークの値の 3 つすべてを同じ範囲で確かめるように直す。" +
		"負の値を使う項目なら、範囲を人と決め、3 つとも確かめる処理を check.go に、範囲の外の値を value_test.go に足す"
	colorFix  = "check.go で、この項目を c.color に渡す。nil にできる項目は c.fill に渡す"
	sampleFix = "ほかの必須の項目が空で拒まれるなら、sample_test.go の sample に、この項目を持つ正しい例を足す。それ以外なら、check.go の範囲を直す"
)

func TestEveryValueIsCheckedDirectlyAndThroughVariables(t *testing.T) {
	contents := sample()
	number, color := document.FromVariable[float64], document.FromVariable[document.Color]
	numbers, colors := 0, 0
	w := walker{t: t, found: map[reflect.Type]map[string]bool{}}
	w.visit = func(path string, field any, commit func()) {
		switch field := field.(type) {
		case *document.Value[float64]:
			numbers++
			try(t, &contents, path, field, commit, numberFix, []probe[float64]{
				{"直接の値 0", document.Direct(0.0), -1, -1, nil},
				{"ライトもダークも 0 の変数", number("probe"), 0, 0, nil},
				{"直接の値 -1", document.Direct(-1.0), 0, 0, document.ErrValue},
				{"直接の値 NaN", document.Direct(math.NaN()), 0, 0, document.ErrValue},
				{"ライトのときに -1 になる変数", number("probe"), -1, 0, document.ErrValue},
				{"ダークのときに -1 になる変数", number("probe"), 0, -1, document.ErrValue},
				{"ない変数", number("missing"), 0, 0, document.ErrReference},
				{"色の変数", number("brand"), 0, 0, document.ErrType},
			})
		case *document.Value[document.Color]:
			colors++
			try(t, &contents, path, field, commit, colorFix, []probe[document.Color]{
				{"直接の色", document.Direct(document.Color{}), 0, 0, nil},
				{"色の変数", color("brand"), 0, 0, nil},
				{"ない変数", color("missing"), 0, 0, document.ErrReference},
				{"数値の変数", color("probe"), 0, 0, document.ErrType},
			})
		default:
			t.Errorf("%s の型 %T を試せない。直し方: value_test.go に、この型の範囲の外の値を、直接の値と、変数のライトとダークの値で試す case を足す", path, field)
		}
	}
	w.walk(reflect.ValueOf(&contents).Elem(), "Contents", func() {})

	if numbers == 0 || colors == 0 {
		t.Errorf("調べた項目は、数値が %d 個、色が %d 個である。直し方: value_test.go の walk が Value の項目までたどれるようにする", numbers, colors)
	}
	for kind, found := range w.found {
		for _, name := range implementers(t, kind.Method(0).Name) {
			if !found[name] {
				t.Errorf("%s の種類 %s の項目を試していない。直し方: sample_test.go の sample に、%s を使う正しい例を足す", kind, name, name)
			}
		}
	}
}

type probe[T document.Color | float64] struct {
	given       string
	value       document.Value[T]
	light, dark float64
	reason      error
}

func try[T document.Color | float64](t *testing.T, contents *document.Contents, path string, field *document.Value[T], commit func(), fix string, probes []probe[T]) {
	t.Helper()
	before := *field
	var wrong []string
	for _, p := range probes {
		contents.Numbers["probe"] = document.Variable[float64]{Light: p.light, Dark: p.dark}
		*field = p.value
		commit()
		_, err := document.New(*contents)
		switch {
		case errors.Is(err, p.reason):
		case p.reason == nil:
			wrong = append(wrong, fmt.Sprintf("「%s」を拒む（%v）", p.given, err))
			fix = sampleFix
		case err == nil:
			wrong = append(wrong, "「"+p.given+"」が通る")
		default:
			wrong = append(wrong, fmt.Sprintf("「%s」のエラーが「%v」でなく「%v」になる", p.given, p.reason, err))
		}
	}
	*field = before
	commit()
	if len(wrong) > 0 {
		t.Errorf("%s: %s。直し方: %s", path, strings.Join(wrong, "、"), fix)
	}
}

type walker struct {
	t     *testing.T
	visit func(path string, field any, commit func())
	found map[reflect.Type]map[string]bool
}

func (w walker) walk(v reflect.Value, path string, commit func()) {
	field := v.Addr().Interface()
	if _, ok := field.(interface {
		Variable() (document.VariableID, bool)
	}); ok {
		w.visit(path, field, commit)
		return
	}
	switch v.Kind() {
	case reflect.Struct:
		for i := range v.NumField() {
			name := path + "." + v.Type().Field(i).Name
			if !v.Type().Field(i).IsExported() {
				w.t.Errorf("%s は公開されていないので、試せない。直し方: 項目の名前を大文字で始める", name)
				continue
			}
			w.walk(v.Field(i), name, commit)
		}
	case reflect.Pointer:
		if v.IsNil() {
			v.Set(reflect.New(v.Type().Elem()))
			defer func() { v.SetZero(); commit() }()
		}
		w.walk(v.Elem(), path, commit)
	case reflect.Interface:
		if w.found[v.Type()] == nil {
			w.found[v.Type()] = map[string]bool{}
		}
		if v.IsNil() {
			return
		}
		name := v.Elem().Type().Name()
		w.found[v.Type()][name] = true
		w.copied(v.Elem(), path+"("+name+")", func(changed reflect.Value) { v.Set(changed); commit() })
	case reflect.Slice, reflect.Array:
		if v.Kind() == reflect.Slice && v.Len() == 0 {
			v.Set(reflect.MakeSlice(v.Type(), 1, 1))
			defer func() { v.SetZero(); commit() }()
		}
		for i := range v.Len() {
			w.walk(v.Index(i), fmt.Sprintf("%s[%d]", path, i), commit)
		}
	case reflect.Map:
		if v.Len() == 0 {
			v.Set(reflect.MakeMap(v.Type()))
			v.SetMapIndex(reflect.Zero(v.Type().Key()), reflect.Zero(v.Type().Elem()))
			defer func() { v.SetZero(); commit() }()
		}
		for _, key := range v.MapKeys() {
			w.copied(v.MapIndex(key), fmt.Sprintf("%s[%v]", path, key), func(changed reflect.Value) { v.SetMapIndex(key, changed); commit() })
		}
	}
}

func (w walker) copied(v reflect.Value, path string, commit func(reflect.Value)) {
	changed := reflect.New(v.Type()).Elem()
	changed.Set(v)
	w.walk(changed, path, func() { commit(changed) })
}

func implementers(t *testing.T, method string) []string {
	t.Helper()
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, name := range files {
		if strings.HasSuffix(name, "_test.go") {
			continue
		}
		file, err := parser.ParseFile(token.NewFileSet(), name, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		for _, declaration := range file.Decls {
			if f, ok := declaration.(*ast.FuncDecl); ok && f.Recv != nil && f.Name.Name == method {
				names = append(names, strings.TrimPrefix(types.ExprString(f.Recv.List[0].Type), "*"))
			}
		}
	}
	if len(names) == 0 {
		t.Errorf("%s を持つ型が 1 つも見つからない。直し方: value_test.go の implementers が、型の宣言を読めるようにする", method)
	}
	return names
}
