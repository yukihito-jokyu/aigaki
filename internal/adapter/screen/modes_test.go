package screen_test

import (
	"reflect"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

type modePlace struct {
	modes []document.Mode
	set   func(*document.Contents, document.Mode)
	run   func(*screen.Documents, int, string) (int, error)
}

func modePlaces() map[string]modePlace {
	frames := func(ids ...document.ElementID) modePlace {
		return modePlace{
			[]document.Mode{document.Inherit, document.Light, document.Dark},
			func(contents *document.Contents, mode document.Mode) {
				for _, id := range ids {
					row := contents.Elements[id]
					frame := row.Content.(document.Frame)
					frame.Mode = mode
					row.Content = frame
					contents.Elements[id] = row
				}
			},
			func(d *screen.Documents, revision int, mode string) (int, error) {
				to := changes{}
				for _, id := range ids {
					to[id] = screen.ElementChange{Mode: &mode}
				}
				return d.ChangeElements("file", revision, to, nil)
			},
		}
	}
	return map[string]modePlace{
		"ファイル": {
			[]document.Mode{document.Light, document.Dark},
			func(contents *document.Contents, mode document.Mode) { contents.Settings.Mode = mode },
			func(d *screen.Documents, revision int, mode string) (int, error) {
				return d.ChangeFileMode("file", revision, mode)
			},
		},
		"ページ": {
			[]document.Mode{document.Inherit, document.Light, document.Dark},
			func(contents *document.Contents, mode document.Mode) {
				row := contents.Pages["page"]
				row.Mode = mode
				contents.Pages["page"] = row
			},
			func(d *screen.Documents, revision int, mode string) (int, error) {
				return d.ChangePageMode("file", revision, "page", mode)
			},
		},
		"画面":        frames("detail"),
		"自動配置のフレーム": frames("nested"),
		"複数の画面と、中のフレーム": frames("screen", "nested", "detail"),
	}
}

func TestModesAreChangedWithoutTouchingAnythingElse(t *testing.T) {
	for name, place := range modePlaces() {
		in := func(mode document.Mode) document.Contents {
			contents := withVariables()
			place.set(&contents, mode)
			return contents
		}
		for _, from := range place.modes {
			for _, to := range place.modes {
				files, documents := openContents(t, in(from))
				if from == to {
					if revision := must[int](t)(place.run(documents, 0, string(to))); revision != 0 {
						t.Errorf("%sを %q のまま押しただけで、番号が %d になった", name, to, revision)
					}
					continue
				}
				revision := must[int](t)(place.run(documents, 0, string(to)))
				if got := contentsOf(t, files); revision != 1 || !reflect.DeepEqual(got, in(to)) {
					t.Errorf("%sを %q から %q に変えた後が、番号 %d の %+v, want 番号 1 の %+v", name, from, to, revision, got, in(to))
				}
				must[screen.Step](t)(documents.Undo("file", revision))
				if got := contentsOf(t, files); !reflect.DeepEqual(got, in(from)) {
					t.Errorf("%sを %q から %q に変えて、1 回取り消した後が %+v, want %+v", name, from, to, got, in(from))
				}
			}
		}
	}
}

func TestRefusedModesChangeNothing(t *testing.T) {
	for name, place := range modePlaces() {
		refuseVariableEdit(t, name+"に、知らないモード", document.ErrValue, func(d *screen.Documents) (int, error) { return place.run(d, 1, "sepia") })
		refuseVariableEdit(t, name+"を、古い番号で", session.ErrRevisionConflict, func(d *screen.Documents) (int, error) { return place.run(d, 0, "dark") })
	}
	refuseVariableEdit(t, "ファイルを、上に合わせる", document.ErrValue, func(d *screen.Documents) (int, error) { return d.ChangeFileMode("file", 1, "") })
	refuseVariableEdit(t, "ないページ", document.ErrNotFound, func(d *screen.Documents) (int, error) { return d.ChangePageMode("file", 1, "none", "dark") })
}
