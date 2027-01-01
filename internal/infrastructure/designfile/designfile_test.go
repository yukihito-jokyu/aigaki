package designfile_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/session"
)

func openFile(s *session.Session, path string) (session.Snapshot, error) {
	read, err := opened(path, designfile.Read)
	if err != nil {
		return session.Snapshot{}, err
	}
	return s.Open(read.Document.Contents(), read.Revision)
}

func TestPagesStayEditableAfterReopening(t *testing.T) {
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	edit := func(s *session.Session, base int, id document.ElementID, text string) session.Snapshot {
		t.Helper()
		now, err := s.Get("file")
		if err != nil {
			t.Fatal(err)
		}
		attributes := now.Document.Contents().Elements[id].Attributes
		content := attributes.Content.(document.Text)
		content.Text = text
		attributes.Content = content
		edited, err := s.Apply("file", base, document.UpdateElement{ID: id, Attributes: attributes})
		if err != nil {
			t.Fatal(err)
		}
		return edited
	}
	s := session.New(func(session.Change) {})
	if _, err := s.Open(contents, 0); err != nil {
		t.Fatal(err)
	}
	write(t, path, edit(s, 0, "title2", "設定を変えた"), originals)

	s = session.New(func(session.Change) {})
	reopened, err := openFile(s, path)
	if err != nil {
		t.Fatal(err)
	}
	got := reopened.Document.Contents()
	if reopened.Revision != 1 || !slices.Equal(got.Settings.PageOrder, []document.PageID{"page2", "page1"}) || got.Pages["page2"].Name != "ログイン" || got.Pages["page1"].Name != "設定" {
		t.Errorf("番号、ページの名前、順序のどれかが違う: %d %+v %+v", reopened.Revision, got.Settings, got.Pages)
	}
	if login, settings := got.Elements["title1"].Content.(document.Text).Text, got.Elements["title2"].Content.(document.Text).Text; login != "ログイン" || settings != "設定を変えた" {
		t.Errorf("見出し = %q、%q", login, settings)
	}
	edit(s, 1, "title1", "ログインも変えた")
	last := edit(s, 2, "title2", "もう一度変えた")
	write(t, path, last, nil)
	holds(t, path, last, originals)
}

func TestRandomDocumentsSurviveSaving(t *testing.T) {
	t.Parallel()
	var elements, assets, components int
	for seed := range uint64(80) {
		contents, originals := random(seed)
		elements, assets, components = elements+len(contents.Elements), assets+len(contents.Assets), components+len(contents.Components)
		folder := t.TempDir()
		path, fresh := filepath.Join(folder, "file.aigaki"), filepath.Join(folder, "fresh.aigaki")
		first := snapshot(t, contents, int(seed))
		write(t, path, first, originals)
		holds(t, path, first, originals)

		for id, page := range contents.Pages {
			page.Name += "後"
			contents.Pages[id] = page
			break
		}
		second := snapshot(t, contents, int(seed)+1)
		write(t, path, second, nil)
		holds(t, path, second, originals)
		write(t, fresh, second, originals)
		over, whole := unpack(t, path), unpack(t, fresh)
		for i := range whole {
			if over[i].header.Name != whole[i].header.Name || i > 0 && !bytes.Equal(over[i].content, whole[i].content) {
				t.Fatalf("種 %d: 上書きした %q が、新しく書いたものと違う", seed, whole[i].header.Name)
			}
		}
	}
	if elements < 500 || assets < 40 || components < 40 {
		t.Errorf("要素 %d、画像 %d、部品 %d では少なすぎる", elements, assets, components)
	}
}

func removeShapes(contents document.Contents, ids ...document.ElementID) {
	group := contents.Elements["group"]
	group.Children = slices.DeleteFunc(group.Children, func(id document.ElementID) bool { return slices.Contains(ids, id) })
	contents.Elements["group"] = group
	for _, id := range ids {
		delete(contents.Elements, id)
	}
}

func withoutLayouts(contents document.Contents) {
	settings, title := contents.Elements["settings"], contents.Elements["title2"]
	settings.WidthBy, settings.HeightBy, title.WidthBy = document.Fixed, document.Fixed, document.Fixed
	settings.Content = document.Frame{Mode: document.Light}
	contents.Elements["settings"], contents.Elements["title2"] = settings, title
}

