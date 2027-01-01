package document_test

import (
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/domain/document"
)

func TestPageEditsChangeOnlyTheirPage(t *testing.T) {
	for name, test := range map[string]struct {
		operation document.Operation
		order     []document.PageID
		change    func(*document.Contents)
	}{
		"追加": {document.CreatePage{ID: "new", Name: "新しいページ"}, []document.PageID{"page1", "page2", "new"}, func(c *document.Contents) {
			c.Pages["new"] = document.Page{Name: "新しいページ"}
		}},
		"名前の変更": {document.RenamePage{ID: "page2", Name: "変えた名前"}, []document.PageID{"page1", "page2"}, func(c *document.Contents) {
			c.Pages["page2"] = document.Page{Name: "変えた名前", Mode: document.Dark, Children: []document.ElementID{"button", "root"}}
		}},
		"モードの変更": {document.ChangePageMode{ID: "page2", Mode: document.Light}, []document.PageID{"page1", "page2"}, func(c *document.Contents) {
			c.Pages["page2"] = document.Page{Name: "部品", Mode: document.Light, Children: []document.ElementID{"button", "root"}}
		}},
		"上への移動": {document.MovePage{ID: "page2", Index: 0}, []document.PageID{"page2", "page1"}, func(*document.Contents) {}},
		"下への移動": {document.MovePage{ID: "page1", Index: 1}, []document.PageID{"page2", "page1"}, func(*document.Contents) {}},
		"削除": {document.DeletePage{ID: "page1"}, []document.PageID{"page2"}, func(c *document.Contents) {
			delete(c.Pages, "page1")
			for _, id := range []document.ElementID{"list", "detail", "title", "card", "photo", "home", "open"} {
				delete(c.Elements, id)
			}
		}},
	} {
		t.Run(name, func(t *testing.T) {
			original := open(t, sample())
			changed, patch, err := original.Apply(test.operation)
			if err != nil {
				t.Fatal(err)
			}
			want := sample()
			want.Settings.PageOrder = test.order
			test.change(&want)
			if got := changed.Contents(); !reflect.DeepEqual(got, want) {
				t.Errorf("Contents() =\n%+v\nwant\n%+v", got, want)
			}
			if !reflect.DeepEqual(original.Contents(), sample()) {
				t.Errorf("変える前の文書が変わった: %+v", original.Contents())
			}
			undone, err := patch.Undo(changed)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(undone.Contents(), sample()) {
				t.Errorf("1 回取り消した後 = %+v", undone.Contents())
			}
		})
	}
}

func TestLocksDoNotStopDeletingThePage(t *testing.T) {
	for name, id := range map[string]document.ElementID{"ページの直下": "detail", "フレームの中": "photo"} {
		t.Run(name, func(t *testing.T) {
			contents := locked(sample(), id)
			changed, patch, err := open(t, contents).Apply(document.DeletePage{ID: "page1"})
			if err != nil {
				t.Fatal(err)
			}
			got := changed.Contents()
			if _, left := got.Elements[id]; left || !slices.Equal(got.Settings.PageOrder, []document.PageID{"page2"}) {
				t.Errorf("ページを削除した後 = %+v", got)
			}
			undone, err := patch.Undo(changed)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(undone.Contents(), contents) {
				t.Errorf("1 回取り消した後 = %+v", undone.Contents())
			}
		})
	}
}

