package screen

import (
	"fmt"
	"slices"

	"aigaki/internal/domain/document"
)

func (d *Documents) CreatePage(id document.FileID, revision int, page document.PageID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		return []document.Operation{document.CreatePage{ID: page, Name: unusedName(now, func(number int) string {
			return fmt.Sprintf("ページ%d", number)
		})}}
	})
}

func (d *Documents) RenamePage(id document.FileID, revision int, page document.PageID, name string) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.RenamePage{ID: page, Name: name}}
	})
}

func (d *Documents) ChangePageMode(id document.FileID, revision int, page document.PageID, mode string) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.ChangePageMode{ID: page, Mode: document.Mode(mode)}}
	})
}

func (d *Documents) ChangeFileMode(id document.FileID, revision int, mode string) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.ChangeFileMode{Mode: document.Mode(mode)}}
	})
}

func (d *Documents) MovePage(id document.FileID, revision int, page document.PageID, by int) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		return []document.Operation{document.MovePage{ID: page, Index: slices.Index(now.Settings.PageOrder, page) + by}}
	})
}

func (d *Documents) DuplicatePage(id document.FileID, revision int, page, as document.PageID) (int, error) {
	return d.edit(id, revision, func(now document.Contents) []document.Operation {
		return []document.Operation{document.DuplicatePage{ID: page, As: as, Name: unusedName(now, func(number int) string {
			if number == 1 {
				return now.Pages[page].Name + " コピー"
			}
			return fmt.Sprintf("%s コピー%d", now.Pages[page].Name, number)
		})}}
	})
}

func (d *Documents) DeletePage(id document.FileID, revision int, page document.PageID, withLinks bool) (int, error) {
	return d.edit(id, revision, func(document.Contents) []document.Operation {
		return []document.Operation{document.DeletePage{ID: page, WithLinks: withLinks}}
	})
}

func unusedName(now document.Contents, numbered func(int) string) string {
	used := map[string]bool{}
	for _, page := range now.Pages {
		used[page.Name] = true
	}
	number := 1
	for used[numbered(number)] {
		number++
	}
	return numbered(number)
}
