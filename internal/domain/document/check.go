package document

import (
	"fmt"
	"math"
	"slices"
)

type checker struct {
	tables
	places map[ElementID]Parent
	owners map[ElementID]ComponentID
	roles  map[ComponentID]map[TextRole]bool
	roots  map[ElementID]ComponentID
}

func checkAll(t tables) (map[ElementID]Parent, error) {
	places, err := check(t)
	if err != nil {
		return nil, err
	}
	return places, checkSizes(t)
}

func check(t tables) (map[ElementID]Parent, error) {
	c := checker{
		tables: t,
		places: make(map[ElementID]Parent, len(t.elements)),
		owners: map[ElementID]ComponentID{},
		roles:  map[ComponentID]map[TextRole]bool{},
		roots:  map[ElementID]ComponentID{},
	}
	for _, step := range []func() error{c.pageOrder, c.structure, c.definitions, c.each(c.element), c.each(c.sizing)} {
		if err := step(); err != nil {
			return nil, err
		}
	}
	return c.places, nil
}

func (c *checker) pageOrder() error {
	if c.settings.Mode != Light && c.settings.Mode != Dark {
		return fmt.Errorf("基本モード: %w", ErrValue)
	}
	if len(c.settings.PageOrder) == 0 {
		return fmt.Errorf("ページがない: %w", ErrStructure)
	}
	seen := map[PageID]bool{}
	for _, id := range c.settings.PageOrder {
		if id == "" {
			return fmt.Errorf("ページの識別子: %w", ErrValue)
		}
		if c.pages[id] == nil || seen[id] {
			return fmt.Errorf("ページの順番 %q: %w", id, ErrStructure)
		}
		seen[id] = true
	}
	if len(seen) != len(c.pages) {
		return fmt.Errorf("順番にないページ: %w", ErrStructure)
	}
	return nil
}

func (c *checker) structure() error {
	for id, component := range c.components {
		c.roles[id] = map[TextRole]bool{}
		for _, variant := range component.Variants {
			if _, used := c.roots[variant.Root]; used {
				return fmt.Errorf("原本 %q: %w", variant.Root, ErrDuplicateID)
			}
			c.roots[variant.Root] = id
		}
	}
	for id, page := range c.pages {
		if err := mode(page.Mode); err != nil {
			return err
		}
		if err := c.place(page.Children, Parent{page: id}, ""); err != nil {
			return err
		}
	}
	for root := range c.roots {
		row := c.elements[root]
		if row == nil {
			return fmt.Errorf("原本 %q: %w", root, ErrReference)
		}
		if _, group := row.Content.(Group); !group {
			return fmt.Errorf("原本 %q: %w", root, ErrType)
		}
	}
	if len(c.places) != len(c.elements) {
		return fmt.Errorf("ページからたどれない要素: %w", ErrStructure)
	}
	return nil
}

func (c *checker) place(ids []ElementID, parent Parent, around ComponentID) error {
	for _, id := range ids {
		row := c.elements[id]
		if id == "" {
			return fmt.Errorf("要素の識別子: %w", ErrValue)
		}
		if row == nil {
			return fmt.Errorf("要素 %q: %w", id, ErrReference)
		}
		if _, placed := c.places[id]; placed {
			return fmt.Errorf("要素 %q の親が 2 つある: %w", id, ErrStructure)
		}
		c.places[id] = parent
		owner := around
		if component, original := c.roots[id]; original {
			if around != "" {
				return fmt.Errorf("原本 %q が、原本の中にある: %w", id, ErrStructure)
			}
			owner = component
		}
		if owner != "" {
			c.owners[id] = owner
			if text, ok := row.Content.(Text); ok {
				c.roles[owner][text.roleOf(id)] = true
			}
		}
		if err := c.place(row.Children, Parent{element: id}, owner); err != nil {
			return err
		}
	}
	return nil
}

