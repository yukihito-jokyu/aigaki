package screen_test

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

func TestComponentEditsAreUndoneOnce(t *testing.T) {
	files, documents := openContents(t, everyKind())
	parent := document.ElementID("nested")
	x, own := 33.0, map[document.TextRole]string{"text": "ログイン"}
	for _, c := range []struct {
		name string
		run  func(revision int) (int, error)
		want func(document.Contents) bool
	}{
		{"登録", func(revision int) (int, error) {
			return documents.RegisterComponent("file", revision, "group", "card", "root", "カード", 640, -20)
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Elements["group"].Content, document.Instance{Component: "card"}) && slices.Equal(now.Elements["root"].Children, ids{"text"}) &&
				reflect.DeepEqual(now.Elements["root"].Attributes, document.Attributes{Name: "カード", X: 640, Y: -20, Content: document.Group{}}) &&
				slices.Equal(now.Pages["page"].Children, ids{"screen", "detail", "front", "root"})
		}},
		{"配置", func(revision int) (int, error) {
			return documents.CreateElement("file", revision, screen.NewElement{ID: "placed", Page: "page", Parent: &parent, Name: "カード", Instance: &screen.NewInstance{Component: "card"}})
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Elements["placed"].Content, document.Instance{Component: "card"}) && slices.Equal(now.Elements[parent].Children, ids{"photo", "placed"})
		}},
		{"個別の文字の変更", func(revision int) (int, error) {
			return documents.ChangeElements("file", revision, changes{"group": {X: &x, Texts: own}, "placed": {Texts: map[document.TextRole]string{"text": "登録"}}}, nil)
		}, func(now document.Contents) bool {
			return now.Elements["group"].X == x && reflect.DeepEqual(now.Elements["group"].Content, document.Instance{Component: "card", Texts: own}) && now.Elements["placed"].Content.(document.Instance).Texts["text"] == "登録"
		}},
		{"連動の解除", func(revision int) (int, error) {
			return documents.DetachInstances("file", revision, ids{"group", "placed"}, map[document.ElementID]map[document.ElementID]screen.Size{"group": {"text": {Width: 64, Height: 25}}, "placed": {"text": {Width: 32, Height: 26}}})
		}, func(now document.Contents) bool {
			group, placed := now.Elements["group"].Children, now.Elements["placed"].Children
			if len(group) != 1 || len(placed) != 1 || !slices.Equal(now.Elements["root"].Children, ids{"text"}) {
				return false
			}
			first, second := now.Elements[group[0]], now.Elements[placed[0]]
			return first.Content.(document.Text).Text == "ログイン" && first.Width == 64 && first.Height == 25 && second.Content.(document.Text).Text == "登録" && second.Width == 32 && second.Height == 26
		}},
		{"項目の名前", func(revision int) (int, error) {
			return documents.NameVariants("file", revision, "button", []string{"状態"}, map[document.ElementID][]string{"original": {"通常"}})
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Components["button"].Axes, []document.Axis{{Name: "状態", Options: []string{"通常"}}}) && reflect.DeepEqual(now.Elements["button"].Content, document.Instance{Component: "button", Choice: []string{"通常"}})
		}},
		{"組み合わせの追加", func(revision int) (int, error) {
			return documents.AddVariant("file", revision, "original", "off", []string{"無効"}, 300, -20)
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Elements["off"].Attributes, document.Attributes{Name: "ボタン", X: 300, Y: -20, Content: document.Group{}}) && reflect.DeepEqual(now.Components["button"].Variants[1], document.Variant{Choice: []string{"無効"}, Root: "off"})
		}},
		{"組み合わせのある部品の配置", func(revision int) (int, error) {
			return documents.CreateElement("file", revision, screen.NewElement{ID: "second", Page: "page", Instance: &screen.NewInstance{Component: "button", Choice: []string{"通常"}}})
		}, func(now document.Contents) bool {
			return reflect.DeepEqual(now.Elements["second"].Content, document.Instance{Component: "button", Choice: []string{"通常"}})
		}},
		{"組み合わせの切り替え", func(revision int) (int, error) {
			return documents.ChangeElements("file", revision, changes{"button": {Choice: []string{"無効"}}}, nil)
		}, func(now document.Contents) bool {
			first, second := now.Elements["button"], now.Elements["second"].Content.(document.Instance)
			return reflect.DeepEqual(first.Content, document.Instance{Component: "button", Choice: []string{"無効"}}) && first.X == 5 && first.Y == 6 && slices.Equal(second.Choice, []string{"通常"})
		}},
	} {
		before := must[session.Snapshot](t)(files.Get("file"))
		revision := must[int](t)(c.run(before.Revision))
		after := contentsOf(t, files)
		if !c.want(after) {
			t.Errorf("%sの後 = %+v", c.name, after.Elements)
		}
		undone := must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before.Document.Contents()) {
			t.Errorf("%sを 1 回取り消した後 = %+v, want %+v", c.name, got, before.Document.Contents())
		}
		must[screen.Step](t)(documents.Redo("file", undone.Revision))
	}
}

