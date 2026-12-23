package appfolder

import (
	"os"
	"path/filepath"
)

func Path() (string, error) {
	if path := os.Getenv("AIGAKI_DATA_FOLDER"); path != "" {
		return path, nil
	}
	folder, err := os.UserConfigDir()
	return filepath.Join(folder, "dev.aigaki.app"), err
}