func (c *checker) definitions() error {
	for id, component := range c.components {
		if id == "" || len(component.Variants) == 0 {
			return fmt.Errorf("共通部品 %q: %w", id, ErrValue)
		}
		for i, variant := range component.Variants {
			if len(variant.Choice) != len(component.Axes) {
				return fmt.Errorf("共通部品 %q の組み合わせ: %w", id, ErrValue)
			}
			for axis, option := range variant.Choice {
				if !slices.Contains(component.Axes[axis].Options, option) {
					return fmt.Errorf("共通部品 %q の選択肢 %q: %w", id, option, ErrReference)
				}
			}
			if offers(component.Variants[:i], variant.Choice) {
				return fmt.Errorf("共通部品 %q の組み合わせの重複: %w", id, ErrValue)
			}
		}
	}
	for id := range c.colors {
		if id == "" {
			return fmt.Errorf("変数の識別子: %w", ErrValue)
		}
		if c.numbers[id] != nil {
			return fmt.Errorf("変数 %q: %w", id, ErrDuplicateID)
		}
	}
	for id, number := range c.numbers {
		if id == "" || !finite(number.Light, number.Dark) {
			return fmt.Errorf("変数 %q: %w", id, ErrValue)
		}
	}
	for id, asset := range c.assets {
		if id == "" || asset.Width <= 0 || asset.Height <= 0 || asset.Type != PNG && asset.Type != JPEG {
			return fmt.Errorf("画像 %q: %w", id, ErrValue)
		}
	}
	return nil
}

func offers(variants []Variant, choice []string) bool {
	return slices.ContainsFunc(variants, func(v Variant) bool { return slices.Equal(v.Choice, choice) })
}

func (c *checker) each(check func(ElementID, *Element) error) func() error {
	return func() error {
		for id, row := range c.elements {
			if err := check(id, row); err != nil {
				return fmt.Errorf("要素 %q: %w", id, err)
			}
		}
		return nil
	}
}

func (c *checker) element(id ElementID, row *Element) error {
	if !finite(row.X, row.Y, row.Width, row.Height) || row.Width < 0 || row.Height < 0 {
		return ErrValue
	}
	if err := c.click(row.Click); err != nil {
		return err
	}
	if _, isGroup := row.Content.(Group); len(row.Children) > 0 && !isGroup && !Holds(row.Content) {
		return ErrType
	}
	switch content := row.Content.(type) {
	case Frame:
		if err := mode(content.Mode); err != nil {
			return err
		}
		if err := c.layout(content.Layout); err != nil {
			return err
		}
		if !slices.Contains([]Scroll{NoScroll, ScrollVertical, ScrollHorizontal}, content.Scroll) {
			return fmt.Errorf("スクロール %q: %w", content.Scroll, ErrValue)
		}
		return c.fill(content.Fill)
	case Group:
		return nil
	case Rectangle:
		if err := c.look(content.Fill, content.Stroke, content.Opacity); err != nil {
			return err
		}
		return c.length(content.CornerRadius)
	case Ellipse:
		return c.look(content.Fill, content.Stroke, content.Opacity)
	case Line:
		return c.look(nil, &content.Stroke, content.Opacity)
	case Polygon:
		if content.Sides < 3 || content.Sides > 60 {
			return ErrValue
		}
		return c.look(content.Fill, content.Stroke, content.Opacity)
	case Path:
		if err := points(content.Points); err != nil {
			return err
		}
		return c.look(content.Fill, content.Stroke, content.Opacity)
	case Combined:
		if len(content.Outline) == 0 || !finite(content.Drawn.Width, content.Drawn.Height) || content.Drawn.Width <= 0 || content.Drawn.Height <= 0 {
			return ErrValue
		}
		for _, contour := range content.Outline {
			if err := points(contour); err != nil {
				return err
			}
		}
		for _, from := range []Source{content.Back, content.Front} {
			row := &Element{Attributes: Attributes{X: from.X, Y: from.Y, Width: from.Width, Height: from.Height, Content: from.Shape}}
			if _, err := combinable(row); err != nil {
				return err
			}
			if err := c.element(id, row); err != nil {
				return err
			}
		}
		return c.look(content.Fill, content.Stroke, content.Opacity)
	case Text:
		if err := c.color(content.Color); err != nil {
			return err
		}
		if err := c.length(content.FontSize); err != nil {
			return err
		}
		if content.LineHeight != nil {
			if err := c.length(*content.LineHeight); err != nil {
				return err
			}
		}
		if !slices.Contains([]Align{AlignLeft, AlignCenter, AlignRight}, content.Align) {
			return fmt.Errorf("揃え %q: %w", content.Align, ErrValue)
		}
		return nil
	case Image:
		if c.assets[content.Asset] == nil {
			return ErrReference
		}
		return nil
	case Instance:
		return c.instance(id, content)
	default:
		return ErrType
	}
}

