package designfile

// #include <copyfile.h>
import "C"

import (
	"fmt"
	"os"
)

func copyAttributes(from, to *os.File) error {
	if status, err := C.fcopyfile(C.int(from.Fd()), C.int(to.Fd()), nil, C.COPYFILE_XATTR); status < 0 {
		return fmt.Errorf("拡張属性を引き継げません: %w", err)
	}
	return nil
}
