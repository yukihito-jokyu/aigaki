package screen

import (
	"maps"
	"slices"

	"aigaki/internal/domain/document"
)

type NewFrame struct {
	ID     document.ElementID `json:"id"`
	Page   document.PageID    `json:"page"`
	Name   string             `json:"name"`
	X      float64            `json:"x"`
	Y      float64            `json:"y"`
	Width  float64            `json:"width"`
	Height float64            `json:"height"`
}

type ElementChange struct {
	Name       *string  `json:"name,omitempty"`
	X          *float64 `json:"x,omitempty"`
	Y          *float64 `json:"y,omitempty"`
	Width      *float64 `json:"width,omitempty"`
	Height     *float64 `json:"height,omitempty"`
	Fill       *Color   `json:"fill,omitempty"`
	Text       *string  `json:"text,omitempty"`
	Font       *string  `json:"font,omitempty"`
	FontSize   *float64 `json:"fontSize,omitempty"`
	LineHeight *float64 `json:"lineHeight,omitempty"`
	Align      *string  `json:"align,omitempty"`
	AutoWidth  *bool    `json:"autoWidth,omitempty"`
}

type NewText struct {
	ID     document.ElementID  `json:"id"`
	Page   document.PageID     `json:"page"`
	Parent *document.ElementID `json:"parent,omitempty"`
	Name   string              `json:"name"`
	X      float64             `json:"x"`
	Y      float64             `json:"y"`
	Width  float64             `json:"width"`
	Height float64             `json:"height"`
	Text   Text                `json:"text"`
}

func (d *Documents) CreateFrame(id document.FileID, revision int, frame NewFrame) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		white := document.Direct(document.Color{R: 255, G: 255, B: 255, A: 255})
		return []document.Operation{document.CreateElement{
			ID:     frame.ID,
			Parent: document.InPage(frame.Page),
			Index:  len(now.Pages[frame.Page].Children),
			Attributes: document.Attributes{
				Name: frame.Name, X: frame.X, Y: frame.Y, Width: frame.Width, Height: frame.Height,
				Content: document.Frame{Fill: &white},
			},
		}}
	})
}

func (d *Documents) CreateText(id document.FileID, revision int, text NewText) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		parent, siblings := document.InPage(text.Page), now.Pages[text.Page].Children
		if text.Parent != nil {
			parent, siblings = document.InElement(*text.Parent), now.Elements[*text.Parent].Children
		}
		return []document.Operation{document.CreateElement{
			ID:     text.ID,
			Parent: parent,
			Index:  len(siblings),
			Attributes: document.Attributes{
				Name: text.Name, X: text.X, Y: text.Y, Width: text.Width, Height: text.Height,
				Content: document.Text{
					Text: text.Text.Text, Role: text.Text.Role, Color: colorOf(text.Text.Color), FontSize: numberOf(text.Text.FontSize),
					Font: text.Text.Font, LineHeight: lengthOf(text.Text.LineHeight), Align: document.Align(text.Text.Align), AutoWidth: text.Text.AutoWidth,
				},
			},
		}}
	})
}

func lengthOf(from *Value[float64]) *document.Value[float64] {
	if from == nil {
		return nil
	}
	to := numberOf(*from)
	return &to
}

func colorOf(from Value[Color]) document.Value[document.Color] {
	if from.Direct == nil {
		return variableOf[document.Color](from.Variable)
	}
	return document.Direct(document.Color(*from.Direct))
}

func numberOf(from Value[float64]) document.Value[float64] {
	if from.Direct == nil {
		return variableOf[float64](from.Variable)
	}
	return document.Direct(*from.Direct)
}

func variableOf[T document.Color | float64](id *document.VariableID) document.Value[T] {
	if id == nil {
		return document.FromVariable[T]("")
	}
	return document.FromVariable[T](*id)
}

func (d *Documents) ChangeElements(id document.FileID, revision int, changes map[document.ElementID]ElementChange) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		var operations []document.Operation
		for element, change := range changes {
			operations = append(operations, document.UpdateElement{ID: element, Attributes: change.of(now.Elements[element].Attributes)})
		}
		return operations
	})
}

func (d *Documents) MoveElements(id document.FileID, revision int, elements []document.ElementID, dx, dy float64, into map[document.ElementID]document.ElementID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		var operations []document.Operation
		moved := outermost(now, elements)
		for _, element := range moved {
			to := now.Elements[element].Attributes
			to.X += dx
			to.Y += dy
			operations = append(operations, document.UpdateElement{ID: element, Attributes: to})
		}
		added := map[document.Parent]int{}
		for _, element := range moved {
			if holder, changing := into[element]; changing {
				to := destinationOf(now, element, holder)
				added[placeOf(now, element).parent]--
				operations = append(operations, document.MoveElements{IDs: []document.ElementID{element}, Parent: to.parent, Index: to.children + added[to.parent]})
				added[to.parent]++
			}
		}
		return operations
	})
}

