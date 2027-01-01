package document_test

import (
	"errors"
	"fmt"
	"go/ast"
	"go/build"
	"go/parser"
	"go/token"
	"go/types"
	"maps"
	"math"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"aigaki/internal/domain/document"
)

const (
	numberFix = "check.go で、この項目を c.length に渡す。渡しているなら、c.length が、直接の値と、変数のライトとダークの値の 3 つすべてを同じ範囲で確かめるように直す。" +
		"負の値を使う項目なら、範囲を人と決め、3 つとも確かめる処理を check.go に足し、value_test.go では numberProbes を使わず、この項目だけの表で試す"
	colorFix  = "check.go で、この項目を c.color に渡す。nil にできる項目は c.fill に渡す"
	refuseFix = "check.go の範囲を、正しい値を拒まないように直す"
	createFix = "operations.go の CreateElement を、渡された値を変えず、New と同じ検査だけで確かめるように直す"
)

type bindable interface {
	Variable() (document.VariableID, bool)
}

type probe struct {
	given       string
	value       any
	light, dark float64
	reason      error
}

var (
	probeID, missingID = document.NewID[document.VariableID](), document.NewID[document.VariableID]()

	number, color = document.FromVariable[float64], document.FromVariable[document.Color]

	numberProbes = []probe{
		{"直接の値 0", document.Direct(0.0), -1, -1, nil},
		{"直接の値 1", document.Direct(1.0), -1, -1, nil},
		{"ライトもダークも 0 の変数", number(probeID), 0, 0, nil},
		{"ライトのときに 0、ダークのときに 1 になる変数", number(probeID), 0, 1, nil},
		{"直接の値 -1", document.Direct(-1.0), 0, 0, document.ErrValue},
		{"直接の値 NaN", document.Direct(math.NaN()), 0, 0, document.ErrValue},
		{"ライトのときに -1 になる変数", number(probeID), -1, 0, document.ErrValue},
		{"ダークのときに -1 になる変数", number(probeID), 0, -1, document.ErrValue},
		{"ない変数", number(missingID), 0, 0, document.ErrReference},
		{"色の変数", number("brand"), 0, 0, document.ErrType},
	}
	colorProbes = []probe{
		{"直接の色", document.Direct(document.Color{}), 0, 0, nil},
		{"色の変数", color("brand"), 0, 0, nil},
		{"ない変数", color(missingID), 0, 0, document.ErrReference},
		{"数値の変数", color(probeID), 0, 0, document.ErrType},
	}
)

func TestEveryValueIsCheckedDirectlyAndThroughVariables(t *testing.T) {
	tried, keys := map[string]bool{}, regexp.MustCompile(`\[[^]]*\]`)
	contents := func(v reflect.Value) document.Contents { return v.Interface().(document.Contents) }
	walk(reflect.ValueOf(sampleWithCombined()), "Contents", contents, func(path string, value bindable, with func(any) document.Contents) {
		tried[keys.ReplaceAllString(path, "[]")] = true
		switch value.(type) {
		case document.Value[float64]:
			try(t, path, with, numberProbes, numberFix)
		case document.Value[document.Color]:
			try(t, path, with, colorProbes, colorFix)
		default:
			t.Errorf("%s の型 %T を試せない。直し方: value_test.go に、この型の範囲の外の値を、直接の値と、変数のライトとダークの値で試す case を足す", path, value)
		}
	})

	declared := declaredValues(t)
	if len(declared) == 0 {
		t.Error("Value の項目が 1 つも見つからない。直し方: value_test.go の declaredValues と walk が、Value の項目までたどれるようにする")
	}
	for path, fix := range declared {
		if !tried[path] {
			t.Errorf("%s を試していない。直し方: %s", path, fix)
		}
	}
}

