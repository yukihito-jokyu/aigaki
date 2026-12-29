package document_test

import (
	"errors"
	"math"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

func rename(contents document.Contents, id document.ElementID, name string) document.UpdateElement {
	return document.UpdateElement{ID: id, Attributes: attributes(contents, id, func(a *document.Attributes) { a.Name = name })}
}

func refuse(t *testing.T, contents document.Contents, reason error, index int, operations ...document.Operation) {
	t.Helper()
	doc := open(t, contents)
	before := doc.Contents()
	_, _, err := doc.Apply(operations...)
	var failed *document.OperationError
	if !errors.As(err, &failed) || failed.Index != index || !errors.Is(err, reason) {
		t.Errorf("Apply() = %v, want %d 番の操作の %v", err, index, reason)
	}
	if !reflect.DeepEqual(doc.Contents(), before) {
		t.Error("失敗した変更の後に、文書が変わった")
	}
}

func apply(t *testing.T, contents document.Contents, operations ...document.Operation) document.Contents {
	t.Helper()
	next, _, err := open(t, contents).Apply(operations...)
	if err != nil {
		t.Fatal(err)
	}
	return next.Contents()
}

func TestEditsChangeOnlyTheirTargets(t *testing.T) {
	got := apply(t, sample(),
		document.CreateElement{ID: "new", Parent: document.InElement("list"), Index: 1, Attributes: rectangle("新しい図形")},
		rename(sample(), "title", "見出し 2"),
		document.DeleteElements{IDs: ids{"card"}},
		document.MoveElements{IDs: []document.ElementID{"open"}, Parent: document.InElement("list"), Index: 0},
		document.MoveElements{IDs: []document.ElementID{"title"}, Parent: document.InPage("page2"), Index: 1},
	)

	want := sample()
	want.Elements["new"] = document.Element{Attributes: rectangle("新しい図形")}
	want.Elements["title"] = document.Element{Attributes: rename(sample(), "title", "見出し 2").Attributes}
	delete(want.Elements, "card")
	delete(want.Elements, "photo")
	delete(want.Elements, "home")
	want.Elements["list"] = document.Element{Attributes: want.Elements["list"].Attributes, Children: []document.ElementID{"open", "new"}}
	want.Pages["page2"] = document.Page{Name: "部品", Mode: document.Dark, Children: []document.ElementID{"button", "title", "root"}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Contents() =\n%+v\nwant\n%+v", got, want)
	}
}

func TestOneFailureDiscardsTheWholeBatch(t *testing.T) {
	good := []document.Operation{
		rename(sample(), "title", "途中"),
		document.CreateElement{ID: "new", Parent: document.InPage("page1"), Attributes: rectangle("途中")},
	}
	bad := document.DeleteElements{IDs: ids{"missing"}}
	for index := range 3 {
		refuse(t, sample(), document.ErrNotFound, index, slices.Insert(slices.Clone(good), index, document.Operation(bad))...)
	}
}

func TestInvalidOperationsAreRefused(t *testing.T) {
	update := func(id document.ElementID, change func(*document.Attributes)) document.Operation {
		return document.UpdateElement{ID: id, Attributes: attributes(sample(), id, change)}
	}
	create := func(parent document.Parent, index int, attributes document.Attributes) document.Operation {
		return document.CreateElement{ID: "new", Parent: parent, Index: index, Attributes: attributes}
	}
	fill := func(id document.VariableID) func(*document.Attributes) {
		return func(a *document.Attributes) {
			value := document.FromVariable[document.Color](id)
			a.Content = document.Rectangle{Fill: &value}
		}
	}
	place := func(change func(*document.Instance)) func(*document.Attributes) {
		return func(a *document.Attributes) {
			instance := a.Content.(document.Instance)
			change(&instance)
			a.Content = instance
		}
	}
	page := document.InPage("page1")
	tests := map[string]struct {
		operation document.Operation
		reason    error
	}{
		"ない要素の変更":       {document.UpdateElement{ID: "missing", Attributes: rectangle("")}, document.ErrNotFound},
		"ない要素の移動":       {document.MoveElements{IDs: []document.ElementID{"missing"}, Parent: page}, document.ErrNotFound},
		"ない要素の複製":       {document.DuplicateElements{As: map[document.ElementID]document.ElementID{"missing": "new"}}, document.ErrNotFound},
		"ないページへの作成":     {create(document.InPage("missing"), 0, rectangle("")), document.ErrNotFound},
		"ない要素の中への作成":    {create(document.InElement("missing"), 0, rectangle("")), document.ErrNotFound},
		"使用中の識別子での作成":   {document.CreateElement{ID: "title", Parent: page, Attributes: rectangle("")}, document.ErrDuplicateID},
		"使用中の識別子での複製":   {document.DuplicateElements{As: map[document.ElementID]document.ElementID{"card": "title"}}, document.ErrDuplicateID},
		"自分の中への移動":      {document.MoveElements{IDs: []document.ElementID{"list"}, Parent: document.InElement("list")}, document.ErrStructure},
		"子孫の中への移動":      {document.MoveElements{IDs: []document.ElementID{"list"}, Parent: document.InElement("card")}, document.ErrStructure},
		"負の順番":          {create(page, -1, rectangle("")), document.ErrStructure},
		"末尾を越える順番":      {create(page, 3, rectangle("")), document.ErrStructure},
		"同じ親の末尾を越える移動":  {document.MoveElements{IDs: []document.ElementID{"list"}, Parent: page, Index: 2}, document.ErrStructure},
		"原本の中への部品の移動":   {document.MoveElements{IDs: []document.ElementID{"button"}, Parent: document.InElement("root")}, document.ErrStructure},
		"使用中の原本の削除":     {document.DeleteElements{IDs: ids{"root"}}, document.ErrReference},
		"行き先のフレームの削除":   {document.DeleteElements{IDs: ids{"detail"}}, document.ErrReference},
		"個別の文言がある文字の削除": {document.DeleteElements{IDs: ids{"label"}}, document.ErrReference},
		"ない行き先":         {update("open", func(a *document.Attributes) { a.Click = goTo("missing") }), document.ErrReference},
		"ない変数":          {update("open", fill("missing")), document.ErrReference},
		"ない画像":          {update("photo", func(a *document.Attributes) { a.Content = document.Image{Asset: "missing"} }), document.ErrReference},
		"ない部品":          {update("button", place(func(i *document.Instance) { i.Component = "missing" })), document.ErrReference},
		"登録していない組み合わせ":  {update("button", place(func(i *document.Instance) { i.Choice = []string{"無効"} })), document.ErrReference},
		"登録していないホバー":    {update("button", place(func(i *document.Instance) { i.Hover = []string{"無効"} })), document.ErrReference},
		"フレームでない行き先":    {update("open", func(a *document.Attributes) { a.Click = goTo("title") }), document.ErrType},
		"色への数値の変数":      {update("open", fill("radius")), document.ErrType},
		"種類の変更":         {update("title", func(a *document.Attributes) { a.Content = document.Group{} }), document.ErrType},
		"文字の中への作成":      {create(document.InElement("title"), 0, rectangle("")), document.ErrType},
		"画像の中への作成":      {create(document.InElement("photo"), 0, rectangle("")), document.ErrType},
		"置いた部品の中への作成":   {create(document.InElement("button"), 0, rectangle("")), document.ErrType},
		"直線の中への作成":      {create(document.InElement("rule"), 0, rectangle("")), document.ErrType},
		"種類のない要素":       {create(page, 0, document.Attributes{}), document.ErrType},
		"ポインタで渡した種類":    {create(page, 0, document.Attributes{Content: &document.Group{}}), document.ErrType},
		"空の操作":          {nil, document.ErrType},
		"負の幅":           {update("open", func(a *document.Attributes) { a.Width = -1 }), document.ErrValue},
		"負の角丸":          {update("open", func(a *document.Attributes) { a.Content = document.Rectangle{CornerRadius: document.Direct(-1.0)} }), document.ErrValue},
		"数でない位置":        {update("open", func(a *document.Attributes) { a.X = math.NaN() }), document.ErrValue},
		"知らない見せ方":       {update("open", func(a *document.Attributes) { a.Click = document.GoTo{Frame: "detail"} }), document.ErrValue},
		"空の識別子での作成":     {document.CreateElement{Parent: page, Attributes: rectangle("")}, document.ErrValue},
		"知らないモード":       {create(page, 0, document.Attributes{Content: document.Frame{Mode: "sepia"}}), document.ErrValue},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			refuse(t, sample(), test.reason, 0, test.operation)
		})
	}
}

