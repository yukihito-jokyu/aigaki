package appfolder_test

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func TestRecoveredFileHoldsItsImagesAndPages(t *testing.T) {
	content := jpegOf(3, 2)
	asset := workspace.ImageID(content)
	revise := func(t *testing.T, p placing, change func(document.FileID, int) (screen.Step, error)) {
		t.Helper()
		must[screen.Step](t)(change(outsideID, p.now(t).Revision))
	}
	place := func(t *testing.T, p placing) document.ElementID {
		t.Helper()
		return p.place(t, screen.ImagePlace{Page: "second"}, imageFile(t, "写真.jpg", content))[0]
	}
	placeAndSave := func(t *testing.T, a autosaved, p placing) document.ElementID {
		t.Helper()
		placed := place(t, p)
		a.until(t, outsideID, "保存済み", saved)
		return placed
	}
	fail := func(t *testing.T, a autosaved, id document.FileID, edit func()) (session.Snapshot, document.FileID) {
		t.Helper()
		a.writing.intercept(noSpace)
		edit()
		return a.until(t, id, "保存失敗", failed).Snapshot, id
	}
	whileSaving := func(t *testing.T, a autosaved, saving, after func()) (session.Snapshot, document.FileID) {
		t.Helper()
		started, release := a.writing.hold(t)
		saving()
		<-started
		after()
		a.tick()
		a.writing.intercept(noSpace)
		release()
		return a.until(t, outsideID, "保存失敗", failed).Snapshot, outsideID
	}
	later := func(unreadable string) func(*testing.T, autosaved, placing) (session.Snapshot, document.FileID) {
		return func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			placed := placeAndSave(t, a, p)
			must[int](t)(p.screen.DeleteElements(outsideID, p.now(t).Revision, []document.ElementID{placed}, nil, false, false))
			a.until(t, outsideID, "保存済み", saved)
			last, id := fail(t, a, outsideID, func() { revise(t, p, p.screen.Undo) })
			if unreadable != "" {
				path := must[[]string](t)(filepath.Glob(filepath.Join(a.path, unreadable)))[0]
				mode := must[os.FileInfo](t)(os.Stat(path)).Mode()
				check(t, os.Chmod(path, 0))
				a = a.crash(t)
				check(t, os.Chmod(path, mode))
				if offered := a.Unsaved(); len(offered) != 0 {
					t.Errorf("%s を読めない起動の提案 = %+v, want 0 件", unreadable, offered)
				}
			} else {
				a = a.crash(t)
			}
			must[session.Snapshot](t)(a.OpenFile(outsideID))
			for _, name := range []string{"元のファイルの編集", "2 回目の編集", "3 回目の編集"} {
				a.edit(t, outsideID, name)
				a.until(t, outsideID, "保存済み", saved)
			}
			a.writing.stop()
			check(t, a.storage.Close())
			return last, id
		}
	}
	for _, c := range []struct {
		name string
		run  func(t *testing.T, a autosaved, p placing) (last session.Snapshot, id document.FileID)
		held []document.AssetID
	}{
		{"保存できない間に置き、編集を続ける", func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			fail(t, a, outsideID, func() { place(t, p) })
			return fail(t, a, outsideID, func() { a.edit(t, outsideID, "続きの編集") })
		}, []document.AssetID{asset}},
		{"本体に入った後の編集を、保存できない", func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			placeAndSave(t, a, p)
			return fail(t, a, outsideID, func() { a.edit(t, outsideID, "続きの編集") })
		}, nil},
		{"取り消して本体から消えた後のやり直しを、保存できない", func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			placeAndSave(t, a, p)
			revise(t, p, p.screen.Undo)
			a.until(t, outsideID, "保存済み", saved)
			return fail(t, a, outsideID, func() { revise(t, p, p.screen.Redo) })
		}, []document.AssetID{asset}},
		{"取り消した版を書いている途中に、やり直す", func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			placeAndSave(t, a, p)
			return whileSaving(t, a, func() { revise(t, p, p.screen.Undo) }, func() { revise(t, p, p.screen.Redo) })
		}, []document.AssetID{asset}},
		{"画像を残した版を書いている途中に、編集を続ける", func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			placeAndSave(t, a, p)
			return whileSaving(t, a, func() { a.edit(t, outsideID, "書いている編集") }, func() { a.edit(t, outsideID, "続きの編集") })
		}, nil},
		{"別名で保存した後の編集を、保存できない", func(t *testing.T, a autosaved, p placing) (session.Snapshot, document.FileID) {
			placeAndSave(t, a, p)
			copied := must[session.Snapshot](t)(a.SaveAs(outsideID, "旅のしおり")).Document.ID()
			return fail(t, a, copied, func() { a.edit(t, copied, "続きの編集") })
		}, nil},
		{"「あとで」を選び、元のファイルから、もう使っていない画像が消える", later(""), nil},
		{"起動のときに、recovery/ を読めない", later("recovery"), nil},
		{"起動のときに、ファイルごとのフォルダを読めない", later("recovery/*"), nil},
		{"起動のときに、コピーを読めない", later("recovery/*/*"), nil},
		{"起動のときに、元のファイルを読めない", later("documents/" + string(outsideID) + ".aigaki"), nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			a := startSaving(t, t.TempDir())
			a.imported(t, outsideID)
			files := mac{}
			last, id := c.run(t, a, placing{a.app, screen.NewDocuments(a.session, a.Workspace, files), files})
			a.writing.stop()
			a.storage.Close()

			a = startSaving(t, a.path)
			offered, copies := a.Unsaved(), a.copies(t)
			if len(offered) != 1 || len(copies) != 1 || copies[0].File != id {
				t.Fatalf("提案した復元 = %+v, コピー = %+v, want %q の 1 件", offered, copies, id)
			}
			var held []document.AssetID
			for image, found := range copies[0].Held {
				if found {
					held = append(held, image)
				}
			}
			if !slices.Equal(held, c.held) {
				t.Errorf("コピーに入れた画像 = %v, want 本体にない %v", held, c.held)
			}
			restored := must[document.FileID](t)(a.Recover(offered[0].ID))
			want := last.Document.Contents()
			want.ID, want.Settings.Name = restored, "旅のしおり 復旧"
			if got := read(t, a.body(restored)).Document.Contents(); !reflect.DeepEqual(got, want) || len(got.Pages["second"].Children) != 1 {
				t.Errorf("復元した文書\n got %+v\nwant %+v", got, want)
			}
			for id, want := range map[document.AssetID][]byte{"photo": picture("photo"), asset: content} {
				if got, err := image(a.body(restored), id, last.Document.Contents().Assets[id].Type); err != nil || !bytes.Equal(got, want) {
					t.Errorf("復元した画像 %q = %s, want 元データ", id, fmt.Sprint(len(got), " バイト、", err))
				}
			}
		})
	}
}