func TestEveryValueStaysWhenItsVariableIsDeleted(t *testing.T) {
	contents := func(v reflect.Value) document.Contents { return v.Interface().(document.Contents) }
	tone := document.Variable[document.Color]{Light: document.Color{R: 1, A: 2}, Dark: document.Color{G: 3, A: 4}}
	amount := document.Variable[float64]{Light: 5, Dark: 6}
	walk(reflect.ValueOf(sampleWithCombined()), "Contents", contents, func(path string, value bindable, with func(any) document.Contents) {
		numbers, colors := maps.Clone(sample().Numbers), maps.Clone(sample().Colors)
		var bound any
		var direct map[document.Mode]any
		switch value.(type) {
		case document.Value[float64]:
			numbers[probeID] = amount
			bound, direct = number(probeID), map[document.Mode]any{document.Light: document.Direct(amount.Light), document.Dark: document.Direct(amount.Dark)}
		case document.Value[document.Color]:
			colors[probeID] = tone
			bound, direct = color(probeID), map[document.Mode]any{document.Light: document.Direct(tone.Light), document.Dark: document.Direct(tone.Dark)}
		}
		used := with(bound)
		used.Numbers, used.Colors = numbers, colors
		all := slices.Collect(maps.Keys(used.Elements))
		for mode, stays := range direct {
			uses := map[document.ElementID]document.VariableUse{}
			for _, id := range all {
				uses[id] = document.VariableUse{Mode: mode}
			}
			got, _, err := open(t, locked(used, all...)).Apply(document.DeleteVariable{ID: probeID, Uses: uses})
			if want := locked(with(stays), all...); err != nil || !reflect.DeepEqual(got.Contents(), open(t, want).Contents()) {
				t.Errorf("%s を %q の値に置き換えた後: %v。直し方: variables.go の eachValue が、この項目までたどれるようにする", path, mode, err)
			}
		}
	})
}

func TestShapesAcceptOnlyValuesInRange(t *testing.T) {
	try := func(item string, value any, content document.Content, reason error) {
		contents := sample()
		contents.Elements["title"] = document.Element{Attributes: document.Attributes{Content: content}}
		if _, err := document.New(contents); !errors.Is(err, reason) {
			t.Errorf("%T の%s %v = %v, want %v", content, item, value, err, reason)
		}
	}
	for opacity, reason := range map[float64]error{0: nil, 0.5: nil, 100: nil, -0.5: document.ErrValue, 100.5: document.ErrValue, math.NaN(): document.ErrValue, math.Inf(1): document.ErrValue} {
		try("不透明度", opacity, document.Rectangle{Opacity: opacity}, reason)
		try("不透明度", opacity, document.Ellipse{Opacity: opacity}, reason)
		try("不透明度", opacity, document.Line{Opacity: opacity}, reason)
		try("不透明度", opacity, document.Polygon{Opacity: opacity, Sides: 3}, reason)
		try("不透明度", opacity, document.Path{Opacity: opacity, Points: make([]document.Vertex, 2)}, reason)
		faded := combined(document.Ellipse{}, document.Ellipse{Opacity: opacity})
		try("元の図形の不透明度", opacity, faded, reason)
		faded = combined(document.Ellipse{}, document.Ellipse{})
		faded.Opacity = opacity
		try("不透明度", opacity, faded, reason)
	}
	for width, reason := range map[float64]error{0: nil, 0.5: nil, 1e6: nil, -0.5: document.ErrValue, math.NaN(): document.ErrValue, math.Inf(1): document.ErrValue} {
		stroke := document.Stroke{Width: width}
		try("線の太さ", width, document.Rectangle{Stroke: &stroke}, reason)
		try("線の太さ", width, document.Ellipse{Stroke: &stroke}, reason)
		try("線の太さ", width, document.Line{Stroke: stroke}, reason)
		try("線の太さ", width, document.Polygon{Stroke: &stroke, Sides: 3}, reason)
		try("線の太さ", width, document.Path{Stroke: &stroke, Points: make([]document.Vertex, 2)}, reason)
		outlined := combined(document.Ellipse{Stroke: &stroke}, document.Ellipse{})
		try("元の図形の線の太さ", width, outlined, reason)
		outlined = combined(document.Ellipse{}, document.Ellipse{})
		outlined.Stroke = &stroke
		try("線の太さ", width, outlined, reason)
	}
	for sides, reason := range map[int]error{3: nil, 60: nil, -3: document.ErrValue, 0: document.ErrValue, 2: document.ErrValue, 61: document.ErrValue} {
		try("角の数", sides, document.Polygon{Sides: sides}, reason)
	}
	for count, reason := range map[int]error{2: nil, 1000: nil, 0: document.ErrValue, 1: document.ErrValue} {
		try("点の数", count, document.Path{Points: make([]document.Vertex, count), Closed: true}, reason)
		outlined := combined(document.Ellipse{}, document.Ellipse{})
		outlined.Outline = append(outlined.Outline, make([]document.Vertex, count))
		try("2 つ目の輪郭の点の数", count, outlined, reason)
	}
	for count, reason := range map[int]error{1: nil, 2: nil, 0: document.ErrValue} {
		outlined := combined(document.Ellipse{}, document.Ellipse{})
		outlined.Outline = outlined.Outline[:count]
		try("輪郭の数", count, outlined, reason)
	}
	for length, reason := range map[float64]error{0.01: nil, 1e6: nil, 0: document.ErrValue, -1: document.ErrValue, math.NaN(): document.ErrValue, math.Inf(1): document.ErrValue} {
		drawn := combined(document.Ellipse{}, document.Ellipse{})
		drawn.Drawn.Width = length
		try("合わせたときの幅", length, drawn, reason)
		drawn = combined(document.Ellipse{}, document.Ellipse{})
		drawn.Drawn.Height = length
		try("合わせたときの高さ", length, drawn, reason)
	}
	for length, reason := range map[float64]error{0: nil, 1e6: nil, -1: document.ErrValue, math.NaN(): document.ErrValue, math.Inf(1): document.ErrValue} {
		for i := range 4 {
			sized := combined(document.Ellipse{}, document.Ellipse{})
			*[]*float64{&sized.Back.Width, &sized.Back.Height, &sized.Front.Width, &sized.Front.Height}[i] = length
			try(fmt.Sprintf("元の図形の大きさ %d", i), length, sized, reason)
		}
	}
	line := make([]document.Vertex, 2)
	for shape, reason := range map[string]struct {
		shape  document.Shape
		reason error
	}{
		"閉じたパス": {document.Path{Points: line, Closed: true}, nil}, "開いたパス": {document.Path{Points: line}, document.ErrType}, "なし": {nil, document.ErrType},
	} {
		try("背面", shape, combined(reason.shape, document.Ellipse{}), reason.reason)
		try("前面", shape, combined(document.Ellipse{}, reason.shape), reason.reason)
	}
	for at, reason := range map[float64]error{0: nil, -1e6: nil, 0.5: nil, math.NaN(): document.ErrValue, math.Inf(-1): document.ErrValue} {
		for i, last := range []document.Vertex{
			{X: at}, {Y: at}, {Before: &document.Point{X: at}}, {Before: &document.Point{Y: at}}, {After: &document.Point{X: at}}, {After: &document.Point{Y: at}},
		} {
			try(fmt.Sprintf("点の座標 %d", i), at, document.Path{Points: []document.Vertex{{}, last}}, reason)
			outlined := combined(document.Ellipse{}, document.Ellipse{})
			outlined.Outline[1] = []document.Vertex{{}, last}
			try(fmt.Sprintf("2 つ目の輪郭の点の座標 %d", i), at, outlined, reason)
		}
	}
}

