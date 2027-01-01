package document

import (
	"maps"
	"reflect"
	"slices"
)

type Parent struct {
	page    PageID
	element ElementID
}

func InPage(id PageID) Parent {
	return Parent{page: id}
}

func InElement(id ElementID) Parent {
	return Parent{element: id}
}

type RenameFile struct {
	Name string
}

type ChangeFileMode struct {
	Mode Mode
}

type AddAsset struct {
	ID    AssetID
	Asset Asset
}

type CreateElement struct {
	ID         ElementID
	Parent     Parent
	Index      int
	Attributes Attributes
}

type UpdateElement struct {
	ID         ElementID
	Attributes Attributes
	StaysFrom  int
}

type DeleteElements struct {
	IDs       []ElementID
	WithTexts bool
	WithLinks bool
}

type DuplicateElements struct {
	As     map[ElementID]ElementID
	DX, DY float64
}

type CreatePage struct {
	ID   PageID
	Name string
}

type RenamePage struct {
	ID   PageID
	Name string
}

type ChangePageMode struct {
	ID   PageID
	Mode Mode
}

type MovePage struct {
	ID    PageID
	Index int
}

type DuplicatePage struct {
	ID   PageID
	As   PageID
	Name string
}

type DeletePage struct {
	ID        PageID
	WithLinks bool
}

func (op RenameFile) apply(d *draft) error {
	settings := *d.settings
	settings.Name = op.Name
	d.settings = &settings
	return nil
}

func (op ChangeFileMode) apply(d *draft) error {
	settings := *d.settings
	settings.Mode = op.Mode
	d.settings = &settings
	return nil
}

func (op AddAsset) apply(d *draft) error {
	if row := d.assets[op.ID]; row != nil && *row != op.Asset {
		return ErrDuplicateID
	}
	if d.assets[op.ID] == nil {
		d.assets[op.ID] = &op.Asset
	}
	return nil
}

func (op CreateElement) apply(d *draft) error {
	if d.elements[op.ID] != nil {
		return ErrDuplicateID
	}
	d.elements[op.ID] = &Element{Attributes: op.Attributes}
	return d.insert(op.Parent, op.Index, op.ID)
}

func (op UpdateElement) apply(d *draft) error {
	return UpdateElements{op}.apply(d)
}

func (d *draft) update(op UpdateElement) error {
	row := d.elements[op.ID]
	if row == nil {
		return ErrNotFound
	}
	if reflect.TypeOf(row.Content) != reflect.TypeOf(op.Attributes.Content) {
		return ErrType
	}
	unlocked := row.Attributes
	unlocked.Locked = false
	if row.Locked && reflect.DeepEqual(op.Attributes, unlocked) {
		if parent := d.places[op.ID].element; parent != "" {
			if err := d.writable(parent); err != nil {
				return err
			}
		}
	} else if err := d.writable(op.ID); err != nil {
		return err
	}
	d.elements[op.ID] = &Element{Attributes: op.Attributes, Children: row.Children}
	if op.Attributes.X != row.X || op.Attributes.Y != row.Y || op.Attributes.Width != row.Width || op.Attributes.Height != row.Height {
		delete(d.laid, op.ID)
	}
	return nil
}

func (op DeleteElements) apply(d *draft) error {
	for _, id := range op.IDs {
		if err := d.writable(id); err != nil {
			return err
		}
	}
	subtree := d.subtree(op.IDs...)
	for _, id := range subtree {
		if d.elements[id].Locked {
			return ErrLocked
		}
	}
	for _, id := range op.IDs {
		if err := d.remove(id); err != nil {
			return err
		}
	}
	d.discard(subtree)
	if op.WithTexts {
		d.dropLostTexts()
	}
	if op.WithLinks {
		d.dropLostLinks()
	}
	return nil
}

func (op DuplicateElements) apply(d *draft) error {
	if err := d.copyFrom(d.withOriginalsPlaced(), op.As); err != nil {
		return err
	}
	for id, as := range op.As {
		d.elements[as].X += op.DX
		d.elements[as].Y += op.DY
		if err := d.insertInFront(d.places[id], as, func(sibling ElementID) bool { return sibling == id }); err != nil {
			return err
		}
	}
	return nil
}

func (op CreatePage) apply(d *draft) error {
	return d.insertPage(op.ID, len(d.settings.PageOrder), Page{Name: op.Name})
}

func (op RenamePage) apply(d *draft) error {
	if d.pages[op.ID] == nil {
		return ErrNotFound
	}
	page := *d.pages[op.ID]
	page.Name = op.Name
	d.pages[op.ID] = &page
	return nil
}

func (op ChangePageMode) apply(d *draft) error {
	if d.pages[op.ID] == nil {
		return ErrNotFound
	}
	page := *d.pages[op.ID]
	page.Mode = op.Mode
	d.pages[op.ID] = &page
	return nil
}

func (op MovePage) apply(d *draft) error {
	page := d.pages[op.ID]
	if page == nil {
		return ErrNotFound
	}
	d.removePage(op.ID)
	return d.insertPage(op.ID, op.Index, *page)
}