func withoutImageNames(contents document.Contents) {
	photo := contents.Elements["photo1"]
	photo.Content = document.Image{Asset: "png"}
	contents.Elements["photo1"] = photo
}

func TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne(t *testing.T) {
	contents, originals := sample()
	removeShapes(contents, "straight", "curved", "ring")
	withoutLayouts(contents)
	withoutImageNames(contents)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 2), originals)
	for _, e := range unpack(t, path) {
		if strings.Contains(string(e.content), `"file":`) {
			t.Errorf("%s に、画像の名前がないときも項目が残る", e.header.Name)
		}
	}
	holds(t, path, snapshot(t, contents, 2), originals)

	group := contents.Elements["group"]
	group.Children = []document.ElementID{"photo1", "photo2", "open"}
	contents.Elements["group"] = group
	for _, id := range []document.ElementID{"circle", "rule", "star", "badge"} {
		delete(contents.Elements, id)
	}
	open := contents.Elements["open"]
	open.Children = nil
	shape := open.Content.(document.Rectangle)
	shape.Stroke, shape.Opacity = nil, 100
	open.Content = shape
	contents.Elements["open"] = open
	title := contents.Elements["title1"]
	title.Content = document.Text{Text: "ログイン", FontSize: document.Direct(16.0)}
	contents.Elements["title1"] = title
	write(t, path, snapshot(t, contents, 3), originals)
	entries := unpack(t, path)
	for _, e := range entries {
		for _, added := range []string{`"opacity":100`, `"font"`, `"lineHeight"`, `"align"`, `"autoWidth"`, `"widthBy"`, `"heightBy"`, `"layout"`} {
			if strings.Contains(string(e.content), added) {
				t.Errorf("%s に、省くはずの %s がある", e.header.Name, added)
			}
		}
	}
	savesInTheNewVersion(t, path, 1, contents, originals)
}

func TestFilesOfTheSecondVersionOpenAndAreSavedInTheNewOne(t *testing.T) {
	contents, originals := sample()
	removeShapes(contents, "straight", "curved", "ring")
	withoutLayouts(contents)
	withoutImageNames(contents)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 3), originals)
	for _, e := range unpack(t, path) {
		for _, added := range []string{"path", "file", "widthBy", "heightBy", "layout"} {
			if strings.Contains(string(e.content), `"`+added+`":`) {
				t.Errorf("%s に、版 2 にない項目 %s がある", e.header.Name, added)
			}
		}
	}
	savesInTheNewVersion(t, path, 2, contents, originals)
}

func TestFilesOfTheThirdVersionWithOnlyPathsOpenAndKeepTheVersion(t *testing.T) {
	contents, originals := sample()
	removeShapes(contents, "ring")
	withoutLayouts(contents)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 3), originals)
	savesInTheNewVersion(t, path, 3, contents, originals)
}

func TestFilesOfTheThirdVersionWithoutScrollingWrappingOrGridsOpenAndKeepTheVersion(t *testing.T) {
	contents, originals := sample()
	removeShapes(contents, "ring")
	settings := contents.Elements["settings"]
	frame := settings.Content.(document.Frame)
	frame.Scroll = document.NoScroll
	settings.Content = frame
	contents.Elements["settings"] = settings
	frame.Layout.Direction, frame.Layout.Wrap, frame.Layout.Columns, frame.Layout.RowGap = document.Horizontal, false, 0, document.Value[float64]{}
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 3), originals)
	for _, e := range unpack(t, path) {
		for _, added := range []string{"scroll", "wrap", "columns", "rowGap", "combined"} {
			if strings.Contains(string(e.content), `"`+added+`":`) {
				t.Errorf("%s に、使わないときは省くはずの %s がある", e.header.Name, added)
			}
		}
	}
	savesInTheNewVersion(t, path, 3, contents, originals)
}

