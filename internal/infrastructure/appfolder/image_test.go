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
	"io"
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
	"aigaki/internal/infrastructure/designfile"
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

func between(content []byte, at int, more ...[]byte) []byte {
	return slices.Concat(content[:at], slices.Concat(more...), content[at:])
}

func frameHeader(width, height uint16) []byte {
	size := binary.BigEndian.AppendUint16(binary.BigEndian.AppendUint16([]byte{0xff, 0xc0, 0, 11, 8}, height), width)
	return append(size, 1, 1, 0x11, 0)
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
	plain, photo := pngOf(3, 2), jpegOf(3, 2)
	scan := bytes.Index(photo, []byte{0xff, 0xda})
	type sample struct {
		content []byte
		want    document.Asset
		err     error
	}
	samples := map[string]sample{
		"写真.png":          {pngOf(3, 2), flat(document.PNG), nil},
		"写真.jpg":          {jpegOf(3, 2), flat(document.JPEG), nil},
		"中身は JPEG.png":    {jpegOf(3, 2), flat(document.JPEG), nil},
		"中身は PNG.pdf":     {pngOf(3, 2), flat(document.PNG), nil},
		"パレット.png":        {paletted.Bytes(), flat(document.PNG), nil},
		"順に細かくなる.jpg":     {progressive, flat(document.JPEG), nil},
		"続きがある.png":       {append(pngOf(3, 2), "続き"...), flat(document.PNG), nil},
		"続きがある.jpg":       {append(jpegOf(3, 2), "続き"...), flat(document.JPEG), nil},
		"上限.png":          {withHeader(10_000, 10_000), document.Asset{Type: document.PNG, Width: 10_000, Height: 10_000}, nil},
		"上限を超える.png":      {withHeader(10_000, 10_001), document.Asset{}, workspace.ErrImageTooLarge},
		"桁があふれる.png":      {withHeader(1<<31, 1<<31), document.Asset{}, workspace.ErrImageTooLarge},
		"幅がない.png":        {withHeader(0, 2), document.Asset{}, workspace.ErrImageBroken},
		"高さがない.jpg":       {jpegOf(3, 0), document.Asset{}, workspace.ErrImageBroken},
		"絵が壊れている.png":     {slices.Concat(plain[:header], chunk("IDAT", []byte("壊れた絵")), chunk("IEND", nil)), flat(document.PNG), nil},
		"絵がない.png":        {slices.Concat(pngOf(3, 2)[:header], chunk("IEND", nil)), document.Asset{}, workspace.ErrImageBroken},
		"寸法が後にある.png":     {between(plain, signature, chunk("tEXt", []byte("a\x00b"))), document.Asset{}, workspace.ErrImageBroken},
		"寸法が短い.png":       {slices.Concat(plain[:signature], chunk("IHDR", plain[signature+8:signature+16]), plain[header:]), document.Asset{}, workspace.ErrImageBroken},
		"寸法が絵の前に 2 つ.png": {between(plain, header, plain[signature:header]), document.Asset{}, workspace.ErrImageBroken},
		"寸法が絵の後に 2 つ.png": {between(plain, len(plain)-12, plain[signature:header]), document.Asset{}, workspace.ErrImageBroken},
		"寸法が絵の前に 2 つ.jpg": {between(photo, scan, frameHeader(10, 10)), document.Asset{}, workspace.ErrImageBroken},
		"寸法が絵の後に 2 つ.jpg": {between(photo, len(photo)-2, frameHeader(10, 10)), document.Asset{}, workspace.ErrImageBroken},
		"文書.pdf":          {[]byte("%PDF-1.7\n1 0 obj\n"), document.Asset{}, workspace.ErrImageType},
		"文字だけ.png":        {[]byte("これは文字だけのファイル"), document.Asset{}, workspace.ErrImageType},
		"動く絵.gif":         {[]byte("GIF89a\x03\x00\x02\x00\x80\x00\x00"), document.Asset{}, workspace.ErrImageType},
		"新しい形.webp":       {[]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), document.Asset{}, workspace.ErrImageType},
		"空.png":           {nil, document.Asset{}, workspace.ErrImageType},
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
	heavy := imageFile(t, "重い.png", pngOf(3, 2))
	check(t, os.Truncate(heavy, designfile.MostImageBytes+1))
	if _, _, err := folder.LoadImage(heavy); !errors.Is(err, workspace.ErrImageTooLarge) {
		t.Errorf("上限より 1 バイト大きいファイル = %v", err)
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
	for name, content := range map[string][]byte{"切れた.png": pngOf(3, 2), "切れた.jpg": jpegOf(3, 2)} {
		for length := range content {
			if _, _, err := folder.LoadImage(imageFile(t, name, content[:length])); !errors.Is(err, workspace.ErrImageBroken) && !errors.Is(err, workspace.ErrImageType) {
				t.Errorf("%s の先頭 %d バイト = %v", name, length, err)
			}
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
func (mac) Trash(document.FileID) error                 { return nil }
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

func (p placing) take(t testing.TB, paths ...string) (seen []screen.SeenImage) {
	t.Helper()
	taken := p.screen.TakeImages(outsideID, p.receive(paths...))
	if taken.Refused != nil {
		t.Fatalf("画像を取り込めない: %+v", taken.Refused)
	}
	for _, image := range taken.Images {
		seen = append(seen, screen.SeenImage{Asset: image.Asset, File: image.File})
	}
	return seen
}

func (p placing) place(t testing.TB, at screen.ImagePlace, paths ...string) []document.ElementID {
	t.Helper()
	return must[screen.PlacedImages](t)(p.screen.PlaceImages(outsideID, p.now(t).Revision, p.take(t, paths...), at, nil)).Placed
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

	small := p.place(t, screen.ImagePlace{Page: "first", X: 50, Y: -40}, imageFile(t, "旅.の.写真.png", pngOf(401, 300)), imageFile(t, ".jpg", jpegOf(20, 10)))
	inside := p.place(t, screen.ImagePlace{Page: "first", Parent: &frame, X: 150, Y: 100},
		imageFile(t, "横長.png", pngOf(900, 300)), imageFile(t, "縦長.png", pngOf(300, 700)), imageFile(t, "収まる.png", pngOf(300, 200)))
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
	must[screen.Step](t)(p.screen.Undo(outsideID, must[screen.Step](t)(p.screen.Undo(outsideID, p.now(t).Revision)).Revision))
	if got := p.now(t).Document.Contents(); !reflect.DeepEqual(got, before) {
		t.Errorf("置いた回数だけ取り消した後 = %+v, want %+v", got, before)
	}
}

func TestImagesFitTheLaidOutSizeOfTheFrame(t *testing.T) {
	const fixed, hug = document.Fixed, document.HugContent
	type pads = document.Padding
	px, variable := document.Direct[float64], document.FromVariable[float64]
	for name, c := range map[string]struct {
		width, height document.Sizing
		padding       document.Padding
		want          [2]float64
	}{
		"固定":       {fixed, fixed, pads{}, [2]float64{60, 40}},
		"幅が内容に合う":  {hug, fixed, pads{}, [2]float64{75, 50}},
		"高さが内容に合う": {fixed, hug, pads{}, [2]float64{60, 40}},
		"両方が内容に合う": {hug, hug, pads{}, [2]float64{300, 200}},
		"左の余白":     {fixed, hug, pads{Left: px(15)}, [2]float64{45, 30}},
		"右の余白":     {fixed, hug, pads{Right: px(30)}, [2]float64{30, 20}},
		"上の余白":     {hug, fixed, pads{Top: px(10)}, [2]float64{60, 40}},
		"下の余白":     {hug, fixed, pads{Bottom: px(30)}, [2]float64{30, 20}},
		"ライトの値が大きい変数の余白": {fixed, hug, pads{Left: variable("day")}, [2]float64{30, 20}},
		"ダークの値が大きい変数の余白": {fixed, hug, pads{Left: variable("night")}, [2]float64{15, 10}},
		"余白が幅より広い":       {fixed, fixed, pads{Left: px(40), Right: px(40)}, [2]float64{75, 50}},
	} {
		p := startPlacing(t)
		frame := document.ElementID("frame")
		must[session.Snapshot](t)(p.session.Apply(outsideID, p.now(t).Revision, document.CreateElement{
			ID: frame, Parent: document.InPage("first"), Index: 1,
			Attributes: document.Attributes{WidthBy: c.width, HeightBy: c.height, Content: document.Frame{Layout: &document.Layout{Direction: document.Vertical, Padding: c.padding}}},
		}))
		laid := map[document.ElementID]screen.Rect{frame: {Width: 60, Height: 50}}
		placed := must[screen.PlacedImages](t)(p.screen.PlaceImages(outsideID, p.now(t).Revision, p.take(t, imageFile(t, "写真.png", pngOf(300, 200))), screen.ImagePlace{Page: "first", Parent: &frame}, laid)).Placed
		if got := p.attributes(t, placed[0]); got.Width != c.want[0] || got.Height != c.want[1] {
			t.Errorf("%s: 置いた画像 = %v × %v, want %v", name, got.Width, got.Height, c.want)
		}
	}
}

func TestImagesAreNotPlacedInElementsThatCannotHoldThem(t *testing.T) {
	p := startPlacing(t)
	seen, before := p.take(t, imageFile(t, "写真.png", pngOf(3, 2))), p.now(t)
	for name, parent := range map[string]document.ElementID{"なくなったフレーム": "gone", "画像": "photo"} {
		if _, err := p.screen.PlaceImages(outsideID, before.Revision, seen, screen.ImagePlace{Page: "first", Parent: &parent}, nil); err == nil || !reflect.DeepEqual(p.now(t), before) {
			t.Errorf("%sに置いた結果 = %v, want 断って、文書を変えない", name, err)
		}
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

	taken := p.screen.TakeImages(outsideID, p.receive(append(refused, imageFile(t, "写真.jpg", jpegOf(3, 2)))...))
	if !reflect.DeepEqual(taken.Refused, want) || !reflect.DeepEqual(p.now(t), before) {
		t.Errorf("取り込めないファイル = %+v", taken.Refused)
	}
	if len(taken.Images) != 1 || taken.Images[0] != (screen.Image{Asset: workspace.ImageID(jpegOf(3, 2)), Type: "jpeg", File: "写真.jpg", Width: 3, Height: 2}) {
		t.Errorf("取り込めたファイル = %+v", taken.Images)
	}
	if _, err := p.screen.PlaceImages(outsideID, before.Revision, []screen.SeenImage{{Asset: "受け取っていない"}}, screen.ImagePlace{Page: "first"}, nil); !errors.Is(err, document.ErrValue) || !reflect.DeepEqual(p.now(t), before) {
		t.Errorf("受け取っていない画像を置いた結果 = %v", err)
	}
}

func TestTurnedImagesArePlacedOnTheirSide(t *testing.T) {
	p := startPlacing(t)
	turned := func(name string, content []byte) screen.SeenImage {
		seen := p.take(t, imageFile(t, name, content))[0]
		seen.Turned = true
		return seen
	}
	size := func(id document.ElementID) [4]float64 {
		attributes := p.attributes(t, id)
		row := p.now(t).Document.Contents().Assets[attributes.Content.(document.Image).Asset]
		return [4]float64{attributes.Width, attributes.Height, float64(row.Width), float64(row.Height)}
	}
	placed := must[screen.PlacedImages](t)(p.screen.PlaceImages(outsideID, p.now(t).Revision, []screen.SeenImage{turned("横倒し.jpg", jpegOf(30, 20))}, screen.ImagePlace{Page: "first"}, nil))
	if got, want := size(placed.Placed[0]), ([4]float64{20, 30, 20, 30}); got != want {
		t.Errorf("横倒しの画像 = %v, want %v", got, want)
	}
	must[int](t)(p.screen.ReplaceImage(outsideID, placed.Revision, turned("横倒し.png", pngOf(40, 10)), "photo"))
	if got, want := size("photo"), ([4]float64{20, 80, 10, 40}); got != want {
		t.Errorf("横倒しの画像に差し替えた結果 = %v, want %v", got, want)
	}
}

func forged(t *testing.T, a app, id document.AssetID, row document.Asset, content []byte) (document.FileID, error) {
	t.Helper()
	contents := design(outsideID, "もらった")
	contents.Assets = map[document.AssetID]document.Asset{id: row}
	contents.Elements["photo"] = document.Element{Attributes: document.Attributes{Width: 3, Height: 2, Content: document.Image{Asset: id}}}
	path := filepath.Join(t.TempDir(), "もらった.aigaki")
	doc := must[document.Document](t)(document.New(contents))
	check(t, designfile.Write(path, session.Snapshot{Document: doc}, func(document.AssetID) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(content)), nil
	}))
	return a.Import(path, "")
}

func TestImportedImagesAreCheckedLikePlacedOnes(t *testing.T) {
	real := pngOf(3, 2)
	row := document.Asset{Type: document.PNG, Width: 3, Height: 2}
	fake := append(pngOf(3, 2), "偽物"...)
	for name, c := range map[string]struct {
		id      document.AssetID
		row     document.Asset
		content []byte
		want    error
	}{
		"本物":        {workspace.ImageID(real), row, real, nil},
		"横倒しの行":     {workspace.ImageID(real), row.Turned(), real, nil},
		"ほかの形の識別子":  {"photo", row, fake, nil},
		"識別子と違う中身":  {workspace.ImageID(real), row, fake, appfolder.ErrOtherImage},
		"寸法が違う行":    {workspace.ImageID(real), document.Asset{Type: document.PNG, Width: 30, Height: 2}, real, appfolder.ErrOtherImage},
		"種類が違う行":    {"photo", row, jpegOf(3, 2), appfolder.ErrOtherImage},
		"切れた画像":     {"photo", row, real[:60], workspace.ErrImageBroken},
		"HTML":      {"photo", row, []byte("<html>"), workspace.ErrImageType},
		"1 億画素を超える": {"photo", document.Asset{Type: document.PNG, Width: 20_000, Height: 20_000}, withHeader(20_000, 20_000), workspace.ErrImageTooLarge},
	} {
		a := start(t, t.TempDir())
		_, err := forged(t, a, c.id, c.row, c.content)
		if !errors.Is(err, c.want) {
			t.Errorf("%s = %v, want %v", name, err, c.want)
		}
		if files := a.list(t).Files; (len(files) == 1) != (c.want == nil) {
			t.Errorf("%s を取り込んだ後の一覧 = %+v", name, files)
		}
	}
}

func TestImageAlreadyInTheFileKeepsItsRow(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	row := document.Asset{Type: document.PNG, Width: 2, Height: 3}
	id := must[document.FileID](t)(forged(t, p.app, workspace.ImageID(content), row, content))
	open := must[session.Snapshot](t)(p.OpenFile(id))
	var seen []screen.SeenImage
	for _, image := range p.screen.TakeImages(id, p.receive(imageFile(t, "同じ.png", content), imageFile(t, "別.png", pngOf(5, 5)))).Images {
		seen = append(seen, screen.SeenImage{Asset: image.Asset, File: image.File})
	}
	placed := must[screen.PlacedImages](t)(p.screen.PlaceImages(id, open.Revision, seen, screen.ImagePlace{Page: "first"}, nil)).Placed
	contents := must[session.Snapshot](t)(p.session.Get(id)).Document.Contents()
	if same := contents.Elements[placed[0]]; len(placed) != 2 || same.Width != 2 || same.Height != 3 || contents.Assets[workspace.ImageID(content)] != row {
		t.Errorf("行がある画像を置いた結果 = %+v", contents)
	}
}

func TestSameImageIsStoredOnce(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	first := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "元.png", content), imageFile(t, "写し.png", content))
	asset := p.assetOf(t, first[0])
	images := map[string][]byte{"photo": picture("photo"), asset: content}
	p.saves(t, outsideID, images)

	check(t, p.CloseFile(outsideID))
	must[session.Snapshot](t)(p.OpenFile(outsideID))
	again := p.place(t, screen.ImagePlace{Page: "second"}, imageFile(t, "後.png", content))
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
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.jpg", content))[0]
	asset := p.assetOf(t, placed)
	images := map[string][]byte{"photo": picture("photo"), asset: content}
	p.saves(t, outsideID, images)

	must[int](t)(p.screen.DeleteElements(outsideID, p.now(t).Revision, []document.ElementID{placed, "photo"}, nil, false, false))
	check(t, p.Save(outsideID))
	must[screen.Step](t)(p.screen.Undo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, images)

	must[int](t)(p.screen.DeleteElements(outsideID, p.now(t).Revision, []document.ElementID{placed}, nil, false, false))
	check(t, p.CloseFile(outsideID))
	must[session.Snapshot](t)(p.OpenFile(outsideID))
	must[session.Snapshot](t)(p.session.Apply(outsideID, p.now(t).Revision, document.RenameFile{Name: "消した後"}))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo")})
}

func TestImageIsSavedAgainAfterUndoAndRedo(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.png", content))[0]
	asset := p.assetOf(t, placed)
	check(t, p.Save(outsideID))
	must[screen.Step](t)(p.screen.Undo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo")})
	must[screen.Step](t)(p.screen.Redo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo"), asset: content})
}

func TestCopiedImageIsSavedAfterThePlacementIsUndone(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.png", content))[0]
	asset := p.assetOf(t, placed)
	must[[]document.ElementID](t)(p.screen.CopyElements(outsideID, p.now(t).Revision, []document.ElementID{placed, "photo"}, nil))
	must[screen.Step](t)(p.screen.Undo(outsideID, p.now(t).Revision))
	must[int](t)(p.screen.DeleteElements(outsideID, p.now(t).Revision, []document.ElementID{"photo"}, nil, false, false))
	check(t, p.Save(outsideID))
	as := map[document.ElementID]document.ElementID{placed: "placed2", "photo": "photo2"}
	must[int](t)(p.screen.PasteElements(outsideID, p.now(t).Revision, as, "first", nil, 16, nil))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo"), asset: content})
}

func TestOriginalsLastUntilTheFileIsDeleted(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.png", content))[0]
	asset := document.AssetID(p.assetOf(t, placed))
	must[screen.Step](t)(p.screen.Undo(outsideID, p.now(t).Revision))
	refused := errors.New("ゴミ箱に移せない")
	refuses(t, "削除", p.DeleteFile(outsideID, func(document.FileID) error { return refused }), refused)
	must[screen.Step](t)(p.screen.Redo(outsideID, p.now(t).Revision))
	p.saves(t, outsideID, map[string][]byte{"photo": picture("photo"), string(asset): content})

	check(t, p.DeleteFile(outsideID, p.trash))
	if got := p.Taken(outsideID, asset); got != (document.Asset{}) {
		t.Errorf("削除した後に残った元データ = %+v", got)
	}
}

func TestImagePlacedBeforeSavingIsInTheCopy(t *testing.T) {
	p := startPlacing(t)
	content := pngOf(3, 2)
	path := imageFile(t, "写真.png", content)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, path)[0]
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
		placed = p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "途中.png", content))[0]
	}
	copied := must[document.FileID](t)(p.screen.SaveAs(outsideID, "別名"))
	image := must[session.Snapshot](t)(p.session.Get(copied)).Document.Contents().Elements[placed].Content.(document.Image)
	p.saves(t, copied, map[string][]byte{"photo": picture("photo"), string(image.Asset): content})
}

