package document

import "time"

type Color struct{ R, G, B, A uint8 }

type Mode string

const (
	Inherit Mode = ""
	Light   Mode = "light"
	Dark    Mode = "dark"
)

type Variable[T Color | float64] struct {
	Name        string
	Light, Dark T
}

type Value[T Color | float64] struct {
	bound    bool
	variable VariableID
	direct   T
}

func Direct[T Color | float64](v T) Value[T] {
	return Value[T]{direct: v}
}

func FromVariable[T Color | float64](id VariableID) Value[T] {
	return Value[T]{bound: true, variable: id}
}

func (v Value[T]) Variable() (VariableID, bool) {
	return v.variable, v.bound
}

func (v Value[T]) Direct() (T, bool) {
	return v.direct, !v.bound
}

type Action interface{ action() }

type GoTo struct {
	Frame      ElementID
	Overlay    bool
	Transition Transition
}

type CloseOverlay struct {
	Transition Transition
}

func (GoTo) action()         {}
func (CloseOverlay) action() {}

type Effect string

const (
	Instant Effect = "instant"
	Fade    Effect = "fade"
	Slide   Effect = "slide"
)

const LongestTransition = 10 * time.Second

type Transition struct {
	Effect   Effect
	Duration time.Duration
}
