package document_test

import (
	"errors"
	"maps"
	"math"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

func everyKind() document.Contents {
	contents := layers()
	at := func(from document.ElementID, x float64) document.Attributes {
		return attributes(sample(), from, func(a *document.Attributes) { a.X, a.Y, a.Width, a.Height = x, -x, 30, 20 })
	}
	elements := map[document.ElementID]document.Element{
		"kinds":     {Attributes: document.Attributes{Name: "カード", X: 12.5, Y: -3, Hidden: true, Click: goTo("detail"), Content: document.Group{}}, Children: ids{"flow", "rectangle", "ellipse", "line", "polygon", "path", "text", "image", "group"}},
		"flow":      {Attributes: at("detail", 1), Children: ids{"filling"}},
		"filling":   {Attributes: at("circle", 2)},
		"rectangle": {Attributes: at("open", 3), Children: ids{"over"}},
		"over":      {Attributes: at("star", 4)},
		"ellipse":   {Attributes: at("circle", 5)},
		"line":      {Attributes: at("rule", 6)},
		"polygon":   {Attributes: at("star", 7)},
		"path":      {Attributes: at("logo", 8)},
		"text":      {Attributes: at("title", 9)},
		"image":     {Attributes: at("photo", 10)},
		"group":     {Attributes: document.Attributes{Name: "中のグループ", X: 11, Content: document.Group{}}, Children: ids{"grouped"}},
		"grouped":   {Attributes: at("open", 12)},
	}
	change := func(id document.ElementID, change func(*document.Attributes)) {
		row := elements[id]
		change(&row.Attributes)
		elements[id] = row
	}
	change("flow", func(a *document.Attributes) { a.HeightBy = document.HugContent })
	change("filling", func(a *document.Attributes) { a.WidthBy = document.FillParent })
	change("rectangle", func(a *document.Attributes) { a.Click = goTo("flow") })
	change("polygon", func(a *document.Attributes) { a.Hidden = true })
	change("path", func(a *document.Attributes) { a.Locked = true })
	change("grouped", func(a *document.Attributes) { a.Click = goTo("detail") })
	maps.Copy(contents.Elements, elements)
	contents.Pages["other"] = document.Page{Children: ids{"kinds"}}
	contents.Colors, contents.Numbers = sample().Colors, sample().Numbers
	return contents
}

var register = document.RegisterComponent{ID: "kinds", Component: "card", Root: "original", Name: "カード 1"}

func applyAndUndo(t *testing.T, contents document.Contents, operations ...document.Operation) document.Contents {
	t.Helper()
	doc := open(t, contents)
	before := doc.Contents()
	after, patch, err := doc.Apply(operations...)
	if err != nil {
		t.Fatal(err)
	}
	if undone, err := patch.Undo(after); err != nil || !reflect.DeepEqual(undone.Contents(), before) {
		t.Errorf("1 回取り消した後 = %+v, %v, want %+v", undone.Contents(), err, before)
	}
	return after.Contents()
}

func TestRegisteringMovesTheContentsAndLeavesAnInstance(t *testing.T) {
	got := applyAndUndo(t, everyKind(), register)

	want := everyKind()
	kinds := want.Elements["kinds"]
	want.Elements["original"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: kinds.Children}
	kinds.Content, kinds.Children = document.Instance{Component: "card"}, nil
	want.Elements["kinds"] = kinds
	want.Components["card"] = document.Component{Name: "カード 1", Variants: []document.Variant{{Root: "original"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("登録した後 =\n%+v\nwant\n%+v", got, want)
	}
}

func TestDetachingCopiesTheOriginalIntoTheInstances(t *testing.T) {
	registered := apply(t, everyKind(), register, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"kinds": "again"}, DX: 100})
	got := applyAndUndo(t, registered, document.DetachInstances{IDs: ids{"kinds", "again"}})

	inside := ids{"flow", "filling", "rectangle", "over", "ellipse", "line", "polygon", "path", "text", "image", "group", "grouped"}
	if want := len(registered.Elements) + 2*len(inside); len(got.Elements) != want {
		t.Errorf("要素は %d 個, want %d", len(got.Elements), want)
	}
	for instance, x := range map[document.ElementID]float64{"kinds": 12.5, "again": 112.5} {
		copies := map[document.ElementID]document.ElementID{}
		var pair func(originals, copied ids)
		pair = func(originals, copied ids) {
			if len(originals) != len(copied) {
				t.Fatalf("%s: 写した子 = %v, 原本の子 = %v", instance, copied, originals)
			}
			for i, original := range originals {
				if _, used := registered.Elements[copied[i]]; used {
					t.Errorf("%s: %s を写した要素の識別子 %s は、前からある", instance, original, copied[i])
				}
				copies[original] = copied[i]
				pair(everyKind().Elements[original].Children, got.Elements[copied[i]].Children)
			}
		}
		pair(everyKind().Elements["kinds"].Children, got.Elements[instance].Children)
		if len(copies) != len(inside) {
			t.Errorf("%s: 写した要素は %d 個, want %d", instance, len(copies), len(inside))
		}
		for original, id := range copies {
			want := everyKind().Elements[original].Attributes
			if original == "rectangle" {
				want.Click = goTo(copies["flow"])
			}
			if !reflect.DeepEqual(got.Elements[id].Attributes, want) {
				t.Errorf("%s: %s を写した要素 = %+v, want %+v", instance, original, got.Elements[id].Attributes, want)
			}
		}
		if want := attributes(everyKind(), "kinds", func(a *document.Attributes) { a.X = x }); !reflect.DeepEqual(got.Elements[instance].Attributes, want) {
			t.Errorf("%s: 解除した部品 = %+v, want %+v", instance, got.Elements[instance].Attributes, want)
		}
	}
	for id, row := range registered.Elements {
		if id != "kinds" && id != "again" && !reflect.DeepEqual(got.Elements[id], row) {
			t.Errorf("解除していない %s が変わった: %+v, want %+v", id, got.Elements[id], row)
		}
	}
	if !reflect.DeepEqual(got.Components, registered.Components) {
		t.Errorf("解除した後の部品 = %+v, want %+v", got.Components, registered.Components)
	}
}

type texts = map[document.TextRole]string

func textsOf(contents document.Contents, id document.ElementID) texts {
	return contents.Elements[id].Content.(document.Instance).Texts
}

func withTwoTexts(t *testing.T) document.Contents {
	contents := everyKind()
	label := contents.Elements["grouped"]
	label.Content = document.Text{Text: "役割のある文字", Role: "label"}
	contents.Elements["grouped"] = label
	return apply(t, contents, register, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"kinds": "again"}, DX: 100})
}

