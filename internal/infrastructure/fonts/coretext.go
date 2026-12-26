package fonts

/*
#cgo LDFLAGS: -framework CoreFoundation -framework CoreText
#include <CoreText/CoreText.h>
#include <stdlib.h>

typedef struct {
	char *name, *family, *style, *path;
	double weight, slant;
	int class;
	CTFontRef font;
} Face;

static char *text(CFStringRef from) {
	if (!from) return calloc(1, 1);
	CFIndex size = CFStringGetMaximumSizeForEncoding(CFStringGetLength(from), kCFStringEncodingUTF8) + 1;
	char *to = calloc(size, 1);
	CFStringGetCString(from, to, size, kCFStringEncodingUTF8);
	CFRelease(from);
	return to;
}

static double trait(CFDictionaryRef traits, CFStringRef key) {
	double value = 0;
	CFNumberRef number = traits ? CFDictionaryGetValue(traits, key) : NULL;
	if (number) CFNumberGetValue(number, kCFNumberDoubleType, &value);
	return value;
}

static CFArrayRef installed(void) {
	CTFontCollectionRef all = CTFontCollectionCreateFromAvailableFonts(NULL);
	CFArrayRef found = CTFontCollectionCreateMatchingFontDescriptors(all);
	CFRelease(all);
	return found;
}

static CFArrayRef named(const char *name) {
	CFStringRef wanted = CFStringCreateWithCString(NULL, name, kCFStringEncodingUTF8);
	const void *key = kCTFontNameAttribute, *value = wanted;
	CFDictionaryRef attributes = CFDictionaryCreate(NULL, &key, &value, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
	CTFontDescriptorRef like = CTFontDescriptorCreateWithAttributes(attributes);
	CFSetRef exactly = CFSetCreate(NULL, &key, 1, &kCFTypeSetCallBacks);
	CFArrayRef found = CTFontDescriptorCreateMatchingFontDescriptors(like, exactly);
	CFRelease(exactly);
	CFRelease(like);
	CFRelease(attributes);
	CFRelease(wanted);
	return found;
}

static Face describe(CFArrayRef all, CFIndex i) {
	CTFontDescriptorRef from = CFArrayGetValueAtIndex(all, i);
	CTFontRef font = CTFontCreateWithFontDescriptor(from, 0, NULL);
	Face face = {
		.name = text(CTFontCopyPostScriptName(font)),
		.family = text(CTFontDescriptorCopyLocalizedAttribute(from, kCTFontFamilyNameAttribute, NULL)),
		.style = text(CTFontDescriptorCopyAttribute(from, kCTFontStyleNameAttribute)),
		.font = font,
	};
	CFURLRef place = CTFontDescriptorCopyAttribute(from, kCTFontURLAttribute);
	face.path = text(place ? CFURLCopyFileSystemPath(place, kCFURLPOSIXPathStyle) : NULL);
	if (place) CFRelease(place);
	CFDictionaryRef traits = CTFontDescriptorCopyAttribute(from, kCTFontTraitsAttribute);
	face.weight = trait(traits, kCTFontWeightTrait);
	face.slant = trait(traits, kCTFontSlantTrait);
	if (traits) CFRelease(traits);
	CFDataRef metrics = CTFontCopyTable(font, kCTFontTableOS2, kCTFontTableOptionNoOptions);
	if (metrics) {
		const UInt8 *bytes = CFDataGetBytePtr(metrics);
		if (CFDataGetLength(metrics) >= 6) face.class = bytes[4] << 8 | bytes[5];
		CFRelease(metrics);
	}
	return face;
}

static uint32_t tag(CFArrayRef tables, CFIndex i) {
	return (uint32_t)(uintptr_t)CFArrayGetValueAtIndex(tables, i);
}
*/
import "C"

import (
	"encoding/binary"
	"slices"
	"unicode/utf8"
	"unsafe"
)

type face struct {
	Face
	path    string
	class   int
	tables  []string
	unicode bool
	font    C.CTFontRef
}

type table struct {
	tag  string
	data []byte
}

func installed(use func([]face)) {
	described(C.installed(), use)
}

func named(name string, use func([]face)) {
	if !utf8.ValidString(name) {
		use(nil)
		return
	}
	wanted := C.CString(name)
	defer C.free(unsafe.Pointer(wanted))
	described(C.named(wanted), func(faces []face) {
		use(slices.DeleteFunc(faces, func(f face) bool { return f.Name != name }))
	})
}

func described(found C.CFArrayRef, use func([]face)) {
	if found == 0 {
		use(nil)
		return
	}
	defer C.CFRelease(C.CFTypeRef(found))
	faces := make([]face, C.CFArrayGetCount(found))
	for i := range faces {
		from := C.describe(found, C.CFIndex(i))
		defer C.CFRelease(C.CFTypeRef(from.font))
		faces[i] = face{
			Face:   Face{taken(from.name), taken(from.family), taken(from.style), float64(from.weight), from.slant != 0},
			path:   taken(from.path),
			class:  int(from.class),
			tables: tags(from.font),
			font:   from.font,
		}
		faces[i].read([]string{"cmap"}, func(tables []table) {
			faces[i].unicode = len(tables) > 0 && mapsUnicode(tables[0].data)
		})
	}
	use(faces)
}

func taken(from *C.char) string {
	defer C.free(unsafe.Pointer(from))
	return C.GoString(from)
}

func tags(font C.CTFontRef) []string {
	available := C.CTFontCopyAvailableTables(font, C.kCTFontTableOptionNoOptions)
	if available == 0 {
		return nil
	}
	defer C.CFRelease(C.CFTypeRef(available))
	found := make([]string, C.CFArrayGetCount(available))
	for i := range found {
		found[i] = string(binary.BigEndian.AppendUint32(nil, uint32(C.tag(available, C.CFIndex(i)))))
	}
	return found
}

// use が戻ると、data は読めなくなる。
func (f face) read(tags []string, use func([]table)) {
	var tables []table
	for _, tag := range tags {
		data := C.CTFontCopyTable(f.font, C.CTFontTableTag(binary.BigEndian.Uint32([]byte(tag))), C.kCTFontTableOptionNoOptions)
		if data == 0 {
			continue
		}
		defer C.CFRelease(C.CFTypeRef(data))
		tables = append(tables, table{tag, unsafe.Slice((*byte)(C.CFDataGetBytePtr(data)), int(C.CFDataGetLength(data)))})
	}
	use(tables)
}