func try(t *testing.T, path string, with func(any) document.Contents, probes []probe, fix string) {
	t.Helper()
	var wrong []string
	for _, p := range probes {
		contents := with(p.value)
		contents.Numbers = maps.Clone(contents.Numbers)
		contents.Numbers[probeID] = document.Variable[float64]{Light: p.light, Dark: p.dark}
		_, err := document.New(contents)
		switch {
		case errors.Is(err, p.reason):
			if strings.Contains(path, ".Attributes.") {
				if err := create(t, contents); !errors.Is(err, p.reason) {
					wrong = append(wrong, fmt.Sprintf("「%s」での要素の作成が、「%v」でなく「%v」になる", p.given, p.reason, err))
					fix = createFix
				}
			}
		case p.reason == nil:
			wrong = append(wrong, fmt.Sprintf("「%s」を拒む（%v）", p.given, err))
			fix = refuseFix
		case err == nil:
			wrong = append(wrong, "「"+p.given+"」が通る")
		default:
			wrong = append(wrong, fmt.Sprintf("「%s」のエラーが「%v」でなく「%v」になる", p.given, p.reason, err))
		}
	}
	if len(wrong) > 0 {
		t.Errorf("%s: %s。直し方: %s", path, strings.Join(wrong, "、"), fix)
	}
}

func create(t *testing.T, contents document.Contents) error {
	t.Helper()
	var operations []document.Operation
	for _, element := range contents.Elements {
		operations = append(operations, document.CreateElement{ID: document.NewID[document.ElementID](), Parent: document.InPage("page1"), Attributes: element.Attributes})
	}
	contents.Elements, contents.Pages = sample().Elements, sample().Pages
	_, _, err := open(t, contents).Apply(operations...)
	return err
}

