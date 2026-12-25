package fonts

import (
	"cmp"
	"encoding/binary"
	"encoding/json/v2"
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
	routes.HandleFunc("GET /system-fonts", func(w http.ResponseWriter, _ *http.Request) {
		var list []Face
		installed(func(faces []face) {
			for _, face := range usable(faces) {
				list = append(list, face.Face)
			}
		})
		w.Header().Set("Content-Type", "application/json")
		json.MarshalWrite(w, list)
	})
	routes.HandleFunc("GET /system-fonts/{name}", func(w http.ResponseWriter, r *http.Request) {
		var tables []table
		named(r.PathValue("name"), func(faces []face) {
			if faces = usable(faces); len(faces) > 0 {
				tables = faces[0].copied()
			}
		})
		if len(tables) == 0 {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "font/sfnt")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(assemble(tables))
	})
	return routes
}

func usable(faces []face) []face {
	faces = slices.DeleteFunc(faces, func(f face) bool {
		return f.Name == "" || f.path == "" || slices.ContainsFunc(excluded, func(tag string) bool { return slices.Contains(f.tables, tag) })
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

func assemble(tables []table) []byte {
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
	size := at
	for _, table := range tables {
		size += padded(len(table.data))
	}
	be := binary.BigEndian
	head := make([]byte, 0, size)
	head = be.AppendUint32(head, version)
	head = be.AppendUint16(head, uint16(len(tables)))
	head = be.AppendUint16(head, uint16(16*power))
	head = be.AppendUint16(head, uint16(exponent))
	head = be.AppendUint16(head, uint16(16*(len(tables)-power)))
	body := head[at:size]
	for _, table := range tables {
		stored := body[:padded(len(table.data))]
		copy(stored, table.data)
		var sum uint32
		for i := 0; i < len(stored); i += 4 {
			sum += be.Uint32(stored[i:])
		}
		head = append(head, table.tag...)
		head = be.AppendUint32(head, sum)
		head = be.AppendUint32(head, uint32(at))
		head = be.AppendUint32(head, uint32(len(table.data)))
		at, body = at+len(stored), body[len(stored):]
	}
	return head[:size]
}

func padded(size int) int {
	return (size + 3) &^ 3
}
