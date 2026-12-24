package appfolder

import (
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"io"
	"os"

	"aigaki/internal/domain/document"
	"aigaki/internal/usecase/workspace"
)

const (
	mostPixels     = 100_000_000
	pngSignature   = "\x89PNG\r\n\x1a\n"
	jpegSignature  = "\xff\xd8\xff"
	orientationTag = 0x0112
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
	kind, size := document.PNG, pngSize
	switch head := content.Bytes(); {
	case bytes.HasPrefix(head, []byte(jpegSignature)):
		kind, size = document.JPEG, jpegSize
	case !bytes.HasPrefix(head, []byte(pngSignature)):
		return document.Asset{}, nil, workspace.ErrImageType
	}
	content.Grow(int(info.Size()) + bytes.MinRead)
	if _, err := content.ReadFrom(file); err != nil {
		return document.Asset{}, nil, err
	}
	width, height, complete := size(content.Bytes())
	switch {
	case !complete || width == 0 || height == 0:
		return document.Asset{}, nil, workspace.ErrImageBroken
	case uint64(width)*uint64(height) > mostPixels:
		return document.Asset{}, nil, workspace.ErrImageTooLarge
	}
	return document.Asset{Type: kind, Width: int(width), Height: int(height)}, content.Bytes(), nil
}

func pngSize(content []byte) (width, height uint32, complete bool) {
	var drawn, turned bool
	for rest := content[len(pngSignature):]; len(rest) >= 12; {
		length := uint64(binary.BigEndian.Uint32(rest))
		if length > uint64(len(rest)-12) {
			return 0, 0, false
		}
		named, sum := rest[4:8+length], rest[8+length:]
		if crc32.ChecksumIEEE(named) != binary.BigEndian.Uint32(sum) {
			return 0, 0, false
		}
		body := named[4:]
		switch string(named[:4]) {
		case "IHDR":
			if length < 8 {
				return 0, 0, false
			}
			width, height = binary.BigEndian.Uint32(body), binary.BigEndian.Uint32(body[4:])
		case "eXIf":
			turned = !drawn && onItsSide(body)
		case "IDAT":
			drawn = true
		case "IEND":
			if turned {
				width, height = height, width
			}
			return width, height, drawn
		}
		rest = sum[4:]
	}
	return 0, 0, false
}

func jpegSize(content []byte) (width, height uint32, complete bool) {
	var drawn, turned bool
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
			if turned {
				width, height = height, width
			}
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
			if len(body) < 5 {
				return 0, 0, false
			}
			height, width = uint32(binary.BigEndian.Uint16(body[1:])), uint32(binary.BigEndian.Uint16(body[3:]))
		case 0xe1:
			if exif, found := bytes.CutPrefix(body, []byte("Exif\x00\x00")); found {
				turned = onItsSide(exif)
			}
		case 0xda:
			drawn = true
		}
		rest = segment[length:]
	}
}

func onItsSide(exif []byte) bool {
	var order binary.ByteOrder
	switch {
	case bytes.HasPrefix(exif, []byte("MM\x00*")):
		order = binary.BigEndian
	case bytes.HasPrefix(exif, []byte("II*\x00")):
		order = binary.LittleEndian
	}
	if order == nil || len(exif) < 8 {
		return false
	}
	at := uint64(order.Uint32(exif[4:]))
	if at+2 > uint64(len(exif)) {
		return false
	}
	entries := exif[at+2:]
	for range order.Uint16(exif[at:]) {
		if len(entries) < 12 {
			return false
		}
		if order.Uint16(entries) == orientationTag {
			value := order.Uint16(entries[8:])
			return value >= 5 && value <= 8
		}
		entries = entries[12:]
	}
	return false
}