func (d *Documents) DuplicateElements(id document.FileID, revision int, as map[document.ElementID]document.ElementID, dx, dy float64) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		copies := map[document.ElementID]document.ElementID{}
		for _, element := range outermost(now, slices.Collect(maps.Keys(as))) {
			copies[element] = as[element]
		}
		return []document.Operation{document.DuplicateElements{As: copies, DX: dx, DY: dy}}
	})
}

func (d *Documents) DeleteElements(id document.FileID, revision int, elements []document.ElementID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		roots := outermost(now, elements)
		deleted := slices.Clone(roots)
		for i := 0; i < len(deleted); i++ {
			deleted = append(deleted, now.Elements[deleted[i]].Children...)
		}
		var operations []document.Operation
		for _, element := range deleted {
			row := now.Elements[element].Attributes
			if link, ok := row.Click.(document.GoTo); ok && slices.Contains(deleted, link.Frame) {
				row.Click = nil
				operations = append(operations, document.UpdateElement{ID: element, Attributes: row})
			}
		}
		for _, element := range roots {
			operations = append(operations, document.DeleteElement{ID: element})
		}
		return operations
	})
}

func (d *Documents) edit(id document.FileID, revision int, change func(now document.Contents) []document.Operation) (int, error) {
	file, err := d.session.Get(id)
	if err != nil {
		return 0, err
	}
	changed, err := d.session.Apply(id, revision, change(file.Document.Contents())...)
	return changed.Revision, err
}

func (c ElementChange) of(to document.Attributes) document.Attributes {
	if c.Name != nil {
		to.Name = *c.Name
	}
	if c.X != nil {
		to.X = *c.X
	}
	if c.Y != nil {
		to.Y = *c.Y
	}
	if c.Width != nil {
		to.Width = *c.Width
	}
	if c.Height != nil {
		to.Height = *c.Height
	}
	if c.Fill != nil {
		to.Content = filled(to.Content, document.Direct(document.Color(*c.Fill)))
	}
	if c.Text != nil || c.Font != nil || c.FontSize != nil || c.LineHeight != nil || c.Align != nil || c.AutoWidth != nil {
		to.Content = c.written(to.Content)
	}
	return to
}

func (c ElementChange) written(content document.Content) document.Content {
	text, ok := content.(document.Text)
	if !ok {
		return nil
	}
	if c.Text != nil {
		text.Text = *c.Text
	}
	if c.Font != nil {
		text.Font = *c.Font
	}
	if c.FontSize != nil {
		text.FontSize = document.Direct(*c.FontSize)
	}
	if c.LineHeight != nil {
		height := document.Direct(*c.LineHeight)
		text.LineHeight = &height
	}
	if c.Align != nil {
		text.Align = document.Align(*c.Align)
	}
	if c.AutoWidth != nil {
		text.AutoWidth = *c.AutoWidth
	}
	return text
}

func filled(content document.Content, fill document.Value[document.Color]) document.Content {
	switch content := content.(type) {
	case document.Frame:
		content.Fill = &fill
		return content
	case document.Rectangle:
		content.Fill = &fill
		return content
	case document.Text:
		content.Color = fill
		return content
	}
	return nil
}

func outermost(now document.Contents, elements []document.ElementID) []document.ElementID {
	var found []document.ElementID
	var visit func(ids []document.ElementID)
	visit = func(ids []document.ElementID) {
		for _, id := range ids {
			if slices.Contains(elements, id) {
				found = append(found, id)
			} else {
				visit(now.Elements[id].Children)
			}
		}
	}
	for _, page := range now.Settings.PageOrder {
		visit(now.Pages[page].Children)
	}
	return found
}

type place struct {
	parent   document.Parent
	element  document.ElementID
	children int
}

func placeOf(now document.Contents, id document.ElementID) place {
	for page, row := range now.Pages {
		if slices.Contains(row.Children, id) {
			return place{parent: document.InPage(page), children: len(row.Children)}
		}
	}
	for parent, row := range now.Elements {
		if slices.Contains(row.Children, id) {
			return place{parent: document.InElement(parent), element: parent, children: len(row.Children)}
		}
	}
	return place{}
}

func pageOf(now document.Contents, id document.ElementID) place {
	at := placeOf(now, id)
	for at.element != "" {
		at = placeOf(now, at.element)
	}
	return at
}

func destinationOf(now document.Contents, id, holder document.ElementID) place {
	page := pageOf(now, id)
	if holder == "" {
		return page
	}
	if !document.Holds(now.Elements[holder].Content) || pageOf(now, holder) != page {
		return place{}
	}
	return place{parent: document.InElement(holder), children: len(now.Elements[holder].Children)}
}