func TestFilesWithoutComponentsOpenAndAreSavedInTheSameForm(t *testing.T) {
	contents, originals := sample()
	contents.Components = map[document.ComponentID]document.Component{}
	contents.Pages["page1"] = document.Page{Name: "設定", Mode: document.Dark, Children: []document.ElementID{"settings"}}
	contents.Pages["page2"] = document.Page{Name: "ログイン", Children: []document.ElementID{"login"}}
	for _, id := range []document.ElementID{"button", "normal", "panel", "note", "label", "disabled"} {
		delete(contents.Elements, id)
	}
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 3), originals)
	if at := slices.IndexFunc(unpack(t, path), func(e entry) bool { return e.header.Name == "components.json" }); string(unpack(t, path)[at].content) != "{}" {
		t.Errorf("components.json = %s, want {}", unpack(t, path)[at].content)
	}
	savesInTheNewVersion(t, path, 3, contents, originals)
}

func savesInTheNewVersion(t *testing.T, path string, version int, contents document.Contents, originals images) {
	t.Helper()
	pack(t, path, replaceIn("manifest.json", `"formatVersion":3`, fmt.Sprintf(`"formatVersion":%d`, version))(unpack(t, path)))
	holds(t, path, snapshot(t, contents, 3), originals)

	edited, _ := sample()
	write(t, path, snapshot(t, edited, 4), originals)
	holds(t, path, snapshot(t, edited, 4), originals)
	if manifest := unpack(t, path)[0]; !strings.Contains(string(manifest.content), `"formatVersion":3`) {
		t.Errorf("保存し直した manifest.json = %s, want 版 3", manifest.content)
	}
}

func TestOnlyChangedFilesAreRewritten(t *testing.T) {
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 1), originals)
	before := unpack(t, path)
	for i := range before {
		before[i].header.Comment = "写した"
	}
	pack(t, path, before)

	page := contents.Pages["page1"]
	page.Name = "変えたページ"
	contents.Pages["page1"] = page
	write(t, path, snapshot(t, contents, 2), nil)
	var rewritten []string
	for _, e := range unpack(t, path) {
		if e.header.Comment == "" {
			rewritten = append(rewritten, e.header.Name)
		}
	}
	if want := []string{"manifest.json", "pages/page1.json"}; !slices.Equal(rewritten, want) {
		t.Errorf("新しく書いたファイル = %v, want %v", rewritten, want)
	}
}

