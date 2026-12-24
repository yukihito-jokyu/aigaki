package appfolder_test

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	pictures "image"

	"aigaki/internal/adapter/screen"
	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/appfolder"
	"aigaki/internal/usecase/session"
	"aigaki/internal/usecase/workspace"
)

func pngOf(width, height int) []byte {
	var content bytes.Buffer
	png.Encode(&content, pictures.NewNRGBA(pictures.Rect(0, 0, width, height)))
	return content.Bytes()
}

func jpegOf(width, height int) []byte {
	var content bytes.Buffer
	jpeg.Encode(&content, pictures.NewGray(pictures.Rect(0, 0, width, height)), nil)
	return content.Bytes()
}

func chunk(kind string, body []byte) []byte {
	named := append([]byte(kind), body...)
	content := append(binary.BigEndian.AppendUint32(nil, uint32(len(body))), named...)
	return binary.BigEndian.AppendUint32(content, crc32.ChecksumIEEE(named))
}

const (
	signature = 8
	header    = signature + 25
)

func withHeader(width, height uint32) []byte {
	size := binary.BigEndian.AppendUint32(binary.BigEndian.AppendUint32(nil, width), height)
	content := pngOf(1, 1)
	return slices.Concat(content[:signature], chunk("IHDR", append(size, 8, 6, 0, 0, 0)), content[header:])
}

func exif(order binary.AppendByteOrder, mark string, value uint16) []byte {
	content := append([]byte(mark), order.AppendUint16(nil, 42)...)
	content = order.AppendUint32(content, 8)
	content = order.AppendUint16(content, 2)
	for _, entry := range [][2]uint16{{0x0100, 1}, {0x0112, value}} {
		content = order.AppendUint16(content, entry[0])
		content = order.AppendUint16(content, 3)
		content = order.AppendUint32(content, 1)
		content = order.AppendUint16(content, entry[1])
		content = order.AppendUint16(content, 0)
	}
	return content
}

func pngTurned(value uint16) []byte {
	content := pngOf(3, 2)
	return slices.Concat(content[:header], chunk("eXIf", exif(binary.BigEndian, "MM", value)), content[header:])
}

func jpegTurned(turn []byte) []byte {
	content := jpegOf(3, 2)
	body := append([]byte("Exif\x00\x00"), turn...)
	segment := append([]byte{0xff, 0xe1}, binary.BigEndian.AppendUint16(nil, uint16(len(body)+2))...)
	return slices.Concat(content[:2], segment, body, content[2:])
}

func imageFile(t testing.TB, name string, content []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	check(t, os.WriteFile(path, content, 0o600))
	return path
}