func TestReplacedImageKeepsItsCornerAndWidth(t *testing.T) {
	p := startPlacing(t)
	before := p.attributes(t, "photo")
	replaced := must[int](t)(p.screen.ReplaceImage(outsideID, p.now(t).Revision, p.take(t, imageFile(t, "後.jpg", jpegOf(30, 70)))[0], "photo"))
	want := before
	want.Height = 46.67
	want.Content = document.Image{Asset: document.AssetID(p.assetOf(t, "photo")), File: "後.jpg"}
	if got := p.attributes(t, "photo"); got != want || want.Content == before.Content {
		t.Errorf("差し替えた画像 = %+v, want %+v", got, want)
	}
	must[screen.Step](t)(p.screen.Undo(outsideID, replaced))
	if got := p.attributes(t, "photo"); got != before {
		t.Errorf("取り消した画像 = %+v, want %+v", got, before)
	}
}

func TestScreenReceivesTheOriginalOfAnImage(t *testing.T) {
	p := startPlacing(t)
	content := jpegOf(3, 2)
	placed := p.place(t, screen.ImagePlace{Page: "first"}, imageFile(t, "写真.jpg", content))[0]
	get := func(file, asset string, kind document.AssetType) (int, []byte, http.Header) {
		asked := url.Values{"file": {file}, "asset": {asset}, "type": {string(kind)}}
		answer := httptest.NewRecorder()
		p.screen.ServeHTTP(answer, httptest.NewRequest(http.MethodGet, "/?"+asked.Encode(), nil))
		return answer.Code, answer.Body.Bytes(), answer.Result().Header
	}
	asset := p.assetOf(t, placed)
	shows := func(when string) {
		t.Helper()
		for id, want := range map[string][]byte{"photo": picture("photo"), asset: content} {
			kind := document.PNG
			if id == asset {
				kind = document.JPEG
			}
			code, got, header := get(string(outsideID), id, kind)
			if code != http.StatusOK || !bytes.Equal(got, want) {
				t.Errorf("%sの画像 %q = %d, %d バイト", when, id, code, len(got))
			}
			if header.Get("Content-Type") != "image/"+string(kind) || header.Get("X-Content-Type-Options") != "nosniff" {
				t.Errorf("%sの画像 %q のヘッダー = %v", when, id, header)
			}
		}
	}
	shows("保存する前")
	if code, _, _ := get(string(outsideID), asset, "html"); code != http.StatusNotFound {
		t.Errorf("PNG と JPEG のほかの種類で頼んだ画像 = %d", code)
	}
	if _, _, header := get(string(outsideID), asset, document.PNG); header.Get("Content-Type") != "image/png" {
		t.Errorf("PNG として頼んだ画像の種類 = %q", header.Get("Content-Type"))
	}
	check(t, p.CloseFile(outsideID))
	shows("閉じた後")
	check(t, os.WriteFile(filepath.Join(p.path, "外.aigaki"), bytesOf(t, p.body(outsideID)), 0o600))
	for _, none := range []struct {
		file, asset string
		kind        document.AssetType
	}{{string(outsideID), "ない", document.PNG}, {"../外", "photo", document.PNG}} {
		if code, _, _ := get(none.file, none.asset, none.kind); code != http.StatusNotFound {
			t.Errorf("渡さない画像 %+v = %d", none, code)
		}
	}
}

