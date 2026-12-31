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

func openPages(t *testing.T, names ...string) (*session.Session, *screen.Documents) {
	t.Helper()
	contents := document.Contents{
		ID:       "file",
		Settings: document.Settings{Mode: document.Light},
		Pages:    map[document.PageID]document.Page{},
		Elements: map[document.ElementID]document.Element{},
	}
	for _, name := range names {
		page, frame := document.PageID(name), document.ElementID(name+"の画面")
		contents.Settings.PageOrder = append(contents.Settings.PageOrder, page)
		contents.Pages[page] = document.Page{Name: name, Children: []document.ElementID{frame}}
		contents.Elements[frame] = document.Element{Attributes: document.Attributes{Name: string(frame), Content: document.Frame{}}}
	}
	files := session.New(func(session.Change) {})
	must[session.Snapshot](t)(files.Open(contents, 0))
	return files, screen.NewDocuments(files, nil, nil)
}

func shownNames(t *testing.T, documents *screen.Documents) (names []string) {
	t.Helper()
	for _, page := range must[screen.ContentsSnapshot](t)(documents.Get("file")).Document.Pages {
		names = append(names, page.Name)
	}
	return names
}

func TestEachPageEditIsUndoneOnce(t *testing.T) {
	for _, c := range []struct {
		edit string
		run  func(*screen.Documents) (int, error)
		want []string
	}{
		{"追加", func(d *screen.Documents) (int, error) { return d.CreatePage("file", 0, "new") }, []string{"甲", "乙", "丙", "ページ1"}},
		{"名前の変更", func(d *screen.Documents) (int, error) { return d.RenamePage("file", 0, "乙", "丁") }, []string{"甲", "丁", "丙"}},
		{"上への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "乙", -1) }, []string{"乙", "甲", "丙"}},
		{"下への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "乙", 1) }, []string{"甲", "丙", "乙"}},
		{"末尾への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "甲", 2) }, []string{"乙", "丙", "甲"}},
		{"先頭への移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "丙", -2) }, []string{"丙", "甲", "乙"}},
		{"複製", func(d *screen.Documents) (int, error) { return d.DuplicatePage("file", 0, "乙", "copy") }, []string{"甲", "乙", "乙 コピー", "丙"}},
		{"削除", func(d *screen.Documents) (int, error) { return d.DeletePage("file", 0, "乙", false) }, []string{"甲", "丙"}},
	} {
		files, documents := openPages(t, "甲", "乙", "丙")
		original := contentsOf(t, files)
		revision := must[int](t)(c.run(documents))
		if got := shownNames(t, documents); revision != 1 || !slices.Equal(got, c.want) {
			t.Errorf("%sの後 = 番号 %d の %v, want 番号 1 の %v", c.edit, revision, got, c.want)
		}
		must[screen.Step](t)(documents.Undo("file", revision))
		if got := contentsOf(t, files); !reflect.DeepEqual(got, original) {
			t.Errorf("%sを 1 回取り消した後 = %+v, want %+v", c.edit, got, original)
		}
	}
}

func TestNewPagesTakeTheSmallestUnusedName(t *testing.T) {
	_, documents := openPages(t, "ページ1", "ページ3", "一覧")
	revision := 0
	for _, id := range []document.PageID{"a", "b"} {
		revision = must[int](t)(documents.CreatePage("file", revision, id))
	}
	for _, id := range []document.PageID{"c", "d"} {
		revision = must[int](t)(documents.DuplicatePage("file", revision, "一覧", id))
	}
	if got, want := shownNames(t, documents), []string{"ページ1", "ページ3", "一覧", "一覧 コピー2", "一覧 コピー", "ページ2", "ページ4"}; !slices.Equal(got, want) {
		t.Errorf("続けて追加し、続けて複製した後 = %v, want %v", got, want)
	}
}

func TestRefusedPageEditChangesNothing(t *testing.T) {
	for _, c := range []struct {
		reason string
		run    func(*screen.Documents) (int, error)
	}{
		{"追加", func(d *screen.Documents) (int, error) { return d.CreatePage("file", 0, "new") }},
		{"名前の変更", func(d *screen.Documents) (int, error) { return d.RenamePage("file", 0, "甲", "丁") }},
		{"移動", func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "甲", 1) }},
		{"複製", func(d *screen.Documents) (int, error) { return d.DuplicatePage("file", 0, "甲", "copy") }},
		{"削除", func(d *screen.Documents) (int, error) { return d.DeletePage("file", 0, "甲", false) }},
	} {
		files, documents := openPages(t, "甲", "乙")
		must[session.Snapshot](t)(files.Apply("file", 0, document.RenameFile{Name: "進めた"}))
		before := contentsOf(t, files)
		if _, err := c.run(documents); !errors.Is(err, session.ErrRevisionConflict) {
			t.Errorf("古い番号での%s: %v, want %v", c.reason, err, session.ErrRevisionConflict)
		}
		if got := contentsOf(t, files); !reflect.DeepEqual(got, before) {
			t.Errorf("古い番号での%sを断ったのに、%+v になった", c.reason, got)
		}
	}
}

func TestStepsTellWhichPagesChanged(t *testing.T) {
	type pages = []document.PageID
	x, light := 77.0, "light"
	apply := func(operations ...document.Operation) func(*session.Session, *screen.Documents) (int, error) {
		return func(files *session.Session, _ *screen.Documents) (int, error) {
			changed, err := files.Apply("file", 0, operations...)
			return changed.Revision, err
		}
	}
	edit := func(run func(*screen.Documents) (int, error)) func(*session.Session, *screen.Documents) (int, error) {
		return func(_ *session.Session, documents *screen.Documents) (int, error) { return run(documents) }
	}
	for _, c := range []struct {
		edit           string
		run            func(*session.Session, *screen.Documents) (int, error)
		undone, redone pages
	}{
		{"直下の要素の移動", edit(func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 0, ids{"far"}, 1, 1, nil, nil)
		}), pages{"other"}, pages{"other"}},
		{"深い要素の設定", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"photo": {X: &x}}, nil)
		}), pages{"page"}, pages{"page"}},
		{"複数のページの要素", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"far": {X: &x}, "text": {X: &x}}, nil)
		}), pages{"page", "other"}, pages{"page", "other"}},
		{"要素の追加", edit(func(d *screen.Documents) (int, error) {
			return d.CreateElement("file", 0, screen.NewElement{ID: "new", Page: "other", Frame: &screen.Frame{}})
		}), pages{"other"}, pages{"other"}},
		{"直下の要素の削除", edit(func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 0, ids{"far"}, nil, false, false)
		}), pages{"other"}, pages{"other"}},
		{"深い要素の削除", edit(func(d *screen.Documents) (int, error) {
			return d.DeleteElements("file", 0, ids{"text"}, nil, false, false)
		}), pages{"page"}, pages{"page"}},
		{"重なり順", apply(document.MoveElements{IDs: ids{"front"}, Parent: document.InPage("page"), Index: 0}), pages{"page"}, pages{"page"}},
		{"一覧で移すこと", edit(func(d *screen.Documents) (int, error) {
			nested := document.ElementID("nested")
			return d.PlaceElements("file", 0, ids{"circle"}, screen.Place{Page: "page", Parent: &nested}, nil, nil)
		}), pages{"page"}, pages{"page"}},
		{"一覧での重なり順", edit(func(d *screen.Documents) (int, error) {
			return d.StepElements("file", 0, ids{"rule"}, true)
		}), pages{"page"}, pages{"page"}},
		{"グループ", edit(func(d *screen.Documents) (int, error) {
			return d.GroupElements("file", 0, ids{"far"}, "new", "グループ1", nil, 1)
		}), pages{"other"}, pages{"other"}},
		{"グループの解除", edit(func(d *screen.Documents) (int, error) {
			return d.UngroupElements("file", 0, ids{"group"}, nil)
		}), pages{"page"}, pages{"page"}},
		{"非表示", edit(func(d *screen.Documents) (int, error) {
			return d.HideElements("file", 0, ids{"far"}, true, nil)
		}), pages{"other"}, pages{"other"}},
		{"ロック", edit(func(d *screen.Documents) (int, error) {
			return d.LockElements("file", 0, ids{"far"}, true)
		}), pages{"other"}, pages{"other"}},
		{"ほかのページへの移動", apply(document.MoveElements{IDs: ids{"far"}, Parent: document.InPage("page"), Index: 0}), pages{"page", "other"}, pages{"page", "other"}},
		{"ページの追加", edit(func(d *screen.Documents) (int, error) { return d.CreatePage("file", 0, "new") }), pages{}, pages{"new"}},
		{"ページの複製", edit(func(d *screen.Documents) (int, error) { return d.DuplicatePage("file", 0, "page", "copy") }), pages{}, pages{"copy"}},
		{"ページの削除", edit(func(d *screen.Documents) (int, error) { return d.DeletePage("file", 0, "other", false) }), pages{"other"}, pages{}},
		{"ページの並べ替え", edit(func(d *screen.Documents) (int, error) { return d.MovePage("file", 0, "other", -1) }), pages{}, pages{}},
		{"ページの名前", edit(func(d *screen.Documents) (int, error) { return d.RenamePage("file", 0, "other", "変えた名前") }), pages{}, pages{}},
		{"ページのモード", edit(func(d *screen.Documents) (int, error) { return d.ChangePageMode("file", 0, "other", "dark") }), pages{"other"}, pages{"other"}},
		{"ファイルの基本モード", edit(func(d *screen.Documents) (int, error) { return d.ChangeFileMode("file", 0, "dark") }), pages{}, pages{}},
		{"フレームのモード", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"nested": {Mode: &light}}, nil)
		}), pages{"page"}, pages{"page"}},
		{"原本の中のフレームのモード", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"framed": {Mode: &light}}, nil)
		}), pages{"page", "other", "parts"}, pages{"page", "other", "parts"}},
		{"ファイルの名前", apply(document.RenameFile{Name: "変えた名前"}), pages{}, pages{}},
		{"共通部品の原本", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"part": {X: &x}}, nil)
		}), pages{"page", "parts"}, pages{"page", "parts"}},
		{"原本の中への要素の追加", edit(func(d *screen.Documents) (int, error) {
			into := document.ElementID("part")
			return d.CreateElement("file", 0, screen.NewElement{ID: "new", Page: "parts", Parent: &into, Frame: &screen.Frame{}})
		}), pages{"page", "parts"}, pages{"page", "parts"}},
		{"原本の移動", edit(func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 0, ids{"original"}, 1, 1, nil, nil)
		}), pages{"parts"}, pages{"parts"}},
		{"どこにも置いていない部品の原本", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"spare": {X: &x}}, nil)
		}), pages{"parts"}, pages{"parts"}},
		{"複数の部品の原本", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"spare": {X: &x}, "part": {X: &x}}, nil)
		}), pages{"page", "parts"}, pages{"page", "parts"}},
		{"2 つのページに置き、片方が非表示の部品の原本", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"inside": {X: &x}}, nil)
		}), pages{"page", "other", "parts"}, pages{"page", "other", "parts"}},
		{"登録", edit(func(d *screen.Documents) (int, error) {
			return d.RegisterComponent("file", 0, "group", "card", "root", "カード", 0, 0)
		}), pages{"page"}, pages{"page"}},
		{"変数の値だけ", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeVariable("file", 0, "accent", screen.VariableChange{Color: &screen.ModeValues[screen.Color]{Dark: &screen.Color{R: 1}}})
		}), pages{}, pages{}},
		{"使っていない変数の削除", edit(func(d *screen.Documents) (int, error) { return d.DeleteVariable("file", 0, "unused", nil) }), pages{}, pages{}},
		{"使っている変数の削除", edit(func(d *screen.Documents) (int, error) {
			return d.DeleteVariable("file", 0, "used", map[document.ElementID]screen.VariableUse{"rule": {Mode: "light"}})
		}), pages{"page"}, pages{"page"}},
		{"変数の追加と割り当て", edit(func(d *screen.Documents) (int, error) {
			bound := document.VariableID("new")
			return d.CreateVariable("file", 0, screen.NewVariable{ID: "new", Color: &screen.Color{}}, changes{"logo": {Fill: &screen.Value[screen.Color]{Variable: &bound}}})
		}), pages{"other"}, pages{"other"}},
		{"個別の文字", edit(func(d *screen.Documents) (int, error) {
			return d.ChangeElements("file", 0, changes{"twice on other": {Texts: map[document.TextRole]string{"words": "個別"}}}, nil)
		}), pages{"other"}, pages{"other"}},
		{"置いた部品の移動", edit(func(d *screen.Documents) (int, error) {
			return d.MoveElements("file", 0, ids{"button"}, 1, 1, nil, nil)
		}), pages{"page"}, pages{"page"}},
	} {
		contents := everyKind()
		contents.Colors["unused"], contents.Colors["used"] = document.Variable[document.Color]{}, document.Variable[document.Color]{}
		change(contents, "rule", func(row *document.Element) {
			row.Content = document.Line{Stroke: document.Stroke{Color: document.FromVariable[document.Color]("used")}}
		})
		contents.Components["unused"] = document.Component{Variants: []document.Variant{{Root: "unused"}}}
		contents.Elements["unused"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: ids{"spare"}}
		contents.Elements["spare"] = contents.Elements["part"]
		contents.Components["twice"] = document.Component{Variants: []document.Variant{{Root: "twice"}}}
		contents.Elements["twice"] = document.Element{Attributes: document.Attributes{Content: document.Group{}}, Children: ids{"inside", "words", "framed"}}
		contents.Elements["words"] = contents.Elements["text"]
		contents.Elements["framed"] = document.Element{Attributes: document.Attributes{Content: document.Frame{}}}
		contents.Elements["inside"] = contents.Elements["part"]
		contents.Pages["parts"] = document.Page{Children: ids{"original", "unused", "twice"}}
		for i, id := range contents.Settings.PageOrder[:2] {
			page, placed := contents.Pages[id], document.ElementID("twice on "+id)
			page.Children = append(page.Children, placed)
			contents.Pages[id] = page
			contents.Elements[placed] = document.Element{Attributes: document.Attributes{Hidden: i == 1, Content: document.Instance{Component: "twice"}}}
		}
		files, documents := openContents(t, contents)
		revision := must[int](t)(c.run(files, documents))
		undone := must[screen.Step](t)(documents.Undo("file", revision))
		if !slices.Equal(undone.Changed, c.undone) {
			t.Errorf("%sを取り消して変わったページ = %v, want %v", c.edit, undone.Changed, c.undone)
		}
		if redone := must[screen.Step](t)(documents.Redo("file", undone.Revision)); !slices.Equal(redone.Changed, c.redone) {
			t.Errorf("%sをやり直して変わったページ = %v, want %v", c.edit, redone.Changed, c.redone)
		}
	}
}
