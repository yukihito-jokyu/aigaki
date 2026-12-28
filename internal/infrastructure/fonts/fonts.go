package fonts

import (
	"cmp"
	"encoding/binary"
	"encoding/json/v2"
	"io"
	"net/http"
	"slices"
	"strings"
)

type Face struct {
	Name   string  `json:"name"`
	Family string  `json:"family"`
	Style  string  `json:"style"`
	Weight float64 `json:"weight"`
	Italic bool    `json:"italic"`
}

var excluded = []string{"hvgl", "fvar"}

func Handler() http.Handler {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /system-fonts", func(w http.ResponseWriter, r *http.Request) {
		var list []Face
		add := func(faces []face) {
			for _, face := range usable(faces) {
				list = append(list, face.Face)
			}
		}
		if names := r.URL.Query()["name"]; len(names) > 0 {
			for _, name := range names {
				named(name, add)
			}
		} else {
			installed(add)
		}
		w.Header().Set("Content-Type", "application/json")
		json.MarshalWrite(w, list)
	})
	routes.HandleFunc("GET /system-fonts/{name}", func(w http.ResponseWriter, r *http.Request) {
		named(r.PathValue("name"), func(faces []face) {
			if faces = usable(faces); len(faces) == 0 {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "font/sfnt")
			w.Header().Set("Cache-Control", "no-store")
			faces[0].read(faces[0].tables, func(tables []table) { send(w, tables) })
		})
	})
	return routes
}

func usable(faces []face) []face {
	faces = slices.DeleteFunc(faces, func(f face) bool {
		return f.Name == "" || f.path == "" || !f.unicode || slices.ContainsFunc(excluded, func(tag string) bool { return slices.Contains(f.tables, tag) })
	})
	slices.SortFunc(faces, func(a, b face) int {
		return cmp.Or(strings.Compare(a.Name, b.Name), strings.Compare(a.path, b.path))
	})
	faces = slices.CompactFunc(faces, func(a, b face) bool { return a.Name == b.Name })
	slices.SortStableFunc(faces, func(a, b face) int {
		return cmp.Or(strings.Compare(a.Family, b.Family), cmp.Compare(a.Weight, b.Weight), cmp.Compare(a.class, b.class), strings.Compare(a.Style, b.Style))
	})
	return faces
}

func mapsUnicode(cmap []byte) bool {
	be := binary.BigEndian
	for at := 4; at+8 <= len(cmap) && at < 4+8*int(be.Uint16(cmap[2:])); at += 8 {
		platform, encoding := be.Uint16(cmap[at:]), be.Uint16(cmap[at+2:])
		if platform == 0 || platform == 3 && (encoding == 1 || encoding == 10) {
			return true
		}
	}
	return false
}

func send(w io.Writer, tables []table) {
	slices.SortFunc(tables, func(a, b table) int { return strings.Compare(a.tag, b.tag) })
	version := uint32(0x00010000)
	if slices.ContainsFunc(tables, func(t table) bool { return t.tag == "CFF " || t.tag == "CFF2" }) {
		version = 0x4f54544f
	}
	power, exponent := 1, 0
	for power*2 <= len(tables) {
		power, exponent = power*2, exponent+1
	}
	at := 12 + 16*len(tables)
	be := binary.BigEndian
	head := make([]byte, 0, at)
	head = be.AppendUint32(head, version)
	head = be.AppendUint16(head, uint16(len(tables)))
	head = be.AppendUint16(head, uint16(16*power))
	head = be.AppendUint16(head, uint16(exponent))
	head = be.AppendUint16(head, uint16(16*(len(tables)-power)))
	for _, table := range tables {
		whole := len(table.data) &^ 3
		sum := be.Uint32(append(slices.Clone(table.data[whole:]), 0, 0, 0, 0))
		for i := 0; i < whole; i += 4 {
			sum += be.Uint32(table.data[i:])
		}
		head = append(head, table.tag...)
		head = be.AppendUint32(head, sum)
		head = be.AppendUint32(head, uint32(at))
		head = be.AppendUint32(head, uint32(len(table.data)))
		at += len(table.data) + padding(table)
	}
	w.Write(head)
	for _, table := range tables {
		w.Write(table.data)
		w.Write(make([]byte, padding(table)))
	}
}

func padding(t table) int {
	return -len(t.data) & 3
}