func TestOnlyAMissingImageIsAnsweredAsMissing(t *testing.T) {
	p := startPlacing(t)
	body := p.body(outsideID)
	for _, c := range []struct {
		when   string
		change func() error
		asset  string
		want   int
	}{
		{"本体を読めない", func() error { return os.Chmod(body, 0) }, "photo", http.StatusInternalServerError},
		{"本体を読めるようになった", func() error { return os.Chmod(body, 0o600) }, "photo", http.StatusOK},
		{"本体に、その画像がない", func() error { return nil }, "ない", http.StatusNotFound},
		{"本体が壊れた", func() error { return os.Truncate(body, 100) }, "photo", http.StatusInternalServerError},
		{"本体がない", func() error { return os.Remove(body) }, "photo", http.StatusNotFound},
	} {
		check(t, c.change())
		asked := url.Values{"file": {string(outsideID)}, "asset": {c.asset}, "type": {string(document.PNG)}}
		answer := httptest.NewRecorder()
		p.screen.ServeHTTP(answer, httptest.NewRequest(http.MethodGet, "/?"+asked.Encode(), nil))
		if answer.Code != c.want {
			t.Errorf("%sときの答え = %d, want %d。直し方: 画面は、404 の画像をもう取り直さない。404 は、画像がないと分かったときだけ返し、ほかの失敗は 500 で返す", c.when, answer.Code, c.want)
		}
	}
}