func TestTextsAreChangedPerInstance(t *testing.T) {
	placed := withTwoTexts(t)
	original := placed.Elements["text"].Content.(document.Text).Text
	own := apply(t, placed, document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン", "label": "保存"}})
	for name, c := range map[string]struct {
		from   document.Contents
		change texts
		want   texts
	}{
		"初めて変える":            {placed, texts{"text": "ログイン"}, texts{"text": "ログイン"}},
		"もう一度変える":           {own, texts{"text": "登録"}, texts{"text": "登録", "label": "保存"}},
		"別の文字を変える":          {own, texts{"label": "閉じる"}, texts{"text": "ログイン", "label": "閉じる"}},
		"前後に空白のある文字にする":     {own, texts{"text": " 登録　"}, texts{"text": " 登録　", "label": "保存"}},
		"改行のある文字にする":        {own, texts{"text": "一行目\n二行目"}, texts{"text": "一行目\n二行目", "label": "保存"}},
		"空にする":              {own, texts{"text": ""}, texts{"label": "保存"}},
		"空白と改行だけにする":        {own, texts{"text": " \n　"}, texts{"label": "保存"}},
		"原本と同じにする":          {own, texts{"text": original}, texts{"label": "保存"}},
		"役割のある文字を原本と同じにする":  {own, texts{"label": "役割のある文字"}, texts{"text": "ログイン"}},
		"すべて元に戻す":           {own, texts{"text": "", "label": ""}, nil},
		"変えていない文字を空にする":     {placed, texts{"text": ""}, nil},
		"変えていない文字を原本と同じにする": {placed, texts{"text": original}, nil},
	} {
		change := document.ChangeTexts{ID: "kinds", Texts: c.change}
		if _, patch, _ := open(t, c.from).Apply(change); patch.Empty() != reflect.DeepEqual(textsOf(c.from, "kinds"), c.want) {
			t.Errorf("%s: 変更がない = %t", name, patch.Empty())
		}
		got := applyAndUndo(t, c.from, change)
		want := c.from
		want.Elements = maps.Clone(c.from.Elements)
		row := want.Elements["kinds"]
		row.Content = document.Instance{Component: "card", Texts: c.want}
		want.Elements["kinds"] = row
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s: 個別の文字 = %q, want %q", name, textsOf(got, "kinds"), c.want)
		}
	}
}