func TestImagesAreReadByTheirContents(t *testing.T) {
	folder := start(t, t.TempDir()).storage
	palette := pictures.NewPaletted(pictures.Rect(0, 0, 3, 2), color.Palette{color.Black, color.Transparent})
	var paletted bytes.Buffer
	check(t, png.Encode(&paletted, palette))
	progressive := bytes.Replace(jpegOf(3, 2), []byte{0xff, 0xc0}, []byte{0xff, 0xc2}, 1)
	flat := func(kind document.AssetType) document.Asset { return document.Asset{Type: kind, Width: 3, Height: 2} }
	plain := pngOf(3, 2)
	end := len(plain) - 12
	turnedLate := slices.Concat(plain[:end], chunk("eXIf", exif(binary.BigEndian, "MM", 6)), plain[end:])
	type sample struct {
		content []byte
		want    document.Asset
		err     error
	}
	samples := map[string]sample{
		"写真.png":       {pngOf(3, 2), flat(document.PNG), nil},
		"写真.jpg":       {jpegOf(3, 2), flat(document.JPEG), nil},
		"中身は JPEG.png": {jpegOf(3, 2), flat(document.JPEG), nil},
		"中身は PNG.pdf":  {pngOf(3, 2), flat(document.PNG), nil},
		"パレット.png":     {paletted.Bytes(), flat(document.PNG), nil},
		"順に細かくなる.jpg":  {progressive, flat(document.JPEG), nil},
		"絵の後に向き.png":   {turnedLate, flat(document.PNG), nil},
		"続きがある.png":    {append(pngOf(3, 2), "続き"...), flat(document.PNG), nil},
		"続きがある.jpg":    {append(jpegOf(3, 2), "続き"...), flat(document.JPEG), nil},
		"上限.png":       {withHeader(10_000, 10_000), document.Asset{Type: document.PNG, Width: 10_000, Height: 10_000}, nil},
		"上限を超える.png":   {withHeader(10_000, 10_001), document.Asset{}, workspace.ErrImageTooLarge},
		"桁があふれる.png":   {withHeader(1<<31, 1<<31), document.Asset{}, workspace.ErrImageTooLarge},
		"幅がない.png":     {withHeader(0, 2), document.Asset{}, workspace.ErrImageBroken},
		"高さがない.jpg":    {jpegOf(3, 0), document.Asset{}, workspace.ErrImageBroken},
		"絵がない.png":     {slices.Concat(pngOf(3, 2)[:header], chunk("IEND", nil)), document.Asset{}, workspace.ErrImageBroken},
		"文書.pdf":       {[]byte("%PDF-1.7\n1 0 obj\n"), document.Asset{}, workspace.ErrImageType},
		"文字だけ.png":     {[]byte("これは文字だけのファイル"), document.Asset{}, workspace.ErrImageType},
		"動く絵.gif":      {[]byte("GIF89a\x03\x00\x02\x00\x80\x00\x00"), document.Asset{}, workspace.ErrImageType},
		"新しい形.webp":    {[]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), document.Asset{}, workspace.ErrImageType},
		"空.png":        {nil, document.Asset{}, workspace.ErrImageType},
	}
	for value := range uint16(11) {
		want := flat(document.PNG)
		if value >= 5 && value <= 8 {
			want.Width, want.Height = 2, 3
		}
		samples[fmt.Sprintf("向き%d.png", value)] = sample{pngTurned(value), want, nil}
		want.Type = document.JPEG
		samples[fmt.Sprintf("向き%d.jpg", value)] = sample{jpegTurned(exif(binary.BigEndian, "MM", value)), want, nil}
		samples[fmt.Sprintf("逆順の向き%d.jpg", value)] = sample{jpegTurned(exif(binary.LittleEndian, "II", value)), want, nil}
	}
	for name, s := range samples {
		asset, content, err := folder.LoadImage(imageFile(t, name, s.content))
		if asset != s.want || !errors.Is(err, s.err) {
			t.Errorf("%s = %+v, %v, want %+v, %v", name, asset, err, s.want, s.err)
		}
		if err == nil && !bytes.Equal(content, s.content) {
			t.Errorf("%s の元データが違う", name)
		}
	}
	if _, _, err := folder.LoadImage(t.TempDir()); !errors.Is(err, workspace.ErrImageType) {
		t.Errorf("フォルダ = %v", err)
	}
	if _, _, err := folder.LoadImage(filepath.Join(t.TempDir(), "ない.png")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("ないファイル = %v", err)
	}
}

func TestImagesCutAnywhereAreRefused(t *testing.T) {
	folder := start(t, t.TempDir()).storage
	turn := exif(binary.LittleEndian, "II", 6)
	for name, content := range map[string][]byte{"切れた.png": pngTurned(6), "切れた.jpg": jpegTurned(turn)} {
		for length := range content {
			if _, _, err := folder.LoadImage(imageFile(t, name, content[:length])); !errors.Is(err, workspace.ErrImageBroken) && !errors.Is(err, workspace.ErrImageType) {
				t.Errorf("%s の先頭 %d バイト = %v", name, length, err)
			}
		}
	}
	for length := range turn {
		if _, _, err := folder.LoadImage(imageFile(t, "向きの途中.jpg", jpegTurned(turn[:length]))); err != nil {
			t.Errorf("向きの情報が %d バイトで終わる JPEG = %v", length, err)
		}
	}
	damaged := pngOf(3, 2)
	damaged[len(damaged)-20] ^= 1
	if _, _, err := folder.LoadImage(imageFile(t, "壊れた.png", damaged)); !errors.Is(err, workspace.ErrImageBroken) {
		t.Errorf("中身が 1 ビット違う PNG = %v", err)
	}
}

type mac map[string][]string