func TestImagesOutliveTheirOriginals(t *testing.T) {
	contents, originals := sample()
	source, folder := t.TempDir(), t.TempDir()
	for id, content := range originals {
		if err := os.WriteFile(filepath.Join(source, string(id)), content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	fromDisk := func(id document.AssetID) (io.ReadCloser, error) { return os.Open(filepath.Join(source, string(id))) }
	path := filepath.Join(folder, "file.aigaki")
	version := snapshot(t, contents, 3)
	if err := designfile.Write(path, version, fromDisk); err != nil {
		t.Fatal(err)
	}
	for _, e := range unpack(t, path) {
		if strings.HasPrefix(e.header.Name, "assets/") != (e.header.Method == zip.Store) {
			t.Errorf("%s の圧縮方式 = %d", e.header.Name, e.header.Method)
		}
	}
	if err := os.RemoveAll(source); err != nil {
		t.Fatal(err)
	}
	moved := filepath.Join(t.TempDir(), "移した.aigaki")
	if err := os.Rename(path, moved); err != nil {
		t.Fatal(err)
	}
	holds(t, moved, version, originals)

	version.Revision++
	if err := designfile.Write(moved, version, fromDisk); err != nil {
		t.Fatal(err)
	}
	holds(t, moved, version, originals)
}

func TestFontsAreKeptOnlyByName(t *testing.T) {
	contents, originals := sample()
	title := contents.Elements["title2"]
	title.Content = document.Text{Text: "設定", FontSize: document.Direct(16.0), Font: "NoSuchFont-Regular"}
	contents.Elements["title2"] = title
	path := filepath.Join(t.TempDir(), "file.aigaki")
	version := snapshot(t, contents, 1)
	write(t, path, version, originals)
	holds(t, path, version, originals)

	var names []string
	for _, e := range unpack(t, path) {
		names = append(names, e.header.Name)
	}
	slices.Sort(names)
	if want := []string{"assets/jpeg.jpeg", "assets/png.png", "components.json", "document.json", "manifest.json", "pages/page1.json", "pages/page2.json", "variables.json"}; !slices.Equal(names, want) {
		t.Errorf("ZIP に入ったファイル = %q, want %q", names, want)
	}
}

func replaceIn(name, old, new string) func([]entry) []entry {
	return func(entries []entry) []entry {
		for i, e := range entries {
			if e.header.Name == name {
				if !bytes.Contains(e.content, []byte(old)) {
					panic(fmt.Sprintf("%s に %s がない: %s", name, old, e.content))
				}
				entries[i].content = bytes.Replace(e.content, []byte(old), []byte(new), 1)
			}
		}
		return entries
	}
}

func without(name string) func([]entry) []entry {
	return func(entries []entry) []entry {
		return slices.DeleteFunc(entries, func(e entry) bool { return e.header.Name == name })
	}
}

func with(name string, content []byte) func([]entry) []entry {
	return func(entries []entry) []entry {
		return append(entries, entry{zip.FileHeader{Name: name, Method: zip.Deflate}, content})
	}
}

func TestBrokenFilesAreRefused(t *testing.T) {
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 7), originals)
	valid := unpack(t, path)

	s := session.New(func(session.Change) {})
	editing := contents
	editing.ID = "editing"
	if _, err := s.Open(editing, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Apply("editing", 0, document.DeleteElements{IDs: []document.ElementID{"title1"}}); err != nil {
		t.Fatal(err)
	}
	before := s.List()

	const (
		page1 = "pages/page1.json"
		page2 = "pages/page2.json"
	)
	newer := replaceIn("manifest.json", `"formatVersion":3`, `"formatVersion":4,"後の版の項目":{}`)
	for _, c := range []struct {
		name   string
		damage func([]entry) []entry
		reason string
	}{
		{"新しい版", func(e []entry) []entry { return with("後の版のファイル", nil)(newer(e)) }, designfile.ErrVersion.Error()},
		{"版がない", replaceIn("manifest.json", `"formatVersion":3,`, ``), designfile.ErrVersion.Error()},
		{"負の番号", replaceIn("manifest.json", `"revision":7`, `"revision":-1`), session.ErrRevision.Error()},
		{"int の上限の番号", replaceIn("manifest.json", `"revision":7`, fmt.Sprintf(`"revision":%d`, math.MaxInt)), session.ErrRevision.Error()},
		{"int の上限の 1 つ前の番号", replaceIn("manifest.json", `"revision":7`, fmt.Sprintf(`"revision":%d`, math.MaxInt-1)), session.ErrRevision.Error()},
		{"int を超える番号", replaceIn("manifest.json", `"revision":7`, `"revision":9223372036854775808`), "manifest.json"},
		{"番号がない", replaceIn("manifest.json", `"revision":7,`, ``), "必須の項目がない"},
		{"ファイルの識別子がない", replaceIn("manifest.json", `"fileId":"file"`, `"fileId":""`), "ファイルの識別子"},
		{"必須項目の一覧の欠け", replaceIn("manifest.json", `"document.json",`, ``), "必須の項目がない"},
		{"manifest.json がない", without("manifest.json"), `"manifest.json" がありません`},
		{"document.json がない", without("document.json"), `"document.json" がありません`},
		{"components.json がない", without("components.json"), `"components.json" がありません`},
		{"variables.json がない", without("variables.json"), `"variables.json" がありません`},
		{"ページのファイルがない", without(page1), `"pages/page1.json" がありません`},
		{"画像のファイルがない", without("assets/png.png"), `"assets/png.png" がありません`},
		{"要素の項目がない", replaceIn(page1, `"x":1.5,`, ``), "必須の項目がない"},
		{"値が null", replaceIn(page1, `"x":1.5`, `"x":null`), "必須の項目がない"},
		{"知らない項目", replaceIn(page1, `"x":1.5`, `"x":1.5,"影":1`), "影"},
		{"同じ項目が 2 つ", replaceIn(page1, `"x":1.5`, `"x":1.5,"x":2`), "duplicate"},
		{"型が違う", replaceIn(page1, `"x":1.5`, `"x":"1.5"`), page1},
		{"色の形が違う", replaceIn("variables.json", `"#ff0000ff"`, `"#FF0000FF"`), "必須の項目がない"},
		{"色でない文字列", replaceIn("variables.json", `"#ff0000ff"`, `"赤"`), "variables.json"},
		{"種類が 2 つある", replaceIn(page1, `"frame":{`, `"group":{},"frame":{`), "必須の項目がない"},
		{"種類がない", replaceIn(page1, `"text":{"text":"設定","color":{"direct":"#00000000"},"fontSize":{"direct":16}}`, `"children":[]`), document.ErrType.Error()},
		{"直線の線がない", replaceIn(page2, `"line":{"stroke":{"color":{"variable":"brand"},"width":1.5},`, `"line":{`), "必須の項目がない"},
		{"角の数がない", replaceIn(page2, `,"sides":5`, ``), document.ErrValue.Error()},
		{"パスの点がない", replaceIn(page2, `"points":[{"x":0,"y":0,"smooth":false},{"x":2.5,"y":4,"smooth":false}]`, `"points":[]`), document.ErrValue.Error()},
		{"なめらかかどうかがない", replaceIn(page2, `"y":4,"smooth":false}`, `"y":4}`), "必須の項目がない"},
		{"閉じているかがない", replaceIn(page2, `"closed":false,`, ``), "必須の項目がない"},
		{"線の色がない", replaceIn(page2, `"ellipse":{"stroke":{"color":{"direct":"#ff000080"},`, `"ellipse":{"stroke":{`), "必須の項目がない"},
		{"合わせた形の輪郭がない", replaceIn(page2, `"y":1,"smooth":false}]],"drawn"`, `"y":1,"smooth":false}],[]],"drawn"`), document.ErrValue.Error()},
		{"合わせたときの大きさがない", replaceIn(page2, `"drawn":{"width":390,"height":400},`, ``), document.ErrValue.Error()},
		{"元の図形の種類がない", replaceIn(page2, `"front":{"name":"丸","x":0,"y":0,"width":3,"height":4,"ellipse":{"fill":{"variable":"brand"},"opacity":0}}`, `"front":{"name":"丸","x":0,"y":0,"width":3,"height":4}`), document.ErrType.Error()},
		{"元の図形に動作がある", replaceIn(page2, `"front":{"name":"丸",`, `"front":{"name":"丸","click":{},`), "click"},
		{"JSON の途中で終わる", replaceIn(page1, `"children":[`, ``), page1},
		{"UTF-8 でない文字列", replaceIn("document.json", `注文画面`, "\xff"), "UTF-8"},
		{"別のページと同じ識別子の要素", replaceIn(page1, `"id":"title2"`, `"id":"title1"`), document.ErrDuplicateID.Error()},
		{"共通部品と同じ識別子の要素", replaceIn(page1, `"id":"title2"`, `"id":"label"`), document.ErrDuplicateID.Error()},
		{"自分の子孫に自分がいる", replaceIn(page1, `"id":"title2"`, `"id":"settings"`), document.ErrDuplicateID.Error()},
		{"同じページが 2 つ", replaceIn("document.json", `["page2","page1"]`, `["page2","page1","page1"]`), document.ErrDuplicateID.Error()},
		{"空のページが 2 つ", func(e []entry) []entry {
			e = replaceIn("document.json", `["page2","page1"]`, `["page2","page1","空","空"]`)(e)
			return with("pages/%E7%A9%BA.json", []byte(`{"name":"","children":[]}`))(e)
		}, document.ErrDuplicateID.Error()},
		{"色と数値の変数の識別子の重複", replaceIn("variables.json", `"radius":{`, `"brand":{`), document.ErrDuplicateID.Error()},
		{"共通部品の識別子の重複", replaceIn("components.json", `{"button":{`, `{"button":{"axes":[],"variants":[]},"button":{`), "duplicate"},
		{"数値の変数の識別子の重複", replaceIn("variables.json", `"numbers":{`, `"numbers":{"radius":{"name":"","light":1,"dark":1},`), "duplicate"},
		{"遷移先がない", replaceIn(page2, `"frame":"settings"`, `"frame":"なし"`), document.ErrReference.Error()},
		{"長すぎる遷移の時間", replaceIn(page2, `"durationNs":300000000`, `"durationNs":10000000001`), document.ErrValue.Error()},
		{"負の遷移の時間", replaceIn(page2, `"durationNs":300000000`, `"durationNs":-1`), document.ErrValue.Error()},
		{"知らないスクロールの向き", replaceIn(page1, `"scroll":"vertical"`, `"scroll":"both"`), document.ErrValue.Error()},
		{"変数がない", replaceIn(page2, `"variable":"radius"`, `"variable":"なし"`), document.ErrReference.Error()},
		{"画像の参照先がない", replaceIn(page2, `"asset":"png"`, `"asset":"なし"`), document.ErrReference.Error()},
		{"部品がない", replaceIn(page2, `"component":"button"`, `"component":"なし"`), document.ErrReference.Error()},
		{"原本がない", replaceIn("components.json", `"root":"normal"`, `"root":"なし"`), document.ErrReference.Error()},
		{"原本の中身を共通部品に書いた、前の形", func(e []entry) []entry {
			e = replaceIn("components.json", `"axes":`, `"name":"ボタン","axes":`)(e)
			return replaceIn("components.json", `"root":"normal"`, `"root":{"id":"normal","name":"","x":0,"y":0,"width":0,"height":0,"group":{}}`)(e)
		}, "components.json"},
		{"負の大きさ", replaceIn(page1, `"width":390`, `"width":-390`), document.ErrValue.Error()},
		{"フォルダの外を指す名前", with("../外.json", nil), `"../外.json" は、この形式にないファイルです`},
		{"絶対パスの名前", with("/tmp/外", nil), "この形式にないファイルです"},
		{"一覧にない画像", func(e []entry) []entry {
			return append(e, entry{zip.FileHeader{Name: "assets/ほか.png"}, nil})
		}, "この形式にないファイルです"},
		{"圧縮された画像", func(e []entry) []entry {
			return with("assets/png.png", originals["png"])(without("assets/png.png")(e))
		}, "圧縮されています"},
		{"フォルダの項目", func(e []entry) []entry {
			return append(e, entry{zip.FileHeader{Name: "assets/"}, nil})
		}, "この形式にないファイルです"},
		{"同じ名前のファイルが 2 つ", with(page1, []byte(`{}`)), `"pages/page1.json" が 2 つあります`},
		{"展開すると大きすぎるページ", func(e []entry) []entry {
			return with(page1, append([]byte(`{}`), bytes.Repeat([]byte(" "), 64<<20)...))(without(page1)(e))
		}, "64 MB を超えています"},
		{"合わせると大きすぎる", func(e []entry) []entry {
			half := bytes.Repeat([]byte(" "), 40<<20)
			return with("a", half)(with("b", half)(e))
		}, "64 MB を超えています"},
		{"展開すると大きすぎる manifest.json", func(e []entry) []entry {
			return with("manifest.json", bytes.Repeat([]byte(" "), 64<<20+1))(without("manifest.json")(e))
		}, "64 MB を超えています"},
	} {
		t.Run(c.name, func(t *testing.T) {
			broken := filepath.Join(t.TempDir(), "file.aigaki")
			pack(t, broken, c.damage(slices.Clone(valid)))
			_, err := openFile(s, broken)
			if err == nil || !strings.Contains(err.Error(), c.reason) {
				t.Errorf("理由 = %v, want %q", err, c.reason)
			}
			if !reflect.DeepEqual(s.List(), before) {
				t.Error("編集中の文書が変わった")
			}
		})
	}
	pack(t, path, valid)
	if _, err := openFile(s, path); err != nil {
		t.Errorf("変えずに詰め直したファイル = %v", err)
	}
}

func TestRepeatedPagesAreNotUnpackedRepeatedly(t *testing.T) {
	const size, repeats = 4 << 20, 50
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 1), originals)
	entries := replaceIn("document.json", `["page2","page1"]`, `["page2","page1"`+strings.Repeat(`,"空"`, repeats)+`]`)(unpack(t, path))
	page := append([]byte(`{"name":"","children":[]}`), bytes.Repeat([]byte(" "), size)...)
	pack(t, path, with("pages/%E7%A9%BA.json", page)(entries))

	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	_, err := opened(path, designfile.Read)
	runtime.ReadMemStats(&after)
	if !errors.Is(err, document.ErrDuplicateID) {
		t.Errorf("同じページが並ぶファイル = %v", err)
	}
	if used := after.TotalAlloc - before.TotalAlloc; used > size*repeats/2 {
		t.Errorf("%d バイトのページを %d 回並べたファイルの読み込みで、%d バイトを確保した", size, repeats, used)
	}
}