func TestLinkedFrameIsDeletedTogetherWithItsLinks(t *testing.T) {
	unlink := document.UpdateElement{ID: "open", Attributes: attributes(sample(), "open", func(a *document.Attributes) { a.Click = nil })}
	remove := document.DeleteElements{IDs: ids{"detail"}}

	got := apply(t, sample(), unlink, remove)

	if _, found := got.Elements["detail"]; found || got.Elements["open"].Click != nil {
		t.Errorf("行き先と遷移が残った: %+v", got.Elements)
	}
	refuse(t, sample(), document.ErrReference, 0, remove, unlink)
}

func TestLockedElementsCannotBeEdited(t *testing.T) {
	unlock := func(id document.ElementID) document.Operation {
		return document.UpdateElement{ID: id, Attributes: sample().Elements[id].Attributes}
	}
	tests := map[string]struct {
		locked    document.ElementID
		operation document.Operation
	}{
		"変更":           {"title", rename(locked(sample(), "title"), "title", "変更")},
		"解除と同時の変更":     {"title", rename(sample(), "title", "変更")},
		"削除":           {"title", document.DeleteElements{IDs: ids{"title"}}},
		"移動":           {"title", document.MoveElements{IDs: []document.ElementID{"title"}, Parent: document.InPage("page2")}},
		"親がロック中の変更":    {"list", rename(sample(), "photo", "変更")},
		"親がロック中の削除":    {"list", document.DeleteElements{IDs: ids{"photo"}}},
		"親がロック中の移動":    {"list", document.MoveElements{IDs: []document.ElementID{"photo"}, Parent: document.InPage("page2")}},
		"ロック中の親の中への作成": {"list", document.CreateElement{ID: "new", Parent: document.InElement("card"), Attributes: rectangle("")}},
		"ロック中の親の中への移動": {"list", document.MoveElements{IDs: []document.ElementID{"button"}, Parent: document.InElement("list")}},
		"ロック中の親の中での複製": {"list", document.DuplicateElements{As: map[document.ElementID]document.ElementID{"photo": "new"}}},
		"ロック中の子孫がある削除": {"photo", document.DeleteElements{IDs: ids{"list"}}},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			refuse(t, locked(sample(), test.locked), document.ErrLocked, 0, test.operation)
		})
	}

	t.Run("解除した後は変更できる", func(t *testing.T) {
		got := apply(t, locked(sample(), "list"), unlock("list"), rename(sample(), "photo", "変更"))
		if got.Elements["list"].Locked || got.Elements["photo"].Name != "変更" {
			t.Errorf("Elements = %+v", got.Elements)
		}
	})
	t.Run("親がロック中なら子のロックを外せない", func(t *testing.T) {
		refuse(t, locked(sample(), "list", "photo"), document.ErrLocked, 0, unlock("photo"))
		got := apply(t, locked(sample(), "list", "photo"), unlock("list"), unlock("photo"))
		if got.Elements["photo"].Locked {
			t.Error("ロックが残った")
		}
	})
	t.Run("ロック中の要素の複製もロック中になる", func(t *testing.T) {
		contents := locked(sample(), "title")
		got := apply(t, contents, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"title": "copy"}})
		if !got.Elements["title"].Locked || !reflect.DeepEqual(got.Elements["copy"], contents.Elements["title"]) {
			t.Errorf("Elements = %+v", got.Elements)
		}
	})
	t.Run("ロック中の子は親と一緒に動く", func(t *testing.T) {
		got := apply(t, locked(sample(), "photo"), document.MoveElements{IDs: []document.ElementID{"card"}, Parent: document.InPage("page2")})
		if !got.Elements["photo"].Locked || !slices.Equal(got.Pages["page2"].Children, []document.ElementID{"card", "button", "root"}) {
			t.Errorf("Contents() = %+v", got)
		}
	})
}