func (mac) ChooseFile() (string, error)                 { return "", nil }
func (mac) ChooseImage() (string, error)                { return "", nil }
func (mac) Reveal(document.FileID) error                { return nil }
func (m mac) Received(received string) (paths []string) { return m[received] }

type placing struct {
	app
	screen *screen.Documents
	mac    mac
}

func startPlacing(t testing.TB) placing {
	t.Helper()
	return startPlacingWith(t, func(f *appfolder.Folder) workspace.Storage { return f })
}

func startPlacingWith(t testing.TB, wrap func(*appfolder.Folder) workspace.Storage) placing {
	t.Helper()
	a := startWith(t, t.TempDir(), wrap)
	must[document.FileID](t)(a.Import(outside(t, outsideID), ""))
	must[session.Snapshot](t)(a.OpenFile(outsideID))
	files := mac{}
	return placing{a, screen.NewDocuments(a.session, a.Workspace, files), files}
}

func (p placing) receive(paths ...string) string {
	received := fmt.Sprint("受け取り", len(p.mac))
	p.mac[received] = paths
	return received
}

func (p placing) now(t testing.TB) session.Snapshot {
	t.Helper()
	return must[session.Snapshot](t)(p.session.Get(outsideID))
}

func (p placing) place(t testing.TB, at screen.ImagePlace, paths ...string) screen.TakenImages {
	t.Helper()
	return must[screen.TakenImages](t)(p.screen.PlaceImages(outsideID, p.now(t).Revision, p.receive(paths...), at))
}

func (p placing) attributes(t testing.TB, id document.ElementID) document.Attributes {
	t.Helper()
	return p.now(t).Document.Contents().Elements[id].Attributes
}

func (p placing) saves(t testing.TB, id document.FileID, want map[string][]byte) {
	t.Helper()
	check(t, p.Save(id))
	contents := read(t, p.body(id)).Document.Contents()
	got := map[string][]byte{}
	for asset, row := range contents.Assets {
		got[string(asset)] = must[[]byte](t)(image(p.body(id), asset, row.Type))
	}
	if !maps.EqualFunc(got, want, bytes.Equal) {
		t.Errorf("本体の画像 = %v, want %v", slices.Sorted(maps.Keys(got)), slices.Sorted(maps.Keys(want)))
	}
}

func (p placing) assetOf(t testing.TB, id document.ElementID) string {
	t.Helper()
	return string(p.attributes(t, id).Content.(document.Image).Asset)
}

func TestDroppedImagesAreCenteredAndShiftedInOneChange(t *testing.T) {
	p := startPlacing(t)
	frame := document.ElementID("frame")
	must[session.Snapshot](t)(p.session.Apply(outsideID, p.now(t).Revision, document.CreateElement{
		ID: frame, Parent: document.InPage("first"), Index: 1,
		Attributes: document.Attributes{X: 1000, Y: 1000, Width: 300, Height: 200, Content: document.Frame{}},
	}))
	before := p.now(t).Document.Contents()

	taken := p.place(t, screen.ImagePlace{Page: "first", X: 50, Y: -40}, imageFile(t, "旅.の.写真.png", pngOf(401, 300)), imageFile(t, ".jpg", jpegOf(20, 10)))
	small, inside := taken.Placed, p.place(t, screen.ImagePlace{Page: "first", Parent: &frame, X: 150, Y: 100},
		imageFile(t, "横長.png", pngOf(900, 300)), imageFile(t, "縦長.png", pngOf(300, 700)), imageFile(t, "収まる.png", pngOf(300, 200))).Placed
	type rect struct{ x, y, width, height float64 }
	for i, want := range []struct {
		id   document.ElementID
		name string
		at   rect
	}{
		{small[0], "旅.の.写真", rect{-151, -190, 401, 300}},
		{small[1], ".jpg", rect{40 + 16, -45 + 16, 20, 10}},
		{inside[0], "横長", rect{0, 50, 300, 100}},
		{inside[1], "縦長", rect{107 + 16, 0 + 16, 85.71, 200}},
		{inside[2], "収まる", rect{0 + 32, 0 + 32, 300, 200}},
	} {
		got := p.attributes(t, want.id)
		if at := (rect{got.X, got.Y, got.Width, got.Height}); at != want.at || got.Name != want.name {
			t.Errorf("%d 枚目 = %q %+v, want %q %+v", i, got.Name, at, want.name, want.at)
		}
	}
	contents := p.now(t).Document.Contents()
	if got, want := contents.Pages["first"].Children, []document.ElementID{"photo", frame, small[0], small[1]}; !slices.Equal(got, want) {
		t.Errorf("ページの順番 = %v, want %v", got, want)
	}
	if got := contents.Elements[frame].Children; !slices.Equal(got, inside) {
		t.Errorf("フレームの順番 = %v, want %v", got, inside)
	}
	must[int](t)(p.screen.Undo(outsideID, must[int](t)(p.screen.Undo(outsideID, p.now(t).Revision))))
	if got := p.now(t).Document.Contents(); !reflect.DeepEqual(got, before) {
		t.Errorf("置いた回数だけ取り消した後 = %+v, want %+v", got, before)
	}
}