func (op DuplicatePage) apply(d *draft) error {
	original := d.pages[op.ID]
	if original == nil {
		return ErrNotFound
	}
	from := d.withOriginalsPlaced()
	copies := newIDs(from.subtree(original.Children...))
	d.copyAs(copies, from)
	page := clone(*original)
	page.Name = op.Name
	retarget(page.Children, copies)
	return d.insertPage(op.As, slices.Index(d.settings.PageOrder, op.ID)+1, page)
}

func (op DeletePage) apply(d *draft) error {
	page := d.pages[op.ID]
	if page == nil {
		return ErrNotFound
	}
	d.removePage(op.ID)
	d.discard(d.subtree(page.Children...))
	d.dropLostTexts()
	if op.WithLinks {
		d.dropLostLinks()
	}
	return nil
}

func (d *draft) dropLostLinks() {
	for id, row := range d.elements {
		if link, ok := row.Click.(GoTo); ok && d.elements[link.Frame] == nil {
			unlinked := *row
			unlinked.Click = nil
			d.elements[id] = &unlinked
		}
	}
}

type draft struct {
	tables
	places map[ElementID]Parent
	laid   LaidOut
}

func (d *draft) writable(id ElementID) error {
	if d.elements[id] == nil {
		return ErrNotFound
	}
	for ; id != ""; id = d.places[id].element {
		if d.elements[id].Locked {
			return ErrLocked
		}
	}
	return nil
}

func (d *draft) children(parent Parent) (*[]ElementID, error) {
	switch {
	case parent.element != "":
		if err := d.writable(parent.element); err != nil {
			return nil, err
		}
		row := clone(*d.elements[parent.element])
		d.elements[parent.element] = &row
		return &row.Children, nil
	case d.pages[parent.page] != nil:
		row := clone(*d.pages[parent.page])
		d.pages[parent.page] = &row
		return &row.Children, nil
	default:
		return nil, ErrNotFound
	}
}

func (d *draft) insert(parent Parent, index int, id ElementID) error {
	siblings, err := d.children(parent)
	if err != nil {
		return err
	}
	if index < 0 || index > len(*siblings) {
		return ErrStructure
	}
	*siblings = slices.Insert(*siblings, index, id)
	return nil
}

func (d *draft) insertInFront(parent Parent, id ElementID, behind func(ElementID) bool) error {
	siblings, err := d.children(parent)
	if err != nil {
		return err
	}
	at := len(*siblings)
	for i, sibling := range *siblings {
		if behind(sibling) {
			at = i + 1
		}
	}
	return d.insert(parent, at, id)
}

func (d *draft) remove(id ElementID) error {
	siblings, err := d.children(d.places[id])
	if err != nil {
		return err
	}
	*siblings = slices.DeleteFunc(*siblings, func(sibling ElementID) bool { return sibling == id })
	if len(*siblings) == 0 {
		*siblings = nil
	}
	return nil
}

func (d *draft) insertPage(id PageID, index int, page Page) error {
	if d.pages[id] != nil {
		return ErrDuplicateID
	}
	if index < 0 || index > len(d.settings.PageOrder) {
		return ErrStructure
	}
	settings := clone(*d.settings)
	settings.PageOrder = slices.Insert(settings.PageOrder, index, id)
	d.settings = &settings
	d.pages[id] = &page
	return nil
}

func (d *draft) removePage(id PageID) {
	settings := clone(*d.settings)
	settings.PageOrder = slices.DeleteFunc(settings.PageOrder, func(page PageID) bool { return page == id })
	d.settings = &settings
	delete(d.pages, id)
}

func (t tables) subtree(roots ...ElementID) []ElementID {
	ids := slices.Clone(roots)
	for i := 0; i < len(ids); i++ {
		ids = append(ids, t.elements[ids[i]].Children...)
	}
	return ids
}

func newIDs(ids []ElementID) map[ElementID]ElementID {
	copies := make(map[ElementID]ElementID, len(ids))
	for _, id := range ids {
		copies[id] = NewID[ElementID]()
	}
	return copies
}

func (d *draft) copyFrom(from tables, as map[ElementID]ElementID) error {
	for id, copied := range as {
		if from.elements[id] == nil {
			return ErrNotFound
		}
		if d.elements[copied] != nil {
			return ErrDuplicateID
		}
	}
	copies := newIDs(from.subtree(slices.Collect(maps.Keys(as))...))
	maps.Copy(copies, as)
	d.copyAs(copies, from)
	return nil
}

func (d *draft) copyAs(copies map[ElementID]ElementID, from tables) {
	for id, as := range copies {
		row := clone(*from.elements[id])
		retarget(row.Children, copies)
		if text, ok := row.Content.(Text); ok {
			text.Role = ""
			row.Content = text
		}
		if link, ok := row.Click.(GoTo); ok {
			if frame, inside := copies[link.Frame]; inside {
				link.Frame = frame
				row.Click = link
			} else if d.elements[link.Frame] == nil {
				row.Click = nil
			}
		}
		d.elements[as] = &row
	}
}

func retarget(children []ElementID, copies map[ElementID]ElementID) {
	for i, child := range children {
		children[i] = copies[child]
	}
}