func TestFilesSharingTheSameDataAreRefused(t *testing.T) {
	contents, originals := sample()
	originals["png"] = bytes.Repeat([]byte("画像"), 1<<18)
	path := filepath.Join(t.TempDir(), "file.aigaki")
	version := snapshot(t, contents, 1)
	write(t, path, version, originals)
	holds(t, path, version, originals)

	whole, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	// ZIP の一覧の 1 件は、CRC と大きさを 16 バイト目から、位置を 42 バイト目から、名前を 46 バイト目から持つ。
	listed := func(name string) []byte {
		at := bytes.LastIndex(whole, []byte(name)) - 46
		if !bytes.HasPrefix(whole[at:], []byte("PK\x01\x02")) {
			t.Fatalf("%s が一覧にない", name)
		}
		return whole[at : at+46]
	}
	png, jpeg := listed("assets/png.png"), listed("assets/jpeg.jpeg")
	copy(jpeg[16:28], png[16:28])
	copy(jpeg[42:46], png[42:46])
	if err := os.WriteFile(path, whole, 0o600); err != nil {
		t.Fatal(err)
	}
	if entries := unpack(t, path); !slices.ContainsFunc(entries, func(e entry) bool {
		return e.header.Name == "assets/jpeg.jpeg" && bytes.Equal(e.content, originals["png"])
	}) {
		t.Fatal("2 つの画像が同じデータを指していない")
	}
	const reason = "ファイルの大きさを超えています"
	if _, err := opened(path, designfile.Read); err == nil || !strings.Contains(err.Error(), reason) {
		t.Errorf("読み込み = %v", err)
	}
	if err := designfile.Write(path, version, originals.open); err == nil || !strings.Contains(err.Error(), reason) {
		t.Errorf("保存 = %v", err)
	}
	if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, whole) {
		t.Errorf("失敗した保存が本体を変えた: %v", err)
	}
}