func TestOwnTextsStayWhenTheOriginalChanges(t *testing.T) {
	own := apply(t, withTwoTexts(t), document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン", "label": "保存"}})
	want := texts{"text": "ログイン", "label": "保存"}
	rewritten := attributes(own, "text", func(a *document.Attributes) {
		a.Content = document.Text{Text: "ログイン", FontSize: document.Direct(30.0)}
	})
	for name, operation := range map[string]document.Operation{
		"原本の文字を同じ内容にして、大きさも変える": document.UpdateElement{ID: "text", Attributes: rewritten},
		"文字をグループに入れる":           document.GroupElements{IDs: ids{"text", "image"}, As: "new", Name: "組"},
		"文字のあるグループを解除する":        document.UngroupElements{IDs: ids{"group"}},
		"文字をフレームへ移す":            document.MoveElements{IDs: ids{"text"}, Parent: document.InElement("flow")},
		"文字の順番を変える":             document.StepElements{IDs: ids{"text"}},
		"文字を複製する":               document.DuplicateElements{As: map[document.ElementID]document.ElementID{"text": "copied", "grouped": "labelled"}},
		"文字を隠す":                 document.UpdateElement{ID: "text", Attributes: attributes(own, "text", func(a *document.Attributes) { a.Hidden = true })},
		"ほかの要素を消す":              document.DeleteElement{ID: "ellipse"},
	} {
		if got := applyAndUndo(t, own, operation); !reflect.DeepEqual(textsOf(got, "kinds"), want) || textsOf(got, "again") != nil {
			t.Errorf("%s: 個別の文字 = %q と %q, want %q となし", name, textsOf(got, "kinds"), textsOf(got, "again"), want)
		}
	}
	copied := apply(t, own, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"text": "copied", "grouped": "labelled"}})
	if plain, labelled := copied.Elements["copied"].Content.(document.Text).Role, copied.Elements["labelled"].Content.(document.Text).Role; plain != "" || labelled != "label" {
		t.Errorf("複製した文字の役割 = %q と %q", plain, labelled)
	}
	framed := apply(t, own, document.MoveElements{IDs: ids{"text"}, Parent: document.InElement("flow")})
	for name, id := range map[string]document.ElementID{"文字": "text", "役割のある文字": "grouped", "文字を入れたグループ": "group", "文字を入れたフレーム": "flow"} {
		t.Run(name+"を消す", func(t *testing.T) { refuse(t, framed, document.ErrReference, 0, document.DeleteElement{ID: id}) })
	}
	cleared := apply(t, own, document.ChangeTexts{ID: "kinds", Texts: texts{"text": ""}}, document.DeleteElement{ID: "text"})
	if got := textsOf(cleared, "kinds"); !reflect.DeepEqual(got, texts{"label": "保存"}) {
		t.Errorf("元に戻してから原本の文字を消した後の、個別の文字 = %q", got)
	}
}

