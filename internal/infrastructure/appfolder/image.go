package appfolder

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
	"os"
	"regexp"

	"aigaki/internal/domain/document"
	"aigaki/internal/infrastructure/designfile"
	"aigaki/internal/usecase/workspace"
)

const (
	mostPixels    = 100_000_000
	pngSignature  = "\x89PNG\r\n\x1a\n"
	jpegSignature = "\xff\xd8\xff"
)

var (
	ErrOtherImage = errors.New("画像の中身が、文書に書かれた画像と違います")

	hash = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

func (f *Folder) LoadImage(path string) (document.Asset, []byte, error) {
	info, err := os.Stat(path)
	if err != nil {
		return document.Asset{}, nil, err
	}
	if !info.Mode().IsRegular() {
		return document.Asset{}, nil, workspace.ErrImageType
	}
	file, err := os.Open(path)
	if err != nil {
		return document.Asset{}, nil, err
	}
	defer file.Close()
	var content bytes.Buffer
	if _, err := io.CopyN(&content, file, int64(len(pngSignature))); err != nil && err != io.EOF {
		return document.Asset{}, nil, err
	}
	if _, _, err := kindOf(content.Bytes()); err != nil {
		return document.Asset{}, nil, err
	}
	if info.Size() > designfile.MostImageBytes {
		return document.Asset{}, nil, workspace.ErrImageTooLarge
	}
	content.Grow(int(info.Size()) + bytes.MinRead)
	if _, err := content.ReadFrom(file); err != nil {
		return document.Asset{}, nil, err
	}
	asset, err := measure(content.Bytes())
	return asset, content.Bytes(), err
}

type sizeOf func(content []byte) (width, height uint32, complete bool)

func kindOf(content []byte) (document.AssetType, sizeOf, error) {
	switch {
	case bytes.HasPrefix(content, []byte(pngSignature)):
		return document.PNG, pngSize, nil
	case bytes.HasPrefix(content, []byte(jpegSignature)):
		return document.JPEG, jpegSize, nil
	}
	return "", nil, workspace.ErrImageType
}

func measure(content []byte) (document.Asset, error) {
	kind, size, err := kindOf(content)
	if err != nil {
		return document.Asset{}, err
	}
	width, height, complete := size(content)
	switch {
	case !complete || width == 0 || height == 0:
		return document.Asset{}, workspace.ErrImageBroken
	case uint64(width)*uint64(height) > mostPixels:
		return document.Asset{}, workspace.ErrImageTooLarge
	}
	return document.Asset{Type: kind, Width: int(width), Height: int(height)}, nil
}

func checkImage(id document.AssetID, row document.Asset, content []byte) error {
	asset, err := measure(content)
	if err != nil {
		return err
	}
	if row != asset && row != asset.Turned() || hash.MatchString(string(id)) && id != workspace.ImageID(content) {
		return ErrOtherImage
	}
	return nil
}

func pngSize(content []byte) (width, height uint32, complete bool) {
	first := content[len(pngSignature):]
	drawn := false
	for rest := first; len(rest) >= 12; {
		length := uint64(binary.BigEndian.Uint32(rest))
		if length > uint64(len(rest)-12) {
			return 0, 0, false
		}
		named, sum := rest[4:8+length], rest[8+length:]
		if crc32.ChecksumIEEE(named) != binary.BigEndian.Uint32(sum) {
			return 0, 0, false
		}
		switch string(named[:4]) {
		case "IHDR":
			body := named[4:]
			if length != 13 || len(rest) != len(first) {
				return 0, 0, false
			}
			width, height = binary.BigEndian.Uint32(body), binary.BigEndian.Uint32(body[4:])
		case "IDAT":
			drawn = true
		case "IEND":
			return width, height, drawn
		}
		rest = sum[4:]
	}
	return 0, 0, false
}

func jpegSize(content []byte) (width, height uint32, complete bool) {
	var sized, drawn bool
	for rest := content[2:]; ; {
		mark := bytes.IndexByte(rest, 0xff)
		if mark < 0 || mark+1 == len(rest) {
			return 0, 0, false
		}
		kind := rest[mark+1]
		switch {
		case kind == 0xff:
			rest = rest[mark+1:]
			continue
		case kind <= 0x01, kind >= 0xd0 && kind <= 0xd8:
			rest = rest[mark+2:]
			continue
		case kind == 0xd9:
			return width, height, drawn
		}
		segment := rest[mark+2:]
		if len(segment) < 2 {
			return 0, 0, false
		}
		length := int(binary.BigEndian.Uint16(segment))
		if length < 2 || length > len(segment) {
			return 0, 0, false
		}
		body := segment[2:length]
		switch kind {
		case 0xc0, 0xc1, 0xc2:
			if sized || len(body) < 5 {
				return 0, 0, false
			}
			sized = true
			height, width = uint32(binary.BigEndian.Uint16(body[1:])), uint32(binary.BigEndian.Uint16(body[3:]))
		case 0xda:
			drawn = true
		}
		rest = segment[length:]
	}
}