func TestOwnTextsAreDeletedOnlyWhenAllowed(t *testing.T) {
	files, documents := openContents(t, everyKind())
	must[int](t)(documents.RegisterComponent("file", 0, "group", "card", "root", "カード", 0, 0))
	must[session.Snapshot](t)(files.Apply("file", 1, document.ChangeTexts{ID: "group", Texts: map[document.TextRole]string{"text": "ログイン"}}))
	before := contentsOf(t, files)
	if _, err := documents.DeleteElements("file", 2, ids{"text"}, nil, false, false); !errors.Is(err, document.ErrReference) || !reflect.DeepEqual(contentsOf(t, files), before) {
		t.Errorf("許しのない削除 = %v, 文書 = %+v", err, contentsOf(t, files))
	}
	revision := must[int](t)(documents.DeleteElements("file", 2, ids{"text"}, nil, true, false))
	after := contentsOf(t, files)
	if _, left := after.Elements["text"]; left || !reflect.DeepEqual(after.Elements["group"].Content, document.Instance{Component: "card"}) {
		t.Errorf("許しのある削除の後 = %+v", after.Elements)
	}
	must[screen.Step](t)(documents.Undo("file", revision))
	if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
		t.Errorf("1 回取り消した後 = %+v, want %+v", got, before)
	}
}

func TestRefusedComponentEditsChangeNothing(t *testing.T) {
	contents := everyKind()
	nested := contents.Elements["nested"]
	nested.Content = document.Group{}
	nested.Children = ids{"photo", "button"}
	contents.Elements["nested"] = nested
	detail := contents.Elements["detail"]
	detail.Children = nil
	contents.Elements["detail"] = detail
	inner := contents.Elements["part"]
	inner.Content = document.Group{}
	contents.Elements["part"] = inner
	for name, c := range map[string]struct {
		run  func(*screen.Documents) (int, error)
		want error
	}{
		"古い番号で登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 0, "group", "card", "root", "カード", 0, 0)
		}, session.ErrRevisionConflict},
		"共通部品を含むグループを登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 1, "nested", "card", "root", "カード", 0, 0)
		}, document.ErrStructure},
		"原本の中のグループを登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 1, "part", "card", "root", "カード", 0, 0)
		}, document.ErrStructure},
		"もうないグループを登録する": {func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 1, "none", "card", "root", "カード", 0, 0)
		}, document.ErrNotFound},
		"原本の中へ部品を置く": {func(d *screen.Documents) (int, error) {
			into := document.ElementID("part")
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Parent: &into, Instance: &screen.NewInstance{Component: "button"}})
		}, document.ErrStructure},
		"原本のグループの中へ部品を置く": {func(d *screen.Documents) (int, error) {
			into := document.ElementID("original")
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "parts", Parent: &into, Instance: &screen.NewInstance{Component: "button"}})
		}, document.ErrStructure},
		"もうない部品を置く": {func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Instance: &screen.NewInstance{Component: "none"}})
		}, document.ErrReference},
		"古い番号で解除する": {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 0, ids{"button"}, nil) }, session.ErrRevisionConflict},
		"グループも解除する": {func(d *screen.Documents) (int, error) {
			return d.DetachInstances("file", 1, ids{"button", "group"}, nil)
		}, document.ErrType},
		"原本にない文字を変える": {func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"button": {Texts: map[document.TextRole]string{"none": "a"}}}, nil)
		}, document.ErrReference},
		"文字の要素に個別の文字を送る": {func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"text": {Texts: map[document.TextRole]string{"text": "a"}}}, nil)
		}, document.ErrType},
		"もうない部品を解除する": {func(d *screen.Documents) (int, error) { return d.DetachInstances("file", 1, ids{"none"}, nil) }, document.ErrNotFound},
		"古い番号で名前を変える": {func(d *screen.Documents) (int, error) {
			return d.NameVariants("file", 0, "button", []string{"状態"}, map[document.ElementID][]string{"original": {"通常"}})
		}, session.ErrRevisionConflict},
		"もうない部品の名前を変える": {func(d *screen.Documents) (int, error) { return d.NameVariants("file", 1, "none", nil, nil) }, document.ErrNotFound},
		"古い番号で組み合わせを足す": {func(d *screen.Documents) (int, error) {
			return d.AddVariant("file", 0, "original", "new", []string{"無効"}, 0, 0)
		}, session.ErrRevisionConflict},
		"項目のない部品に組み合わせを足す": {func(d *screen.Documents) (int, error) {
			return d.AddVariant("file", 1, "original", "new", nil, 0, 0)
		}, document.ErrValue},
		"登録していない組み合わせに替える": {func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"button": {Choice: []string{"無効"}}}, nil)
		}, document.ErrReference},
		"登録していない組み合わせを置く": {func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 1, screen.NewElement{ID: "new", Page: "page", Instance: &screen.NewInstance{Component: "button", Choice: []string{"無効"}}})
		}, document.ErrReference},
		"部品でない要素の組み合わせを替える": {func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 1, changes{"text": {Choice: []string{"通常"}}}, nil)
		}, document.ErrType},
	} {
		files, documents := openContents(t, contents)
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
		if after := must[session.Snapshot](t)(files.Get("file")); after.Revision != 1 || !reflect.DeepEqual(after.Document.Contents(), before) {
			t.Errorf("%s: 断ったのに、番号 %d の %+v になった", name, after.Revision, after.Document.Contents())
		}
	}
}