func TestRefusedFilesAreNamedWithReasons(t *testing.T) {
	p := startPlacing(t)
	before := p.now(t)
	locked := imageFile(t, "読めない.png", pngOf(3, 2))
	check(t, os.Chmod(locked, 0))
	refused := []string{
		imageFile(t, "資料.pdf", []byte("%PDF-1.7")), imageFile(t, "切れた.png", pngOf(3, 2)[:60]), imageFile(t, "巨大.png", withHeader(20_000, 20_000)), locked,
	}
	want := []screen.RefusedImage{{File: "資料.pdf", Reason: "type"}, {File: "切れた.png", Reason: "broken"}, {File: "巨大.png", Reason: "large"}, {File: "読めない.png", Reason: "unreadable"}}

	none := p.place(t, screen.ImagePlace{Page: "first"}, refused...)
	if !reflect.DeepEqual(none, screen.TakenImages{Revision: before.Revision, Refused: want}) || !reflect.DeepEqual(p.now(t), before) {
		t.Errorf("取り込めないファイルだけを置いた結果 = %+v", none)
	}
	some := p.place(t, screen.ImagePlace{Page: "first"}, append(refused, imageFile(t, "写真.png", pngOf(3, 2)))...)
	if !reflect.DeepEqual(some.Refused, want) || len(some.Placed) != 1 || some.Revision != before.Revision+1 {
		t.Errorf("1 つだけ取り込める結果 = %+v", some)
	}
	if replaced := must[screen.TakenImages](t)(p.screen.ReplaceImage(outsideID, some.Revision, p.receive(refused[0]), some.Placed[0])); !reflect.DeepEqual(replaced, screen.TakenImages{Revision: some.Revision, Refused: want[:1]}) {
		t.Errorf("PDF に差し替えた結果 = %+v", replaced)
	}
}

func TestSameImageIsStoredOnce(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	first := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "元.png", content), imageFile(t, "写し.png", content)).Placed
	asset := p.assetOf(t, first[0])
	images := map[string][]byte{"photo": picture("photo"), asset: content}
	p.saves(t, outsideID, images)

	check(t, p.CloseFile(outsideID))
	must[session.Snapshot](t)(p.OpenFile(outsideID))
	again := p.place(t, screen.ImagePlace{Page: "second"}, imageFile(t, "後.png", content)).Placed
	if got := p.assetOf(t, again[0]); got != asset {
		t.Errorf("開き直した後の画像 = %q, want %q", got, asset)
	}
	p.saves(t, outsideID, images)
	for id, want := range map[document.ElementID]string{first[0]: "元.png", first[1]: "写し.png", again[0]: "後.png"} {
		if got := p.attributes(t, id).Content.(document.Image).File; got != want {
			t.Errorf("ファイルの名前 = %q, want %q", got, want)
		}
	}
}

func TestDeletedImageReturnsUntilTheFileIsClosed(t *testing.T) {
	p := startPlacing(t)
	content := jpegOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.jpg", content)).Placed[0]
	asset := p.assetOf(t, placed)
	images := map[string][]byte{"photo": picture("photo"), asset: content}
	p.saves(t, outsideID, images)

	must[int](t)(p.screen.DeleteElements(outsideID, p.now(t).Revision, []document.ElementID{placed, "photo"}))
	check(t, p.Save(outsideID))
	must[int](t)(p.screen.Undo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, images)

	must[int](t)(p.screen.DeleteElements(outsideID, p.now(t).Revision, []document.ElementID{placed}))
	check(t, p.CloseFile(outsideID))
	must[session.Snapshot](t)(p.OpenFile(outsideID))
	must[session.Snapshot](t)(p.session.Apply(outsideID, p.now(t).Revision, document.RenameFile{Name: "消した後"}))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo")})
}