func TestDamagedBytesNeverChangeTheDocument(t *testing.T) {
	t.Parallel()
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	version := snapshot(t, contents, 7)
	write(t, path, version, originals)
	whole, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	file, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	put := func(at int, content ...byte) {
		t.Helper()
		if _, err := file.WriteAt(content, int64(at)); err != nil {
			t.Fatal(err)
		}
	}
	for size := len(whole) - 1; size >= 0; size-- {
		if err := file.Truncate(int64(size)); err != nil {
			t.Fatal(err)
		}
		if _, err := opened(path, designfile.Read); err == nil {
			t.Fatalf("%d バイトのうち %d バイトで切れたファイルを読めた", len(whole), size)
		}
	}
	put(0, whole...)
	refused := 0
	for i, original := range whole {
		put(i, original^0xff)
		if _, err := opened(path, designfile.Read); err != nil {
			refused++
		} else {
			holds(t, path, version, originals)
		}
		put(i, original)
	}
	if refused < len(whole)/2 || refused == len(whole) {
		t.Errorf("1 バイト変えた %d 個のうち、%d 個を拒んだ。半分より少なければ違いを見逃し、全部なら壊したファイルを元に戻していない", len(whole), refused)
	}
	t.Logf("1 バイト変えた %d 個のうち、%d 個を拒み、残りは中身が同じだった", len(whole), refused)
}