func TestDeletingOriginalTextsAlsoDeletesTheOwnTexts(t *testing.T) {
	registered := withTwoTexts(t)
	placed := apply(t, registered,
		document.UpdateElement{ID: "rectangle", Attributes: attributes(registered, "rectangle", func(a *document.Attributes) { a.Click = nil })},
		document.DuplicateElements{As: map[document.ElementID]document.ElementID{"kinds": "locked", "text": "plain", "grouped": "labelled"}},
		document.MoveElements{IDs: ids{"text"}, Parent: document.InElement("flow")},
		document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン", "label": "保存"}},
		document.ChangeTexts{ID: "locked", Texts: texts{"text": "設定"}},
		document.DuplicatePage{ID: "other", As: "copied", Name: "other"},
	)
	placed = locked(placed, "locked")
	copies := placed.Pages["copied"].Children
	own := func(contents document.Contents) (found []texts) {
		for _, id := range append(ids{"kinds", "locked", "again"}, copies...) {
			found = append(found, textsOf(contents, id))
		}
		return found
	}
	erase := func(ids ...document.ElementID) (operations []document.Operation) {
		for _, id := range ids {
			operations = append(operations, document.DeleteElement{ID: id, WithTexts: true})
		}
		return operations
	}
	set := texts{"text": "設定"}
	for name, c := range map[string]struct {
		erased []document.Operation
		first  texts
		locked texts
	}{
		"文字":              {erase("text"), texts{"label": "保存"}, nil},
		"文字を入れたフレーム":      {erase("flow"), texts{"label": "保存"}, nil},
		"同じ役割の文字の、片方":     {erase("grouped"), texts{"text": "ログイン", "label": "保存"}, set},
		"同じ役割の文字の、両方":     {erase("grouped", "labelled"), texts{"text": "ログイン"}, set},
		"文字を入れたグループ":      {erase("group"), texts{"text": "ログイン"}, set},
		"個別の文字のない文字":      {erase("plain"), texts{"text": "ログイン", "label": "保存"}, set},
		"個別の文字のある、すべての文字": {erase("text", "group"), nil, nil},
	} {
		want := []texts{c.first, c.locked, nil, c.first, c.locked, nil}
		if got := own(applyAndUndo(t, placed, c.erased...)); !reflect.DeepEqual(got, want) {
			t.Errorf("原本の%sを消した後の、個別の文字 = %q, want %q", name, got, want)
		}
	}
	emptied, _, _ := open(t, placed).Apply(erase("text", "group")...)
	if _, patch, err := emptied.Apply(document.ChangeTexts{ID: "kinds", Texts: texts{"plain": ""}}); err != nil || !patch.Empty() {
		t.Errorf("個別の文字がすべて消えた部品で、欄を空のまま離れると、変更になる（%v）", err)
	}
	refuse(t, locked(placed, "flow"), document.ErrLocked, 0, erase("text")...)
	refuse(t, placed, document.ErrStructure, 0, erase("root")...)
	shaped := withTwoTexts(t)
	label := shaped.Elements["grouped"]
	label.Content = document.Text{Text: "図形の識別子と同じ役割の文字", Role: "ellipse"}
	shaped.Elements["grouped"] = label
	shaped = apply(t, shaped, document.ChangeTexts{ID: "kinds", Texts: texts{"ellipse": "保存"}})
	if got := textsOf(applyAndUndo(t, shaped, erase("grouped")...), "kinds"); got != nil {
		t.Errorf("図形の識別子と同じ役割の文字を消した後の、個別の文字 = %q", got)
	}
	if got := apply(t, sample(), erase("title")...); !reflect.DeepEqual(textsOf(got, "button"), texts{"label": "保存"}) {
		t.Errorf("ページの文字を消した後の、個別の文字 = %q", textsOf(got, "button"))
	}
}

func TestOnlyUnusedOriginalsAreDeleted(t *testing.T) {
	registered := apply(t, everyKind(), register)
	if !registered.Elements["kinds"].Hidden || !registered.Elements["path"].Locked {
		t.Fatal("置いた部品が非表示でないか、原本の中にロック中の要素がない")
	}
	refuse(t, registered, document.ErrReference, 0, document.DeleteComponent{ID: "card"})
	refuse(t, locked(registered, "kinds"), document.ErrReference, 0, document.DeleteComponent{ID: "card"})
	refuse(t, registered, document.ErrNotFound, 0, document.DeleteComponent{ID: "none"})
	unused := apply(t, registered, document.DeleteElement{ID: "kinds"})
	want := everyKind()
	other := want.Pages["other"]
	other.Children = nil
	want.Pages["other"] = other
	for _, id := range append(ids{"kinds"}, "flow", "filling", "rectangle", "over", "ellipse", "line", "polygon", "path", "text", "image", "group", "grouped") {
		delete(want.Elements, id)
	}
	if got := applyAndUndo(t, unused, document.DeleteComponent{ID: "card"}); !reflect.DeepEqual(got.Elements, want.Elements) || !reflect.DeepEqual(got.Components, want.Components) {
		t.Errorf("原本を削除した後 = %+v と %+v", got.Elements, got.Components)
	}
}