func TestImageIsSavedAgainAfterUndoAndRedo(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.png", content)).Placed[0]
	asset := p.assetOf(t, placed)
	check(t, p.Save(outsideID))
	must[int](t)(p.screen.Undo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo")})
	must[int](t)(p.screen.Redo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo"), asset: content})
}

func TestImagePlacedBeforeSavingIsInTheCopy(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	path := imageFile(t, "写真.png", content)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, path).Placed[0]
	asset := p.assetOf(t, placed)
	check(t, os.Remove(path))
	copied := must[document.FileID](t)(p.screen.SaveAs(outsideID, "別名"))
	images := map[string][]byte{"photo": picture("photo"), asset: content}
	p.saves(t, copied, images)
}

type copying struct {
	*appfolder.Folder
	during func()
}

func (c *copying) Place(id document.FileID, folder workspace.FolderID) error {
	if c.during != nil {
		c.during()
	}
	return c.Folder.Place(id, folder)
}

func TestImagePlacedWhileSavingAsMovesToTheCopy(t *testing.T) {
	storage := &copying{}
	p := startPlacingWith(t, func(f *appfolder.Folder) workspace.Storage { storage.Folder = f; return storage })
	content := pngOf(3, 2)
	var placed document.ElementID
	storage.during = func() {
		placed = p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "途中.png", content)).Placed[0]
	}
	copied := must[document.FileID](t)(p.screen.SaveAs(outsideID, "別名"))
	image := must[session.Snapshot](t)(p.session.Get(copied)).Document.Contents().Elements[placed].Content.(document.Image)
	p.saves(t, copied, map[string][]byte{"photo": picture("photo"), string(image.Asset): content})
}

func TestReplacedImageKeepsItsCornerAndWidth(t *testing.T) {
	p := startPlacing(t)
	before := p.attributes(t, "photo")
	replaced := must[screen.TakenImages](t)(p.screen.ReplaceImage(outsideID, p.now(t).Revision, p.receive(imageFile(t, "後.jpg", jpegOf(30, 70))), "photo"))
	want := before
	want.Height = 46.67
	want.Content = document.Image{Asset: document.AssetID(p.assetOf(t, "photo")), File: "後.jpg"}
	if got := p.attributes(t, "photo"); got != want || want.Content == before.Content {
		t.Errorf("差し替えた画像 = %+v, want %+v", got, want)
	}
	must[int](t)(p.screen.Undo(outsideID, replaced.Revision))
	if got := p.attributes(t, "photo"); got != before {
		t.Errorf("取り消した画像 = %+v, want %+v", got, before)
	}
}

func TestScreenReceivesTheOriginalOfAnImage(t *testing.T) {
	p := startPlacing(t)
	content := jpegOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.jpg", content)).Placed[0]
	get := func(asset string, kind document.AssetType) (int, []byte) {
		asked := url.Values{"file": {string(outsideID)}, "asset": {asset}, "type": {string(kind)}}
		answer := httptest.NewRecorder()
		p.screen.ServeHTTP(answer, httptest.NewRequest(http.MethodGet, "/?"+asked.Encode(), nil))
		return answer.Code, answer.Body.Bytes()
	}
	asset := p.assetOf(t, placed)
	shows := func(when string) {
		t.Helper()
		for id, want := range map[string][]byte{"photo": picture("photo"), asset: content} {
			kind := document.PNG
			if id == asset {
				kind = document.JPEG
			}
			if code, got := get(id, kind); code != http.StatusOK || !bytes.Equal(got, want) {
				t.Errorf("%sの画像 %q = %d, %d バイト", when, id, code, len(got))
			}
		}
	}
	shows("保存する前")
	check(t, p.CloseFile(outsideID))
	shows("閉じた後")
	if code, _ := get("ない", document.PNG); code != http.StatusNotFound {
		t.Errorf("ない画像 = %d", code)
	}
}