func TestMoveReordersFromBackToFront(t *testing.T) {
	for index, want := range [][]document.ElementID{{"title", "card", "open"}, {"card", "title", "open"}, {"card", "open", "title"}} {
		got := apply(t, sample(), document.MoveElements{IDs: []document.ElementID{"title"}, Parent: document.InElement("list"), Index: index})
		if children := got.Elements["list"].Children; !slices.Equal(children, want) {
			t.Errorf("%d 番への移動 = %v, want %v", index, children, want)
		}
	}
}

func TestDuplicateRenewsIDsAndRetargetsInnerLinks(t *testing.T) {
	got := apply(t, sample(), document.DuplicateElements{As: map[document.ElementID]document.ElementID{"list": "copy"}}, document.UpdateElement{ID: "copy", Attributes: frame("一覧の控え")})

	if want := []document.ElementID{"list", "copy", "detail"}; !slices.Equal(got.Pages["page1"].Children, want) {
		t.Fatalf("ページの並び = %v, want %v", got.Pages["page1"].Children, want)
	}
	if len(got.Elements) != len(sample().Elements)+6 {
		t.Errorf("要素は %d 個, want 6 個の追加", len(got.Elements))
	}
	for id, element := range sample().Elements {
		if !reflect.DeepEqual(got.Elements[id], element) {
			t.Errorf("元の要素 %s が変わった: %+v", id, got.Elements[id])
		}
	}
	copied := got.Elements["copy"].Children
	if len(copied) != 3 || len(got.Elements[copied[1]].Children) != 2 {
		t.Fatalf("複製の子 = %v", copied)
	}
	inner := got.Elements[copied[1]].Children
	for original, id := range map[document.ElementID]document.ElementID{"title": copied[0], "photo": inner[0], "open": copied[2]} {
		if id == original || !reflect.DeepEqual(got.Elements[id], sample().Elements[original]) {
			t.Errorf("%s の複製 %s = %+v", original, id, got.Elements[id])
		}
	}
	if link := got.Elements[inner[1]].Click; link != goTo("copy") {
		t.Errorf("範囲内の遷移 = %+v, want copy", link)
	}
}

