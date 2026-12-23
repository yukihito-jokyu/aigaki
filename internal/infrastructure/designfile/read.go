package designfile

import (
	"archive/zip"
	"bytes"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"os"
	"strings"
	"time"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/session"
)

const maxJSONSize = 64 << 20

var ErrVersion = errors.New("この版の形式には対応していません")

func Read(path string) (session.Snapshot, error) {
	f, err := os.Open(path)
	if err != nil {
		return session.Snapshot{}, err
	}
	defer f.Close()
	return read(f)
}

type Opened struct {
	session.Snapshot
	archive archive
	file    *os.File
}

func Open(path string) (_ *Opened, err error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			f.Close()
		}
	}()
	a, err := open(f)
	if err != nil {
		return nil, err
	}
	version, err := a.read()
	return &Opened{version, a, f}, err
}

func (o *Opened) Image(id document.AssetID, kind document.AssetType) ([]byte, error) {
	return o.archive.content(imageName(id, kind))
}

func (o *Opened) Close() error {
	return o.file.Close()
}

func ReadImage(path string, id document.AssetID, kind document.AssetType) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	a, err := open(f)
	if err != nil {
		return nil, err
	}
	if err := a.checkSizes(); err != nil {
		return nil, err
	}
	return a.content(imageName(id, kind))
}

type Summary struct {
	ID       document.FileID
	Name     string
	Revision int
	SavedAt  time.Time
}

func Summarize(path string) (Summary, error) {
	f, err := os.Open(path)
	if err != nil {
		return Summary{}, err
	}
	defer f.Close()
	a, err := open(f)
	if err != nil {
		return Summary{}, err
	}
	if err := a.checkSizes(); err != nil {
		return Summary{}, err
	}
	var settings documentJSON
	if err := a.decode(documentName, &settings); err != nil {
		return Summary{}, err
	}
	return Summary{a.manifest.FileID, settings.Name, a.manifest.Revision, a.manifest.SavedAt.UTC()}, nil
}

type archive struct {
	files    map[string]*zip.File
	manifest manifestJSON
}

func open(f *os.File) (archive, error) {
	info, err := f.Stat()
	if err != nil {
		return archive{}, err
	}
	reader, err := zip.NewReader(f, info.Size())
	if err != nil {
		return archive{}, err
	}
	a := archive{files: make(map[string]*zip.File, len(reader.File))}
	left := uint64(info.Size())
	for _, file := range reader.File {
		if a.files[file.Name] != nil {
			return archive{}, fmt.Errorf("%q が 2 つあります", file.Name)
		}
		if file.CompressedSize64 > left {
			return archive{}, errors.New("中身の大きさの合計が、ファイルの大きさを超えています")
		}
		left -= file.CompressedSize64
		a.files[file.Name] = file
	}
	if file := a.files[manifestName]; file != nil && file.UncompressedSize64 > maxJSONSize {
		return archive{}, errTooLarge
	}
	content, err := a.content(manifestName)
	if err != nil {
		return archive{}, err
	}
	var format struct {
		Version int `json:"formatVersion"`
	}
	if err := json.Unmarshal(content, &format); err != nil {
		return archive{}, fmt.Errorf("%s: %w", manifestName, err)
	}
	if format.Version != formatVersion {
		return archive{}, fmt.Errorf("%w: %d", ErrVersion, format.Version)
	}
	if err := a.decode(manifestName, &a.manifest); err != nil {
		return archive{}, err
	}
	complete, err := json.Marshal(a.manifest, options)
	if err != nil {
		return archive{}, err
	}
	return a, a.same(manifestName, complete)
}

var errTooLarge = fmt.Errorf("画像を除く中身が %d MB を超えています", maxJSONSize>>20)

func (a archive) checkSizes() error {
	left := uint64(maxJSONSize)
	for name, file := range a.files {
		if strings.HasPrefix(name, imageFolder) {
			if file.Method != zip.Store {
				return fmt.Errorf("%q が圧縮されています", name)
			}
			continue
		}
		if file.UncompressedSize64 > left {
			return errTooLarge
		}
		left -= file.UncompressedSize64
	}
	return nil
}

func (a archive) content(name string) ([]byte, error) {
	var content bytes.Buffer
	if err := a.copy(&content, name); err != nil {
		return nil, err
	}
	return content.Bytes(), nil
}

