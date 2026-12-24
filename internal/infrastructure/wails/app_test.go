package wails

import (
	"slices"
	"testing"
)

func TestReceivedFilesAreHandedOverOnce(t *testing.T) {
	a := &App{}
	first, second := a.receive("/写真.png", "/図.jpg"), a.receive("/別.png")
	if got := a.Received(first); !slices.Equal(got, []string{"/写真.png", "/図.jpg"}) {
		t.Errorf("受け取ったファイル = %q", got)
	}
	if got := a.Received(first); got != nil {
		t.Errorf("同じ番号の 2 回目 = %q", got)
	}
	if got := a.Received(second); !slices.Equal(got, []string{"/別.png"}) {
		t.Errorf("別の番号のファイル = %q", got)
	}
}