func TestOriginalsAreEditedLikeGroups(t *testing.T) {
	x := 77.0
	changed := func(change func(*document.Attributes)) func(map[document.ElementID]document.Element, map[document.PageID]document.Page) {
		return func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
			original := elements["original"]
			change(&original.Attributes)
			elements["original"] = original
		}
	}
	checkEdit(t, "原本の X の変更", func(d *screen.Documents) (int, error) {
		return d.ChangeElements("file", 0, changes{"original": {X: &x}}, nil)
	}, changed(func(a *document.Attributes) { a.X = 77 }))
	checkEdit(t, "原本の移動", func(d *screen.Documents) (int, error) {
		return d.MoveElements("file", 0, ids{"original"}, 3, 4, nil, nil)
	}, changed(func(a *document.Attributes) { a.X, a.Y = 3, 4 }))
	checkEdit(t, "原本を隠す", func(d *screen.Documents) (int, error) {
		return d.HideElements("file", 0, ids{"original"}, true, nil)
	}, changed(func(a *document.Attributes) { a.Hidden = true }))
	checkEdit(t, "原本のロック", func(d *screen.Documents) (int, error) {
		return d.LockElements("file", 0, ids{"original"}, true)
	}, changed(func(a *document.Attributes) { a.Locked = true }))
	checkEdit(t, "原本の中への作成", func(d *screen.Documents) (int, error) {
		into := document.ElementID("part")
		return d.CreateElement("file", 0, screen.NewElement{ID: "new", Page: "parts", Parent: &into, Frame: &screen.Frame{}})
	}, func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
		elements["part"] = document.Element{Attributes: elements["part"].Attributes, Children: ids{"new"}}
		elements["new"] = document.Element{Attributes: document.Attributes{Content: document.Frame{}}}
	})
	checkEdit(t, "原本の中の要素の移動", func(d *screen.Documents) (int, error) {
		return d.MoveElements("file", 0, ids{"part"}, 3, 4, nil, nil)
	}, func(elements map[document.ElementID]document.Element, _ map[document.PageID]document.Page) {
		part := elements["part"]
		part.X, part.Y = 3, 4
		elements["part"] = part
	})
}

func TestTheOriginalIsDeletedTogetherWithItsInstances(t *testing.T) {
	for _, first := range []document.ElementID{"button", "original"} {
		contents := everyKind()
		contents.Settings.PageOrder = []document.PageID{"page", "other", "parts"}
		if first == "original" {
			contents.Settings.PageOrder = []document.PageID{"parts", "page", "other"}
		}
		files, documents := openContents(t, contents)
		revision := must[int](t)(documents.DeleteElements("file", 0, ids{"original", "button"}, nil, false, false))
		got := contentsOf(t, files)
		if len(got.Components) != 0 || got.Pages["parts"].Children != nil || got.Elements["detail"].Children != nil {
			t.Errorf("%s から消した後 = %+v", first, got)
		}
		must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, contents) {
			t.Errorf("%s から消して、1 回取り消した後 = %+v", first, got)
		}
	}
}
