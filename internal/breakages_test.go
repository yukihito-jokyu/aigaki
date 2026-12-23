package internal_test

import (
	"encoding/json"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

type breakage struct {
	behavior string
	file     string
	from, to string
	test     string
}

const (
	operations = "internal/domain/document/operations.go"
	apply      = "internal/domain/document/apply.go"
	check      = "internal/domain/document/check.go"
	patch      = "internal/domain/document/patch.go"
	contents   = "internal/domain/document/document.go"
	files      = "internal/usecase/session/session.go"
	screen     = "internal/adapter/screen/documents.go"
	saves      = "internal/adapter/screen/saves.go"
	saving     = "internal/infrastructure/designfile/write.go"
	reading    = "internal/infrastructure/designfile/read.go"
	format     = "internal/infrastructure/designfile/format.go"
	attributes = "internal/infrastructure/designfile/attributes.go"
	managing   = "internal/usecase/workspace/workspace.go"
	appFolder  = "internal/infrastructure/appfolder/folder.go"
	catalog    = "internal/infrastructure/appfolder/catalog.go"
	follow     = "frontend/sync/follow.ts"
	saveLabels = "frontend/sync/saves.ts"
	changes    = "internal/file_changes_test.go"
	builders   = "internal/dependencies_test.go"
	singleRead = "internal/single_read_test.go"
)

var breakages = []breakage{
	{"削除すると子孫も消える", operations, "	for _, id := range subtree {\n		delete(d.elements, id)\n	}", "	for _, id := range d.elements[op.ID].Children {\n		if err := d.insert(d.places[op.ID], 0, id); err != nil {\n			return err\n		}\n	}\n	delete(d.elements, op.ID)", "TestEditsChangeOnlyTheirTargets"},
	{"1 件でも失敗したら全件を反映しない", apply, "return Document{}, Patch{}, &OperationError{i, err}\n		}\n		places", "continue\n		}\n		places", "TestOneFailureDiscardsTheWholeBatch"},
	{"使用中の識別子では作れない", operations, "	if d.elements[op.ID] != nil {\n		return ErrDuplicateID\n	}\n", "	if row := d.elements[op.ID]; row != nil {\n		d.elements[op.ID] = &Element{Attributes: op.Attributes, Children: row.Children}\n		return nil\n	}\n", "TestInvalidOperationsAreRefused"},
	{"長さに使う変数は、ダークの値も負にできない", check, "{c.numbers[id].Light, c.numbers[id].Dark}", "{c.numbers[id].Light}", "TestEveryValueIsCheckedDirectlyAndThroughVariables"},
	{"使われている変数を負に変えられない", check, "slices.Min(possible) < 0", "!bound && direct < 0", "TestVariableInUseCannotBecomeNegative"},
	{"参照は操作が 1 つ終わるたびに確かめる", apply, "check(next.tables)\n		if err != nil {", "check(next.tables)\n		if err != nil && i == len(operations)-1 {", "TestLinkedFrameIsDeletedTogetherWithItsLinks"},
	{"祖先がロック中なら変更できない", operations, "id = d.places[id].element {", "id = \"\" {", "TestLockedElementsCannotBeEdited"},
	{"ロック中の子孫があれば削除できない", operations, "		if d.elements[id].Locked {\n			return ErrLocked\n		}\n	}\n	if err := d.remove", "		_ = id\n	}\n	if err := d.remove", "TestLockedElementsCannotBeEdited"},
	{"移動は指定した順番に入る", operations, "slices.Insert(*siblings, index, id)", "slices.Insert(*siblings, 0, id)", "TestMoveReordersFromBackToFront"},
	{"複製の中の遷移は、複製の中を指す", operations, "				link.Frame = frame\n", "				_ = frame\n", "TestDuplicateRenewsIDsAndRetargetsInnerLinks"},
	{"たどれない要素がある文書は開けない", check, "len(c.places) != len(c.elements)", "false", "TestNewRefusesBrokenDocuments"},
	{"ページの順番に、空の識別子を入れられない", check, `id == "" || c.pages[id] == nil`, "c.pages[id] == nil", "TestNewRefusesBrokenDocuments"},
	{"ページの順番に、ないページを入れられない", check, "c.pages[id] == nil || ", "", "TestNewRefusesBrokenDocuments"},
	{"ページの順番に、同じページを 2 度入れられない", check, " || seen[id] {", " {", "TestNewRefusesBrokenDocuments"},
	{"役割が空の文字を、部品の役割に数えない", check, `ok && text.Role != ""`, "ok", "TestNewRefusesBrokenDocuments"},
	{"使われていない数値の変数も、有限でない値を持てない", check, "!finite(number.Light, number.Dark)", "number == nil", "TestNewRefusesBrokenDocuments"},
	{"画像の幅は 0 にできない", check, "asset.Width <= 0 || ", "", "TestNewRefusesBrokenDocuments"},
	{"画像の高さは 0 にできない", check, "asset.Height <= 0 || ", "", "TestNewRefusesBrokenDocuments"},
	{"長さに色の変数を割り当てると、種類の違いとして拒む", check, "c.numbers[id] != nil, c.colors[id] != nil", "c.numbers[id] != nil, false", "TestEveryValueIsCheckedDirectlyAndThroughVariables"},
	{"渡した操作を後で書き換えても、文書は変わらない", apply, "range clone(operations)", "range operations", "TestValuesOutsideTheDocumentAreCopies"},
	{"受け取った中身を書き換えても、文書は変わらない", contents, "values[id] = clone(*row)", "values[id] = *row", "TestValuesOutsideTheDocumentAreCopies"},
	{"取り消しは変数の表も戻す", patch, "	put(t.colors, p.colors, forward)\n", "", "TestEveryTableIsUndoneAndRedone"},
	{"変わっていない行は前の版と同じ", patch, "			after[id] = row\n", "", "TestUnchangedRowsKeepTheirPointers"},

	{"変更は、対象のファイルの番号を進める", files, "Snapshot{next, file.Revision + 1}", "Snapshot{next, file.Revision}", "TestApplyAdvancesOnlyTheChangedFile"},
	{"変更は、ほかのファイルの番号を進めない", files, "		edited.Snapshot = Snapshot{next, file.Revision + 1}\n", "		for _, open := range s.files {\n			open.Revision++\n		}\n		edited.Snapshot = Snapshot{next, file.Revision}\n", "TestApplyAdvancesOnlyTheChangedFile"},
	{"古い番号の変更を拒む", files, "base != file.Revision", "base > file.Revision", "TestFailuresChangeNothing"},
	{"先の番号の変更を拒む", files, "base != file.Revision", "base < file.Revision", "TestFailuresChangeNothing"},
	{"競合した変更は、移動も反映しない", files, "	return s.commit(id, base, func(f *file) (document.Document, bool, error) {\n		next, patch, err", `	s.mu.Lock()
	if f, err := s.find(id); err == nil && f.Revision != base {
		moves := slices.DeleteFunc(slices.Clone(operations), func(operation document.Operation) bool {
			_, move := operation.(document.MoveElement)
			return !move
		})
		if moved, _, err := f.Document.Apply(moves...); err == nil {
			f.Document = moved
		}
	}
	s.mu.Unlock()
	return s.commit(id, base, func(f *file) (document.Document, bool, error) {
		next, patch, err`, "TestFailuresChangeNothing"},
	{"取り消した変更をやり直せる", files, "	*to = append(*to, patch)\n", "", "TestCreateUpdateAndDeleteAreUndoneAndRedone"},
	{"取り消しでも番号は進む", files, "		edited.Snapshot = Snapshot{next, file.Revision + 1}\n", "		edited.Snapshot = Snapshot{next, file.Revision + 1}\n		if len(edited.redo) > len(file.redo) {\n			edited.Revision = file.Revision\n		}\n", "TestCreateUpdateAndDeleteAreUndoneAndRedone"},
	{"一括の変更は 1 回で取り消せる", files, "next, patch, err := f.Document.Apply(operations...)", "for _, operation := range operations[:max(len(operations)-1, 0)] {\n			next, patch, err := f.Document.Apply(operation)\n			if err != nil {\n				return next, false, err\n			}\n			f.Document = next\n			f.undo = append(f.undo, patch)\n		}\n		next, patch, err := f.Document.Apply(operations[max(len(operations)-1, 0):]...)", "TestBatchIsUndoneAtOnce"},
	{"新しい変更をすると、やり直しは消える", files, "		f.redo = nil\n", "", "TestNewChangeDiscardsRedo"},
	{"中身が変わらない変更では、番号は動かない", files, "patch.Empty() {\n			return next, false, err", "patch.Empty() {\n			return next, err == nil, err", "TestChangeWithoutEffectLeavesHistoryAlone"},
	{"中身が変わらない変更では、履歴は動かない", files, "	if changed {\n", "	if !changed {\n		file.redo = nil\n	}\n	if changed {\n", "TestChangeWithoutEffectLeavesHistoryAlone"},
	{"開いているファイルをもう一度開いても、履歴は消えない", files, "	if _, err := s.find(doc.ID()); err == nil {\n", "	if open, err := s.find(doc.ID()); err == nil {\n		open.undo, open.redo = nil, nil\n", "TestHistoryLastsUntilTheFileIsClosed"},
	{"閉じる前の番号の変更は、開き直した後に通らない", files, "	s.unissued[id] = closing.Revision + 1\n", "", "TestChangesMadeBeforeClosingAreRefusedAfterReopening"},
	{"編集せずに閉じても、開き直すと別の番号になる", files, "closing.Revision + 1", "closing.Revision", "TestReplacedFileOpensWithAnotherRevision"},
	{"閉じたファイルの番号は、ほかのファイルに響かない", files, "	s.unissued[id] = closing.Revision + 1\n", "	s.unissued[\"b\"] = closing.Revision + 1\n", "TestClosingOneFileLeavesOtherRevisionsAlone"},
	{"閉じる前の通知が後から届いても、古い文書を返さない", files, "max(revision, s.unissued[doc.ID()])", "revision", "TestNotificationFromBeforeClosingFindsNoOlderDocument"},
	{"壊れた文書は開かない", files, "document.New(contents)\n	if err != nil {\n		return Snapshot{}, err\n	}\n", "document.New(contents)\n	_ = err\n", "TestBrokenDocumentIsNotOpened"},
	{"通知の受け手は、文書を読んで変更できる", files, "	s.mu.Unlock()\n	defer s.mu.Lock()\n	s.notify(change)", "	s.notify(change)", "TestNotifiedCodeCanReadAndChangeFiles"},
	{"同時に変更しても、番号の順に通知する", files, `	if s.delivering {
		return
	}
	s.delivering = true
	defer func() { s.delivering = false }()
	for len(s.unsent) > 0 {
		next := s.unsent[0]
		s.unsent = s.unsent[1:]
		s.send(next)
`, `	for len(s.unsent) > 0 {
		next := s.unsent[0]
		s.unsent = s.unsent[1:]
		for next.Revision == 1 && s.unissued["2 番を送った"] == 0 {
			s.mu.Unlock()
			s.mu.Lock()
		}
		s.send(next)
		s.unissued["2 番を送った"] = 1
`, "TestConcurrentChangesAreAppliedInOrder"},
	{"同時に変更しても、変更は失われない", files, "	next, changed, err := change(&edited)\n", `	next, changed, err := change(&edited)
	for s.unissued["ここまで来た変更"]++; s.unissued["ここまで来た変更"] < 2; {
		s.mu.Unlock()
		s.mu.Lock()
	}
`, "TestConcurrentChangesAreAppliedInOrder"},
	{"どの順に編集しても、取り消しで前の文書に戻る", patch, "return p.write(d, false)", "return p.write(d, true)", "TestRandomEditsStaySoundAndReversible"},

	{"画面は、変わったファイルを fileId で受け取る", screen, "`json:\"fileId\"`", "`json:\"fileID\"`", "TestScreenReceivesDocumentsAndChangesAsJSON"},

	{"文書に入っている文字列は、UTF-8 でなければ開かない", contents, "!validText(reflect.ValueOf(contents))", "false && !validText(reflect.ValueOf(contents))", "TestTextMustBeUTF8"},
	{"UTF-8 でない文字列を、編集で入れられない", apply, "!validText(reflect.ValueOf(operation))", "false && !validText(reflect.ValueOf(operation))", "TestTextMustBeUTF8"},

	{"負の番号のファイルは開けない", files, "revision < 0 || ", "", "TestRevisionsOutsideTheRangeAreNotOpened"},
	{"次の番号を表せないファイルは開けない", files, " || opened.Revision >= maxRevision", "", "TestRevisionsOutsideTheRangeAreNotOpened"},
	{"開き直せない番号になる変更を拒む", files, "		if edited.Revision >= maxRevision {\n			return Snapshot{}, ErrRevision\n		}\n", "", "TestRevisionsStopWhereFilesCanStillBeOpened"},
	{"番号の上限で拒んだ変更は、履歴を変えない", files, "			return Snapshot{}, ErrRevision\n", "			file.undo, file.redo = edited.undo, edited.redo\n			return Snapshot{}, ErrRevision\n", "TestRevisionsStopWhereFilesCanStillBeOpened"},

	{"保存して開き直しても、ページの順序は変わらない", reading, "	return from.archive.read()\n", `	version, err := from.archive.read()
	if err != nil {
		return version, err
	}
	c := version.Document.Contents()
	if order := c.Settings.PageOrder; len(order) > 1 {
		order[0], order[1] = order[1], order[0]
	}
	version.Document, err = document.New(c)
	return version, err
`, "TestPagesStayEditableAfterReopening"},
	{"小数を丸めずに保存する", format, "X: from.X,", "X: from.X + 1 - 1,", "TestRandomDocumentsSurviveSaving"},
	{"変わっていないファイルは、本体から圧縮済みのまま写す", saving, "item.json == nil || a.holds(item)", "item.json == nil", "TestOnlyChangedFilesAreRewritten"},
	{"保存済みの画像は、元データを読まずに本体から写す", saving, "item.json == nil || a.holds(item)", "item.json != nil && a.holds(item)", "TestImagesOutliveTheirOriginals"},
	{"画像の元データは圧縮しない", saving, "		header.Method = zip.Store\n", "", "TestImagesOutliveTheirOriginals"},

	{"画像の識別子は、フォルダの外を指す名前にならない", format, "imageFolder + url.PathEscape(string(id))", "imageFolder + string(id)", "TestIdentifiersStayInsideTheirFolder"},
	{"ページの識別子は、フォルダの外を指す名前にならない", format, `"pages/" + url.PathEscape(string(id))`, `"pages/" + string(id)`, "TestIdentifiersStayInsideTheirFolder"},
	{"画像を 1 枚読むときも、圧縮された画像を展開しない", reading, "	if err := a.checkSizes(); err != nil {\n		return nil, err\n	}\n", "", "TestCompressedImageIsNotUnpacked"},

	{"形式の版は、ほかの項目より先に見て拒む", reading, "format.Version != formatVersion", "format.Version < formatVersion", "TestBrokenFilesAreRefused"},
	{"同じ名前のファイルが 2 つあれば拒む", reading, "a.files[file.Name] != nil", "false", "TestBrokenFilesAreRefused"},
	{"画像を除く中身は、合わせて 64 MB を超えたら拒む", reading, "		left -= file.UncompressedSize64\n", "", "TestBrokenFilesAreRefused"},
	{"manifest.json は、展開する前に大きさを確かめる", reading, "file != nil && file.UncompressedSize64 > maxJSONSize", "false && file != nil", "TestBrokenFilesAreRefused"},
	{"画像が圧縮されたファイルを拒む", reading, "file.Method != zip.Store", "false", "TestBrokenFilesAreRefused"},
	{"要素の識別子の重複を拒む", format, "_, used := all[e.ID]; used", "_, used := all[e.ID]; false && used", "TestBrokenFilesAreRefused"},
	{"必須の項目がないファイルを拒む", reading, "!bytes.Equal(stored, want)", "false && !bytes.Equal(stored, want)", "TestBrokenFilesAreRefused"},
	{"形式にないファイルが入っていれば拒む", reading, "!expected[name]", "false && !expected[name]", "TestBrokenFilesAreRefused"},
	{"同じページが並んでも、2 度は展開しない", reading, "if listed[id] {", "if false && listed[id] {", "TestRepeatedPagesAreNotUnpackedRepeatedly"},
	{"中身の大きさの合計がファイルの大きさを超えれば拒む", reading, "file.CompressedSize64 > left", "false && file.CompressedSize64 > left", "TestFilesSharingTheSameDataAreRefused"},
	{"どの 1 バイトが変わっても、違う中身としては開かない", reading, "	return version, a.matches(version)", "	return version, nil", "TestDamagedBytesNeverChangeTheDocument"},
	{"CRC が 0 の項目も、中身の CRC を確かめる", reading, "err == nil && sum.Sum32() != file.CRC32", "err == nil && file.CRC32 != 0 && sum.Sum32() != file.CRC32", "TestDamageHiddenByZeroCRCIsFound"},

	{"別のファイルになった本体を上書きしない", saving, "current.manifest.FileID != version.Document.ID()", "false", "TestFailedSavesKeepTheLastFile"},
	{"失敗した保存は、一時ファイルを残さない", saving, "errors.Join(err, os.Remove(temporary.Name()))", "errors.Join(err, nil)", "TestFailedSavesKeepTheLastFile"},
	{"画像の元データがないことを、理由として返す", saving, "画像の元データを読めません: %w", "画像の元データを読めません: %v", "TestFailedSavesKeepTheLastFile"},
	{"ZIP として開けない本体を上書きしない", saving, "		current, err = open(body)\n", "		current, err = open(body)\n		if errors.Is(err, zip.ErrFormat) {\n			current, err = archive{manifest: manifestJSON{FileID: version.Document.ID()}}, nil\n		}\n", "TestUnreadableTargetIsNotOverwritten"},
	{"新しい版の本体を上書きしない", saving, "		current, err = open(body)\n", "		current, err = open(body)\n		if errors.Is(err, ErrVersion) {\n			current, err = archive{manifest: manifestJSON{FileID: version.Document.ID()}}, nil\n		}\n", "TestUnreadableTargetIsNotOverwritten"},
	{"置き換えの後にフォルダを同期できなければ、失敗を返す", saving, "	return syncFolder(folder)", "	syncFolder(folder)\n	return nil", "TestUndoIsSavedAfterFolderSyncFailure"},
	{"本体と番号が同じでも、中身が違うページは書き直す", saving, "		if err := current.put(", "		if current.files[item.name] != nil && current.manifest.Revision == version.Revision {\n			item.json = nil\n		}\n		if err := current.put(", "TestReusedRevisionDoesNotKeepOldPages"},
	{"書いている間は、本体に触らない", saving, "	writer := zip.NewWriter(temporary)\n", "	os.Truncate(path, 0)\n	writer := zip.NewWriter(temporary)\n", "TestKilledWhileWriting"},
	{"成功を返した保存は、直後に止めても残る", saving, "	if err := os.Rename(temporary.Name(), path); err != nil {", "	if opened != nil {\n		time.AfterFunc(time.Minute, func() { os.Rename(temporary.Name(), path) })\n	} else if err := os.Rename(temporary.Name(), path); err != nil {", "TestKilledAtAnyMoment"},
	{"空きがなくて失敗しても、一時ファイルを消す", saving, "		if !replaced {", "		if !replaced && !strings.Contains(err.Error(), \"no space\") {", "TestFullDiskKeepsTheLastFile"},

	{"リンクに保存しても、リンクのまま残る", saving, "path, err = resolve(path)", "link := path\n	path, err = resolve(path)\n	defer func() {\n		if _, err := os.Readlink(link); err == nil {\n			os.Remove(link)\n			os.Link(path, link)\n		}\n	}()", "TestSavingThroughALinkKeepsTheLink"},
	{"リンク先がないリンクへの保存は、リンク先がないことを理由に失敗する", saving, "_, missing := os.Lstat(path); errors.Is(missing, fs.ErrNotExist)", "_, missing := os.Lstat(path); missing == nil || errors.Is(missing, fs.ErrNotExist)", "TestSavingThroughABrokenLinkFails"},
	{"新しいファイルの権限は、umask で決まる", saving, "fs.FileMode(0o666)", "fs.FileMode(0o600)", "TestNewFileHasOrdinaryPermissions"},
	{"本体の権限を引き継ぐ", saving, ", temporary.Chmod(permissions)", "", "TestSavingKeepsPermissionsAndAttributes"},
	{"本体の拡張属性を引き継ぐ", saving, "copyAttributes(body, temporary), ", "", "TestSavingKeepsPermissionsAndAttributes"},
	{"本体の拡張属性を写せなければ、保存は失敗する", attributes, "status < 0", "status < -1", "TestSaveFailsWhenAttributesCannotBeKept"},
	{"本体のグループを引き継ぐ", saving, "temporary.Chown(-1, int(opened.Sys().(*syscall.Stat_t).Gid))", "error(syscall.EPERM)", "TestSavingKeepsTheGroup"},
	{"グループを引き継げなくても、別のグループに見せない", saving, "			permissions = permissions&^0o070 | permissions&0o007<<3\n", "", "TestAnotherGroupGainsNoAccess"},
	{"書いた変更番号が違えば、本体を置き換えない", saving, "written.Revision != version.Revision", "false", "TestFileChangedBeforeTheCheckIsNotSaved"},
	{"書いた中身が違えば、本体を置き換えない", saving, "!reflect.DeepEqual(", "false && !reflect.DeepEqual(", "TestFileChangedBeforeTheCheckIsNotSaved"},
	{"前に書きかけた一時ファイルを、次の保存が消す", saving, "err := os.Remove(filepath.Join(folder, entry.Name()))", "err := error(nil)", "TestOnlyUnfinishedSavesAreRemoved"},
	{"一時ファイルの名前に完全に合わないファイルは消さない", saving, "rest.MatchString(suffix)", `suffix != ""`, "TestOnlyUnfinishedSavesAreRemoved"},
	{"フォルダの片付けも、一時ファイルの名前に完全に合わないファイルは消さない", saving, `tmp-[0-9a-f]{16}$` + "`)", "tmp-`)", "TestOnlyUnfinishedSavesAreRemoved"},
	{"一時ファイルと同じ形の名前でも、フォルダとリンクは消さない", saving, " && entry.Type().IsRegular()", "", "TestOnlyUnfinishedSavesAreRemoved"},
	{"名前が上限まで長い本体も保存できる", saving, "fmt.Sprintf(\".aigaki-%x.tmp-\", name[:16])", "\".aigaki-\"+filepath.Base(path)+\".tmp-\"+string(name[:0])", "TestLongNamesCanBeSaved"},
	{"名前の大文字と小文字だけが違う本体の一時ファイルを消さない", saving, "[]byte(filepath.Base(path))", "[]byte(strings.ToLower(filepath.Base(path)))", "TestSimilarNamesDoNotLoseFiles"},
	{"保存の途中で別のファイルに置き換わった本体を上書きしない", saving, "!os.SameFile(opened, now)", "now == nil", "TestFileReplacedWhileSavingIsNotOverwritten"},
	{"保存の途中でできた本体を上書きしない", saving, "opened == nil || !os.SameFile", "opened != nil && !os.SameFile", "TestFileReplacedWhileSavingIsNotOverwritten"},
	{"保存の途中でなくなった本体を作り直さない", saving, "opened == nil && errors.Is(err, fs.ErrNotExist)", "errors.Is(err, fs.ErrNotExist)", "TestFileRemovedWhileSavingIsNotRecreated"},
	{"本体のページが壊れていても、保存で直せる", reading, "	version, err := a.version()\n	if err != nil {\n		return nil\n", "	version, err := a.version()\n	if err != nil {\n		return err\n", "TestSavingRepairsBrokenPages"},
	{"壊れた JSON を本体から写さない", saving, "err == nil && bytes.Equal(content, item.json)", "err != nil || bytes.Equal(content, item.json)", "TestSavingRepairsBrokenPages"},
	{"壊れた画像を写す保存は失敗する", reading, "			if err := a.copy(io.Discard, item.name); err != nil {\n				return err\n			}\n", "", "TestBrokenImageIsNotCopied"},
	{"required の一覧が文書と違う本体を上書きしない", saving, "err = current.checkRequired()", "err = nil", "TestBrokenManifestIsNotOverwritten"},
	{"manifest.json の項目が欠けた本体は、ページも壊れていても上書きしない", reading, "	return a, a.same(manifestName, complete)", "	_ = complete\n	return a, nil", "TestBrokenManifestIsNotOverwritten"},

	{"production のタグが付いたファイルも、内側だけを参照する", "internal/domain/document/production.go", "", "//go:build production\n\npackage document\n\nimport _ \"github.com/wailsapp/wails/v3/pkg/application\"\n", "TestLayersDependOnlyInward"},

	{"新規ファイルを、指定したフォルダに置く", managing, "w.storage.Place(contents.ID, folder)", "w.storage.Place(contents.ID, \"\")", "TestCreatedFileIsSavedWithoutAskingWhere"},
	{"新規ファイルは、最初のページを持つ", managing, "{Name: \"ページ1\"}", "{}", "TestCreatedFileIsSavedWithoutAskingWhere"},
	{"名前を変えても、識別子は変わらない", managing, "		return w.save(files, id, true)\n", "		renamed, err := files.Get(id)\n		if err != nil {\n			return err\n		}\n		contents := renamed.Document.Contents()\n		contents.ID = document.NewID[document.FileID]()\n		return w.register(contents, \"\", w.storage.Images(renamed.Document))\n", "TestRenamingAndMovingKeepTheID"},
	{"ファイルの移動が、起動し直しても残る", managing, "	return w.storage.Place(id, to)\n", "	return nil\n", "TestRenamingAndMovingKeepTheID"},
	{"名前の変更は、番号を進める", managing, "		return w.save(files, id, true)\n", "		renamed, err := files.Get(id)\n		if err != nil {\n			return err\n		}\n		renamed.Revision = current.Revision\n		_, err = w.storage.Save(renamed, w.storage.Images(renamed.Document))\n		return err\n", "TestRenamingAdvancesTheRevision"},
	{"開いているファイルの名前の変更は、編集中の文書にも入る", managing, "		files := w.session\n		if !open {", "		files := w.session\n		if open = false; !open {", "TestRenamingAnOpenFileIsAnEdit"},
	{"別名保存は、まだ保存していない編集も写す", managing, "		return editing, true, nil\n", "		version, err = w.storage.Load(id)\n		version.Revision = editing.Revision\n		return version, true, err\n", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
	{"別名保存の後は、元のファイルを閉じる", files, "	s.close(from, closing)\n", "", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
	{"別名保存は、元のファイルを書き換えない", managing, "		opened, err := w.session.Switch(", "		w.storage.Save(current, w.storage.Images(current.Document))\n		opened, err := w.session.Switch(", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
	{"別名保存の途中の編集を失わない", files, "closing.Revision != base", "false", "TestEditDuringSaveAsMovesToTheCopy"},
	{"取り込みは、文書と画像を同じファイルから読む", appFolder, "		content, err := designfile.ReadImage(source, ", "		again, err := designfile.Open(path)\n		if err != nil {\n			return nil, err\n		}\n		defer again.Close()\n		content, err := designfile.ReadImage(again, ", "TestImportReadsOneVersion"},
	{"取り込みの途中で上書きされたファイルを拒む", reading, "	return from.archive.content(imageName(id, kind))\n", "	a, err := open(from.file)\n	if err != nil {\n		return nil, err\n	}\n	return a.content(imageName(id, kind))\n", "TestImportReadsOneVersion"},
	{"識別子が重なる取り込みは、別の識別子にする", managing, "if taken || !document.IsGenerated(contents.ID)", "if !document.IsGenerated(contents.ID)", "TestImportedDuplicateBecomesAnotherFile"},
	{"識別子が重なる取り込みは、別の名前にする", managing, "\" コピー\"", "\"\"", "TestImportedDuplicateBecomesAnotherFile"},
	{"索引にない本体とも、識別子の重なりを確かめる", managing, "	return w.storage.HasBody(id)\n", "	return false, nil\n", "TestImportedDuplicateBecomesAnotherFile"},
	{"本体がなくなった識別子も、取り込みで使い直さない", managing, "f.State != Pending })", "f.State == Present })", "TestImportedDuplicateBecomesAnotherFile"},
	{"外から来た識別子を、そのままファイル名にしない", managing, "if taken || !document.IsGenerated(contents.ID)", "if taken", "TestForeignIdentifiersNeverNameFiles"},
	{"リンクの先のファイルを取り込める", appFolder, "	info, err := os.Stat(path)\n", "	info, err := os.Lstat(path)\n", "TestImportReadsLinksAndRefusesWhatCannotBeRead"},
	{"取り込めない理由を返す", appFolder, "	source, err := designfile.Open(path)\n", "	source, err := designfile.Open(path)\n	if err != nil {\n		err = errors.New(\"取り込めません\")\n	}\n", "TestImportReadsLinksAndRefusesWhatCannotBeRead"},
	{"失敗した取り込みを、もう一度取り込める", managing, " && f.State != Pending })", " })", "TestFailedImportCanBeRepeated"},
	{"索引を書けなければ、別名保存は元のファイルの編集を続ける", managing, "	return w.storage.Record(Present, saved)\n", "	w.storage.Record(Present, saved)\n	return nil\n", "TestFailuresKeepTheEditedFile"},
	{"保存先を外から渡せる", appFolder, `path != ""`, `path == "/"`, "TestDataFolder"},
	{"保存先の名前は、アプリ識別子と同じ", appFolder, `"dev.aigaki.app"`, `"aigaki"`, "TestDataFolder"},
	{"フォルダを、自分の中に移せない", managing, "if ancestor == id {", "if ancestor == id && ancestor != parent {", "TestMovesStayInTheProjectAndMakeNoCycle"},
	{"フォルダを、自分の子孫の中に移せない", managing, "if ancestor == id {", "if parent == id {", "TestMovesStayInTheProjectAndMakeNoCycle"},
	{"ファイルを、ほかのプロジェクトに移せない", managing, "from.Project != target.Project", "from.Project == \"\" && target.Project == \"\"", "TestMovesStayInTheProjectAndMakeNoCycle"},
	{"フォルダを、ほかのプロジェクトのフォルダに入れられない", managing, "folder.Project != project", "folder.Project == \"\"", "TestMovesStayInTheProjectAndMakeNoCycle"},
	{"空白だけの名前を拒む", managing, "strings.TrimSpace(name) == \"\"", "strings.Trim(name, \"\") == \"\"", "TestNamesMayRepeatButNotBeBlank"},
	{"空白だけの名前のファイルは取り込まない", managing, "checkName(contents.Settings.Name)", "error(nil)", "TestNamesMayRepeatButNotBeBlank"},
	{"変更の途中の一覧を返さない", managing, "	w.mu.Lock()\n	defer w.mu.Unlock()\n	return w.list()\n", "	return w.list()\n", "TestListWaitsForTheChange"},
	{"UTF-8 でない名前を拒む", managing, " || !utf8.ValidString(name)", " || !utf8.ValidString(\"\")", "TestNamesMayRepeatButNotBeBlank"},
	{"同じ名前のファイルを作れる", catalog, "	name     TEXT NOT NULL,", "	name     TEXT NOT NULL UNIQUE,", "TestNamesMayRepeatButNotBeBlank"},
	{"保存先の名前に、URL で意味を持つ文字があっても開ける", catalog, "(&url.URL{Scheme: \"file\", Path: path}).String()", "(&url.URL{Scheme: \"file\"}).String()+path", "TestFolderPathMayHoldAnyCharacter"},
	{"番号が同じでも、本体と違う名前を直す", managing, "file.Body != body.Body", "file.Revision != body.Revision", "TestStartFollowsTheBodies"},
	{"本体だけがあるファイルも一覧に出す", managing, "if file.State != Present || ", "if indexed && file.State != Present || indexed && ", "TestStartFollowsTheBodies"},
	{"本体がないファイルを一覧に出さない", managing, ", w.storage.Record(Missing, gone...))", ")", "TestStartFollowsTheBodies"},
	{"本体が壊れても、一覧の名前を残す", managing, "if body.Unreadable && indexed && file.State != Pending {", "if false && indexed {", "TestStartFollowsTheBodies"},
	{"名前を読める本体は、開けなくても、本体の名前で一覧に出す", appFolder, "		body, err := f.summarize(id)\n", "		body, err := f.summarize(id)\n		if err == nil {\n			_, err = f.Load(id)\n		}\n", "TestStartFollowsTheBodies"},
	{"本体の中の識別子が違えば、その本体を読めないものとして扱う", appFolder, "summary.ID != id", "summary.ID == \"\"", "TestStartFollowsTheBodies"},
	{"アプリが作った名前でないファイルを一覧に出さない", appFolder, "!found || !document.IsGenerated(id)", "!found", "TestStartFollowsTheBodies"},
	{"本体がなくなっても、置き先を覚えておく", managing, "			gone = append(gone, file.Body)\n", "			gone = append(gone, file.Body)\n			w.storage.Place(file.ID, \"\")\n", "TestReturnedBodyGoesBackToItsFolder"},
	{"データベースでない索引を作り直す", catalog, "failure.Code == sqlite3.ErrNotADB", "false", "TestLostIndexIsRebuiltFromBodies"},
	{"途中が壊れた索引を作り直す", catalog, "result != \"ok\"", "result == \"\"", "TestLostIndexIsRebuiltFromBodies"},
	{"壊れた索引を消さずに残す", saving, "os.Rename(path, fmt.Sprintf(\"%s.broken-%016x\", path, rand.Uint64()))", "os.Remove(path)", "TestLostIndexIsRebuiltFromBodies"},
	{"新しい版の索引を書き換えない", catalog, "version > catalogVersion", "version < 0", "TestNewerIndexIsLeftAlone"},
	{"索引を開けずに起動をやめるときは、一時ファイルを消さない", appFolder, "	catalog, err := openCatalog(", "	designfile.RemoveUnfinished(documents)\n	catalog, err := openCatalog(", "TestRefusedStartKeepsUnfinishedFiles"},
	{"保存と索引の間で止まっても、次の起動で一覧が本体と合う", managing, "			present = append(present, body.Body)\n", "			present = append(present, file.Body)\n", "TestKilledBetweenSteps"},
	{"本体を書いた直後に止まっても、置き先を失わない", managing, "	if err := w.storage.Place(contents.ID, folder); err != nil {\n		return err\n	}\n	saved, err := w.storage.Save(session.Snapshot{Document: doc}, images)\n	if err != nil {\n		return err\n	}\n	return w.storage.Record(Present, saved)\n", "	saved, err := w.storage.Save(session.Snapshot{Document: doc}, images)\n	if err != nil {\n		return err\n	}\n	return errors.Join(w.storage.Record(Present, saved), w.storage.Place(contents.ID, folder))\n", "TestKilledBetweenSteps"},
	{"書きかけの一時ファイルを、次の起動で消す", appFolder, "if err := designfile.RemoveUnfinished(documents); err != nil {", "if err := error(nil); err != nil {", "TestKilledBetweenSteps"},
	{"名前を変えた直後に止まっても、次の起動で一覧の名前が変わる", managing, "if file.State != Present || file.Body != body.Body {", "if file.State != Present {", "TestKilledBetweenSteps"},
	{"どの時点で止まっても、次の起動で一覧が本体と合う", managing, "if file.State != Present || file.Body != body.Body {", "if file.ID == \"\" {", "TestKilledWhileManaging"},
	{"同じ保存先を、2 つのアプリで使わない", appFolder, "syscall.LOCK_EX|", "syscall.LOCK_SH|", "TestSecondAppCannotUseTheSameFolder"},
	{"使用中の保存先の一時ファイルを消さない", appFolder, "	lock, err := os.Open(path)\n", "	designfile.RemoveUnfinished(documents)\n	lock, err := os.Open(path)\n", "TestSecondAppCannotUseTheSameFolder"},
	{"索引の fullfsync を有効にする", catalog, "PRAGMA fullfsync = ON; ", "", "TestCatalogWritesReachTheDisk"},
	{"索引の synchronous を EXTRA にする", catalog, "synchronous = EXTRA", "synchronous = FULL", "TestCatalogWritesReachTheDisk"},
	{"索引の表は、すべて同じ時点の内容を読む", catalog, "	return index, err\n", `	if err == nil {
		err = transact(f.catalog, func(tx *sql.Tx) (err error) {
			index.Folders, err = query(tx, "SELECT id, project, coalesce(parent, ''), name FROM folders ORDER BY rowid", func(rows *sql.Rows) (d workspace.Folder, err error) {
				return d, rows.Scan(&d.ID, &d.Project, &d.Parent, &d.Name)
			})
			return err
		})
	}
	return index, err
`, "TestIndexIsReadAtOneMoment"},
	{"決めた場所の外の置き換えと削除を止める", changes, "if c.pkg == designfile {", `if c.pkg != "" {`, "TestChangesOutsideDesignfileAreReported"},
	{"置き換えと削除を止めたら、直し方を伝える", changes, "t.Error(changeFix)", "t.Error()", "TestChangesOutsideDesignfileAreReported"},
	{"cmd から参照するパッケージのファイルが変わったら、調べ直す", changes, "os.ReadDir(p.Dir)", `os.ReadDir(".")`, "TestChangesOutsideDesignfileAreReported"},
	{"GOFLAGS にタグがあっても、タグなしのビルドを調べる", builders, `[]string{"-tags="}`, "nil", "TestChangesOutsideDesignfileAreReported"},
	{"cgo を切った環境でも、cgo を使うファイルを調べる", builders, `append(command.Environ(), "CGO_ENABLED=1")`, "command.Environ()", "TestChangesOutsideDesignfileAreReported"},
	{"production のタグが付いたファイルの置き換えと削除も見つける", builders, `[]string{"-tags=production"}`, `[]string{"-tags="}`, "TestFileChangesAreFound"},
	{"os.Root と os.File のメソッドも見つける", changes, "case *ast.Ident:\n				if f, ok := info.Uses[n].(*types.Func); ok &&", "case *ast.Ident:\n				if f, ok := info.Uses[n].(*types.Func); ok && f.Signature().Recv() == nil &&", "TestFileChangesAreFound"},
	{"cgo の置き換えと削除も見つける", changes, `report(n.Sel, "C")`, "", "TestFileChangesAreFound"},
	{"cgo だけにある、切り詰め、削除、上書きの関数も見つける", changes, `, "creat", "removefile", "removefileat", "copyfile"`, "", "TestFileChangesAreFound"},
	{"フラグの位置がずれる呼び方でも、パニックにならない", changes, " || flag.Kind() != constant.Int", "", "TestFileChangesAreFound"},
	{"既存のファイルに書ける開き方を見つける", changes, "opens && i < len(n.Args) && keepsContent(info.Types[n.Args[i]].Value)", "opens && i < len(n.Args)", "TestFileChangesAreFound"},
	{"新しいファイルを作るだけの処理は止めない", changes, "	case has(os.O_CREATE | os.O_EXCL):\n		return true\n", "", "TestFileChangesAreFound"},
	{"決めた関数のほかで、ファイルと索引を開くのを止める", singleRead, "!slices.Contains(openers, o.function)", "false", "TestSplitReadsAreFound"},
	{"1 つの関数が 2 回開くのを止める", singleRead, "times[o.function] > 1", "times[o.function] > 2", "TestSplitReadsAreFound"},
	{"新しいファイルを作るだけなら、開いた回数に数えない", singleRead, " && !creates[n]", "", "TestSplitReadsAreFound"},
	{"開かなくなった関数を、開いてよい関数に残さない", singleRead, "times[function] == 0", "times[function] < 0", "TestSplitReadsAreFound"},
	{"分けて読むのを止めたら、直し方を伝える", singleRead, "append(problems, singleReadFix)", "problems", "TestSplitReadsAreFound"},
	{"型が合わずに止まるときも、直し方を伝える", singleRead, "!finished", "finished && false", "TestTypeErrorsExplainHowToReadOnce"},

	{"保存していない変更があれば閉じない", files, "closing.Saved != closing.Revision", "false", "TestSavedRevisionTrailsTheCommittedOne"},
	{"保存中に確定した変更を、保存済みに数えない", files, "Idle, file.attempted, 0", "Idle, file.Revision, 0", "TestSavedRevisionTrailsTheCommittedOne"},
	{"保存の状態が変わったら通知する", files, "		file.State, file.attempted = Saving, file.Revision\n		s.changed(file)\n", "		file.State, file.attempted = Saving, file.Revision\n", "TestNotificationFromBeforeClosingFindsNoOlderDocument"},
	{"別のファイルに切り替わったら通知する", files, "	s.changed(s.files[len(s.files)-1])\n", "", "TestSwitchingFilesIsNotified"},
	{"失敗した保存を、同じ番号のまま自動でやり直さない", files, " && (asked || file.attempted != file.Revision)", "", "TestFailedSaveWaitsForAChangeOrARequest"},
	{"続けて失敗した自動保存は、もう一度知らせない", files, "if asked || file.Alert == 0 {", "if true {", "TestFailedSaveWaitsForAChangeOrARequest"},
	{"利用者が頼んだ保存の失敗は、必ず知らせる", files, "if asked || file.Alert == 0 {", "if file.Alert == 0 {", "TestFailedSaveWaitsForAChangeOrARequest"},
	{"確定した変更を、頼まれなくても保存する", managing, "		w.save(w.session, id, false)\n", "", "TestEveryCommittedChangeIsSavedWithoutAsking"},
	{"本体は 1 件ずつ書き、待っている間の変更は最新の 1 版にまとめる", managing, "		w.mu.Lock()\n		defer w.mu.Unlock()\n", "", "TestEditingContinuesWhileSaving"},
	{"名前の変更と自動保存が重なっても、本体は 1 件ずつ書く", managing, "	w.mu.Lock()\n	defer w.mu.Unlock()\n	if _, err := w.file(id); err != nil {\n		return err\n	}\n	for {", "	if _, err := w.file(id); err != nil {\n		return err\n	}\n	for {", "TestSavesNeverGoBack"},
	{"閉じるときは、保存が終わるまで待つ", managing, "failure := w.save(w.session, id, true)", "failure := session.ErrUnsaved", "TestLeavingWaitsForTheSave"},
	{"保存済みのファイルは、書かずに閉じる", files, "due = file.Saved != file.Revision && ", "due = ", "TestLeavingWaitsForTheSave"},
	{"終了できるかを調べる処理は、保存を待たない", managing, "	if !w.mu.TryLock() {\n		return false\n	}\n", "	w.mu.Lock()\n", "TestQuittingWaitsForOtherWrites"},
	{"本体を書いている途中は、終了できると答えない", managing, "	if !w.mu.TryLock() {\n		return false\n	}\n	defer w.mu.Unlock()\n", "", "TestQuittingWaitsForOtherWrites"},
	{"閉じる間に確定した変更も保存する", managing, "		if failure != nil {\n			return failure\n		}\n", "		return errors.Join(failure, err)\n", "TestChangeMadeWhileClosingIsSaved"},
	{"保存に失敗したファイルがあれば、終了できると答えない", managing, "return f.Saved != f.Revision", "return false", "TestFailedSaveKeepsTheBodyAndCanBeSavedAs"},
	{"保存に失敗したファイルを、別名で保存できる", managing, "	as := document.NewID[document.FileID]()\n", "	if err := w.save(w.session, id, true); err != nil {\n		return session.Snapshot{}, err\n	}\n	as := document.NewID[document.FileID]()\n", "TestFailedSaveKeepsTheBodyAndCanBeSavedAs"},
	{"本体を書けなかった別名保存は、編集中のファイルを替えない", managing, "		if err := w.register(contents, file.Folder, w.storage.Images(current.Document)); err != nil {\n			return session.Snapshot{}, err\n		}\n", "		w.register(contents, file.Folder, w.storage.Images(current.Document))\n", "TestSaveAsRefusesToDropUnreadableImages"},
	{"頼まれた保存は、失敗した番号をもう一度書く", managing, "	return w.save(w.session, id, true)\n", "	return w.save(w.session, id, false)\n", "TestSaveRequestRetriesAFailure"},
	{"終了の前に、すべてのファイルを保存する", managing, "		w.save(w.session, file.Document.ID(), true)\n", "		_ = file\n", "TestOneFailureDoesNotStopOtherFiles"},
	{"保存に失敗したファイルがあれば、終了しない", managing, "return f.State == session.Failed", "return false", "TestOneFailureDoesNotStopOtherFiles"},
	{"別名保存の間は、閉じる処理を待たせる", managing, "func (w *Workspace) CloseFile(id document.FileID) error {\n	w.mu.Lock()\n	defer w.mu.Unlock()\n", "func (w *Workspace) CloseFile(id document.FileID) error {\n", "TestClosingWaitsForSaveAs"},
	{"本体を書けたら、索引を書けなくても保存済みにする", managing, "	files.FinishSave(id, asked, err == nil)\n	if err == nil {\n		err = w.storage.Record(Present, saved)\n	}\n", "	if err == nil {\n		err = w.storage.Record(Present, saved)\n	}\n	files.FinishSave(id, asked, err == nil)\n", "TestSavedBodyCountsEvenIfTheIndexFails"},
	{"名前の変更での保存の失敗は、必ず知らせる", managing, "		return w.save(files, id, true)\n", "		return w.save(files, id, false)\n", "TestFailureWhileRenamingIsAlwaysReported"},
	{"名前の変更の途中では、ファイルを開かない", managing, "func (w *Workspace) OpenFile(id document.FileID) (session.Snapshot, error) {\n	w.mu.Lock()\n	defer w.mu.Unlock()\n", "func (w *Workspace) OpenFile(id document.FileID) (session.Snapshot, error) {\n", "TestOpeningWaitsForTheRename"},
	{"一覧にないファイルは開かない", managing, "	if _, err := w.file(id); err != nil {\n		return session.Snapshot{}, err\n	}\n	version, err", "	version, err", "TestOpeningRefusesWhatCannotBeRead"},
	{"置き先のない新規ファイルを作れる", managing, "	if id == \"\" {\n		return nil\n	}\n", "", "TestFileMayBeCreatedWithoutAFolder"},
	{"終了を選んで失敗したら、終了の番号を付ける", managing, "	w.session.MarkQuit()\n", "", "TestOnlyQuittingMarksTheFailure"},
	{"終了のほかの失敗には、終了の番号を付けない", files, "		file.Alert = s.sequence\n", "		file.Alert, file.Quit = s.sequence, s.sequence\n", "TestOnlyQuittingMarksTheFailure"},
	{"終了を選んだ後の失敗では、終了の番号を変えない", files, "	file.State = Failed\n", "	file.State = Failed\n	if file.Quit < file.Alert {\n		file.Quit = 0\n	}\n", "TestOnlyQuittingMarksTheFailure"},
	{"保存できたら、終了の番号を消す", files, "Idle, file.attempted, 0, 0", "Idle, file.attempted, 0, file.Quit", "TestOnlyQuittingMarksTheFailure"},
	{"終了の番号を画面に渡す", saves, "file.Alert, file.Quit}", "file.Alert, 0}", "TestOnlyQuittingMarksTheFailure"},
	{"終了の番号は、失敗を知らせる前に、すべてのファイルに付ける", managing, "	w.session.MarkQuit()\n	files, _ := w.session.Saves()\n	for _, file := range files {\n", "	files, _ := w.session.Saves()\n	for _, file := range files {\n		w.session.MarkQuit()\n", "TestQuittingMarksEveryFileBeforeReporting"},
	{"保存せずに終了を選んだら、終了できる", managing, "	w.session.Discard(ids)\n", "", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んだら、本体を変えない", managing, "	w.session.Discard(ids)\n", "	for _, id := range ids {\n		if version, err := w.session.Get(id); err == nil {\n			w.storage.Save(version, w.storage.Images(version.Document))\n		}\n	}\n	w.session.Discard(ids)\n", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んでも、画面に出していないファイルは捨てない", saves, "	d.workspace.Discard(ids)\n", "	for _, file := range d.session.List() {\n		ids = append(ids, file.Document.ID())\n	}\n	d.workspace.Discard(ids)\n", "TestQuittingWithoutSavingKeepsFilesNotShown"},
	{"保存せずに終了を選ぶ間に保存できたファイルは、その後の編集も捨てない", files, "err == nil && file.State == Failed", "err == nil", "TestQuittingWithoutSavingWaitsForTheRetry"},
	{"保存せずに終了を選んだら、書いている途中の保存を待ってから捨てる", managing, "	w.mu.Lock()\n	defer w.mu.Unlock()\n	w.session.Discard(ids)\n", "	w.session.Discard(ids)\n", "TestQuittingWithoutSavingWaitsForTheRetry"},
	{"画面の取り消しは、表示していない変更を取り消さない", saves, "	_, err := d.session.Undo(id, revision)\n", "	latest, _ := d.session.Get(id)\n	_, err := d.session.Undo(id, latest.Revision)\n", "TestScreenUndoesOnlyWhatItShows"},
	{"書いている間は、保存中と表示する", saveLabels, "  if (state === \"saving\") return \"保存中\";\n", "", "ファイル名の横には、4 つの状態のどれかを出す"},
	{"書けなければ、保存失敗と表示する", saveLabels, "  if (state === \"failed\") return \"保存失敗\";\n", "", "ファイル名の横には、4 つの状態のどれかを出す"},
	{"保存の状態が古いままなら、保存済みと出さない", saveLabels, "saved === revision && saved === shown", "saved === revision", "文書か保存の状態のどちらかが古いままでも、保存済みと出さない"},
	{"保存できていない番号があれば、保存済みと出さない", saveLabels, "saved === revision && saved === shown", "saved === shown", "文書か保存の状態のどちらかが古いままでも、保存済みと出さない"},
	{"見た失敗は、もう一度知らせない", saveLabels, "alert > seen", "alert > 0", "知らせる失敗は、まだ見ていないものを古い順に 1 つずつ選ぶ"},
	{"複数の失敗は、古い順に知らせる", saveLabels, ".sort((a, b) => a.alert - b.alert)", "", "知らせる失敗は、まだ見ていないものを古い順に 1 つずつ選ぶ"},
	{"終了を選んでいなければ、保存せずに終了を出さない", saveLabels, "quit > returned ?", "quit >= returned ?", "保存せずに終了は、終了を選んで失敗したときだけ、失うファイルをすべて挙げて出す"},
	{"編集に戻った後は、もう一度終了を選ぶまで、保存せずに終了を出さない", saveLabels, "quit > returned ?", "quit > 0 ?", "保存せずに終了は、終了を選んで失敗したときだけ、失うファイルをすべて挙げて出す"},
	{"保存せずに終了で失うファイルを、すべて挙げる", saveLabels, "files.filter(({ alert }) => alert > 0)", "files.filter(({ alert }) => alert > 0).slice(0, 1)", "保存せずに終了は、終了を選んで失敗したときだけ、失うファイルをすべて挙げて出す"},
	{"保存できているファイルを、失うと書かない", saveLabels, "files.filter(({ alert }) => alert > 0)", "files", "保存せずに終了は、終了を選んで失敗したときだけ、失うファイルをすべて挙げて出す"},

	{"通知の番号が今の表示より新しければ取り直す", follow, "revision > shown", "revision === shown + 1", "通知を 1 件落としても、次の通知で最新に戻る"},
	{"古い通知と重複した通知では取り直さない", follow, "revision > shown", "true", "順番が入れ替わった通知と重複した通知では、取り直さず、古い内容に戻らない"},
	{"取得より先に購読する", follow, `  const unsubscribe = source.subscribe((change) => {
    if (loading) arrivedWhileLoading.push(change);
    else if (isNews(change)) void refresh();
  });
  void refresh();
`, `  void refresh();
  const unsubscribe = source.subscribe((change) => {
    if (loading) arrivedWhileLoading.push(change);
    else if (isNews(change)) void refresh();
  });
`, "最初の取得を始めた時点の変更が応答に含まれなければ、もう一度取り直す"},
	{"通知が届いても、取得は同時に 1 件だけにする", follow, "    if (loading) arrivedWhileLoading.push(change);\n    else if (isNews(change)) void refresh();", "    if (isNews(change)) {\n      loading = false;\n      void refresh();\n    }", "取り直し中に何件届いても取得は 1 件ずつで、最後は最新になる"},
	{"取り直し中に届いた変更は、応答の後に取り直す", follow, "    if (loading) arrivedWhileLoading.push(change);\n    else if", "    if", "取り直し中に何件届いても取得は 1 件ずつで、最後は最新になる"},
	{"応答に含まれている変更では取り直さない", follow, "arrivedWhileLoading.some(isNews)", "arrivedWhileLoading.length > 0", "取り直し中に届いた変更が応答に含まれていれば、取り直さない"},
	{"別のファイルの通知を無視する", follow, "shown !== undefined && revision > shown", "shown === undefined || revision > shown", "別のファイルの通知では取り直さない"},
	{"取り直しに失敗しても、前の内容を残す", follow, `status: "failed", value, retry`, `status: "failed", retry`, "取り直しに失敗すると内容を残して失敗を伝え、次の通知で最新に戻る"},
	{"もう一度読み込んでも、取得は同時に 1 件だけにする", follow, "if (loading || closed) return;", "if (closed) return;", "最初の取得に失敗しても、もう一度読み込むと表示できる"},
	{"一度も表示できていなければ、どの通知でも取り直す", follow, "if (value === undefined) return true;", "if (value === undefined) return false;", "最初の取得に失敗しても、次の通知で表示できる"},
	{"失敗が続いても、取り直しを繰り返さない", follow, "      arrivedWhileLoading = [];\n", "", "取り直し中に通知が届いて失敗が続いたら、もう一度だけ取り直して止まる"},
	{"閉じた後は、もう一度読み込んでも取得しない", follow, "if (loading || closed) return;", "if (loading) return;", "閉じた後にもう一度読み込もうとしても、取得しない"},
	{"閉じると購読を解除する", follow, "    unsubscribe();\n", "", "閉じると購読が解除され、届いた応答、失敗、通知で画面が動かない"},
}

const frontendTests = "frontend/sync"

var (
	goTest   = regexp.MustCompile(`(?m)^func (Test(?:[^\p{Ll}(][^(]*)?)\([^ ()]* ?\*testing\.T\)`)
	nodeTest = regexp.MustCompile(`(?m)^(?:not )?ok \d+ - (.+?)(?: # .+)?$`)
	toTAP    = strings.NewReplacer(`\`, `\\`, "#", `\#`, "\b", `\\b`, "\f", `\\f`, "\t", `\\t`, "\n", `\\n`, "\r", `\\r`, "\v", `\\v`)
	fromTAP  = strings.NewReplacer(`\\`, `\`, `\#`, "#")
)

func findTests(t *testing.T) map[string]string {
	t.Helper()
	found := map[string]string{}
	for _, root := range []string{".", filepath.Join("..", frontendTests)} {
		err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() {
				return err
			}
			// go test は、テストが開いたファイルだけをキャッシュの判定に使うので、試験でないファイルもここで開く。
			source, err := os.ReadFile(path)
			path = filepath.Join("internal", path)
			var names [][]string
			switch {
			case strings.HasSuffix(path, "_test.go"):
				names = goTest.FindAllStringSubmatch(string(source), -1)
			case strings.HasSuffix(path, ".test.ts"):
				names = nodeTest.FindAllStringSubmatch(runNode("..", path), -1)
			}
			for _, match := range names {
				if other, used := found[match[1]]; used {
					t.Errorf("試験「%s」が %s と %s の両方にある。直し方: どちらを指すか決められるように、片方の名前を変える", fromTAP.Replace(match[1]), other, path)
				}
				found[match[1]] = path
			}
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	return found
}

func TestEveryTestHasABreakage(t *testing.T) {
	listed := map[string]bool{}
	for _, b := range breakages {
		listed[toTAP.Replace(b.test)] = true
	}
	for name, path := range findTests(t) {
		checksSource := filepath.Dir(path) == "internal" || filepath.Base(path) == "wails-imports.test.ts"
		if !checksSource && !listed[name] {
			t.Errorf("%s の試験「%s」が、何を壊すと失敗するのか分からない。直し方: internal/breakages_test.go の breakages に、この試験が守る動きと、その動きだけを壊す書き換えを 1 行足す", path, fromTAP.Replace(name))
		}
	}
}

func TestBrokenBehaviorIsDetected(t *testing.T) {
	for _, path := range []string{"../go.mod", "../frontend/package-lock.json"} {
		if _, err := os.ReadFile(path); err != nil {
			t.Fatal(err)
		}
	}
	tests := findTests(t)
	// go test の -timeout は、試験の中の go list -export が外部のパッケージをコンパイルする時間も数える。キャッシュが空でも超えないように、先に済ませる。
	findChanges(t, "..")
	for _, b := range breakages {
		t.Run(b.behavior, func(t *testing.T) {
			t.Parallel()
			path, found := tests[toTAP.Replace(b.test)]
			if !found {
				t.Fatalf("試験「%s」が見つからない。直し方: 名前を変えたなら internal/breakages_test.go の行も変える。試験を消したなら、「%s」を確かめる別の試験を指す", b.test, b.behavior)
			}
			broken := b.apply(t)
			var output string
			var detected *regexp.Regexp
			if strings.HasSuffix(path, ".ts") {
				output = runBrokenNode(t, path, b.file, broken)
				detected = regexp.MustCompile(`(?m)^not ok \d+ - ` + regexp.QuoteMeta(toTAP.Replace(b.test)) + `$`)
			} else {
				output = runGo(t, path, b, broken)
				detected = regexp.MustCompile(`(?m)^\s*--- FAIL: ` + b.test + ` `)
			}
			if detected.MatchString(output) {
				return
			}
			if strings.Contains(output, "\nok ") || strings.HasPrefix(output, "ok ") {
				t.Fatalf("%s の「%s」を壊しても、試験「%s」が通った。試験がこの動きを確かめていない。直し方: 壊れたときに変わる値（位置、中身、番号、順番、回数など）を %s の試験で比べる。この行を消したり、書き換えを変えたりして通さない\n壊し方:\n%s\n↓\n%s",
					b.file, b.behavior, b.test, path, b.from, b.to)
			}
			t.Fatalf("「%s」を壊した %s で、試験「%s」が判定まで進まなかった。直し方: コンパイルでき、止まらずに終わる書き換えに、internal/breakages_test.go の行を直す\n%s", b.behavior, b.file, b.test, output)
		})
	}
}

func (b breakage) apply(t *testing.T) string {
	t.Helper()
	source, err := os.ReadFile(filepath.Join("..", b.file))
	if b.from == "" {
		if !os.IsNotExist(err) {
			t.Fatalf("%s がすでにある。直し方: internal/breakages_test.go の行を、まだないファイルの名前に変える", b.file)
		}
		return b.to
	}
	if err != nil {
		t.Fatal(err)
	}
	if count := strings.Count(string(source), b.from); count != 1 {
		t.Fatalf("「%s」を壊す場所が、%s に %d か所ある。直し方: internal/breakages_test.go の行の from を、いまのコードの、この動きを決めている 1 か所に合わせる。動きそのものをなくしたときだけ、設計書と一緒にこの行を消す\n%s", b.behavior, b.file, count, b.from)
	}
	return strings.Replace(string(source), b.from, b.to, 1)
}

func runGo(t *testing.T, path string, b breakage, broken string) string {
	t.Helper()
	target, err := filepath.Abs(filepath.Join("..", b.file))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	replacement, overlay := filepath.Join(dir, "broken.go"), filepath.Join(dir, "overlay.json")
	replace, err := json.Marshal(map[string]map[string]string{"Replace": {target: replacement}})
	if err != nil {
		t.Fatal(err)
	}
	write(t, replacement, broken)
	write(t, overlay, string(replace))
	command := exec.Command("go", "test", "-count=1", "-vet=off", "-timeout=60s", "-run=^"+b.test+"$", "./"+filepath.Dir(path))
	command.Dir = ".."
	command.Env = append(os.Environ(), "GOFLAGS="+os.Getenv("GOFLAGS")+` "-overlay=`+overlay+`"`)
	output, _ := command.CombinedOutput()
	return string(output)
}

func runBrokenNode(t *testing.T, path, file, broken string) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.CopyFS(filepath.Join(dir, frontendTests), os.DirFS(filepath.Join("..", frontendTests))); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(dir, file), broken)
	for _, name := range []string{"node_modules", "bindings"} {
		target, err := filepath.Abs(filepath.Join("../frontend", name))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(target, filepath.Join(dir, "frontend", name)); err != nil {
			t.Fatal(err)
		}
	}
	return runNode(dir, path)
}

func runNode(dir, path string) string {
	command := exec.Command("node", "--test", "--test-reporter=tap", path)
	command.Dir = dir
	output, err := command.CombinedOutput()
	if err == nil {
		return "ok " + string(output)
	}
	return string(output)
}

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}
