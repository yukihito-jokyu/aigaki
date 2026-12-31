package document

import (
	"maps"
	"reflect"
	"slices"
)

type Patch struct {
	settings   map[FileID]replaced[Settings]
	pages      map[PageID]replaced[Page]
	elements   map[ElementID]replaced[Element]
	components map[ComponentID]replaced[Component]
	colors     map[VariableID]replaced[Variable[Color]]
	numbers    map[VariableID]replaced[Variable[float64]]
	assets     map[AssetID]replaced[Asset]
}

type replaced[V any] struct{ before, after *V }

func (p Patch) Empty() bool {
	return len(p.settings)+len(p.pages)+len(p.elements)+len(p.components)+len(p.colors)+len(p.numbers)+len(p.assets) == 0
}

func (p Patch) Undo(d Document) (Document, error) {
	return p.write(d, false)
}

func (p Patch) Redo(d Document) (Document, error) {
	return p.write(d, true)
}

func (p Patch) write(d Document, forward bool) (Document, error) {
	t := d.tables.copy()
	settings := map[FileID]*Settings{d.id: t.settings}
	put(settings, p.settings, forward)
	t.settings = settings[d.id]
	put(t.pages, p.pages, forward)
	put(t.elements, p.elements, forward)
	put(t.components, p.components, forward)
	put(t.colors, p.colors, forward)
	put(t.numbers, p.numbers, forward)
	put(t.assets, p.assets, forward)
	places, err := checkAll(t)
	if err != nil {
		return Document{}, err
	}
	return Document{id: d.id, tables: t, places: places}, nil
}

func ChangedPages(before, after Document) []PageID {
	inside, within := map[PageID]bool{}, map[ElementID]bool{}
	for id, row := range after.tables.elements {
		was := before.tables.elements[id]
		if was == row {
			continue
		}
		inside[after.pageOf(id)] = true
		if was == nil || !slices.Equal(was.Children, row.Children) {
			within[id] = true
		}
		for above := after.places[id].element; above != ""; above = after.places[above].element {
			within[above] = true
		}
	}
	for id, row := range after.tables.elements {
		if instance, ok := row.Content.(Instance); ok && within[after.tables.original(instance)] {
			inside[after.pageOf(id)] = true
		}
	}
	for id, component := range after.tables.components {
		was := before.tables.components[id]
		if was == nil || was == component || !slices.EqualFunc(was.Variants, component.Variants, func(a, b Variant) bool { return a.Root == b.Root }) {
			continue
		}
		for _, variant := range component.Variants {
			inside[after.pageOf(variant.Root)] = true
		}
	}
	return slices.DeleteFunc(slices.Clone(after.tables.settings.PageOrder), func(id PageID) bool {
		was := before.tables.pages[id]
		return was != nil && !inside[id] && was.Mode == after.tables.pages[id].Mode && slices.Equal(was.Children, after.tables.pages[id].Children)
	})
}

func (d Document) pageOf(id ElementID) PageID {
	for d.places[id].element != "" {
		id = d.places[id].element
	}
	return d.places[id].page
}

func (t tables) copy() tables {
	return tables{
		settings:   t.settings,
		pages:      maps.Clone(t.pages),
		elements:   maps.Clone(t.elements),
		components: maps.Clone(t.components),
		colors:     maps.Clone(t.colors),
		numbers:    maps.Clone(t.numbers),
		assets:     maps.Clone(t.assets),
	}
}

func reconcile(id FileID, before tables, after *tables) Patch {
	settings := map[FileID]*Settings{id: after.settings}
	patch := Patch{
		settings:   diff(map[FileID]*Settings{id: before.settings}, settings),
		pages:      diff(before.pages, after.pages),
		elements:   diff(before.elements, after.elements),
		components: diff(before.components, after.components),
		colors:     diff(before.colors, after.colors),
		numbers:    diff(before.numbers, after.numbers),
		assets:     diff(before.assets, after.assets),
	}
	after.settings = settings[id]
	return patch
}

func diff[K comparable, V any](before, after map[K]*V) map[K]replaced[V] {
	changes := map[K]replaced[V]{}
	for id, row := range before {
		next := after[id]
		if next == row {
			continue
		}
		if reflect.DeepEqual(row, next) {
			after[id] = row
		} else {
			changes[id] = replaced[V]{row, next}
		}
	}
	for id, row := range after {
		if before[id] == nil {
			changes[id] = replaced[V]{nil, row}
		}
	}
	return changes
}

func put[K comparable, V any](rows map[K]*V, changes map[K]replaced[V], forward bool) {
	for id, change := range changes {
		row := change.before
		if forward {
			row = change.after
		}
		if row == nil {
			delete(rows, id)
		} else {
			rows[id] = row
		}
	}
}
