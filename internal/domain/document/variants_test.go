package document_test

import (
	"errors"
	"maps"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

type choices = map[document.ElementID][]string

func on(own texts) document.Instance {
	return document.Instance{Component: "card", Choice: []string{"通常"}, Texts: own}
}

func off(own texts) document.Instance {
	return document.Instance{Component: "card", Choice: []string{"無効"}, Texts: own}
}

func choose(id document.ElementID, instance document.Instance) document.Operation {
	return document.UpdateElement{ID: id, Attributes: document.Attributes{Name: "カード", X: 12.5, Y: -3, Click: goTo("detail"), Content: instance}}
}

func named(axes []string, of choices) document.Operation {
	return document.NameVariants{ID: "card", Axes: axes, Choices: of}
}

func withStates(t *testing.T) document.Contents {
	return apply(t, withTwoTexts(t),
		named([]string{"状態"}, choices{"original": {"通常"}}),
		document.AddVariant{From: "original", Root: "off", Choice: []string{"無効"}, X: 700, Y: 40},
	)
}

func unlocked(contents document.Contents) document.Contents {
	contents.Elements = maps.Clone(contents.Elements)
	for id, row := range contents.Elements {
		row.Locked = false
		contents.Elements[id] = row
	}
	return contents
}

func original(contents document.Contents, id document.ElementID) document.ElementID {
	instance := contents.Elements[id].Content.(document.Instance)
	for _, variant := range contents.Components[instance.Component].Variants {
		if slices.Equal(variant.Choice, instance.Choice) {
			return variant.Root
		}
	}
	return ""
}

func TestNamingVariantsKeepsTheOriginalOfEveryInstance(t *testing.T) {
	plain := apply(t, withTwoTexts(t), document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン"}}, document.CreateElement{ID: "far", Parent: document.InElement("detail"), Attributes: document.Attributes{Content: document.Instance{Component: "card"}}})
	plain = locked(plain, "again")
	states := withStates(t)
	states = locked(apply(t, states, choose("kinds", off(texts{"text": "ログイン"}))), "kinds")
	hovering := states.Elements["again"]
	hovering.Content = document.Instance{Component: "card", Choice: []string{"通常"}, Hover: []string{"無効"}}
	states.Elements["again"] = hovering
	both := apply(t, states,
		document.CreateElement{ID: "group2", Parent: document.InPage("other"), Attributes: document.Attributes{Content: document.Group{}}},
		document.RegisterComponent{ID: "group2", Component: "badge", Root: "root2", Name: "印"},
		document.NameVariants{ID: "badge", Axes: []string{"状態"}, Choices: choices{"root2": {"通常"}}},
	)
	type axes = []document.Axis
	for name, c := range map[string]struct {
		from      document.Contents
		operation document.Operation
		axes      axes
		choices   [][]string
		hover     []string
	}{
		"初めての項目を足す":    {plain, named([]string{"状態"}, choices{"original": {"通常"}}), axes{{Name: "状態", Options: []string{"通常"}}}, [][]string{{"通常"}}, nil},
		"2 つ目の項目を足す":   {states, named([]string{"状態", "大きさ"}, choices{"original": {"通常", "中"}, "off": {"無効", "中"}}), axes{{Name: "状態", Options: []string{"通常", "無効"}}, {Name: "大きさ", Options: []string{"中"}}}, [][]string{{"通常", "中"}, {"無効", "中"}}, []string{"無効", "中"}},
		"項目の名前を変える":    {states, named([]string{"見た目"}, choices{"original": {"通常"}, "off": {"無効"}}), axes{{Name: "見た目", Options: []string{"通常", "無効"}}}, [][]string{{"通常"}, {"無効"}}, []string{"無効"}},
		"選択肢の名前を変える":   {states, named([]string{"状態"}, choices{"original": {"通常"}, "off": {"停止"}}), axes{{Name: "状態", Options: []string{"通常", "停止"}}}, [][]string{{"通常"}, {"停止"}}, []string{"停止"}},
		"選択肢の名前を入れ替える": {states, named([]string{"状態"}, choices{"original": {"無効"}, "off": {"通常"}}), axes{{Name: "状態", Options: []string{"無効", "通常"}}}, [][]string{{"無効"}, {"通常"}}, []string{"通常"}},
		"別の部品にも項目がある":  {both, named([]string{"状態"}, choices{"original": {"通常"}, "off": {"停止"}}), axes{{Name: "状態", Options: []string{"通常", "停止"}}}, [][]string{{"通常"}, {"停止"}}, []string{"停止"}},
		"項目をなくす":       {plain, named(nil, choices{"original": nil}), nil, [][]string{nil}, nil},
	} {
		got := applyAndUndo(t, c.from, c.operation)
		want := c.from
		want.Components, want.Elements = maps.Clone(c.from.Components), maps.Clone(c.from.Elements)
		component := document.Component{Axes: c.axes}
		for i, variant := range c.from.Components["card"].Variants {
			component.Variants = append(component.Variants, document.Variant{Choice: c.choices[i], Root: variant.Root})
		}
		want.Components["card"] = component
		for id, row := range c.from.Elements {
			instance, placed := row.Content.(document.Instance)
			if !placed || instance.Component != "card" {
				continue
			}
			at := slices.IndexFunc(component.Variants, func(v document.Variant) bool { return v.Root == original(c.from, id) })
			instance.Choice = c.choices[at]
			if instance.Hover != nil {
				instance.Hover = c.hover
			}
			row.Content = instance
			want.Elements[id] = row
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%s =\n%+v %+v\nwant\n%+v %+v", name, got.Components, got.Elements, want.Components, want.Elements)
		}
	}
}

func TestAddingAVariantCopiesTheOriginal(t *testing.T) {
	plain := apply(t, withTwoTexts(t), named([]string{"状態"}, choices{"original": {"通常"}}))
	framed := apply(t, plain, document.MoveElements{IDs: ids{"original"}, Parent: document.InElement("detail")})
	linked := func(frame document.ElementID) document.Contents {
		return apply(t, plain, change(plain, "original", func(a *document.Attributes) { a.Click = goTo(frame) }))
	}
	for name, c := range map[string]struct {
		from  document.Contents
		of    document.ElementID
		page  document.PageID
		index int
	}{
		"最初の原本を写す":         {plain, "original", "other", 1},
		"足した原本をさらに写す":      {withStates(t), "off", "other", 2},
		"画面の中の原本を写す":       {framed, "original", "page", 1},
		"ロック中の原本を写す":       {locked(plain, "original"), "original", "other", 1},
		"非表示の原本を写す":        {apply(t, plain, change(plain, "original", func(a *document.Attributes) { a.Hidden = true })), "original", "other", 1},
		"置いた部品を先に変える":      {apply(t, plain, document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン"}}), "original", "other", 1},
		"動作のある原本を写す":       {linked("detail"), "original", "other", 1},
		"中のフレームへ移動する原本を写す": {linked("flow"), "original", "other", 1},
	} {
		got := applyAndUndo(t, c.from, document.AddVariant{From: c.of, Root: "new", Choice: []string{"新しい"}, X: 900, Y: -7})
		if children := got.Pages[c.page].Children; children[len(children)-1] != "new" {
			t.Errorf("%s: %s の子 = %v, want 一番手前に new", name, c.page, children)
		}
		pairs := map[document.ElementID]document.ElementID{}
		var pair func(from, copied document.ElementID)
		pair = func(from, copied document.ElementID) {
			pairs[from] = copied
			for i, child := range got.Elements[from].Children {
				pair(child, got.Elements[copied].Children[i])
			}
		}
		pair(c.of, "new")
		if len(pairs) != 13 || len(got.Elements) != len(c.from.Elements)+13 {
			t.Errorf("%s: 写した要素は %d 個、増えた要素は %d 個", name, len(pairs), len(got.Elements)-len(c.from.Elements))
		}
		for from, copied := range pairs {
			want := got.Elements[from].Attributes
			if from == c.of {
				want = document.Attributes{Name: "カード 1", X: 900, Y: -7, Click: want.Click, Content: document.Group{}}
			}
			if text, ok := want.Content.(document.Text); ok {
				if text.Role == "" {
					text.Role = document.TextRole(from)
				}
				want.Content = text
			}
			if link, ok := want.Click.(document.GoTo); ok && pairs[link.Frame] != "" {
				want.Click = goTo(pairs[link.Frame])
			}
			if !reflect.DeepEqual(got.Elements[copied].Attributes, want) {
				t.Errorf("%s: %s を写した要素 = %+v, want %+v", name, from, got.Elements[copied].Attributes, want)
			}
		}
		for id, row := range c.from.Elements {
			if !reflect.DeepEqual(got.Elements[id], row) {
				t.Errorf("%s: 前からある %s が変わった: %+v", name, id, got.Elements[id])
			}
		}
		component := c.from.Components["card"]
		component.Variants = append(slices.Clone(component.Variants), document.Variant{Choice: []string{"新しい"}, Root: "new"})
		component.Axes = []document.Axis{{Name: "状態", Options: append(slices.Clone(component.Axes[0].Options), "新しい")}}
		if !reflect.DeepEqual(got.Components["card"], component) {
			t.Errorf("%s: 部品 = %+v, want %+v", name, got.Components["card"], component)
		}
	}
	third := apply(t, withStates(t), document.AddVariant{From: "off", Root: "new", Choice: []string{"新しい"}}, choose("kinds", document.Instance{Component: "card", Choice: []string{"新しい"}, Texts: texts{"text": "ログイン", "label": "保存"}}))
	if got := textsOf(third, "kinds"); len(got) != 2 {
		t.Errorf("写しの写しでの、個別の文字 = %q", got)
	}
}

func TestVariantOperationsRefuseInvalidTargets(t *testing.T) {
	states, plain := withStates(t), withTwoTexts(t)
	used, hovering := unlocked(apply(t, states, choose("kinds", off(nil)))), unlocked(states)
	again := hovering.Elements["again"]
	again.Content = document.Instance{Component: "card", Choice: []string{"通常"}, Hover: []string{"無効"}}
	hovering.Elements["again"] = again
	add := func(from, root document.ElementID, choice ...string) document.Operation {
		return document.AddVariant{From: from, Root: root, Choice: choice}
	}
	for name, c := range map[string]struct {
		contents  document.Contents
		operation document.Operation
		reason    error
	}{
		"ない部品の名前":            {states, document.NameVariants{ID: "none"}, document.ErrNotFound},
		"原本が足りない名前の表":        {states, named([]string{"状態"}, choices{"original": {"通常"}}), document.ErrReference},
		"原本が多い名前の表":          {states, named([]string{"状態"}, choices{"original": {"通常"}, "off": {"無効"}, "root": {"別"}}), document.ErrReference},
		"別の部品の原本の名前":         {states, named([]string{"状態"}, choices{"original": {"通常"}, "root": {"無効"}}), document.ErrReference},
		"項目より少ない名前":          {states, named([]string{"状態", "大きさ"}, choices{"original": {"通常", "中"}, "off": {"無効"}}), document.ErrValue},
		"項目より多い名前":           {states, named([]string{"状態"}, choices{"original": {"通常"}, "off": {"無効", "中"}}), document.ErrValue},
		"同じ組み合わせになる名前":       {states, named([]string{"状態"}, choices{"original": {"通常"}, "off": {"通常"}}), document.ErrValue},
		"同じ組み合わせになる、項目の削除":   {states, named(nil, choices{"original": nil, "off": nil}), document.ErrValue},
		"ない原本からの追加":          {states, add("none", "new", "別"), document.ErrNotFound},
		"置いた部品からの追加":         {states, add("kinds", "new", "別"), document.ErrNotFound},
		"原本の中の要素からの追加":       {states, add("group", "new", "別"), document.ErrNotFound},
		"原本の識別子での追加":         {states, add("original", "off", "別"), document.ErrDuplicateID},
		"写す中身の識別子での追加":       {states, add("original", "text", "別"), document.ErrDuplicateID},
		"空の識別子での追加":          {states, add("original", "", "別"), document.ErrValue},
		"登録済みの組み合わせの追加":      {states, add("original", "new", "無効"), document.ErrValue},
		"項目より多い組み合わせの追加":     {states, add("original", "new", "別", "中"), document.ErrValue},
		"項目がない部品への追加":        {plain, add("original", "new"), document.ErrValue},
		"登録していない組み合わせへの切り替え": {states, choose("kinds", document.Instance{Component: "card", Choice: []string{"ホバー"}}), document.ErrReference},
		"項目が足りない切り替え":        {states, choose("kinds", document.Instance{Component: "card"}), document.ErrReference},
		"項目が多い切り替え":          {states, choose("kinds", document.Instance{Component: "card", Choice: []string{"無効", "中"}}), document.ErrReference},
		"ロック中の部品の切り替え":       {locked(states, "kinds"), choose("kinds", off(nil)), document.ErrLocked},
		"使用中の組み合わせの削除":       {used, document.DeleteElements{IDs: ids{"off"}, WithTexts: true}, document.ErrReference},
		"ホバーで使う組み合わせの削除":     {hovering, document.DeleteElements{IDs: ids{"off"}, WithTexts: true}, document.ErrReference},
	} {
		t.Run(name, func(t *testing.T) { refuse(t, c.contents, c.reason, 0, c.operation) })
	}
	double := withStates(t)
	component := double.Components["card"]
	component.Variants[1].Root = "original"
	if _, err := document.New(double); !errors.Is(err, document.ErrDuplicateID) {
		t.Errorf("同じ原本を 2 つの組み合わせで使う文書 = %v, want %v", err, document.ErrDuplicateID)
	}
}

func TestSwitchingTheVariantKeepsTheOwnTexts(t *testing.T) {
	states := withStates(t)
	inside := func(contents document.Contents, id document.ElementID) (found []string) {
		var visit func(document.ElementID)
		visit = func(id document.ElementID) {
			if text, ok := contents.Elements[id].Content.(document.Text); ok {
				found = append(found, text.Text)
			}
			for _, child := range contents.Elements[id].Children {
				visit(child)
			}
		}
		visit(id)
		return found
	}
	offText := states.Elements["off"].Children[6]
	written := apply(t, states,
		document.ChangeTexts{ID: "kinds", Texts: texts{"text": "ログイン", "label": "保存"}},
		change(states, offText, func(a *document.Attributes) {
			content := a.Content.(document.Text)
			content.Text = "使えません"
			a.Content = content
		}),
	)
	got := applyAndUndo(t, written, choose("kinds", off(texts{"text": "ログイン", "label": "保存"})))
	want := written
	want.Elements = maps.Clone(written.Elements)
	row := want.Elements["kinds"]
	row.Hidden, row.Content = false, off(texts{"text": "ログイン", "label": "保存"})
	want.Elements["kinds"] = row
	if !reflect.DeepEqual(got, want) {
		t.Errorf("切り替えた後 = %+v, want %+v", got.Elements, want.Elements)
	}
	free := document.DetachInstances{IDs: ids{"kinds", "again"}}
	original := states.Elements["text"].Content.(document.Text).Text
	if first, second := inside(apply(t, got, free), "kinds"), inside(apply(t, got, free), "again"); !slices.Equal(first, []string{"ログイン", "保存"}) || !slices.Equal(second, []string{original, "役割のある文字"}) {
		t.Errorf("切り替えてから解除した文字 = %q と %q", first, second)
	}
	reset := apply(t, got, document.ChangeTexts{ID: "kinds", Texts: texts{"text": "使えません"}})
	if own := textsOf(reset, "kinds"); !reflect.DeepEqual(own, texts{"label": "保存"}) {
		t.Errorf("替えた先の原本と同じ文字にした後の、個別の文字 = %q", own)
	}

	lacking := apply(t, written, document.DeleteElements{IDs: ids{offText}, WithTexts: true})
	if own := textsOf(lacking, "kinds"); len(own) != 2 {
		t.Errorf("片方の原本の文字を消した後の、個別の文字 = %q", own)
	}
	switched := apply(t, lacking, choose("kinds", off(textsOf(lacking, "kinds"))))
	if found := inside(apply(t, switched, free), "kinds"); !slices.Equal(found, []string{"保存"}) {
		t.Errorf("文字のない組み合わせで解除した文字 = %q", found)
	}
	back := apply(t, switched, choose("kinds", on(textsOf(switched, "kinds"))))
	if found := inside(apply(t, back, free), "kinds"); !slices.Equal(found, []string{"ログイン", "保存"}) {
		t.Errorf("元の組み合わせに戻して解除した文字 = %q", found)
	}
}

func TestDeletingAPageDropsUnseenOwnTexts(t *testing.T) {
	states := unlocked(withStates(t))
	apart := apply(t, states,
		document.CreateElement{ID: "far", Parent: document.InPage("page"), Attributes: document.Attributes{Content: on(nil)}},
		document.CreateElement{ID: "extra", Parent: document.InElement("off"), Attributes: document.Attributes{Content: document.Text{Text: "理由"}}},
		document.MoveElements{IDs: ids{"original"}, Parent: document.InPage("page")},
		document.UpdateElement{ID: "far", Attributes: document.Attributes{Content: off(nil)}},
		document.ChangeTexts{ID: "far", Texts: texts{"extra": "在庫なし", "label": "保存"}},
	)
	refuse(t, apart, document.ErrReference, 0, document.DeletePage{ID: "other"})
	unseen := apply(t, apart, document.UpdateElement{ID: "far", Attributes: document.Attributes{Content: on(texts{"extra": "在庫なし", "label": "保存"})}})
	refuse(t, unseen, document.ErrReference, 0, document.DeleteElements{IDs: ids{"off"}})
	got := applyAndUndo(t, unseen, document.DeletePage{ID: "other"})
	if own := textsOf(got, "far"); !reflect.DeepEqual(own, texts{"label": "保存"}) || len(got.Components["card"].Variants) != 1 {
		t.Errorf("使っていない組み合わせがあるページを消した後の、個別の文字 = %q, 部品 = %+v", own, got.Components["card"])
	}
}

func TestVariantChangesReachOnlyThePagesThatUseThem(t *testing.T) {
	states := apply(t, withStates(t),
		document.CreateElement{ID: "off-page", Parent: document.InPage("page"), Attributes: document.Attributes{Content: off(nil)}},
		document.CreateElement{ID: "on-page", Parent: document.InPage("parts"), Attributes: document.Attributes{Content: on(nil)}},
	)
	apart := apply(t, states, document.MoveElements{IDs: []document.ElementID{"off"}, Parent: document.InPage("parts")})
	inOff := change(states, states.Elements["off"].Children[4], func(a *document.Attributes) { a.X = 99 })
	for name, c := range map[string]struct {
		from      document.Contents
		operation document.Operation
		want      []document.PageID
	}{
		"片方の原本の中身":   {states, inOff, []document.PageID{"page", "other"}},
		"もう片方の中身":    {states, change(states, "ellipse", func(a *document.Attributes) { a.X = 99 }), []document.PageID{"other", "parts"}},
		"置いた部品の切り替え": {states, document.UpdateElement{ID: "off-page", Attributes: document.Attributes{Content: on(nil)}}, []document.PageID{"page"}},
		"組み合わせの追加":   {states, document.AddVariant{From: "off", Root: "new", Choice: []string{"新しい"}}, []document.PageID{"other"}},
		"原本が 2 つのページにある部品への、組み合わせの追加": {apart, document.AddVariant{From: "off", Root: "new", Choice: []string{"新しい"}}, []document.PageID{"parts"}},
		"項目の名前": {states, named([]string{"見た目"}, choices{"original": {"通常"}, "off": {"無効"}}), []document.PageID{"other"}},
		"原本が 2 つのページにある部品の、項目の名前": {apart, named([]string{"見た目"}, choices{"original": {"通常"}, "off": {"無効"}}), []document.PageID{"other", "parts"}},
		"選択肢の名前": {states, named([]string{"状態"}, choices{"original": {"通常"}, "off": {"停止"}}), []document.PageID{"page", "other"}},
	} {
		before := open(t, c.from)
		after, _, err := before.Apply(c.operation)
		if err != nil {
			t.Fatal(err)
		}
		if got := document.ChangedPages(before, after); !slices.Equal(got, c.want) {
			t.Errorf("%sを変えた: 変わったページ = %v, want %v", name, got, c.want)
		}
		if got := document.ChangedPages(after, before); !slices.Equal(got, c.want) {
			t.Errorf("%sを取り消した: 変わったページ = %v, want %v", name, got, c.want)
		}
	}
}