func TestIdentifiersStayInsideTheirFolder(t *testing.T) {
	const outside = "../../out"
	contents, originals := sample()
	contents.Settings.PageOrder = append(contents.Settings.PageOrder, outside)
	contents.Pages[outside] = document.Page{}
	contents.Assets[outside] = document.Asset{Type: document.PNG, Width: 1, Height: 1}
	originals[outside] = []byte("画像")
	path := filepath.Join(t.TempDir(), "file.aigaki")
	version := snapshot(t, contents, 1)
	write(t, path, version, originals)
	holds(t, path, version, originals)
	var names []string
	for _, e := range unpack(t, path) {
		names = append(names, e.header.Name)
	}
	for _, want := range []string{"pages/..%2F..%2Fout.json", "assets/..%2F..%2Fout.png"} {
		if !slices.Contains(names, want) {
			t.Errorf("%s がない: %q", want, names)
		}
	}
}

func TestCompressedImageIsNotUnpacked(t *testing.T) {
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 1), originals)
	pack(t, path, with("assets/png.png", originals["png"])(without("assets/png.png")(unpack(t, path))))
	if content, err := image(path, "png", document.PNG); err == nil || !strings.Contains(err.Error(), "圧縮されています") {
		t.Errorf("圧縮された画像の読み込み = %d バイト, %v", len(content), err)
	}
}