func TestElementsDuplicatedTogetherPointToEachOther(t *testing.T) {
	got := apply(t, sample(), document.DuplicateElements{As: map[document.ElementID]document.ElementID{"list": "list2", "detail": "detail2"}, DX: 16, DY: -4})

	if want := []document.ElementID{"list", "list2", "detail", "detail2"}; !slices.Equal(got.Pages["page1"].Children, want) {
		t.Fatalf("ページの並び = %v, want %v", got.Pages["page1"].Children, want)
	}
	for id, original := range map[document.ElementID]document.ElementID{"list2": "list", "detail2": "detail"} {
		want := attributes(sample(), original, func(a *document.Attributes) { a.X += 16; a.Y -= 4 })
		if !reflect.DeepEqual(got.Elements[id].Attributes, want) {
			t.Errorf("%s = %+v, want %+v", id, got.Elements[id].Attributes, want)
		}
	}
	button := got.Elements[got.Elements["list2"].Children[2]]
	if want := attributes(sample(), "open", func(a *document.Attributes) { a.Click = goTo("detail2") }); !reflect.DeepEqual(button.Attributes, want) {
		t.Errorf("行き先と一緒に複製した要素 = %+v, want %+v", button.Attributes, want)
	}
	if link := got.Elements["open"].Click; link != goTo("detail") {
		t.Errorf("元の要素の遷移 = %+v, want detail", link)
	}
}

func TestShapesAndGroupsAreCopiedAndDeletedWithTheirChildren(t *testing.T) {
	for _, parent := range []document.ElementID{"open", "circle", "star", "card"} {
		before := sample()
		before.Elements["open"] = document.Element{Attributes: before.Elements[parent].Attributes, Children: []document.ElementID{"mark"}}
		before.Elements["mark"] = document.Element{Attributes: rectangle("印")}

		got := apply(t, before, document.DuplicateElements{As: map[document.ElementID]document.ElementID{"open": "copy"}})
		inside := got.Elements["copy"].Children
		if len(inside) != 1 || inside[0] == "mark" || !reflect.DeepEqual(got.Elements[inside[0]], before.Elements["mark"]) {
			t.Errorf("%s: 複製した要素の子 = %v, want 印の複製 1 つ", parent, inside)
		}

		got = apply(t, before, document.DeleteElements{IDs: ids{"open"}})
		for _, id := range []document.ElementID{"open", "mark"} {
			if element, left := got.Elements[id]; left {
				t.Errorf("%s: 要素を削除しても、%s が残った: %+v", parent, id, element)
			}
		}
	}
}