func TestDuplicatedPageRenewsIDsAndRetargetsInnerLinks(t *testing.T) {
	contents := sample()
	contents.Elements["other"] = document.Element{Attributes: frame("別のページ")}
	contents.Pages["page2"] = document.Page{Name: "部品", Children: []document.ElementID{"other", "root"}}
	contents.Elements["title"] = document.Element{Attributes: attributes(contents, "title", func(a *document.Attributes) { a.Click = goTo("other") })}
	contents.Pages["page1"] = document.Page{Name: "画面", Mode: document.Dark, Children: append(contents.Pages["page1"].Children, "button")}

	got := apply(t, contents, document.DuplicatePage{ID: "page1", As: "copy", Name: "画面の控え"})

	if want := []document.PageID{"page1", "copy", "page2"}; !slices.Equal(got.Settings.PageOrder, want) {
		t.Errorf("ページの順番 = %v, want %v", got.Settings.PageOrder, want)
	}
	copied := got.Pages["copy"]
	if copied.Name != "画面の控え" || copied.Mode != document.Dark {
		t.Errorf("複製したページ = %+v", copied)
	}
	ids := map[document.ElementID]document.ElementID{}
	var pair func(originals, copies []document.ElementID)
	pair = func(originals, copies []document.ElementID) {
		if len(originals) != len(copies) {
			t.Fatalf("複製の子 = %v, 元の子 = %v", copies, originals)
		}
		for i, original := range originals {
			if _, used := contents.Elements[copies[i]]; used {
				t.Errorf("%s の複製の識別子 %s は、前からある", original, copies[i])
			}
			ids[original] = copies[i]
			pair(contents.Elements[original].Children, got.Elements[copies[i]].Children)
		}
	}
	pair(contents.Pages["page1"].Children, copied.Children)
	if len(ids) != 8 || len(got.Elements) != len(contents.Elements)+8 {
		t.Errorf("要素は %d 個、増えたのは %d 個, want 8", len(ids), len(got.Elements)-len(contents.Elements))
	}
	links := map[document.ElementID]document.Action{"open": goTo(ids["detail"]), "home": goTo(ids["list"]), "title": goTo("other")}
	for original, id := range ids {
		want := contents.Elements[original].Attributes
		if link, linked := links[original]; linked {
			want.Click = link
		}
		if !reflect.DeepEqual(got.Elements[id].Attributes, want) {
			t.Errorf("%s の複製 = %+v, want %+v", original, got.Elements[id].Attributes, want)
		}
	}

	delete(got.Pages, "copy")
	for _, id := range ids {
		delete(got.Elements, id)
	}
	got.Settings.PageOrder = contents.Settings.PageOrder
	if !reflect.DeepEqual(got, contents) {
		t.Errorf("複製のほかも変わった:\n%+v\nwant\n%+v", got, contents)
	}
}

func TestInvalidPageOperationsAreRefused(t *testing.T) {
	linked := sample()
	linked.Elements["button"] = document.Element{Attributes: attributes(linked, "button", func(a *document.Attributes) { a.Click = goTo("detail") })}
	for name, test := range map[string]struct {
		contents  document.Contents
		before    []document.Operation
		operation document.Operation
		reason    error
	}{
		"使用中の識別子での追加":              {sample(), nil, document.CreatePage{ID: "page2"}, document.ErrDuplicateID},
		"使用中の識別子での複製":              {sample(), nil, document.DuplicatePage{ID: "page1", As: "page2"}, document.ErrDuplicateID},
		"空の識別子での追加":                {sample(), nil, document.CreatePage{}, document.ErrValue},
		"ないページの名前の変更":              {sample(), nil, document.RenamePage{ID: "missing"}, document.ErrNotFound},
		"ないページの移動":                 {sample(), nil, document.MovePage{ID: "missing"}, document.ErrNotFound},
		"ないページの複製":                 {sample(), nil, document.DuplicatePage{ID: "missing", As: "new"}, document.ErrNotFound},
		"ないページの削除":                 {sample(), nil, document.DeletePage{ID: "missing"}, document.ErrNotFound},
		"先頭より上への移動":                {sample(), nil, document.MovePage{ID: "page1", Index: -1}, document.ErrStructure},
		"末尾より下への移動":                {sample(), nil, document.MovePage{ID: "page2", Index: 2}, document.ErrStructure},
		"最後の 1 ページの削除":             {sample(), []document.Operation{document.DeletePage{ID: "page1"}}, document.DeletePage{ID: "page2"}, document.ErrStructure},
		"別のページから遷移するフレームがあるページの削除": {linked, nil, document.DeletePage{ID: "page1"}, document.ErrReference},
		"別のページで使う原本があるページの削除":      {layers(), nil, document.DeletePage{ID: "parts"}, document.ErrReference},
	} {
		t.Run(name, func(t *testing.T) {
			refuse(t, test.contents, test.reason, len(test.before), append(test.before, test.operation)...)
		})
	}
}