type sparse struct{ *os.File }

func (s sparse) Write(b []byte) (int, error) {
	if len(b) < 1<<20 {
		return s.File.Write(b)
	}
	_, err := s.Seek(int64(len(b)), io.SeekCurrent)
	return len(b), err
}

func TestLargeImageIsNotRead(t *testing.T) {
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	write(t, path, snapshot(t, contents, 1), originals)
	entries := unpack(t, path)
	for size, want := range map[uint64]error{designfile.MostImageBytes: zip.ErrChecksum, designfile.MostImageBytes + 1: designfile.ErrImageBytes} {
		file, err := os.Create(path)
		if err != nil {
			t.Fatal(err)
		}
		to := zip.NewWriter(sparse{file})
		for _, e := range entries {
			if e.header.Name == "assets/png.png" {
				e.content = make([]byte, size)
			}
			length := uint64(len(e.content))
			w, err := to.CreateRaw(&zip.FileHeader{Name: e.header.Name, CRC32: e.header.CRC32, CompressedSize64: length, UncompressedSize64: length})
			if err == nil {
				_, err = w.Write(e.content)
			}
			if err != nil {
				t.Fatal(err)
			}
		}
		if err := errors.Join(to.Close(), file.Close()); err != nil {
			t.Fatal(err)
		}
		if _, err := opened(path, designfile.Read); !errors.Is(err, want) {
			t.Errorf("%d バイトの画像 = %v, want %v", size, err, want)
		}
	}
}

func corruptZeroCRC(t *testing.T, path string) {
	t.Helper()
	var packed bytes.Buffer
	w := zip.NewWriter(&packed)
	for _, e := range unpack(t, path) {
		size := uint64(len(e.content))
		header := &zip.FileHeader{Name: e.header.Name, CRC32: e.header.CRC32, CompressedSize64: size, UncompressedSize64: size}
		if bytes.Equal(e.content, zeroCRC) {
			e.content[0] ^= 1
		}
		to, err := w.CreateRaw(header)
		if err == nil {
			_, err = to.Write(e.content)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := errors.Join(w.Close(), os.WriteFile(path, packed.Bytes(), 0o600)); err != nil {
		t.Fatal(err)
	}
}

func TestDamageHiddenByZeroCRCIsFound(t *testing.T) {
	contents, originals := sample()
	path := filepath.Join(t.TempDir(), "file.aigaki")
	version := snapshot(t, contents, 7)
	write(t, path, version, originals)
	corruptZeroCRC(t, path)
	defer func() {
		if t.Failed() {
			t.Log("直し方: ZIP の中身は、internal/infrastructure/designfile/read.go の archive.content か archive.copy で読む。archive/zip は、データディスクリプタがなく CRC が 0 と書かれた項目の CRC を比べないので、zip.File の Open で最後まで読めても、壊れていないとは言えない。")
		}
	}()
	damaged, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := opened(path, designfile.Read); !errors.Is(err, zip.ErrChecksum) {
		t.Errorf("読み込み = %v", err)
	}
	if _, err := image(path, "jpeg", document.JPEG); !errors.Is(err, zip.ErrChecksum) {
		t.Errorf("画像の読み込み = %v", err)
	}
	version.Revision++
	if err := designfile.Write(path, version, originals.open); !errors.Is(err, zip.ErrChecksum) {
		t.Errorf("保存 = %v", err)
	}
	if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, damaged) {
		t.Errorf("失敗した保存が本体を変えた: %v", err)
	}
}