func TestNewRefusesBrokenDocuments(t *testing.T) {
	children := func(c *document.Contents, id document.ElementID, ids ...document.ElementID) {
		c.Elements[id] = document.Element{Attributes: c.Elements[id].Attributes, Children: ids}
	}
	tests := map[string]struct {
		change func(*document.Contents)
		reason error
	}{
		"空の識別子":     {func(c *document.Contents) { c.ID = "" }, document.ErrValue},
		"継承する基本モード": {func(c *document.Contents) { c.Settings.Mode = document.Inherit }, document.ErrValue},
		"ページがない": {func(c *document.Contents) {
			*c = document.Contents{ID: "file", Settings: document.Settings{Mode: document.Light}}
		}, document.ErrStructure},
		"順番にないページ": {func(c *document.Contents) { c.Settings.PageOrder = c.Settings.PageOrder[:1] }, document.ErrStructure},
		"ページの順番の空の識別子": {func(c *document.Contents) {
			c.Pages[""] = document.Page{}
			c.Settings.PageOrder = append(c.Settings.PageOrder, "")
		}, document.ErrValue},
		"ページの順番のないページ":  {func(c *document.Contents) { c.Settings.PageOrder[1] = "missing" }, document.ErrStructure},
		"重複したページの順番":    {func(c *document.Contents) { c.Settings.PageOrder = append(c.Settings.PageOrder, "page1") }, document.ErrStructure},
		"ページからたどれない循環":  {func(c *document.Contents) { c.Pages["page1"] = document.Page{}; children(c, "card", "list") }, document.ErrStructure},
		"2 つの親":         {func(c *document.Contents) { children(c, "detail", "title") }, document.ErrStructure},
		"ない子":           {func(c *document.Contents) { children(c, "detail", "missing") }, document.ErrReference},
		"重複した変数の識別子":    {func(c *document.Contents) { c.Numbers["brand"] = document.Variable[float64]{} }, document.ErrDuplicateID},
		"数でない変数":        {func(c *document.Contents) { c.Numbers["radius"] = document.Variable[float64]{Dark: math.Inf(1)} }, document.ErrValue},
		"使われていない数でない変数": {func(c *document.Contents) { c.Numbers["unused"] = document.Variable[float64]{Dark: math.Inf(1)} }, document.ErrValue},
		"幅のない画像":        {func(c *document.Contents) { c.Assets["photo"] = document.Asset{Type: document.PNG, Height: 1} }, document.ErrValue},
		"高さのない画像":       {func(c *document.Contents) { c.Assets["photo"] = document.Asset{Type: document.PNG, Width: 1} }, document.ErrValue},
		"空の役割への個別の文字": {func(c *document.Contents) {
			label, button := c.Elements["label"], c.Elements["button"]
			label.Content = document.Text{}
			button.Content = document.Instance{Component: "button", Choice: []string{"通常"}, Texts: map[document.TextRole]string{"": "保存"}}
			c.Elements["label"], c.Elements["button"] = label, button
		}, document.ErrReference},
		"知らない揃え": {func(c *document.Contents) {
			label := c.Elements["label"]
			text := label.Content.(document.Text)
			text.Align = "justify"
			label.Content = text
			c.Elements["label"] = label
		}, document.ErrValue},
		"バリアントのない部品": {func(c *document.Contents) { c.Components["empty"] = document.Component{} }, document.ErrValue},
		"ない原本": {func(c *document.Contents) {
			c.Components["again"] = document.Component{Variants: []document.Variant{{Root: "missing"}}}
		}, document.ErrReference},
		"どのページにもない原本": {func(c *document.Contents) { c.Pages["page2"] = document.Page{Children: ids{"button"}} }, document.ErrStructure},
		"2 つの部品が指す原本": {func(c *document.Contents) {
			c.Components["again"] = document.Component{Variants: []document.Variant{{Root: "root"}}}
		}, document.ErrDuplicateID},
		"2 つの組み合わせが指す原本": {func(c *document.Contents) {
			button := c.Components["button"]
			button.Variants = append(button.Variants, document.Variant{Choice: []string{"無効"}, Root: "root"})
			c.Components["button"] = button
		}, document.ErrDuplicateID},
		"原本の中の原本": {func(c *document.Contents) {
			c.Elements["inside"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}}
			children(c, "root", "panel", "inside")
			c.Components["again"] = document.Component{Variants: []document.Variant{{Root: "inside"}}}
		}, document.ErrStructure},
		"原本の中の部品": {func(c *document.Contents) {
			c.Pages["page2"] = document.Page{Children: ids{"root"}}
			children(c, "root", "panel", "button")
		}, document.ErrStructure},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			contents := sample()
			test.change(&contents)
			if _, err := document.New(contents); !errors.Is(err, test.reason) {
				t.Errorf("New() = %v, want %v", err, test.reason)
			}
		})
	}
}