func points(contour []Vertex) error {
	if len(contour) < 2 {
		return ErrValue
	}
	for _, at := range contour {
		for _, point := range []*Point{{at.X, at.Y}, at.Before, at.After} {
			if point != nil && !finite(point.X, point.Y) {
				return ErrValue
			}
		}
	}
	return nil
}

func (c *checker) click(action Action) error {
	var transition Transition
	switch action := action.(type) {
	case nil:
		return nil
	case GoTo:
		target := c.elements[action.Frame]
		if target == nil {
			return ErrReference
		}
		if _, ok := target.Content.(Frame); !ok {
			return ErrType
		}
		transition = action.Transition
	case CloseOverlay:
		transition = action.Transition
	default:
		return ErrType
	}
	if transition.Duration < 0 || transition.Duration > LongestTransition || !slices.Contains([]Effect{Instant, Fade, Slide}, transition.Effect) {
		return ErrValue
	}
	return nil
}

func (c *checker) instance(id ElementID, instance Instance) error {
	if c.owners[id] != "" {
		return ErrStructure
	}
	component := c.components[instance.Component]
	if component == nil {
		return ErrReference
	}
	if !offers(component.Variants, instance.Choice) || instance.Hover != nil && !offers(component.Variants, instance.Hover) {
		return ErrReference
	}
	for role := range instance.Texts {
		if !c.roles[instance.Component][role] {
			return ErrReference
		}
	}
	return nil
}

func (c *checker) fill(value *Value[Color]) error {
	if value == nil {
		return nil
	}
	return c.color(*value)
}

func (c *checker) look(fill *Value[Color], stroke *Stroke, opacity float64) error {
	if !(opacity >= 0 && opacity <= 100) {
		return ErrValue
	}
	if err := c.fill(fill); err != nil || stroke == nil {
		return err
	}
	if !finite(stroke.Width) || stroke.Width < 0 {
		return ErrValue
	}
	return c.color(stroke.Color)
}

func (c *checker) color(value Value[Color]) error {
	id, bound := value.Variable()
	return bind(bound, c.colors[id] != nil, c.numbers[id] != nil)
}

func (c *checker) length(value Value[float64]) error {
	id, bound := value.Variable()
	if err := bind(bound, c.numbers[id] != nil, c.colors[id] != nil); err != nil {
		return err
	}
	direct, _ := value.Direct()
	possible := []float64{direct}
	if bound {
		possible = []float64{c.numbers[id].Light, c.numbers[id].Dark}
	}
	if !finite(possible...) || slices.Min(possible) < 0 {
		return ErrValue
	}
	return nil
}

func bind(bound, found, otherType bool) error {
	switch {
	case !bound || found:
		return nil
	case otherType:
		return ErrType
	default:
		return ErrReference
	}
}

func mode(m Mode) error {
	if m != Inherit && m != Light && m != Dark {
		return fmt.Errorf("モード %q: %w", m, ErrValue)
	}
	return nil
}

func finite(values ...float64) bool {
	return !slices.ContainsFunc(values, func(v float64) bool { return math.IsNaN(v) || math.IsInf(v, 0) })
}
