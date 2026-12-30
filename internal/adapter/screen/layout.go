package screen

import (
	"slices"

	"aigaki/internal/domain/document"
)

type Rect struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type Unsized struct {
	Parent document.ElementID `json:"parent"`
	Child  document.ElementID `json:"child"`
	Side   string             `json:"side"`
}

func (d *Documents) editLaid(id document.FileID, revision int, laid map[document.ElementID]Rect, change func(document.Contents) []document.Operation) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		operations := change(now)
		if len(laid) == 0 {
			return operations
		}
		return slices.Insert(operations, 0, document.Operation(laidOut(laid)))
	})
}

func laidOut(laid map[document.ElementID]Rect) document.LaidOut {
	rects := make(document.LaidOut, len(laid))
	for element, rect := range laid {
		rects[element] = document.Rect(rect)
	}
	return rects
}

func laidAt(to document.Attributes, laid map[document.ElementID]Rect, id document.ElementID) document.Attributes {
	if rect, ok := laid[id]; ok {
		to.X, to.Y, to.Width, to.Height = rect.X, rect.Y, rect.Width, rect.Height
	}
	return to
}

func layout(from *document.Layout) *Layout {
	if from == nil {
		return nil
	}
	padding := from.Padding
	return &Layout{
		Direction: string(from.Direction),
		Wrap:      from.Wrap,
		Columns:   from.Columns,
		Padding:   Padding{number(padding.Top), number(padding.Right), number(padding.Bottom), number(padding.Left)},
		Gap:       number(from.Gap),
		RowGap:    number(from.RowGap),
	}
}

func layoutOf(from *Layout) *document.Layout {
	if from == nil {
		return nil
	}
	padding := from.Padding
	return &document.Layout{
		Direction: document.Direction(from.Direction),
		Wrap:      from.Wrap,
		Columns:   from.Columns,
		Padding:   document.Padding{Top: numberOf(padding.Top), Right: numberOf(padding.Right), Bottom: numberOf(padding.Bottom), Left: numberOf(padding.Left)},
		Gap:       numberOf(from.Gap),
		RowGap:    numberOf(from.RowGap),
	}
}

func (c ElementChange) layout(now *document.Layout) *document.Layout {
	if now == nil {
		now = layoutOf(c.AddLayout)
	}
	if now == nil || c.NoLayout {
		return nil
	}
	to := *now
	if c.Direction != nil {
		to.Direction = document.Direction(*c.Direction)
	}
	if c.Wrap != nil {
		to.Wrap = *c.Wrap
	}
	if c.Columns != nil {
		to.Columns = *c.Columns
	}
	for length, value := range map[*document.Value[float64]]*Value[float64]{
		&to.Gap: c.Gap, &to.RowGap: c.RowGap, &to.Padding.Top: c.PadTop, &to.Padding.Right: c.PadRight, &to.Padding.Bottom: c.PadBottom, &to.Padding.Left: c.PadLeft,
	} {
		if value != nil {
			*length = numberOf(*value)
		}
	}
	return &to
}