func scribble(contents document.Contents) {
	contents.Settings.PageOrder[0] = "x"
	contents.Pages["page1"].Children[0] = "x"
	contents.Elements["list"].Children[0] = "x"
	*contents.Elements["open"].Content.(document.Rectangle).Fill = document.Direct(document.Color{R: 9})
	instance := contents.Elements["button"].Content.(document.Instance)
	instance.Choice[0] = "x"
	instance.Texts["label"] = "x"
	component := contents.Components["button"]
	component.Axes[0].Options[0] = "x"
	component.Variants[0].Choice[0] = "x"
	delete(contents.Elements, "title")
	delete(contents.Colors, "brand")
}

func TestTextMustBeUTF8(t *testing.T) {
	const broken = "途中\xff"
	for name, change := range map[string]func(*document.Contents){
		"ファイル名": func(c *document.Contents) { c.Settings.Name = broken },
		"ページの識別子": func(c *document.Contents) {
			c.Settings.PageOrder = append(c.Settings.PageOrder, broken)
			c.Pages[broken] = document.Page{}
		},
		"変数の名前": func(c *document.Contents) { c.Colors["brand"] = document.Variable[document.Color]{Name: broken} },
		"部品の選択肢": func(c *document.Contents) {
			button := c.Components["button"]
			button.Axes = []document.Axis{{Options: []string{"通常", broken}}}
			c.Components["button"] = button
		},
	} {
		contents := sample()
		change(&contents)
		if _, err := document.New(contents); !errors.Is(err, document.ErrValue) {
			t.Errorf("%s: New() = %v", name, err)
		}
	}

	doc := open(t, sample())
	fill := document.FromVariable[document.Color](broken)
	for name, content := range map[string]document.Content{
		"文字":     document.Text{Text: broken},
		"変数の識別子": document.Rectangle{Fill: &fill},
	} {
		operation := document.CreateElement{ID: "new", Parent: document.InPage("page1"), Attributes: document.Attributes{Content: content}}
		if _, _, err := doc.Apply(operation); !errors.Is(err, document.ErrValue) {
			t.Errorf("%s: Apply() = %v", name, err)
		}
	}
}

func TestValuesOutsideTheDocumentAreCopies(t *testing.T) {
	given := sample()
	doc := open(t, given)
	scribble(given)
	scribble(doc.Contents())
	if !reflect.DeepEqual(doc.Contents(), sample()) {
		t.Error("渡した値か受け取った値の書き換えが、文書に届いた")
	}

	value := document.Direct(document.Color{R: 1})
	attributes := rectangle("新しい図形")
	attributes.Content = document.Rectangle{Fill: &value}
	next, _, err := doc.Apply(document.CreateElement{ID: "new", Parent: document.InPage("page1"), Attributes: attributes})
	if err != nil {
		t.Fatal(err)
	}
	value = document.Direct(document.Color{R: 2})
	if got, _ := next.Contents().Elements["new"].Content.(document.Rectangle).Fill.Direct(); got.R != 1 {
		t.Errorf("渡した操作の書き換えが、文書に届いた: %+v", got)
	}
}
