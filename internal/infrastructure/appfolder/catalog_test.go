package appfolder

import "testing"

func TestCatalogWritesReachTheDisk(t *testing.T) {
	f, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	for pragma, want := range map[string]int{"fullfsync": 1, "synchronous": 3, "foreign_keys": 1} {
		var got int
		if err := f.catalog.QueryRow("PRAGMA " + pragma).Scan(&got); err != nil || got != want {
			t.Errorf("%s = %d, %v, want %d", pragma, got, err, want)
		}
	}
}