func walk(v reflect.Value, path string, replace func(reflect.Value) document.Contents, visit func(string, bindable, func(any) document.Contents)) {
	descend := func(inner reflect.Value, step string, put func(changed, inner reflect.Value)) {
		walk(inner, path+step, func(inner reflect.Value) document.Contents {
			changed := reflect.New(v.Type()).Elem()
			changed.Set(v)
			put(changed, inner)
			return replace(changed)
		}, visit)
	}
	switch v.Kind() {
	case reflect.Struct:
		if value, ok := v.Interface().(bindable); ok {
			visit(path, value, func(value any) document.Contents { return replace(reflect.ValueOf(value)) })
			return
		}
		for i := range v.NumField() {
			if field := v.Type().Field(i); field.IsExported() {
				descend(v.Field(i), "."+field.Name, func(changed, inner reflect.Value) { changed.Field(i).Set(inner) })
			}
		}
	case reflect.Pointer:
		if !v.IsNil() {
			descend(v.Elem(), "", func(changed, inner reflect.Value) {
				changed.Set(reflect.New(inner.Type()))
				changed.Elem().Set(inner)
			})
		}
	case reflect.Interface:
		if !v.IsNil() {
			descend(v.Elem(), "("+v.Elem().Type().String()+")", reflect.Value.Set)
		}
	case reflect.Slice, reflect.Array:
		for i := range v.Len() {
			descend(v.Index(i), fmt.Sprintf("[%d]", i), func(changed, inner reflect.Value) {
				if v.Kind() == reflect.Slice {
					changed.Set(reflect.AppendSlice(reflect.MakeSlice(v.Type(), 0, v.Len()), v))
				}
				changed.Index(i).Set(inner)
			})
		}
	case reflect.Map:
		for _, key := range v.MapKeys() {
			descend(v.MapIndex(key), fmt.Sprintf("[%v]", key), func(changed, inner reflect.Value) {
				changed.Set(reflect.MakeMap(v.Type()))
				for _, k := range v.MapKeys() {
					changed.SetMapIndex(k, v.MapIndex(k))
				}
				changed.SetMapIndex(key, inner)
			})
		}
	}
}

func declaredValues(t *testing.T) map[string]string {
	t.Helper()
	source, err := build.ImportDir(".", 0)
	if err != nil {
		t.Fatal(err)
	}
	set, files := token.NewFileSet(), []*ast.File{}
	for _, name := range source.GoFiles {
		file, err := parser.ParseFile(set, name, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		files = append(files, file)
	}
	withoutImports := types.Config{IgnoreFuncBodies: true, Error: func(error) {}}
	pkg, _ := withoutImports.Check(source.Name, set, files, nil)

	values := map[string]string{}
	var find func(declared types.Type, path, fix, outer string)
	find = func(declared types.Type, path, fix, outer string) {
		name := types.TypeString(declared, (*types.Package).Name)
		if strings.Count(outer, "<"+name+">") == 2 {
			return
		}
		outer += "<" + name + ">"
		switch shape := declared.Underlying().(type) {
		case *types.Struct:
			found, _, _ := types.LookupFieldOrMethod(declared, true, pkg, "Variable")
			if _, isValue := found.(*types.Func); isValue {
				values[path] = fix
				return
			}
			for field := range shape.Fields() {
				fix := fix
				if !field.Exported() {
					fix = "項目の名前を大文字で始める"
				}
				find(field.Type(), path+"."+field.Name(), fix, outer)
			}
		case *types.Pointer:
			find(shape.Elem(), path, fix, outer)
		case *types.Map:
			find(shape.Key(), path+" のキー", "Value を map のキーに使わない", outer)
			find(shape.Elem(), path+"[]", fix, outer)
		case interface{ Elem() types.Type }:
			find(shape.Elem(), path+"[]", fix, outer)
		case *types.Interface:
			for _, name := range pkg.Scope().Names() {
				named, ok := pkg.Scope().Lookup(name).(*types.TypeName)
				if !ok || named.IsAlias() || types.IsInterface(named.Type()) {
					continue
				}
				kind := named.Type()
				if !types.Implements(kind, shape) {
					kind = types.NewPointer(kind)
				}
				if types.Implements(kind, shape) {
					find(kind, path+"("+types.TypeString(kind, (*types.Package).Name)+")", fix, outer)
				}
			}
		}
	}
	find(pkg.Scope().Lookup("Contents").Type(), "Contents", "sample_test.go の sample に、この項目へ値を入れた正しい例を足す", "")
	return values
}
