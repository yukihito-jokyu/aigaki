package internal_test

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const breakagePart = "AIGAKI_BREAKAGES"

func choosePart(rows []breakage, which string) ([]breakage, error) {
	if which == "" {
		return rows, nil
	}
	var at, count int
	fmt.Sscanf(which, "%d/%d", &at, &count)
	var part []breakage
	for i, b := range rows {
		if count > 0 && i%count == at {
			part = append(part, b)
		}
	}
	if len(part) == 0 || fmt.Sprintf("%d/%d", at, count) != which {
		return nil, fmt.Errorf("%s の「%s」では、動かす壊し方の行が決まらない。直し方: 「番号/分ける数」を渡す。番号は 0 から数え、分ける数は %d 以下にする（3 つに分けた最初は 0/3）。全部を動かすなら、何も渡さない", breakagePart, which, len(rows))
	}
	return part, nil
}

func sevenBreakages() []breakage {
	var rows []breakage
	for i := range 7 {
		rows = append(rows, breakage{behavior: strconv.Itoa(i)})
	}
	return rows
}

func TestPartsRunEveryBreakageOnce(t *testing.T) {
	rows := sevenBreakages()
	if all, err := choosePart(rows, ""); err != nil || !slices.Equal(all, rows) {
		t.Errorf("何も渡さないときに動かす行 = %v, %v, want %v", all, err, rows)
	}
	for count := 1; count <= len(rows); count++ {
		var ran []breakage
		for at := range count {
			part, err := choosePart(rows, fmt.Sprintf("%d/%d", at, count))
			if err != nil {
				t.Fatal(err)
			}
			ran = append(ran, part...)
		}
		slices.SortFunc(ran, func(a, b breakage) int { return strings.Compare(a.behavior, b.behavior) })
		if !slices.Equal(ran, rows) {
			t.Errorf("%d つに分けて全部を動かした行 = %v, want %v", count, ran, rows)
		}
	}
}

func TestPartsThatRunNothingAreRefused(t *testing.T) {
	for _, which := range []string{"/", "0", "0/", "/3", "a/3", "0/a", "0/0", "1/0", "3/3", "4/3", "-1/3", "0/-3", "0/3/3", "0/3 ", " 0/3", "00/3", "7/8"} {
		part, err := choosePart(sevenBreakages(), which)
		if err == nil || !strings.Contains(err.Error(), "直し方: 「番号/分ける数」を渡す") {
			t.Errorf("「%s」で動かす行 = %v, %v, want 直し方のあるエラー", which, part, err)
		}
	}
}
