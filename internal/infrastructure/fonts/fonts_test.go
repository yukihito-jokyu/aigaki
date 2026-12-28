package fonts

import (
	"bytes"
	"encoding/binary"
	"encoding/json/v2"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func get(t *testing.T, path string) (int, []byte) {
	t.Helper()
	response := httptest.NewRecorder()
	Handler().ServeHTTP(response, httptest.NewRequest("GET", path, nil))
	return response.Code, response.Body.Bytes()
}

func TestInstalledFontsAreOffered(t *testing.T) {
	code, body := get(t, "/system-fonts")
	var faces []Face
	if err := json.Unmarshal(body, &faces); code != http.StatusOK || err != nil {
		t.Fatalf("一覧 = %d, %v", code, err)
	}
	i := slices.IndexFunc(faces, func(f Face) bool { return f.Name == "HiraginoSans-W6" })
	if i < 0 {
		t.Fatalf("%d 書体の一覧に、macOS のヒラギノ角ゴシック W6 がない", len(faces))
	}
	if f := faces[i]; f.Family == "" || f.Style != "W6" || f.Weight <= 0 || f.Italic {
		t.Errorf("ヒラギノ角ゴシック W6 = %+v", f)
	}
	if i = slices.IndexFunc(faces, func(f Face) bool { return f.Name == "Helvetica-Oblique" }); i < 0 || !faces[i].Italic {
		t.Error("Helvetica Oblique が、斜体として一覧にない")
	}
}

func TestOnlyTheFontAskedForIsSent(t *testing.T) {
	code, body := get(t, "/system-fonts/HiraginoSans-W6")
	if code != http.StatusOK || !bytes.HasPrefix(body, []byte("OTTO")) {
		t.Errorf("ヒラギノ角ゴシック W6 = %d、先頭 %q", code, body[:min(len(body), 4)])
	}
	for kind, name := range map[string]string{
		"Mac にない書体":         "NoSuchFont-Regular",
		"別の書体に替わる名前":        ".SFNS-Regular",
		"PostScript 名でない名前": "Helvetica%20Bold",
		"UTF-8 でない名前":       "%FF",
	} {
		if code, _ := get(t, "/system-fonts/"+name); code != http.StatusNotFound {
			t.Errorf("%s = %d, want 404", kind, code)
		}
	}
}

func TestOnlyFontsThatCanBeDrawnAreFoundByName(t *testing.T) {
	code, body := get(t, "/system-fonts?name=NoSuchFont-Regular&name=HiraginoSans-W6&name=.SFNS-Regular&name=Skia-Regular&name=%FF&name=Helvetica")
	var faces []Face
	if err := json.Unmarshal(body, &faces); code != http.StatusOK || err != nil {
		t.Fatalf("名前で探した結果 = %d, %v", code, err)
	}
	var names []string
	for _, f := range faces {
		names = append(names, f.Name)
	}
	if want := []string{"HiraginoSans-W6", "Helvetica"}; !slices.Equal(names, want) {
		t.Errorf("見つかった書体 = %q, want %q", names, want)
	}
	if code, body := get(t, "/system-fonts?name=NoSuchFont-Regular"); code != http.StatusOK || string(body) != "[]" {
		t.Errorf("1 つもない = %d %s", code, body)
	}
}

func TestVariableFontsAreNotSentEvenIfAFileNamesThem(t *testing.T) {
	named("Skia-Regular", func(faces []face) {
		if !slices.ContainsFunc(faces, func(f face) bool { return f.Name == "Skia-Regular" && slices.Contains(f.tables, "fvar") }) {
			t.Fatal("macOS の可変書体 Skia が見つからない")
		}
	})
	if code, _ := get(t, "/system-fonts/Skia-Regular"); code != http.StatusNotFound {
		t.Errorf("可変書体 = %d, want 404", code)
	}
}

func TestSymbolFontsAreNeitherOfferedNorSent(t *testing.T) {
	_, list := get(t, "/system-fonts")
	for _, name := range []string{"Webdings", "Wingdings-Regular", "Wingdings2", "Wingdings3"} {
		named(name, func(faces []face) {
			if len(faces) == 0 {
				t.Fatalf("macOS の %s が見つからない", name)
			}
		})
		if code, _ := get(t, "/system-fonts/"+name); code != http.StatusNotFound || bytes.Contains(list, []byte(`"name":"`+name+`"`)) {
			t.Errorf("%s = %d, want 404 で、一覧にもない", name, code)
		}
	}
}

func TestFontsNeedACharacterMapForUnicode(t *testing.T) {
	cmap := func(kinds ...uint16) []byte {
		be := binary.BigEndian
		table := be.AppendUint16([]byte{0, 0}, uint16(len(kinds)/2))
		for i := 0; i < len(kinds); i += 2 {
			table = append(be.AppendUint16(be.AppendUint16(table, kinds[i]), kinds[i+1]), 0, 0, 0, 0)
		}
		return table
	}
	for kind, c := range map[string]struct {
		cmap []byte
		want bool
	}{
		"Unicode":            {cmap(0, 3), true},
		"Windows の Unicode":  {cmap(1, 0, 3, 1), true},
		"Windows の全 Unicode": {cmap(1, 0, 3, 10), true},
		"記号と Mac だけ":         {cmap(1, 0, 3, 0), false},
		"数より後ろの表は読まない":       {append(cmap(3, 0), cmap(0, 3)[4:]...), false},
		"数より短い表":             {cmap(3, 0, 3, 1)[:12], false},
		"空の表":                {nil, false},
	} {
		if got := mapsUnicode(c.cmap); got != c.want {
			t.Errorf("%s = %v, want %v", kind, got, c.want)
		}
	}
}

func TestUnreadableFontsAreNotOffered(t *testing.T) {
	font := func(name, family, style, path string, weight float64, class int, tables ...string) face {
		return face{Face: Face{Name: name, Family: family, Style: style, Weight: weight}, path: path, class: class, tables: tables, unicode: true}
	}
	got := usable([]face{
		font("B-Bold", "B", "Bold", "/b", 0.4, 700, "glyf"),
		font("B-Regular", "B", "Regular", "/b", 0, 400, "glyf"),
		font("B-Medium", "B", "Medium", "/b", 0, 500, "glyf"),
		font("B-Cond", "B", "Condensed", "/b", 0, 400, "glyf"),
		font("Outline", "PingFang", "Regular", "/1", 0, 400, "hvgl"),
		font("Outline", "PingFang", "Regular", "/3", 0, 400, "CFF "),
		font("Outline", "PingFang", "Light", "/2", 0, 400, "CFF "),
		font("Variable", "Skia", "Regular", "/s", 0, 400, "glyf", "fvar"),
		font("", "None", "Regular", "/n", 0, 400, "glyf"),
	})
	var names []string
	for _, f := range got {
		names = append(names, f.Name+f.path)
	}
	if want := []string{"B-Cond/b", "B-Regular/b", "B-Medium/b", "B-Bold/b", "Outline/2"}; !slices.Equal(names, want) {
		t.Errorf("使える書体 = %q, want %q", names, want)
	}
}

func TestTablesAreJoinedIntoOneFontFile(t *testing.T) {
	for kind, want := range map[string]uint32{"glyf": 0x00010000, "CFF ": 0x4f54544f} {
		stored := map[string][]byte{"name": {1, 2, 3, 4, 5}, kind: {6, 7}, "OS/2": {255, 255, 255, 255, 0, 0, 0, 1}}
		var tables []table
		for tag, data := range stored {
			tables = append(tables, table{tag, data})
		}
		var sent bytes.Buffer
		send(&sent, tables)
		font := sent.Bytes()
		be := binary.BigEndian
		if head := []uint16{be.Uint16(font[4:]), be.Uint16(font[6:]), be.Uint16(font[8:]), be.Uint16(font[10:])}; be.Uint32(font) != want || !slices.Equal(head, []uint16{3, 32, 1, 16}) {
			t.Errorf("%s の見出し = %x %d", kind, be.Uint32(font), head)
		}
		var order []string
		for i := range 3 {
			row := font[12+16*i:]
			tag, sum, at, size := string(row[:4]), be.Uint32(row[4:]), be.Uint32(row[8:]), be.Uint32(row[12:])
			order = append(order, tag)
			if !bytes.Equal(font[at:at+size], stored[tag]) || at%4 != 0 {
				t.Errorf("%s の %s = %v（位置 %d）", kind, tag, font[at:at+size], at)
			}
			if tag == "OS/2" && sum != 0 || tag == "name" && sum != 0x06020304 {
				t.Errorf("%s の検査値 = %#x", tag, sum)
			}
		}
		if len(font) != 12+16*3+8+4+8 {
			t.Errorf("%s の長さ = %d", kind, len(font))
		}
		if !slices.IsSorted(order) {
			t.Errorf("表の順番 = %q", order)
		}
	}
}
