package designfile

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation
#include <Foundation/Foundation.h>

static long trashItem(const char* path, char** description) {
	@autoreleasepool {
		NSURL* item = [NSURL fileURLWithFileSystemRepresentation:path isDirectory:NO relativeToURL:nil];
		NSError* error = nil;
		if ([NSFileManager.defaultManager trashItemAtURL:item resultingItemURL:nil error:&error]) return 0;
		*description = strdup(error.description.UTF8String);
		return error.code;
	}
}
*/
import "C"

import (
	"errors"
	"fmt"
	"io/fs"
	"syscall"
	"unsafe"
)

func Trash(path string) error {
	name := C.CString(path)
	defer C.free(unsafe.Pointer(name))
	var description *C.char
	code := C.trashItem(name, &description)
	if code == 0 {
		return nil
	}
	defer C.free(unsafe.Pointer(description))
	return trashFailure(int(code), C.GoString(description))
}

func trashFailure(code int, description string) error {
	failure := fmt.Errorf("ゴミ箱に移せません: %s", description)
	switch code {
	case C.NSFileWriteNoPermissionError:
		return errors.Join(failure, fs.ErrPermission)
	case C.NSFileWriteOutOfSpaceError:
		return errors.Join(failure, syscall.ENOSPC)
	}
	return failure
}