func (a archive) copy(to io.Writer, name string) error {
	file := a.files[name]
	if file == nil {
		return fmt.Errorf("%q がありません", name)
	}
	r, err := file.Open()
	if err != nil {
		return fmt.Errorf("%q: %w", name, err)
	}
	defer r.Close()
	sum := crc32.NewIEEE()
	_, err = io.Copy(io.MultiWriter(to, sum), r)
	// archive/zip は、データディスクリプタがなく CRC が 0 の項目では、中身の CRC を比べない。
	if err == nil && sum.Sum32() != file.CRC32 {
		err = zip.ErrChecksum
	}
	if err != nil {
		return fmt.Errorf("%q: %w", name, err)
	}
	return nil
}

func (a archive) decode(name string, to any) error {
	content, err := a.content(name)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(content, to, options); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

func read(f *os.File) (session.Snapshot, error) {
	a, err := open(f)
	if err != nil {
		return session.Snapshot{}, err
	}
	return a.read()
}

func (a archive) read() (session.Snapshot, error) {
	version, err := a.version()
	if err != nil {
		return session.Snapshot{}, err
	}
	return version, a.matches(version)
}

func (a archive) version() (session.Snapshot, error) {
	if err := a.checkSizes(); err != nil {
		return session.Snapshot{}, err
	}
	contents, err := a.contents()
	if err != nil {
		return session.Snapshot{}, err
	}
	doc, err := document.New(contents)
	return session.Snapshot{Document: doc, Revision: a.manifest.Revision}, err
}

func (a archive) checkRequired() error {
	version, err := a.version()
	if err != nil {
		return nil
	}
	items, err := encode(version, a.manifest.SavedAt)
	if err != nil {
		return err
	}
	return a.same(manifestName, items[0].json)
}

func (a archive) contents() (document.Contents, error) {
	var settings documentJSON
	var components map[document.ComponentID]componentJSON
	var variables variablesJSON
	if err := errors.Join(
		a.decode(documentName, &settings),
		a.decode(componentsName, &components),
		a.decode(variablesName, &variables),
	); err != nil {
		return document.Contents{}, err
	}
	listed := map[document.PageID]bool{}
	for _, id := range settings.Pages {
		if listed[id] {
			return document.Contents{}, fmt.Errorf("ページ %q: %w", id, document.ErrDuplicateID)
		}
		listed[id] = true
	}
	all := elements{}
	c := document.Contents{
		ID:         a.manifest.FileID,
		Settings:   document.Settings{Name: settings.Name, Mode: settings.Mode, PageOrder: settings.Pages},
		Pages:      map[document.PageID]document.Page{},
		Elements:   all,
		Components: map[document.ComponentID]document.Component{},
		Colors: convert(variables.Colors, func(v variableJSON[document.Color]) document.Variable[document.Color] {
			return document.Variable[document.Color](v)
		}),
		Numbers: convert(variables.Numbers, func(v variableJSON[float64]) document.Variable[float64] { return document.Variable[float64](v) }),
		Assets:  convert(settings.Assets, func(asset assetJSON) document.Asset { return document.Asset(asset) }),
	}
	for _, id := range settings.Pages {
		var page pageJSON
		if err := a.decode(pageName(id), &page); err != nil {
			return document.Contents{}, err
		}
		children, err := all.decode(page.Children)
		if err != nil {
			return document.Contents{}, err
		}
		c.Pages[id] = document.Page{Name: page.Name, Mode: page.Mode, Children: children}
	}
	for id, from := range components {
		component := document.Component{Name: from.Name}
		for _, axis := range from.Axes {
			component.Axes = append(component.Axes, document.Axis(axis))
		}
		for _, variant := range from.Variants {
			root, err := all.decode([]elementJSON{variant.Root})
			if err != nil {
				return document.Contents{}, err
			}
			component.Variants = append(component.Variants, document.Variant{Choice: variant.Choice, Root: root[0]})
		}
		c.Components[id] = component
	}
	return c, nil
}

func (a archive) matches(version session.Snapshot) error {
	items, err := encode(version, a.manifest.SavedAt)
	if err != nil {
		return err
	}
	expected := map[string]bool{}
	for _, item := range items {
		expected[item.name] = true
		if item.json == nil {
			if err := a.copy(io.Discard, item.name); err != nil {
				return err
			}
			continue
		}
		if err := a.same(item.name, item.json); err != nil {
			return err
		}
	}
	for name := range a.files {
		if !expected[name] {
			return fmt.Errorf("%q は、この形式にないファイルです", name)
		}
	}
	return nil
}

func (a archive) same(name string, want jsontext.Value) error {
	content, err := a.content(name)
	if err != nil {
		return err
	}
	stored := jsontext.Value(content)
	if err := errors.Join(stored.Canonicalize(), want.Canonicalize()); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	if !bytes.Equal(stored, want) {
		return fmt.Errorf("%s: 必須の項目がないか、余分な項目があります", name)
	}
	return nil
}