func TestCopiesKeepTheirOwnTexts(t *testing.T) {
	own := apply(t, withTwoTexts(t), document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン"}})
	copied := apply(t, own,
		document.DuplicateElements{As: map[document.ElementID]document.ElementID{"kinds": "copy"}},
		document.DuplicatePage{ID: "other", As: "copied", Name: "写し"},
		document.ChangeTexts{ID: "copy", Texts: texts{"text": "登録"}},
	)
	var got []texts
	for _, id := range copied.Pages["copied"].Children {
		got = append(got, textsOf(copied, id))
	}
	if want := []texts{{"text": "ログイン"}, {"text": "ログイン"}, nil}; !reflect.DeepEqual(got, want) {
		t.Errorf("ページの写しの、個別の文字 = %q, want %q", got, want)
	}
	if first, second := textsOf(copied, "kinds"), textsOf(copied, "copy"); !reflect.DeepEqual(first, texts{"text": "ログイン"}) || !reflect.DeepEqual(second, texts{"text": "登録"}) {
		t.Errorf("写しを変えた後の、個別の文字 = %q と %q", first, second)
	}
}

func TestDetachingWritesTheOwnTexts(t *testing.T) {
	own := apply(t, withTwoTexts(t),
		document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン", "label": "保存"}},
		document.ChangeTexts{ID: "again", Texts: texts{"text": "設定"}},
	)
	got := applyAndUndo(t, own, document.DetachInstances{IDs: ids{"kinds", "again"}, Sizes: map[document.ElementID]map[document.ElementID]document.Size{
		"kinds": {"text": {Width: 64, Height: 25}, "grouped": {Width: 32, Height: 26}, "image": {Width: 1, Height: 1}},
	}})
	find := func(instance document.ElementID, path ...int) document.Attributes {
		id := instance
		for _, i := range path {
			id = got.Elements[id].Children[i]
		}
		return got.Elements[id].Attributes
	}
	changed := func(from document.ElementID, text string, width, height float64) document.Attributes {
		return attributes(own, from, func(a *document.Attributes) {
			content := a.Content.(document.Text)
			content.Text = text
			a.Content, a.Width, a.Height = content, width, height
		})
	}
	for name, c := range map[string]struct{ got, want document.Attributes }{
		"測った大きさの文字":       {find("kinds", 6), changed("text", "ログイン", 64, 25)},
		"グループの中の、役割のある文字": {find("kinds", 8, 0), changed("grouped", "保存", 32, 26)},
		"画像":         {find("kinds", 7), own.Elements["image"].Attributes},
		"大きさが届かない文字": {find("again", 6), changed("text", "設定", 30, 20)},
		"変えていない文字":   {find("again", 8, 0), own.Elements["grouped"].Attributes},
		"原本の文字":      {got.Elements["text"].Attributes, own.Elements["text"].Attributes},
	} {
		if !reflect.DeepEqual(c.got, c.want) {
			t.Errorf("%s = %+v, want %+v", name, c.got, c.want)
		}
	}
}

func TestComponentOperationsRefuseInvalidTargets(t *testing.T) {
	change := func(change func(*document.RegisterComponent)) document.Operation {
		operation := register
		change(&operation)
		return operation
	}
	of := func(id document.ElementID) document.Operation {
		return change(func(op *document.RegisterComponent) { op.ID = id })
	}
	holding := everyKind()
	outer := holding.Elements["outer"]
	outer.Children = append(outer.Children, "last")
	holding.Elements["outer"] = outer
	screen := holding.Elements["screen"]
	screen.Children = slices.DeleteFunc(screen.Children, func(id document.ElementID) bool { return id == "last" })
	holding.Elements["screen"] = screen
	registered := apply(t, everyKind(), register)
	written := apply(t, registered, document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン"}})
	for name, c := range map[string]struct {
		contents  document.Contents
		operation document.Operation
		reason    error
	}{
		"ない要素の登録":         {everyKind(), of("missing"), document.ErrNotFound},
		"使用中の部品の識別子での登録":  {everyKind(), change(func(op *document.RegisterComponent) { op.Component = "button" }), document.ErrDuplicateID},
		"使用中の要素の識別子での登録":  {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "back" }), document.ErrDuplicateID},
		"ページと同じ識別子での登録":   {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "other" }), document.ErrDuplicateID},
		"原本と同じ識別子のページの追加": {registered, document.CreatePage{ID: "original"}, document.ErrDuplicateID},
		"置いた部品と同じ識別子での登録": {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "kinds" }), document.ErrDuplicateID},
		"空の部品の識別子での登録":    {everyKind(), change(func(op *document.RegisterComponent) { op.Component = "" }), document.ErrValue},
		"空の要素の識別子での登録":    {everyKind(), change(func(op *document.RegisterComponent) { op.Root = "" }), document.ErrValue},
		"フレームの登録":         {everyKind(), of("screen"), document.ErrType},
		"図形の登録":           {everyKind(), of("back"), document.ErrType},
		"置いた部品の登録":        {everyKind(), of("last"), document.ErrType},
		"共通部品を含むグループの登録":  {holding, of("outer"), document.ErrStructure},
		"原本の中のグループの登録":    {registered, document.RegisterComponent{ID: "group", Component: "new", Root: "new", Name: "中"}, document.ErrStructure},
		"原本の最上位の登録":       {registered, document.RegisterComponent{ID: "original", Component: "new", Root: "new", Name: "中"}, document.ErrType},
		"ロック中のグループの登録":    {locked(everyKind(), "kinds"), of("kinds"), document.ErrLocked},
		"親がロック中のグループの登録":  {locked(everyKind(), "screen"), of("outer"), document.ErrLocked},
		"ない要素の解除":         {registered, document.DetachInstances{IDs: ids{"kinds", "missing"}}, document.ErrNotFound},
		"グループの解除":         {registered, document.DetachInstances{IDs: ids{"kinds", "outer"}}, document.ErrType},
		"同じ部品を 2 回解除":     {registered, document.DetachInstances{IDs: ids{"kinds", "kinds"}}, document.ErrType},
		"ロック中の部品の解除":      {locked(registered, "kinds"), document.DetachInstances{IDs: ids{"kinds"}}, document.ErrLocked},
		"親がロック中の部品の解除":    {locked(registered, "screen"), document.DetachInstances{IDs: ids{"last"}}, document.ErrLocked},
		"数でない大きさの解除":      {written, document.DetachInstances{IDs: ids{"kinds"}, Sizes: map[document.ElementID]map[document.ElementID]document.Size{"kinds": {"text": {Width: math.NaN()}}}}, document.ErrValue},
		"ない部品の文字の変更":      {registered, document.ChangeTexts{ID: "missing", Texts: texts{"text": "a"}}, document.ErrNotFound},
		"文字の要素の文字の変更":     {registered, document.ChangeTexts{ID: "text", Texts: texts{"text": "a"}}, document.ErrType},
		"原本にない文字の変更":      {registered, document.ChangeTexts{ID: "kinds", Texts: texts{"none": "a"}}, document.ErrReference},
		"文字でない要素の文字の変更":   {registered, document.ChangeTexts{ID: "kinds", Texts: texts{"image": "a"}}, document.ErrReference},
		"別の部品の文字の変更":      {registered, document.ChangeTexts{ID: "last", Texts: texts{"text": "a"}}, document.ErrReference},
		"役割のある文字の識別子での変更": {withTwoTexts(t), document.ChangeTexts{ID: "kinds", Texts: texts{"grouped": "a"}}, document.ErrReference},
		"ロック中の部品の文字の変更":   {locked(registered, "kinds"), document.ChangeTexts{ID: "kinds", Texts: texts{"text": "a"}}, document.ErrLocked},
		"親がロック中の部品の文字の変更": {locked(registered, "screen"), document.ChangeTexts{ID: "last", Texts: texts{"piece": "a"}}, document.ErrLocked},
	} {
		t.Run(name, func(t *testing.T) { refuse(t, c.contents, c.reason, 0, c.operation) })
	}
}

func TestOriginalIsAGroup(t *testing.T) {
	for name, content := range map[string]document.Content{"フレーム": document.Frame{}, "長方形": document.Rectangle{}, "文字": document.Text{}} {
		contents := layers()
		contents.Elements["root"] = document.Element{Attributes: document.Attributes{Content: content}}
		delete(contents.Elements, "part")
		delete(contents.Elements, "piece")
		if _, err := document.New(contents); !errors.Is(err, document.ErrType) {
			t.Errorf("一番上が%sの原本 = %v, want %v", name, err, document.ErrType)
		}
	}
}

func TestLockOnTheOriginalIsIgnored(t *testing.T) {
	registered := locked(apply(t, everyKind(), register), "original")
	got := apply(t, registered, document.DeleteElement{ID: "ellipse"})
	if slices.Contains(got.Elements["original"].Children, "ellipse") {
		t.Errorf("原本の一番上がロック中だと、中の要素を消せない: %v", got.Elements["original"].Children)
	}
	refuse(t, locked(registered, "ellipse"), document.ErrLocked, 0, document.MoveElements{IDs: ids{"ellipse"}, Parent: document.InElement("original")})
}
