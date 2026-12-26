package internal_test

import (
	"encoding/json"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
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
	browsing   = "internal/adapter/screen/library.go"
	drawn      = "internal/adapter/screen/contents.go"
	framing    = "internal/adapter/screen/editing.go"
	saving     = "internal/infrastructure/designfile/write.go"
	reading    = "internal/infrastructure/designfile/read.go"
	format     = "internal/infrastructure/designfile/format.go"
	attributes = "internal/infrastructure/designfile/attributes.go"
	trashing   = "internal/infrastructure/designfile/trash.go"
	managing   = "internal/usecase/workspace/workspace.go"
	recovering = "internal/usecase/workspace/recovery.go"
	copying    = "internal/infrastructure/appfolder/recovery.go"
	offering   = "internal/adapter/screen/recovery.go"
	drafts     = "internal/usecase/workspace/draft.go"
	appFolder  = "internal/infrastructure/appfolder/folder.go"
	catalog    = "internal/infrastructure/appfolder/catalog.go"
	failures   = "internal/infrastructure/appfolder/failure_test.go"
	follow     = "frontend/sync/follow.ts"
	saveLabels = "frontend/sync/saves.ts"
	scene      = "frontend/render/scene.ts"
	painter    = "frontend/render/painter.ts"
	commands   = "frontend/sync/commands.ts"
	edits      = "frontend/sync/editing.ts"
	thumbnail  = "frontend/render/thumbnail.ts"
	pixels     = "frontend/render/pixels.ts"
	fileList   = "frontend/files/library.ts"
	switching  = "frontend/files/switching.ts"
	webgl      = "frontend/render/webgl.ts"
	stage      = "frontend/editor/canvas/stage.ts"
	view       = "frontend/editor/canvas/view.ts"
	viewer     = "frontend/editor/canvas/viewer.ts"
	remembered = "frontend/editor/canvas/remembered.ts"
	frames     = "frontend/editor/tools/frames.ts"
	values     = "frontend/editor/panels/values.ts"
	hues       = "frontend/editor/panels/color.ts"
	picker     = "frontend/editor/panels/picker.ts"
	zooming    = "frontend/editor/canvas/zooming.ts"
	changes    = "internal/file_changes_test.go"
	builders   = "internal/dependencies_test.go"
	bundled    = "internal/bundled_libraries_test.go"
	singleRead = "internal/single_read_test.go"
	strictRead = "internal/strict_input_test.go"
	pointing   = "internal/usecase/workspace/target.go"
	agents     = "internal/adapter/agent/agent.go"
	helper     = "internal/infrastructure/agentsocket/client.go"
	receiving  = "internal/infrastructure/agentsocket/server.go"
	tools      = "internal/infrastructure/mcpserver/server.go"
	permitting = "internal/usecase/access/access.go"
	identity   = "internal/infrastructure/agentsocket/source.go"
	permitted  = "internal/adapter/screen/access.go"
	accessText = "frontend/sync/access.ts"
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
	{"保存せずに終了を選ぶ前の番号の変更は、開き直した後に通らない", files, "			s.close(id, file)\n", "			s.close(id, file)\n			s.unissued[id] = file.Revision\n", "TestChangesMadeBeforeLeavingUnsavedAreRefusedAfterReopening"},
	{"別名で保存する前の番号の変更は、元のファイルを開き直した後に通らない", files, "	s.close(from, closing)\n", "	s.close(from, closing)\n	s.unissued[from] = closing.Revision\n", "TestChangesMadeBeforeLeavingUnsavedAreRefusedAfterReopening"},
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

	{"画面は、ページを決めた順番で受け取る", drawn, "to.Pages = append(to.Pages, Page{id, string(page.Mode), page.Children})", "to.Pages = append([]Page{{id, string(page.Mode), page.Children}}, to.Pages...)", "TestScreenReceivesEverythingItDraws"},

	{"一覧の見た目は、最初のページを描く", thumbnail, "document.pages?.[0]", "document.pages?.at(-1)", "一覧の見た目は、最初のページの全体を、枠に収まる大きさに縮めて描く"},
	{"一覧の見た目は、ページの全体を枠に収める", thumbnail, "box.width / content.width, ", "", "一覧の見た目は、最初のページの全体を、枠に収まる大きさに縮めて描く"},
	{"読む権限がないことを、開けない理由に出す", fileList, "({ cause }: Error): string => (cause === \"permission\"", "({ cause }: Error): string => (cause === \"\"", "開けない理由を、読む権限がないときと、そのほかに分けて書く"},
	{"権限がないことを、取り込めない理由に出す", fileList, "if (cause === \"permission\") return", "if (cause === \"\") return", "取り込めない理由を、権限がないとき、空きがないとき、そのほかに分けて書く"},
	{"空きがないことを、取り込めない理由に出す", fileList, "cause === \"space\" ? failureReason({ reason: cause }) : BROKEN", "BROKEN", "取り込めない理由を、権限がないとき、空きがないとき、そのほかに分けて書く"},
	{"前のファイルを閉じてから、編集画面に移る", switching, "await closeOthers(id).then(() => show(id), ignore);", "show(id);\n    await closeOthers(id).catch(ignore);", "選んだファイルを開き、前のファイルを閉じてから、編集画面に移る"},
	{"前のファイルを保存できなければ、編集画面に移らない", switching, ".then(() => show(id), ignore)", ".catch(ignore).then(() => show(id))", "前のファイルを保存できなければ、編集画面に移らない"},
	{"別名で保存したら、ほかのファイルを保存できなくても、編集画面に移る", switching, "await closeOthers(copy).catch(ignore);\n        show(copy);", "await closeOthers(copy).then(() => show(copy), ignore);", "別名で保存したら、ほかのファイルを保存できなくても、新しいファイルの編集画面に移る"},
	{"ファイルを作るか開く間は、次の操作を受け付けない", switching, "if (!running) await start(run);", "await start(run);", "ファイルを作るか開く間は、次の操作を受け付けない"},
	{"ファイルを開けなかった後も、次の操作を受け付ける", switching, "run().finally(", "run().then(", "ファイルを開けなければ、失敗を返し、次の操作を受け付ける"},
	{"別名で保存する処理は、開く処理を待つ", switching, "    while (running) await running;\n", "", "別名で保存する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない"},
	{"入力欄に入力中の取り消しは、入力欄に行う", commands, "isTyping(focused) ? \"text\" : \"file\"", "\"file\"", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"入力欄の外での取り消しは、ファイルに行う", commands, "? \"text\" : \"file\"", "? \"text\" : \"text\"", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"ラジオボタンを選んでいるときの取り消しは、ファイルに行う", commands, ":not([type=radio])", "", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"入力欄の取り消しは、別の欄の入力を戻さない", commands, "    event.preventDefault();\n", "", "入力欄の取り消しとやり直しは、いまの欄の入力だけを戻す"},
	{"入力欄の取り消しは、いまの欄の入力を戻す", commands, "    if (event.target === focused) return;\n", "", "入力欄の取り消しとやり直しは、いまの欄の入力だけを戻す"},
	{"別の欄で止めた取り消しを、履歴に戻す", commands, "  if (refused) page.execCommand(command === \"undo\" ? \"redo\" : \"undo\");\n", "", "別の欄で取り消しかやり直しを止めても、もとの欄に戻れば、入力した順に取り消してやり直せる"},
	{"別の欄で止めたやり直しを、履歴に戻す", commands, "command === \"undo\" ? \"redo\" : \"undo\"", "\"redo\"", "別の欄で取り消しかやり直しを止めても、もとの欄に戻れば、入力した順に取り消してやり直せる"},
	{"入力欄の取り消しで、execCommand を直接呼ばない", "frontend/App.tsx", "undoInField(command, document)", "document.execCommand(command)", "execCommand を使うのは sync/commands.ts だけ"},
	{"保存を、取り消しとして扱わない", commands, "command !== \"undo\" && command !== \"redo\"", "!command", "保存は、取り消しとして扱わない"},
	{"縦長のページも、全体を枠に収める", thumbnail, ", box.height / content.height", "", "縦長のデザインも、一覧の見た目の枠に収まる大きさに縮めて描く"},
	{"描いた一覧の見た目のメモリを残さない", pixels, "surface.dispose()", "surface.delete()", "一覧の見た目を何枚描いても、使うメモリが増えない"},
	{"描く途中で例外が出ても、面を片付ける", pixels, "  try {\n    paint(canvas);\n", "  paint(canvas);\n  try {\n", "描く途中で例外が出ても、面のメモリを残さない"},
	{"整数でない大きさの面を作らない", pixels, "!Number.isInteger(width) || !Number.isInteger(height)", "!Number.isInteger(height)", "整数でない大きさは、面を作る前に断る"},
	{"整数でない高さの面も作らない", pixels, "!Number.isInteger(width) || !Number.isInteger(height)", "!Number.isInteger(width)", "整数でない大きさは、面を作る前に断る"},
	{"メモリに描く面を、ほかのファイルで作らせない", thumbnail, "    return { ...size, pixels: drawPixels(CK, size, (canvas) => painter.draw(canvas, CK.TRANSPARENT, content, scale, size)) };\n", `    const surface = CK.MakeSurface(size.width, size.height)!;
    painter.draw(surface.getCanvas(), CK.TRANSPARENT, content, scale, size);
    const image = surface.makeImageSnapshot();
    const pixels = image.readPixels(0, 0, {
      ...size,
      colorType: CK.ColorType.RGBA_8888,
      alphaType: CK.AlphaType.Unpremul,
      colorSpace: CK.ColorSpace.SRGB,
    })!;
    image.delete();
    surface.delete();
    return { ...size, pixels: new Uint8ClampedArray(pixels) };
`, "メモリに描く面を作るのは render/pixels.ts だけ"},
	{"小さいデザインを、一覧の見た目で引き伸ばさない", thumbnail, "Math.min(1, ", "Math.min(", "小さいデザインは、一覧の見た目で引き伸ばさない"},
	{"何も置いていないファイルの見た目を空にする", thumbnail, "return undefined;", "return { width: 1, height: 1, pixels: new Uint8ClampedArray(4) };", "何も置いていないファイルの見た目は、空にする"},
	{"移動先の候補に、ほかのプロジェクトのフォルダを出さない", fileList, "projects?.find(({ folders }) => folders?.some(({ id }) => id === current))?.folders ?? []", "projects?.flatMap(({ folders }) => folders ?? []) ?? []", "移動先の候補は、同じプロジェクトの、いま入っていないフォルダだけにする"},
	{"移動先の候補に、いま入っているフォルダを出さない", fileList, "id !== current", "id !== \"\"", "移動先の候補は、同じプロジェクトの、いま入っていないフォルダだけにする"},
	{"プロジェクトの名前を押すと、中のフォルダを閉じる", fileList, "[...closed, projectId]", "closed", "プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く"},
	{"閉じたプロジェクトの名前を押すと、開く", fileList, "? opened(closed, projectId) :", "? closed :", "プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く"},
	{"プロジェクトを閉じても、ほかのプロジェクトの開閉を変えない", fileList, "[...closed, projectId]", "[projectId]", "プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く"},
	{"フォルダを足しても、ほかのプロジェクトは閉じたままにする", fileList, "closed.filter((id) => id !== projectId)", "[]", "フォルダを足したプロジェクトだけを開き、開いていれば開いたままにする"},
	{"昨日の更新は「昨日」と出す", fileList, "now.getDate() - 1", "now.getDate() - 2", "更新日時は、今日なら時刻、昨日なら「昨日」、それより前なら日付で出す"},
	{"去年までの更新日時には、年を付ける", fileList, "at.getFullYear() === now.getFullYear()", "at.getFullYear() <= now.getFullYear()", "更新日時は、今日なら時刻、昨日なら「昨日」、それより前なら日付で出す"},

	{"子の位置に、親の位置を足す", scene, "x: place.x + element.x", "x: element.x", "一覧は背面から前面へ並び、親の位置を足した座標になる"},
	{"非表示の要素を一覧に入れない", scene, "    if (element.hidden) return [];\n", "", "非表示の要素は、子も一覧に入らない"},
	{"フレームのモードを、ページとファイルより優先する", scene, "frame.mode || place.mode", "place.mode", "変数の値は、フレーム、ページ、ファイルの順に、最も近いモードで決まる"},
	{"ページのモードを、ファイルより優先する", scene, "page.mode || document.mode", "document.mode", "変数の値は、フレーム、ページ、ファイルの順に、最も近いモードで決まる"},
	{"角丸の変数に、モードの値を使う", scene, "pick(rectangle.cornerRadius, document.numbers, place.mode)", "pick(rectangle.cornerRadius, document.numbers, \"light\")", "数値の変数も、モードの値になる"},
	{"選んだ組み合わせの原本を置く", scene, "option === variant.choice![axis]", "option !== variant.choice![axis]", "共通部品は、選んだ組み合わせの原本を配置先の位置に置き、配置先の文字に替える"},
	{"配置先で変えた文字だけを替える", scene, "Object.hasOwn(place.texts, text.role)", "place.texts[text.role] !== undefined", "共通部品は、選んだ組み合わせの原本を配置先の位置に置き、配置先の文字に替える"},

	{"背面から前面へ描く", painter, "for (const mark of marks) if", "for (const mark of marks.toReversed()) if", "後ろの要素から順に描き、前の要素が上に重なる"},
	{"倍率を画素に反映する", painter, "      canvas.scale(scale, scale);\n", "", "文書の座標は、表示の位置と倍率に合わせて画素になる"},
	{"不透明度を色に反映する", painter, "CK.Color(r, g, b, a / 255)", "CK.Color(r, g, b, 1)", "半透明の色、角丸、塗りなしを描き分ける"},
	{"文字を要素の幅で折り返す", painter, "paragraph.layout(width)", "paragraph.layout(1e6)", "文字は指定した幅で折り返す"},
	{"文字を、指定した位置に描く", painter, "drawParagraph(paragraph, x, y)", "drawParagraph(paragraph, x, 0)", "文字は、置いた位置に、色と大きさのとおりに描く"},
	{"文字の色だけが変わっても、並べ直す", painter, "[text, color, fontSize, width]", "[text, fontSize, width]", "文字は、置いた位置に、色と大きさのとおりに描く"},
	{"文字の大きさだけが変わっても、並べ直す", painter, "[text, color, fontSize, width]", "[text, color, width]", "文字は、置いた位置に、色と大きさのとおりに描く"},
	{"文字の中のタブを、空白にする", painter, "      replaceTabCharacters: true,\n", "", "文字の中のタブは、空白として描く"},
	{"フレームの塗りを描く", painter, "      if (fill) canvas.drawColor(colorOf(CK, fill), CK.BlendMode.SrcOver);\n", "", "フレームの塗りは、中の要素の後ろに描く"},
	{"文字の色の変数に、モードの値を使う", scene, "pick(text.color, document.colors, place.mode)", "pick(text.color, document.colors, \"light\")", "文字の色と大きさの変数も、モードの値になる"},
	{"文字の大きさの変数に、モードの値を使う", scene, "pick(text.fontSize, document.numbers, place.mode)", "pick(text.fontSize, document.numbers, \"light\")", "文字の色と大きさの変数も、モードの値になる"},
	{"キャンバスの画素の数を、画面の倍率に合わせる", stage, "view.zoom * density, pixels", "view.zoom, pixels", "等倍では、画面の倍率に合わせた数の画素で描く"},
	{"コンテキストが失われている間は、CanvasKit を呼ばない", stage, "    if (lost) return;\n", "", "コンテキストが失われている間は CanvasKit を呼ばず、戻ったら描き直す"},
	{"コンテキストが戻ったら、描き直す", stage, "    lost = false;\n", "", "コンテキストが失われている間は CanvasKit を呼ばず、戻ったら描き直す"},
	{"描画先を作れないとき、失敗を伝える", webgl, "        return false;\n", "        return true;\n", "描画先を作れなければ、例外を漏らさず、CPU 描画にも替えずに、失敗を伝える"},
	{"描画先を作る途中の例外も、失敗として伝える", webgl, "      try {\n        surface = prepare(width, height);\n      } catch {}\n", "      surface = prepare(width, height);\n", "描画先を作れなければ、例外を漏らさず、CPU 描画にも替えずに、失敗を伝える"},
	{"作り直しに失敗した描画先を、二重に解放しない", webgl, "    surface?.delete();\n    surface = null;\n    canvas", "    surface?.delete();\n    canvas", "大きさを変えて描画先を作り直せなくても、次に描くときは作り直せる"},
	{"描画先を作れないとき、CPU 描画に替えない", webgl, "CK.MakeOnScreenGLSurface(context, width, height, CK.ColorSpace.SRGB)", "(CK.MakeOnScreenGLSurface(context, width, height, CK.ColorSpace.SRGB) ?? CK.MakeSurface(width, height))", "描画先を作れなければ、例外を漏らさず、CPU 描画にも替えずに、失敗を伝える"},
	{"例外を投げるか CPU 描画に替わる関数を使わせない", "frontend/render/past.js", "", "const surface = backend === 'webgl' ? CK.MakeWebGLCanvasSurface(canvas) : CK.MakeSWCanvasSurface(canvas);\nif (!surface) throw new Error('surface null');\nconst isGPU = surface.reportBackendTypeIsGPU();\nif (isGPU !== (backend === 'webgl')) errors.push('backend mismatch: gpu=' + isGPU);\n", "例外を投げるか CPU 描画に替わる関数で、描画先を作らない"},
	{"フレームからはみ出した子を切り取る", painter, "      canvas.clipRect(rect, CK.ClipOp.Intersect, true);\n", "", "フレームの外にはみ出した子は切り取る"},
	{"フレームを独立した層に描く", painter, "canvas.saveLayer()", "canvas.save()", "フレームの透明な部分に置いた乗算の要素は、台紙の色と混ざらない"},
	{"画面の外の要素を描かない", painter, "if (overlaps(mark.reach, visible)) mark.draw", "mark.draw", "画面の外の要素とフレームは描かない"},
	{"文字の届く範囲は、描いた文字の高さで決める", painter, "height: paragraph.getHeight() + fontSize * 2", "height: height + fontSize * 2", "要素の枠からはみ出した文字は、枠が画面の外でも描く"},
	{"変わっていない文字の並びを使い回す", painter, "kept.get(key) ?? paragraphs.get(key) ?? ", "", "文字の並びは、変わった要素だけ作り直し、使わなくなったものを解放する"},
	{"使わなくなった文字の並びを解放する", painter, "if (!kept.has(key)) paragraph.delete();", "if (!kept.has(key)) kept.set(key, paragraph);", "文字の並びは、変わった要素だけ作り直し、使わなくなったものを解放する"},

	{"動かした量を倍率で割る", view, "x: view.x + dx / view.zoom", "x: view.x + dx", "倍率 50% で画面上を 10 ポイント動かすと、文書上で 20 単位動く"},
	{"ピンチの中心を保って拡大する", view, "x: view.x + at.x / view.zoom - at.x / next", "x: view.x", "ピンチの中心にある文書の点は、拡大縮小しても動かない"},
	{"押した所を、倍率を通して文書の点に直す", view, "  y: view.y + at.y / view.zoom,\n", "  y: view.y + at.y,\n", "画面で押した所は、表示中の倍率と位置を通して文書の点になる"},
	{"倍率に上限がある", view, "Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))", "Math.max(MIN_ZOOM, zoom)", "倍率は 1% から 6400% に収まり、限度を超えても位置は動かない"},
	{"等倍は画面の中央を保つ", viewer, "zoomTo(view, 1, center(size))", "zoomTo(view, 1, { x: 0, y: 0 })", "等倍は、画面の中央に見えている点を保って 100% にする"},
	{"⌘ を押しながらホイールを回すと、拡大縮小する", stage, "zooming = event.metaKey", "zooming = false", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"⌘ を押さずにホイールを回すと、表示を動かす", stage, "zooming = event.metaKey", "zooming = true", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"続けて回している間は、⌘ を押しても離しても、始めの動きを続ける", stage, "event.timeStamp - wheeled > WHEEL_PAUSE", "true", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"続けて届く間は、最後の通知から数える", stage, "    wheeled = event.timeStamp;", "    if (event.timeStamp - wheeled > WHEEL_PAUSE) wheeled = event.timeStamp;", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"ホイールでの拡大縮小は、カーソルの下を動かさない", stage, "viewer.zoomBy(wheelZoom(event.deltaY), inCanvas(event))", "viewer.zoomBy(wheelZoom(event.deltaY), { x: 0, y: 0 })", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"ホイールを上に回すと、拡大する", view, "-WHEEL_REACH, -deltaY", "-WHEEL_REACH, deltaY", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"ホイールを速く回しても、1 回で大きく拡大しない", view, "Math.min(WHEEL_REACH, Math.max(-WHEEL_REACH, -deltaY))", "-deltaY", "⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす"},
	{"⌘+ は、次に大きい切りのよい倍率にする", view, "step > zoom)", "step > zoom * 1.6)", "キーでの拡大縮小は、切りのよい倍率を 1 つずつ通り、カーソルの下にある文書の点を動かさない"},
	{"⌘- は、次に小さい切りのよい倍率にする", view, "step < zoom)", "step < zoom / 1.6)", "キーでの拡大縮小は、切りのよい倍率を 1 つずつ通り、カーソルの下にある文書の点を動かさない"},
	{"キーでの拡大縮小は、カーソルの下を動かさない", viewer, "at ?? center(size)", "center(size)", "キーでの拡大縮小は、切りのよい倍率を 1 つずつ通り、カーソルの下にある文書の点を動かさない"},
	{"カーソルがキャンバスの外なら、中央を動かさずに拡大縮小する", viewer, "at ?? center(size)", "at ?? { x: 0, y: 0 }", "カーソルがキャンバスの外にあるときは、表示の中央を動かさずに拡大縮小する"},
	{"⌘+ と ⌘- は、決めた倍率を飛ばさない", view, "3, 4, 6, 8, 12, 16, 24, 32, 48]", "3, 4, 6, 8, 12, 16, 32, 48]", "キーでの拡大縮小は、決めた倍率をすべて通って 1% と 6400% で止まり、位置は動かない"},
	{"キーでの拡大縮小にも、上限と下限がある", view, "Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))", "zoom", "キーでの拡大縮小は、決めた倍率をすべて通って 1% と 6400% で止まり、位置は動かない"},
	{"カーソルの位置を、キャンバスの左上から数える", stage, "x: clientX - left", "x: clientX", "キーでの拡大縮小は、カーソルの下を動かさない。カーソルがキャンバスになければ、中央を動かさない"},
	{"キャンバスの上のボタンを指しているときは、カーソルの位置を使わない", stage, "cursor && document.elementFromPoint(cursor.clientX, cursor.clientY) === canvas", "cursor", "キーでの拡大縮小は、カーソルの下を動かさない。カーソルがキャンバスになければ、中央を動かさない"},
	{"画面が覆われている間は、拡大縮小しない", zooming, "!covered && ", "", "拡大、縮小、等倍だけを受け、保存失敗の画面か名前の入力が覆っている間は受けない"},
	{"⌘0 で等倍に戻す", zooming, " || command === \"actualSize\"", "", "拡大、縮小、等倍だけを受け、保存失敗の画面か名前の入力が覆っている間は受けない"},
	{"ウィンドウを出たカーソルの位置を使わない", zooming, "    cursor = undefined;\n", "", "カーソルは最後に動いた場所にあり、ウィンドウを出たら、どこにもない"},
	{"全体表示は、横にも縦にも収める", view, "    Math.max(1, size.width - MARGIN * 2) / width,\n", "", "記録がなければ全体を表示し、動かした後も全体に戻せる"},
	{"全体表示は、枠からはみ出した文字も収める", painter, "around(marks.map((mark) => mark.reach))", "around(nodes)", "最初の表示と全体表示は、枠からはみ出した文字も収め、フレームで切り取られた文字は数えない"},
	{"全体表示は、フレームで切り取られた分を数えない", painter, "    reach: frame,\n", "    reach: around([frame, ...children.map((mark) => mark.reach)])!,\n", "最初の表示と全体表示は、枠からはみ出した文字も収め、フレームで切り取られた文字は数えない"},
	{"全体表示は 100% より大きくしない", view, "    1,\n    Math.max(1, size.width", "    8,\n    Math.max(1, size.width", "小さい内容と空のページは、100% より大きくせずに中央に置く"},
	{"倍率と位置を文書に書き込まない", viewer, "    remember(storage, shown.fileId, shown.page.id, view);\n", "    Object.assign(shown.page, { view });\n    remember(storage, shown.fileId, shown.page.id, view);\n", "倍率と位置を変えても、文書と変更番号は変わらない"},
	{"倍率と位置を記録する", viewer, "    remember(storage, shown.fileId, shown.page.id, view);\n", "", "開き直すと、ファイルとページごとの倍率と位置に戻る"},
	{"一覧を作れないとき、例外を画面に漏らさない", stage, "      } catch {\n        onFailure(true);\n      }", "      } catch (error) {\n        onFailure(true);\n        throw error;\n      }", "描く要素の一覧を作る途中で例外が出たら、例外を漏らさずに失敗を伝える"},
	{"一覧を作れないとき、失敗を伝える", stage, "      } catch {\n        onFailure(true);\n      }", "      } catch {}", "描く要素の一覧を作る途中で例外が出たら、例外を漏らさずに失敗を伝える"},
	{"記録に失敗しても、描き直しを止めない", remembered, "  try {\n    storage.setItem(keyOf(fileId, pageId), JSON.stringify(view));\n  } catch {}\n", "  storage.setItem(keyOf(fileId, pageId), JSON.stringify(view));\n", "倍率と位置を記録できなくても、動かした画面を描き直す"},
	{"記録をページごとに分ける", remembered, "JSON.stringify([fileId, pageId])", "JSON.stringify([fileId])", "開き直すと、ファイルとページごとの倍率と位置に戻る"},
	{"記録をファイルごとに分ける", remembered, "JSON.stringify([fileId, pageId])", "JSON.stringify([pageId])", "開き直すと、ファイルとページごとの倍率と位置に戻る"},
	{"ページが変わると、そのページの記録に切り替える", viewer, " || page?.id !== shown?.page.id", "", "表示するページが変わると、そのページの倍率と位置に切り替わる"},
	{"ファイルが変わると、ページの識別子が同じでも、そのファイルの記録に切り替える", viewer, "document.id !== shown?.fileId || ", "", "別名保存のようにページの識別子が同じファイルへ変わっても、そのファイルの倍率と位置に切り替わる"},
	{"壊れた記録を使わない", remembered, " && zoom > 0", "", "壊れた記録は使わず、全体を表示する"},

	{"文書に入っている文字列は、UTF-8 でなければ開かない", contents, "!validText(reflect.ValueOf(contents))", "false && !validText(reflect.ValueOf(contents))", "TestTextMustBeUTF8"},
	{"UTF-8 でない文字列を、編集で入れられない", apply, "!validText(reflect.ValueOf(operation))", "false && !validText(reflect.ValueOf(operation))", "TestTextMustBeUTF8"},

	{"負の番号のファイルは開けない", files, "revision < 0 || ", "", "TestRevisionsOutsideTheRangeAreNotOpened"},
	{"次の番号を表せないファイルは開けない", files, " || opened.Revision >= maxRevision", "", "TestRevisionsOutsideTheRangeAreNotOpened"},
	{"開き直せない番号になる変更を拒む", files, "		if edited.Revision >= maxRevision {\n			return Snapshot{}, ErrRevision\n		}\n", "", "TestRevisionsStopWhereFilesCanStillBeOpened"},
	{"番号の上限で拒んだ変更は、履歴を変えない", files, "			return Snapshot{}, ErrRevision\n", "			file.undo, file.redo = edited.undo, edited.redo\n			return Snapshot{}, ErrRevision\n", "TestRevisionsStopWhereFilesCanStillBeOpened"},

	{"保存して開き直しても、ページの順序は変わらない", reading, "	return from.archive.read(true)\n", `	version, err := from.archive.read(true)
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
	{"どの 1 バイトが変わっても、違う中身としては開かない", reading, "	return version, a.matches(version, images)", "	return version, nil", "TestDamagedBytesNeverChangeTheDocument"},
	{"CRC が 0 の項目も、中身の CRC を確かめる", reading, "err == nil && sum.Sum32() != file.CRC32", "err == nil && file.CRC32 != 0 && sum.Sum32() != file.CRC32", "TestDamageHiddenByZeroCRCIsFound"},

	{"別のファイルになった本体を上書きしない", saving, "current.manifest.FileID != version.Document.ID()", "false", "TestFailedSavesKeepTheLastFile"},
	{"失敗した保存は、一時ファイルを残さない", saving, "errors.Join(err, os.Remove(temporary.Name()))", "errors.Join(err, nil)", "TestFailedSavesKeepTheLastFile"},
	{"画像の元データがないことを、理由として返す", saving, "画像の元データを読めません: %w", "画像の元データを読めません: %v", "TestFailedSavesKeepTheLastFile"},
	{"ZIP として開けない本体を上書きしない", saving, "		current, err = open(body)\n", "		current, err = open(body)\n		if errors.Is(err, zip.ErrFormat) {\n			current, err = archive{manifest: manifestJSON{FileID: version.Document.ID()}}, nil\n		}\n", "TestUnreadableTargetIsNotOverwritten"},
	{"新しい版の本体を上書きしない", saving, "		current, err = open(body)\n", "		current, err = open(body)\n		if errors.Is(err, ErrVersion) {\n			current, err = archive{manifest: manifestJSON{FileID: version.Document.ID()}}, nil\n		}\n", "TestUnreadableTargetIsNotOverwritten"},
	{"置き換えの後にフォルダを同期できなければ、失敗を返す", saving, "	return syncFolder(folder)", "	syncFolder(folder)\n	return nil", "TestUndoAndRedoAreSavedAfterEveryFailure"},
	{"置き換えの後にフォルダを同期できない理由を、権限の問題と見分けられる", saving, "	return syncFolder(folder)", "	if err := syncFolder(folder); err != nil {\n		return errors.New(err.Error())\n	}\n	return nil", "TestUndoAndRedoAreSavedAfterEveryFailure"},
	{"本体に入っている版を、最後に成功した保存から決めない", saving, `	if a.files[item.name].UncompressedSize64 != uint64(len(item.json)) {
		return false
	}
	content, err := a.content(item.name)
	return err == nil && bytes.Equal(content, item.json)
}

func syncFolder(path string) error {
	folder, err := os.Open(path)
	if err != nil {
		return err
	}
`, `	if a.manifest.Revision == 0 {
		base[item.name], _ = a.content(item.name)
	}
	next[item.name] = item.json
	return bytes.Equal(base[item.name], item.json)
}

var base, next = map[string][]byte{}, map[string][]byte{}

func syncFolder(path string) error {
	folder, err := os.Open(path)
	if err != nil {
		return err
	}
	for name, content := range next {
		base[name] = content
	}
`, "TestUndoAndRedoAreSavedAfterEveryFailure"},
	{"画像を書く途中の失敗を捨てない", saving, "	_, err = io.Copy(w, content)\n	return err", "	io.Copy(w, content)\n	return nil", "TestUndoAndRedoAreSavedAfterEveryFailure"},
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

	{"画面は、要素の名前を受け取る", drawn, "Element{Name: row.Name, X", "Element{X", "TestScreenReceivesEverythingItDraws"},
	{"新しいフレームを、一番手前に置く", framing, "len(now.Pages[frame.Page].Children)", "0 * len(now.Pages[frame.Page].Children)", "TestNewFrameIsPlacedInFrontAndUndoneOnce"},
	{"新しいフレームの背景は白にする", framing, "{R: 255, G: 255, B: 255, A: 255}", "{}", "TestNewFrameIsPlacedInFrontAndUndoneOnce"},
	{"新しいフレームは、指定した位置に置く", framing, "X: frame.X, Y: frame.Y", "X: frame.Y, Y: frame.X", "TestNewFrameIsPlacedInFrontAndUndoneOnce"},
	{"フレームの名前だけを変えられる", framing, "to.Name = *change.Name", "_ = *change.Name", "TestFrameChangeKeepsEverythingElse"},
	{"フレームの幅だけを変えられる", framing, "to.Width = *change.Width", "_ = *change.Width", "TestFrameChangeKeepsEverythingElse"},
	{"フレームの高さだけを変えられる", framing, "to.Height = *change.Height", "_ = *change.Height", "TestFrameChangeKeepsEverythingElse"},
	{"フレームの背景色だけを変えられる", framing, "\t\t\tcontent.Fill = &fill\n", "\t\t\t_ = fill\n", "TestFrameChangeKeepsEverythingElse"},
	{"フレームを変えても、画面に渡していない項目を残す", framing, "to := now.Elements[frame].Attributes\n", "to := now.Elements[frame].Attributes\n\t\tto.Click = nil\n", "TestFrameChangeKeepsEverythingElse"},
	{"背景色を変えても、フレームのモードを残す", framing, "content.Fill = &fill", "content = document.Frame{Fill: &fill}", "TestFrameChangeKeepsEverythingElse"},
	{"フレームの大きさを変えても、中の要素の大きさを変えない", framing, "\tchanged, err := d.session.Apply(id, revision, change(file.Document.Contents()))\n", "\toperations := []document.Operation{change(file.Document.Contents())}\n\tfor inside, row := range file.Document.Contents().Elements {\n\t\tif _, ok := row.Content.(document.Rectangle); ok {\n\t\t\trow.Width *= 2\n\t\t\toperations = append(operations, document.UpdateElement{ID: inside, Attributes: row.Attributes})\n\t\t}\n\t}\n\tchanged, err := d.session.Apply(id, revision, operations...)\n", "TestFrameChangeKeepsEverythingElse"},
	{"画面が知っている番号で変更する", framing, "d.session.Apply(id, revision,", "d.session.Apply(id, file.Revision,", "TestRefusedFrameEditChangesNothing"},
	{"フレームの名前が、開き直しても残る", managing, "\treturn w.session.Open(version.Document.Contents(), version.Revision)\n", "\tcontents := version.Document.Contents()\n\tfor id, row := range contents.Elements {\n\t\trow.Name = \"\"\n\t\tcontents.Elements[id] = row\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestFramesSurviveReopening"},
	{"フレームの大きさが、開き直しても残る", managing, "\treturn w.session.Open(version.Document.Contents(), version.Revision)\n", "\tcontents := version.Document.Contents()\n\tfor id, row := range contents.Elements {\n\t\trow.Width, row.Height = 0, 0\n\t\tcontents.Elements[id] = row\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestFramesSurviveReopening"},
	{"フレームの背景色が、開き直しても残る", managing, "\treturn w.session.Open(version.Document.Contents(), version.Revision)\n", "\tcontents := version.Document.Contents()\n\tfor id, row := range contents.Elements {\n\t\trow.Content = document.Frame{}\n\t\tcontents.Elements[id] = row\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestFramesSurviveReopening"},
	{"前の変更の応答を待ってから、次の変更を送る", edits, "before.then(() => send(revision))", "send(revision)", "続けて送った変更は、画面の更新を待たずに、順番どおりにすべて確定する"},
	{"次の変更に、前の変更で進んだ番号を付ける", edits, "send(revision)).then(learn)", "send(revision)).then(() => {})", "続けて送った変更は、画面の更新を待たずに、順番どおりにすべて確定する"},
	{"知っている番号を、古い番号に戻さない", edits, "Math.max(revision, known)", "known", "取り消しなどで進んだ番号を表示した後は、その番号で変更する"},
	{"表示した番号で変更する", edits, "    shown(known: number) {\n      learn(known);\n", "    shown(known: number) {\n", "取り消しなどで進んだ番号を表示した後は、その番号で変更する"},
	{"変更が断られた後も、次の変更を送る", edits, "before = sent.catch(() => {});", "before = sent;", "まだ表示していない変更があれば失敗を返し、表示した後の変更は受け付ける"},
	{"欄を離れるのを待たずに、確定前の値を確定する", edits, "    for (const confirmOne of [...waiting]) confirmOne();\n", "", "確定は、すべての欄の値と、送っている途中の値が届くまで待つ"},
	{"確定した値が Go に届くまで待つ", edits, "    await Promise.all(sending);\n", "", "確定は、すべての欄の値と、送っている途中の値が届くまで待つ"},
	{"値を送る処理が待ってから edit を呼ぶことを、型の検査で止める", edits, "Promise<void> & { [queuedWithoutWaiting]: true }", "Promise<void> & { [queuedWithoutWaiting]?: true }", "値を送る処理が、edit を呼ぶ前に待つと、型の検査で止まる"},
	{"取り消しの前に、確定前の値を確定する", edits, "const confirmed = confirm();", "const confirmed = Promise.resolve();", "取り消しは、確定前の値を確定してから、続けて選んだ順に行う"},
	{"取り消しで進んだ番号を、次の取り消しに付ける", edits, "      const confirmed = confirm();\n", "      const confirmed = confirm();\n      const known = revision;\n      send = ((step) => () => step(known))(send);\n", "取り消しは、確定前の値を確定してから、続けて選んだ順に行う"},
	{"確定前の値が断られたら、その前の変更を取り消さない", edits, "        await confirmed;\n", "        await confirmed.catch(() => {});\n", "確定前の値が断られたら、その前の変更を取り消さない"},
	{"値の確定を待つ間に始めた変更を、先に押した取り消しより先に送らない", edits, "return edit(async (revision) => {\n        await confirmed;\n        return send(revision);\n      });", "return confirmed.then(() => edit(send));", "取り消しは、値の確定を待つ間に始めた変更より先に送る。値が断られて取り消さなくても、その変更は送る"},
	{"保存の前に、確定前の値を確定する", edits, "      await confirm().catch(() => {});\n", "", "保存は、確定前の値が届いてから行い、断られても行う"},
	{"確定前の値が断られても、保存する", edits, "await confirm().catch(() => {});", "await confirm();", "保存は、確定前の値が届いてから行い、断られても行う"},
	{"確定した値が Go に届くまで、確定前の値があると知らせる", edits, "waiting.size + sending.size > 0", "waiting.size > 0", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"確定前の値があることを知らせる", edits, "waiting.size + sending.size > 0", "sending.size > 0", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"断られたことを知らせる", edits, "                refused = true;\n", "", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"前に断られたことを、次の値に持ち越さない", edits, "    if (held && reported !== \"held\") refused = false;\n", "", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"変わったときだけ知らせる", edits, "    if (state === reported) return;\n", "", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"確定した値を、新しい文書が出るまで欄に残す", edits, "({ at }) => at <= displayed", "() => true", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"取り消した後の文書だけが届いても、確定した値を欄に残さない", edits, "({ at }) => at <= displayed", "({ at }) => at === displayed", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"断られた値を、欄に残さない", edits, "                refused = true;\n                drop();\n", "                refused = true;\n", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"読めない値を、欄に残さない", edits, "} else drop();", "}", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"左へドラッグしても、フレームを置ける", frames, "Math.round(Math.min(from.x, to.x))", "Math.round(from.x)", "どの向きにドラッグしても、角から角までのフレームになる"},
	{"上へドラッグしても、フレームを置ける", frames, "Math.round(Math.min(from.y, to.y))", "Math.round(from.y)", "どの向きにドラッグしても、角から角までのフレームになる"},
	{"置くフレームの位置を整数にする", frames, "Math.round(Math.min(from.x, to.x))", "Math.min(from.x, to.x)", "置くフレームの位置と大きさは、整数になる"},
	{"押しただけでは、フレームを置かない", frames, " || Math.min(width, height) * zoom < SMALLEST_DRAG", "", "画面の上で 4 ポイントに満たないドラッグは、フレームにしない"},
	{"ドラッグの短さを、画面の上の長さで決める", frames, "Math.min(width, height) * zoom", "Math.min(width, height)", "画面の上で 4 ポイントに満たないドラッグは、フレームにしない"},
	{"選択のツールでは、フレームを置かない", frames, "tool !== \"frame\" || ", "", "選択のツールでドラッグしても、フレームにならない"},
	{"速いドラッグでも、離した所までのフレームを置く", frames, "drawnFrame({ ...press, to }, zoom)", "drawnFrame(press, zoom)", "速いドラッグでも、ボタンを離した所までのフレームになる"},
	{"離した所ではなく、押した所のフレームを選ぶ", frames, "frameAt(document, page, press.from)", "frameAt(document, page, to)", "押した所で一番手前にある、見えているフレームを選ぶ"},
	{"置くのを断られたら、前の選択に戻す", frames, "now === refused ? before : now", "now === refused ? undefined : now", "置くのを断られたら、前の選択に戻す"},
	{"置くのを断られても、その間に選んだものは残す", frames, "now === refused ? before : now", "before", "置くのを断られたら、前の選択に戻す"},
	{"重なったフレームは、手前のものを選ぶ", frames, ".at(-1)?.id", ".at(0)?.id", "押した所で一番手前にある、見えているフレームを選ぶ"},
	{"非表示のフレームを選ばない", frames, "frame && !hidden", "frame", "押した所で一番手前にある、見えているフレームを選ぶ"},
	{"フレームではない要素を選ばない", frames, "frame && !hidden", "!hidden", "押した所で一番手前にある、見えているフレームを選ぶ"},
	{"要素がないページでは、初めからフレームのツールにする", frames, "page && isEmpty(page) ? \"frame\" : \"select\"", "\"select\"", "ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる"},
	{"置いた後は、選択のツールに戻る", frames, "page && isEmpty(page) ? \"frame\" : \"select\"", "\"frame\"", "ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる"},
	{"選んだツールを使う", frames, "chosen ?? (page", "(page", "ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる"},
	{"変数を割り当てた背景に、いまの色を出す", frames, "  const [shown] = resolve(document, { ...page, children: [id] });\n  return shown?.type === \"frame\" ? shown.fill : undefined;", "  return document.elements![id]!.frame?.fill?.direct ?? undefined;", "背景の欄には、変数とモードを当てはめた、いまの色を出す"},
	{"ページにある名前を、新しいフレームに付けない", frames, "while (names.has(`画面${number}`)) number++;", "number = names.size + 1;", "フレームの名前は、ページの中で空いている最も小さい番号にする"},
	{"ほかのページの名前は、番号に数えない", frames, "(page.children ?? []).map((id) => document.elements![id]!.name)", "Object.values(document.elements!).map((element) => element!.name)", "フレームの名前は、ページの中で空いている最も小さい番号にする"},
	{"最初の画面に、スマホの大きさがある", frames, "{ name: \"スマホ\", width: 390, height: 844 }", "{ name: \"スマホ\", width: 375, height: 812 }", "最初の画面は、スマホ、Webサイト、正方形の大きさから選べる"},
	{"全角の数字を読む", values, "text.normalize(\"NFKC\").trim()", "text.trim()", "大きさは、0 以上の数だけを受け付け、全角の数字も読む"},
	{"負の大きさを受け付けない", values, "/^\\d+", "/^-?\\d+", "大きさは、0 以上の数だけを受け付け、全角の数字も読む"},
	{"大きさを空にしても、0 にしない", values, "/^\\d+(\\.\\d+)?$/.test(plain) && ", "", "大きさは、0 以上の数だけを受け付け、全角の数字も読む"},
	{"空白だけの名前を受け付けない", values, "text.trim() ? text : undefined", "text ? text : undefined", "空白だけの名前は受け付けない"},
	{"色を変えても、透明度を変えない", values, "a: now?.a ?? 255", "a: 255", "色は、選んだ値のとおりに変わり、透明度は変わらない"},
	{"続けて選んだ値を、確定するまで送らない", edits, "          waiting.add(confirm);\n", "          waiting.add(confirm);\n          confirm();\n", "続けて選んだ値は、確定したときに、最後の 1 つだけを送る"},
	{"確定した値を、もう一度送らない", edits, "        held = undefined;\n", "", "続けて選んだ値は、確定したときに、最後の 1 つだけを送る"},
	{"緑の色合いを、正しい角度にする", hues, "(b - r) / range + 2", "(b - r) / range + 3", "色合い、鮮やかさ、明るさは、よく知られた色の値と一致する"},
	{"16 進の値を、切り捨てずに丸める", hues, "Math.round(255", "Math.floor(255", "16 進の値は、往復しても変わらない"},
	{"黒、白、灰色でも、選んでいた色合いを保つ", hues, "h: s ? h : last.h", "h", "黒、白、灰色になっても、選んでいた色合いを保つ"},
	{"黒でも、選んでいた鮮やかさを保つ", hues, "s: v ? s : last.s", "s", "黒、白、灰色になっても、選んでいた色合いを保つ"},
	{"同じ色の間は、選んだ位置を変えない", hues, "  if (hexFrom(last) === hex) return last;\n", "", "選んだ位置は、同じ色の間は変えず、ほかの色になったらその色の位置に移る"},
	{"ほかの色になったら、その色の位置に移る", hues, "if (hexFrom(last) === hex) return", "if (hex) return", "選んだ位置は、同じ色の間は変えず、ほかの色になったらその色の位置に移る"},
	{"全角の 16 進の値を読む", hues, "text.normalize(\"NFKC\")", "text", "16 進の値は、# がなくても、3 桁でも、全角でも読み、ほかは受け付けない"},
	{"# のない 16 進の値を読む", hues, "/^#?(", "/^#(", "16 進の値は、# がなくても、3 桁でも、全角でも読み、ほかは受け付けない"},
	{"3 桁の 16 進の値を読む", hues, "[0-9a-f]{3}|", "", "16 進の値は、# がなくても、3 桁でも、全角でも読み、ほかは受け付けない"},
	{"大文字の 16 進の値を読む", hues, ".trim().toLowerCase()", ".trim()", "16 進の値は、# がなくても、3 桁でも、全角でも読み、ほかは受け付けない"},
	{"余分な桁のある 16 進の値を受け付けない", hues, "{6})$/", "{6})/", "16 進の値は、# がなくても、3 桁でも、全角でも読み、ほかは受け付けない"},
	{"打っている途中の 16 進の値を、選ぶ画面の色にする", hues, "readHex(draft ?? \"\") ?? saved", "saved", "16 進の値を打ってから色合いを選ぶと、打った色の鮮やかさと明るさを使う"},
	{"読めない 16 進の値の間は、保存した色のままにする", hues, "readHex(draft ?? \"\") ?? saved", "draft ?? saved", "打っている途中の 16 進の値は、読めれば選ぶ画面の色になり、読めなければ保存した色のままになる"},
	{"外へ出ても、端の色を選ぶ", picker, "x: within((x - box.left) / box.width)", "x: (x - box.left) / box.width", "つかんだまま外へ出ても、一番近い端を選ぶ"},
	{"上と下の矢印キーを、向きのとおりに動かす", picker, "ArrowUp: { x: 0, y: -1 }", "ArrowUp: { x: 0, y: 1 }", "矢印キーは、向きのとおりに少しずつ動かし、端で止まる"},
	{"矢印キーでも、端で止まる", picker, "x: within(at.x + ARROWS[key]!.x * step)", "x: at.x + ARROWS[key]!.x * step", "矢印キーは、向きのとおりに少しずつ動かし、端で止まる"},
	{"押していない間は、色を選ばない", picker, "      if (pressed)\n", "", "1 回のドラッグは、離したときに、最後の色だけを確定する"},
	{"取り消し、保存、終了の後は、つかんだままでも色を選ばない", picker, "          pressed = undefined;\n", "", "ドラッグの途中で取り消し、保存、終了をしたら、つかんだままの色を後から書かない"},
	{"先に押した矢印キーを離しても、確定しない", picker, "if (pressed === by) confirm();", "confirm();", "矢印キーを 2 つ押したら、後から押したキーを離すまで動かし、1 回だけ確定する"},
	{"後から押した矢印キーを離すと、確定する", picker, "pressed === by", "false", "矢印キーを 2 つ押したら、後から押したキーを離すまで動かし、1 回だけ確定する"},
	{"下に入らなければ、欄の上に開く", picker, "fits ? below : field.top - GAP - picker.height", "below", "選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く"},
	{"右の端で、選ぶ画面を切らない", picker, "inScreen(field.left, picker.width, screen.width)", "field.left", "選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く"},
	{"欄が隠れていても、選ぶ画面を切らない", picker, "Math.max(GAP, Math.min(at, limit - size - GAP))", "Math.min(at, limit - size - GAP)", "選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く"},
	{"描いた倍率と位置を伝える", stage, "    onView(view);\n", "", "描くたびに、描いた倍率と位置を伝える"},
	{"最初の画面を置くとき、その大きさが収まる表示にする", viewer, "fit(content, size)", "fit(shown?.content, size)", "描くたびに、描いた倍率と位置を伝える"},

	{"production のタグが付いたファイルも、内側だけを参照する", "internal/domain/document/production.go", "", "//go:build production\n\npackage document\n\nimport _ \"github.com/wailsapp/wails/v3/pkg/application\"\n", "TestLayersDependOnlyInward"},

	{"新規ファイルを、指定したフォルダに置く", managing, "w.storage.Place(contents.ID, folder)", "w.storage.Place(contents.ID, \"\")", "TestCreatedFileIsSavedWithoutAskingWhere"},
	{"新規ファイルは、最初のページを持つ", managing, "{Name: \"ページ1\"}", "{}", "TestCreatedFileIsSavedWithoutAskingWhere"},
	{"名前を変えても、識別子は変わらない", managing, "		return w.save(files, id, true)\n", "		renamed, err := files.Get(id)\n		if err != nil {\n			return err\n		}\n		contents := renamed.Document.Contents()\n		contents.ID = document.NewID[document.FileID]()\n		return w.register(contents, \"\", w.storage.Images(renamed.Document))\n", "TestRenamingAndMovingKeepTheID"},
	{"ファイルの移動が、起動し直しても残る", managing, "	return w.storage.Place(id, to)\n", "	return nil\n", "TestRenamingAndMovingKeepTheID"},
	{"名前の変更は、番号を進める", managing, "		return w.save(files, id, true)\n", "		renamed, err := files.Get(id)\n		if err != nil {\n			return err\n		}\n		renamed.Revision = current.Revision\n		_, err = w.storage.Save(renamed, w.storage.Images(renamed.Document))\n		return err\n", "TestRenamingAdvancesTheRevision"},
	{"開いているファイルの名前の変更は、編集中の文書にも入る", managing, "		files := w.session\n		if !open {", "		files := w.session\n		if open = false; !open {", "TestRenamingAnOpenFileIsAnEdit"},
	{"別名保存の途中の編集は、保存済みに数えない", files, "		opened.Revision++\n", "", "TestEditDuringSaveAsMovesToTheCopy"},
	{"別名保存は、コピーを書き直さない", managing, "	return w.session.Switch(id, current.Revision, contents)\n", `	for {
		newer, err := w.session.Get(id)
		if err != nil || newer.Revision == current.Revision {
			return w.session.Switch(id, current.Revision, contents)
		}
		as := contents.ID
		current, contents = newer, newer.Document.Contents()
		contents.ID, contents.Settings.Name = as, name
		if err := w.register(contents, file.Folder, w.storage.Images(current.Document)); err != nil {
			return session.Snapshot{}, err
		}
	}
`, "TestFailuresLeaveNothingBehind"},
	{"別名保存の途中で元のファイルが閉じても、コピーを開く", files, "	edited := err == nil && ", "	if err != nil {\n		return Snapshot{}, err\n	}\n	edited := err == nil && ", "TestFailuresLeaveNothingBehind"},
	{"索引を書けなかった別名保存も、元のファイルを書き換えない", managing, "		return session.Snapshot{}, err\n	}\n	return w.session.Switch(", "		w.storage.Save(current, w.storage.Images(current.Document))\n		return session.Snapshot{}, err\n	}\n	return w.session.Switch(", "TestFailuresLeaveNothingBehind"},
	{"新しい処理を、途中の失敗を調べる一覧に入れ忘れたら止める", managing, "func checkName(", "func (w *Workspace) Forgotten() error {\n	return nil\n}\n\nfunc checkName(", "TestFailuresLeaveNothingBehind"},
	{"保存先の処理を、失敗させる一覧に入れ忘れたら止める", failures, "func (f *faulty) Place(", "func (f *faulty) forgotten(", "TestFailuresLeaveNothingBehind"},
	{"失敗を返した処理は、開いているファイルの並びを変えない", files, "at := slices.Index(s.files, closing)", "at := len(s.files)", "TestFailuresLeaveNothingBehind"},
	{"失敗を返した処理は、開いているファイルの中身を変えない", managing, "	contents := current.Document.Contents()\n", "	w.session.Apply(id, current.Revision, document.RenameFile{Name: name})\n	contents := current.Document.Contents()\n", "TestFailuresLeaveNothingBehind"},
	{"失敗を返した処理は、保存の状態を変えない", managing, "	contents := current.Document.Contents()\n", "	w.session.StartSave(id, true)\n	contents := current.Document.Contents()\n", "TestFailuresLeaveNothingBehind"},
	{"ゴミ箱に移せなかった削除は、ほかの開いているファイルを閉じない", managing, "	if err := trash(id); err != nil {\n", "	if err := trash(id); err != nil {\n		w.session.Close(w.session.List()[0].Document.ID())\n", "TestFailuresLeaveNothingBehind"},
	{"削除の失敗を、保存の失敗にしない", managing, "		reopen()\n		return err\n", "		reopen()\n		w.session.FinishSave(id, true, err)\n		return err\n", "TestFailuresLeaveNothingBehind"},
	{"書く間に編集があった保存に失敗しても、保存中のまま残さない", files, "	s.changed(file)\n	file.Failure = failure\n", "	if failure != nil && file.Revision != file.attempted {\n		return\n	}\n	s.changed(file)\n	file.Failure = failure\n", "TestFailuresLeaveNothingBehind"},
	{"保存に失敗しても、ほかのファイルを保存失敗にしない", managing, "	files.FinishSave(id, asked, err)\n", "	files.FinishSave(id, asked, err)\n	for _, other := range files.List() {\n		files.FinishSave(other.Document.ID(), asked, err)\n	}\n", "TestFailuresLeaveNothingBehind"},
	{"別名保存は、まだ保存していない編集も写す", managing, "		return editing, true, nil\n", "		version, err = w.storage.Load(id)\n		version.Revision = editing.Revision\n		return version, true, err\n", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
	{"別名保存の後は、元のファイルを閉じる", files, "	s.close(from, closing)\n", "", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
	{"別名保存は、元のファイルを書き換えない", managing, "	return w.session.Switch(", "	w.storage.Save(current, w.storage.Images(current.Document))\n	return w.session.Switch(", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
	{"別名保存の途中の編集を失わない", files, "closing.Revision != base", "false", "TestEditDuringSaveAsMovesToTheCopy"},
	{"取り込みは、文書と画像を同じファイルから読む", appFolder, "		content, err := designfile.ReadImage(source, ", "		again, err := designfile.Open(path)\n		if err != nil {\n			return nil, err\n		}\n		defer again.Close()\n		content, err := designfile.ReadImage(again, ", "TestImportReadsOneVersion"},
	{"取り込みの途中で上書きされたファイルを拒む", reading, "	return from.archive.content(imageName(id, kind))\n", "	a, err := open(from.file)\n	if err != nil {\n		return nil, err\n	}\n	return a.content(imageName(id, kind))\n", "TestImportReadsOneVersion"},
	{"取り込むとき、画像を取り違えない", appFolder, "	images := func(id document.AssetID) (io.ReadCloser, error) {\n", "	images := func(id document.AssetID) (io.ReadCloser, error) {\n		for other := range version.Document.Contents().Assets {\n			id = min(id, other)\n		}\n", "TestImportedDuplicateBecomesAnotherFile"},
	{"識別子が重なる取り込みは、別の識別子にする", managing, "if taken || !document.IsGenerated(contents.ID)", "if !document.IsGenerated(contents.ID)", "TestImportedDuplicateBecomesAnotherFile"},
	{"識別子が重なる取り込みは、別の名前にする", managing, "\" コピー\"", "\"\"", "TestImportedDuplicateBecomesAnotherFile"},
	{"同じフォルダにコピーがあれば、番号を付ける", managing, "f.Folder == folder && f.Name == copied", "f.Folder == \"\" && f.Name == copied", "TestImportedDuplicateBecomesAnotherFile"},
	{"コピーの番号は、同じフォルダだけで数える", managing, "f.Folder == folder && f.Name == copied", "f.Name == copied", "TestImportedDuplicateBecomesAnotherFile"},
	{"フォルダを、作った順に並べる", managing, "shown = append(shown, folder)", "shown = append([]Folder{folder}, shown...)", "TestScreenListsFoldersInOrder"},
	{"フォルダを、プロジェクトの順に並べる", managing, "	index.Folders = index.shownOrder()\n", "", "TestStrayFilesGoToTheFirstFolder"},
	{"起動したら、置き先のないファイルを、画面の先頭のフォルダに入れる", managing, "w.storage.Place(file.ID, index.Folders[0].ID)", "w.storage.Place(file.ID, index.Folders[len(index.Folders)-1].ID)", "TestStrayFilesGoToTheFirstFolder"},
	{"最初に作ったフォルダに、置き先のないファイルを入れる", managing, "w.storage.AddFolder(folder, strays...)", "w.storage.AddFolder(folder, strays[:0]...)", "TestStrayFilesGoToTheFirstFolder"},
	{"置き先のないファイルを入れられなければ、フォルダも作らない", catalog, "			if _, err := tx.Exec(\"UPDATE files SET folder = ? WHERE id = ?\", d.ID, id); err != nil {\n				return err\n			}\n		}\n		return nil\n	})\n", "			_ = id\n		}\n		return nil\n	})\n", "TestFolderIsNotLeftWhenStraysCannotBePlaced"},
	{"開いているファイルをもう一度選んでも、編集を続けられる", managing, "	if open, err := w.session.Get(id); err == nil {\n		return open, nil\n	}\n", "", "TestOpeningKeepsTheEditedFileUntilTheOtherOpens"},
	{"前のファイルを保存できなければ、失敗を返す", browsing, "			if err := d.workspace.CloseFile(id); err != nil {\n				return err\n			}\n", "			d.workspace.CloseFile(id)\n", "TestOpeningKeepsTheEditedFileUntilTheOtherOpens"},
	{"開いているファイルに名前が入れば、保存できなくても、名前の変更を失敗にしない", browsing, "notOpen == nil && ", "notOpen == nil && false && ", "TestRenamingFailsOnlyWhenTheNameIsNotTaken"},
	{"開いているファイルに名前が入らなければ、名前の変更の失敗を返す", browsing, " && file.Document.Name() == name", " && file.Document.ID() == id", "TestRenamingFailsOnlyWhenTheNameIsNotTaken"},
	{"新しいファイルを開いたら、前のファイルを閉じる", browsing, "id != kept", "id == \"\"", "TestOpeningKeepsTheEditedFileUntilTheOtherOpens"},
	{"一覧の見た目のために、ファイルを開かない", browsing, "d.workspace.ReadFile(id)", "d.workspace.OpenFile(id)", "TestFilesAreReadWithoutOpening"},
	{"索引にない本体とも、識別子の重なりを確かめる", managing, "	return w.storage.HasBody(id)\n", "	return false, nil\n", "TestImportedDuplicateBecomesAnotherFile"},
	{"本体がなくなった識別子も、取り込みで使い直さない", managing, "f.State != Pending })", "f.State == Present })", "TestImportedDuplicateBecomesAnotherFile"},
	{"外から来た識別子を、そのままファイル名にしない", managing, "if taken || !document.IsGenerated(contents.ID)", "if taken", "TestForeignIdentifiersNeverNameFiles"},
	{"リンクの先のファイルを取り込める", appFolder, "	info, err := os.Stat(path)\n", "	info, err := os.Lstat(path)\n", "TestImportReadsLinksAndRefusesWhatCannotBeRead"},
	{"取り込めない理由を返す", appFolder, "	source, err := designfile.Open(path)\n", "	source, err := designfile.Open(path)\n	if err != nil {\n		err = errors.New(\"取り込めません\")\n	}\n", "TestImportReadsLinksAndRefusesWhatCannotBeRead"},
	{"失敗した取り込みを、もう一度取り込める", managing, " && f.State != Pending })", " })", "TestFailedImportCanBeRepeated"},
	{"索引を書けなければ、別名保存は元のファイルの編集を続ける", managing, "	return w.storage.Record(Present, saved)\n", "	w.storage.Record(Present, saved)\n	return nil\n", "TestFailuresKeepTheEditedFile"},
	{"保存先を外から渡せる", appFolder, `path != ""`, `path == "/"`, "TestDataFolder"},
	{"保存先の名前は、アプリ識別子と同じ", appFolder, `"dev.aigaki.app"`, `"aigaki"`, "TestDataFolder"},
	{"ファイルを、ほかのプロジェクトに移せない", managing, "from.Project != target.Project", "from.Project == \"\" && target.Project == \"\"", "TestMovesStayInTheProject"},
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
	{"起動の照合の途中で索引を書けなければ、起動をやめる", managing, "	if err := errors.Join(w.storage.Record(Present, present...), w.storage.Record(Missing, gone...)); err != nil {\n", "	w.storage.Record(Present, present...)\n	if err := w.storage.Record(Missing, gone...); err != nil {\n", "TestNextStartFinishesAFailedOne"},
	{"起動の途中で置き先を書けなければ、起動をやめる", managing, "		if err := w.storage.Place(file.ID, index.Folders[0].ID); err != nil {\n			return err\n		}\n", "		w.storage.Place(file.ID, index.Folders[0].ID)\n", "TestNextStartFinishesAFailedOne"},
	{"最初のフォルダは、置き先のないファイルを入れられなければ作らない", managing, "	return folder.ID, w.storage.AddFolder(folder, strays...)\n", "	err = w.storage.AddFolder(folder)\n	for _, file := range strays {\n		err = errors.Join(err, w.storage.Place(file, folder.ID))\n	}\n	return folder.ID, err\n", "TestFailedFirstFolderLeavesNothingBehind"},
	{"データベースでない索引を作り直す", catalog, "failure.Code == sqlite3.ErrNotADB", "false", "TestLostIndexIsRebuiltFromBodies"},
	{"途中が壊れた索引を作り直す", catalog, "result != \"ok\"", "result == \"\"", "TestLostIndexIsRebuiltFromBodies"},
	{"壊れた索引を消さずに残す", saving, "os.Rename(path, fmt.Sprintf(\"%s.broken-%016x\", path, rand.Uint64()))", "os.Remove(path)", "TestLostIndexIsRebuiltFromBodies"},
	{"版の番号が負の数の索引を書き換えない", catalog, "if version < 0 || version > len(upgrades) {", "if version = max(0, version); version > len(upgrades) {", "TestRefusedStartChangesNothing"},
	{"新しい版の索引を書き換えない", catalog, "version > len(upgrades)", "version < 0", "TestRefusedStartChangesNothing"},
	{"索引を開けずに起動をやめるときは、一時ファイルを消さない", appFolder, "	catalog, err := openCatalog(", "	designfile.RemoveUnfinished(documents)\n	catalog, err := openCatalog(", "TestRefusedStartChangesNothing"},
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
			index.Folders, err = query(tx, "SELECT id, project, name FROM folders ORDER BY rowid", func(rows *sql.Rows) (d workspace.Folder, err error) {
				return d, rows.Scan(&d.ID, &d.Project, &d.Name)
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
	{"一覧にない C のライブラリを止める", bundled, "!slices.ContainsFunc(listed, func(b bundle) bool { return b.sum == a.sum })", "false", "TestUnlistedLibrariesAreReported"},
	{"版が不明の C のライブラリを止める", bundled, "l.version == unknown || ", "", "TestUnlistedLibrariesAreReported"},
	{"版を書いていない C のライブラリを止める", bundled, `l.version == "" || `, "", "TestUnlistedLibrariesAreReported"},
	{"版の出典を書いていない C のライブラリを止める", bundled, ` || l.source == ""`, "", "TestUnlistedLibrariesAreReported"},
	{"版の出典が不明の C のライブラリを止める", bundled, " || l.source == unknown", "", "TestUnlistedLibrariesAreReported"},
	{"中のライブラリを書いていない行を止める", bundled, "len(b.libraries) == 0", "false", "TestUnlistedLibrariesAreReported"},
	{"アプリから外したライブラリが、一覧に残っていたら止める", bundled, "if !slices.ContainsFunc(found, func(a artifact) bool { return a.sum == b.sum }) {", "if false {", "TestUnlistedLibrariesAreReported"},
	{"C のライブラリを止めたら、直し方を伝える", bundled, "problems = append(problems, bundleFix)", "", "TestUnlistedLibrariesAreReported"},
	{"アプリに入る wasm を見つける", bundled, `(?s)^\x00asm.*|`, "", "TestUnlistedLibrariesAreReported"},
	{"base64 で JavaScript に入れた wasm を見つける", bundled, `|AGFzbQEAAA[0-9A-Za-z+/]*=*`, "", "TestUnlistedLibrariesAreReported"},
	{"cgo で組み込む C のソースを見つける", bundled, "len(p.CFiles)+", "", "TestUnlistedLibrariesAreReported"},
	{"cgo で組み込む C++ のソースを見つける", bundled, "+len(p.CXXFiles)", "", "TestUnlistedLibrariesAreReported"},
	{"コンパイル済みのライブラリを、名前でリンクするものも見つける", bundled, `strings.HasPrefix(flag, "-L") || `, "", "TestUnlistedLibrariesAreReported"},
	{"macOS に入っているライブラリは止めない", bundled, `strings.HasPrefix(flag, "-L")`, `strings.HasPrefix(flag, "-l")`, "TestUnlistedLibrariesAreReported"},
	{"pkg-config で組み込むライブラリも見つける", bundled, "+len(p.CgoPkgConfig)", "", "TestUnlistedLibrariesAreReported"},
	{"コンパイル済みのライブラリを、ファイルでリンクするものも見つける", bundled, ` || strings.HasSuffix(flag, ".a")`, "", "TestUnlistedLibrariesAreReported"},
	{"pkg-config で組み込むライブラリは、フォルダの外にあると見なす", bundled, "if len(p.CgoPkgConfig) > 0 || ", "if ", "TestUnlistedLibrariesAreReported"},
	{"フォルダの外のライブラリは、一覧に書いても通さない", bundled, "if a.sum == outside {\n			problems", "if false {\n			problems", "TestUnlistedLibrariesAreReported"},
	{".. で書いたライブラリも、フォルダの外にあると見なす", bundled, "!filepath.IsLocal(inside)", `inside == ""`, "TestUnlistedLibrariesAreReported"},
	{"下のフォルダの C のソースが変わったら、一覧にないものとして扱う", bundled, `filepath.Ext(path) == ".go"`, "filepath.Dir(path) != p.Dir", "TestUnlistedLibrariesAreReported"},
	{"決めた関数のほかで、ファイルと索引を開くのを止める", singleRead, "!slices.Contains(openers, o.function)", "false", "TestSplitReadsAreFound"},
	{"1 つの関数が 2 回開くのを止める", singleRead, "times[o.function] > 1", "times[o.function] > 2", "TestSplitReadsAreFound"},
	{"新しいファイルを作るだけなら、開いた回数に数えない", singleRead, " && !creates[n]", "", "TestSplitReadsAreFound"},
	{"開かなくなった関数を、開いてよい関数に残さない", singleRead, "times[function] == 0", "times[function] < 0", "TestSplitReadsAreFound"},
	{"分けて読むのを止めたら、直し方を伝える", singleRead, "append(problems, singleReadFix)", "problems", "TestSplitReadsAreFound"},
	{"型が合わずに止まるときも、直し方を伝える", singleRead, "!finished", "finished && false", "TestTypeErrorsExplainHowToReadOnce"},
	{"決めた関数のほかで、依頼の JSON を読むのを止める", strictRead, "!slices.Contains(readers, function)", "false", "TestLooseInputIsFound"},
	{"入れ子の中身を後から読むのも見つける", strictRead, `"encoding/json/v2.UnmarshalDecode", `, "", "TestLooseInputIsFound"},
	{"項目を 1 つずつ読むのも見つける", strictRead, `, "(*encoding/json/jsontext.Decoder).ReadToken"`, "", "TestLooseInputIsFound"},
	{"渡された Decoder で読むのも見つける", strictRead, `"(*encoding/json.Decoder).Decode", `, "", "TestLooseInputIsFound"},
	{"JSON を読まなくなった関数を、読んでよい関数に残さない", strictRead, "!used[function]", "false", "TestLooseInputIsFound"},
	{"知らない項目を断らない読み方を止めたら、直し方を伝える", strictRead, "append(problems, strictInputFix)", "problems", "TestLooseInputIsFound"},

	{"保存していない変更があれば閉じない", files, "closing.Saved != closing.Revision", "false", "TestSavedRevisionTrailsTheCommittedOne"},
	{"保存中に確定した変更を、保存済みに数えない", files, "Idle, file.attempted, 0", "Idle, file.Revision, 0", "TestSavedRevisionTrailsTheCommittedOne"},
	{"保存の状態が変わったら通知する", files, "		file.State, file.attempted = Saving, file.Revision\n		s.changed(file)\n", "		file.State, file.attempted = Saving, file.Revision\n", "TestNotificationFromBeforeClosingFindsNoOlderDocument"},
	{"別のファイルに切り替わったら通知する", files, "	s.changed(opened)\n", "", "TestSwitchingFilesIsNotified"},
	{"失敗した保存を、同じ番号のまま自動でやり直さない", files, " && (asked || file.attempted != file.Revision)", "", "TestFailedSaveWaitsForAChangeOrARequest"},
	{"続けて失敗した自動保存は、もう一度知らせない", files, "if asked || file.Alert == 0 {", "if true {", "TestFailedSaveWaitsForAChangeOrARequest"},
	{"利用者が頼んだ保存の失敗は、必ず知らせる", files, "if asked || file.Alert == 0 {", "if file.Alert == 0 {", "TestFailedSaveWaitsForAChangeOrARequest"},
	{"確定した変更を、頼まれなくても保存する", managing, "		w.save(w.session, id, false)\n", "", "TestEveryCommittedChangeIsSavedWithoutAsking"},
	{"本体は 1 件ずつ書き、待っている間の変更は最新の 1 版にまとめる", managing, "		w.mu.Lock()\n		w.save(w.session, id, false)\n		w.mu.Unlock()\n", "		w.save(w.session, id, false)\n", "TestEditingContinuesWhileSaving"},
	{"名前の変更と自動保存が重なっても、本体は 1 件ずつ書く", managing, "	w.mu.Lock()\n	defer w.mu.Unlock()\n	if _, err := w.file(id); err != nil {\n		return err\n	}\n	for {", "	if _, err := w.file(id); err != nil {\n		return err\n	}\n	for {", "TestSavesNeverGoBack"},
	{"閉じるときは、保存できていない変更を保存する", managing, "failure := w.save(w.session, id, true)", "failure := session.ErrUnsaved", "TestClosingRetriesAFailedSave"},
	{"保存済みのファイルは、書かずに閉じる", files, "due = file.Saved != file.Revision && ", "due = ", "TestLeavingWaitsForTheSave"},
	{"終了できるかを調べる処理は、保存を待たない", managing, "	if !w.mu.TryLock() {\n		return false\n	}\n", "	w.mu.Lock()\n", "TestQuittingWaitsForOtherWrites"},
	{"本体を書いている途中は、終了できると答えない", managing, "	if !w.mu.TryLock() {\n		return false\n	}\n	defer w.mu.Unlock()\n", "", "TestQuittingWaitsForOtherWrites"},
	{"閉じる間に確定した変更も保存する", managing, "		if failure != nil {\n			return nil, failure\n		}\n", "		return nil, errors.Join(failure, err)\n", "TestChangeMadeWhileClosingIsSaved"},
	{"保存に失敗したファイルがあれば、終了できると答えない", managing, "return f.Saved != f.Revision", "return false", "TestFailedSaveKeepsTheBodyAndCanBeSavedAs"},
	{"保存に失敗したファイルを、別名で保存できる", managing, "	contents := current.Document.Contents()\n", "	if err := w.save(w.session, id, true); err != nil {\n		return session.Snapshot{}, err\n	}\n	contents := current.Document.Contents()\n", "TestFailedSaveKeepsTheBodyAndCanBeSavedAs"},
	{"本体を書けなかった別名保存は、編集中のファイルを替えない", managing, "	if err := w.register(contents, file.Folder, w.storage.Images(current.Document)); err != nil {\n		return session.Snapshot{}, err\n	}\n", "	w.register(contents, file.Folder, w.storage.Images(current.Document))\n", "TestSaveAsRefusesToDropUnreadableImages"},
	{"別名で保存するとき、画像を読めない失敗を捨てない", appFolder, "			return designfile.ReadImage(body, id, from.Contents().Assets[id].Type)\n", "			content, _ := designfile.ReadImage(body, id, from.Contents().Assets[id].Type)\n			return content, nil\n", "TestSaveAsRefusesToDropUnreadableImages"},
	{"別名で保存するとき、画像を取り違えない", appFolder, "	return func(id document.AssetID) (io.ReadCloser, error) {\n", "	return func(id document.AssetID) (io.ReadCloser, error) {\n		for other := range from.Contents().Assets {\n			id = min(id, other)\n		}\n", "TestFailedSaveKeepsTheBodyAndCanBeSavedAs"},
	{"別名で保存した後に元のファイルを開き直すと、保存できなかった編集は出ない", managing, "	return err\n}\n\nfunc (w *Workspace) SavedAt(", "	if err != nil {\n		w.storage = tried{w.storage, version}\n	}\n	return err\n}\n\ntype tried struct {\n	Storage\n	version session.Snapshot\n}\n\nfunc (t tried) Load(id document.FileID) (session.Snapshot, error) {\n	if id == t.version.Document.ID() {\n		return t.version, nil\n	}\n	return t.Storage.Load(id)\n}\n\nfunc (w *Workspace) SavedAt(", "TestFailedSaveKeepsTheBodyAndCanBeSavedAs"},
	{"頼まれた保存は、失敗した番号をもう一度書く", managing, "	return w.save(w.session, id, true)\n", "	return w.save(w.session, id, false)\n", "TestSaveRequestRetriesAFailure"},
	{"終了の前に、すべてのファイルを保存する", managing, "		w.save(w.session, file.Document.ID(), true)\n", "		_ = file\n", "TestOneFailureDoesNotStopOtherFiles"},
	{"確定前の値があれば、すぐに終了しない", managing, "\tif w.heldDraft() != nil {\n\t\treturn false\n\t}\n", "", "TestQuittingConfirmsTheValueBeingTyped"},
	{"終了の前に、画面に確定を頼む", drafts, "\task()\n", "\t_ = ask\n", "TestQuittingConfirmsTheValueBeingTyped"},
	{"確定前の値がなければ、確定を頼まない", drafts, "\tif held == nil {\n\t\treturn true\n\t}\n", "\tif held == nil {\n\t\task()\n\t\treturn true\n\t}\n", "TestQuittingConfirmsTheValueBeingTyped"},
	{"値を断られたら、終了しない", drafts, "return !held.refused", "return true", "TestRefusedValueStopsQuitting"},
	{"断られた後にもう一度選んだ終了は、止めない", drafts, "\t\tclose(w.draft.settled)\n\t\tw.draft = nil\n", "\t\tclose(w.draft.settled)\n\t\tif w.draft.refused {\n\t\t\tw.draft = &draft{settled: make(chan struct{})}\n\t\t} else {\n\t\t\tw.draft = nil\n\t\t}\n", "TestRefusedValueStopsQuitting"},
	{"画面が答えなければ、2 秒で待つのをやめる", drafts, "2 * time.Second", "3 * time.Second", "TestQuittingWaitsTwoSecondsForTheScreen"},
	{"待つのをやめた後は、確定前の値がないものとして終了する", drafts, "\t\tw.SetDraft(NoDraft)\n", "", "TestQuittingWaitsTwoSecondsForTheScreen"},
	{"保存に失敗したファイルがあれば、終了しない", managing, "return f.State == session.Failed", "return false", "TestOneFailureDoesNotStopOtherFiles"},
	{"別名保存の間は、閉じる処理を待たせる", managing, "func (w *Workspace) CloseFile(id document.FileID) error {\n	w.mu.Lock()\n	defer w.mu.Unlock()\n", "func (w *Workspace) CloseFile(id document.FileID) error {\n", "TestClosingWaitsForSaveAs"},
	{"本体を書けたら、索引を書けなくても保存済みにする", managing, "	files.FinishSave(id, asked, err)\n", "	if err == nil {\n		err = w.storage.Record(Present, saved)\n	}\n	files.FinishSave(id, asked, err)\n", "TestSavedBodyCountsEvenIfTheIndexFails"},
	{"名前の変更での保存の失敗は、必ず知らせる", managing, "		return w.save(files, id, true)\n", "		return w.save(files, id, false)\n", "TestFailureWhileRenamingIsAlwaysReported"},
	{"名前の変更の途中では、ファイルを開かない", managing, "func (w *Workspace) OpenFile(id document.FileID) (session.Snapshot, error) {\n	w.mu.Lock()\n	defer w.mu.Unlock()\n", "func (w *Workspace) OpenFile(id document.FileID) (session.Snapshot, error) {\n", "TestOpeningWaitsForTheRename"},
	{"一覧にないファイルは開かない", managing, "	if _, err := w.file(id); err != nil {\n		return session.Snapshot{}, err\n	}\n	version, err", "	version, err", "TestOpeningRefusesWhatCannotBeRead"},
	{"置き先のない新規ファイルを作れる", managing, "	if id == \"\" {\n		return nil\n	}\n", "", "TestFileMayBeCreatedWithoutAFolder"},
	{"終了を選んで失敗したら、終了を止めた印を付ける", files, "	s.quitting = quit == s.returned\n	return s.quitting\n", "	return quit == s.returned\n", "TestOnlyQuittingMarksTheFailure"},
	{"終了のほかの失敗には、終了を止めた印を付けない", files, "file.StoppedQuit || s.quitting", "true", "TestOnlyQuittingMarksTheFailure"},
	{"終了に失敗した後は、続けて選んだ保存が失敗しても、終了を止めた印を残す", files, "file.StoppedQuit || s.quitting", "s.quitting", "TestOnlyQuittingMarksTheFailure"},
	{"終了の保存が終わったら、その後の失敗には、終了を止めた印を付けない", managing, "	defer w.session.StopQuitting()\n", "", "TestOnlyQuittingMarksTheFailure"},
	{"保存できたら、終了を止めた印を消す", files, "Idle, file.attempted, 0, false", "Idle, file.attempted, 0, file.StoppedQuit", "TestOnlyQuittingMarksTheFailure"},
	{"終了を止めた印を画面に渡す", saves, "StoppedQuit: file.StoppedQuit", "StoppedQuit: false", "TestOnlyQuittingMarksTheFailure"},
	{"編集に戻ったら、終了を止めた印を消す", files, "			file.StoppedQuit = false\n", "", "TestOnlyQuittingMarksTheFailure"},
	{"編集に戻ったら、終了を止めた印が消えたことを通知する", files, "			file.StoppedQuit = false\n			s.changed(file)\n", "			file.StoppedQuit = false\n", "TestOnlyQuittingMarksTheFailure"},
	{"終了のための保存の間に、後から確定した変更を保存できなくても、終了を止めた印を付ける", files, "file.StoppedQuit || s.quitting", "file.StoppedQuit || s.quitting && file.Alert > 0", "TestChangeMadeWhileQuittingAlsoStopsIt"},
	{"再保存の失敗が決まるまで、終了を止めた印を付けない", files, "file.State, file.attempted = Saving, file.Revision\n", "file.State, file.attempted, file.StoppedQuit = Saving, file.Revision, s.quitting\n", "TestFailureStopsQuittingOnlyOnceItIsKnown"},
	{"再保存の途中で編集に戻ったら、その失敗に、終了を止めた印を付けない", files, "	s.returned++\n	s.quitting = false\n", "	s.returned++\n", "TestFailureStopsQuittingOnlyOnceItIsKnown"},
	{"再保存が終わるのを待たずに、編集に戻る", saves, "	d.session.KeepEditing()\n", "	d.workspace.Save(\"\")\n	d.session.KeepEditing()\n", "TestFailureStopsQuittingOnlyOnceItIsKnown"},
	{"編集に戻ったら、その前に選んだ終了を、待っているものも取りやめる", files, "s.quitting = quit == s.returned", "s.quitting = true", "TestReturningToEditingCancelsEveryEarlierQuit"},
	{"最後の 1 つを書く途中で編集に戻ったら、書けても終了しない", managing, "w.session.KeepQuitting(quit) && ", "", "TestReturningToEditingCancelsEveryEarlierQuit"},
	{"編集に戻ったら、終了のために残りのファイルを書かない", managing, "		if !w.session.KeepQuitting(quit) {\n			return false\n		}\n", "		w.session.KeepQuitting(quit)\n", "TestReturningToEditingCancelsEveryEarlierQuit"},
	{"編集に戻った後に選んだ終了は、取りやめない", files, "s.quitting = quit == s.returned", "s.quitting = s.returned == 0", "TestReturningToEditingCancelsEveryEarlierQuit"},
	{"空きがないことを、理由として画面に渡す", saves, "return \"space\"", "return \"unknown\"", "TestScreenReceivesWhyAndWhatIsStillSaved"},
	{"権限がないことを、理由として画面に渡す", saves, "return \"permission\"", "return \"unknown\"", "TestScreenReceivesWhyAndWhatIsStillSaved"},
	{"見分けられない失敗を、空きや権限のせいにしない", saves, "return \"unknown\"", "return \"space\"", "TestScreenReceivesWhyAndWhatIsStillSaved"},
	{"保存できたら、理由を消す", files, "	file.Failure = failure\n	if failure == nil {\n", "	if failure != nil {\n		file.Failure = failure\n	}\n	if failure == nil {\n", "TestScreenReceivesWhyAndWhatIsStillSaved"},
	{"最後に保存できた日時を、画面に渡す", managing, "	return file.SavedAt\n", "	file.SavedAt = time.Now()\n	return file.SavedAt\n", "TestScreenReceivesWhyAndWhatIsStillSaved"},
	{"開くか取り込むのに失敗した理由を、画面に渡す", saves, "json.Marshal(reason(failure))", "json.Marshal(failure.Error())", "TestScreenReceivesWhyAFileCannotBeUsed"},
	{"最後に保存できた日時がわからなければ、日時を渡さない", offering, "at.IsZero()", "false", "TestScreenReceivesWhyAndWhatIsStillSaved"},
	{"保存せずに終了を選んだら、終了できる", managing, "	w.session.Discard(ids)\n", "", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んだら、本体を変えない", managing, "	w.session.Discard(ids)\n", "	for _, id := range ids {\n		if version, err := w.session.Get(id); err == nil {\n			w.storage.Save(version, w.storage.Images(version.Document))\n		}\n	}\n	w.session.Discard(ids)\n", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んだ後に開き直すと、捨てた編集は出ない", files, "	s.files = append(s.files, &file{Save: Save{Snapshot: opened, State: Idle, Saved: opened.Revision, attempted: opened.Revision}})\n	return opened, nil\n}\n", "	if left := last[[2]any{s, doc.ID()}]; left != nil {\n		opened.Document = left.Document\n	}\n	s.files = append(s.files, &file{Save: Save{Snapshot: opened, State: Idle, Saved: opened.Revision, attempted: opened.Revision}})\n	last[[2]any{s, doc.ID()}] = s.files[len(s.files)-1]\n	return opened, nil\n}\n\nvar last = map[[2]any]*file{}\n", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んでも、画面に出していないファイルは捨てない", saves, "	d.workspace.Discard(ids)\n", "	for _, file := range d.session.List() {\n		ids = append(ids, file.Document.ID())\n	}\n	d.workspace.Discard(ids)\n", "TestQuittingWithoutSavingKeepsFilesNotShown"},
	{"保存せずに終了を選ぶ間に保存できたファイルは、その後の編集も捨てない", files, "err == nil && file.State == Failed", "err == nil", "TestQuittingWithoutSavingWaitsForTheRetry"},
	{"保存せずに終了を選んだら、書いている途中の保存を待ってから捨てる", managing, "	w.mu.Lock()\n	w.session.Discard(ids)\n	w.mu.Unlock()\n", "	w.session.Discard(ids)\n", "TestQuittingWithoutSavingWaitsForTheRetry"},
	{"画面の取り消しは、画面が知らない変更を取り消さない", saves, "\tundone, err := d.session.Undo(id, revision)\n", "\tlatest, _ := d.session.Get(id)\n\tundone, err := d.session.Undo(id, latest.Revision)\n", "TestScreenUndoesOnlyWhatItShows"},
	{"取り消した後の番号を、画面に返す", saves, "undone.Revision, err", "undone.Revision - 1, err", "TestScreenUndoesOnlyWhatItShows"},
	{"やり直した後の番号を、画面に返す", saves, "redone.Revision, err", "redone.Revision - 1, err", "TestScreenUndoesOnlyWhatItShows"},
	{"書いている間は、保存中と表示する", saveLabels, "  if (state === \"saving\") return \"保存中\";\n", "", "ファイル名の横には、4 つの状態のどれかを出す"},
	{"書けなければ、保存失敗と表示する", saveLabels, "  if (state === \"failed\") return \"保存失敗\";\n", "", "ファイル名の横には、4 つの状態のどれかを出す"},
	{"保存の状態が古いままなら、保存済みと出さない", saveLabels, "saved === revision && saved === shown", "saved === revision", "文書か保存の状態のどちらかが古いままでも、保存済みと出さない"},
	{"保存できていない番号があれば、保存済みと出さない", saveLabels, "saved === revision && saved === shown", "saved === shown", "文書か保存の状態のどちらかが古いままでも、保存済みと出さない"},
	{"見た失敗は、もう一度知らせない", saveLabels, "alert > 0 && !seen.includes(alert)", "alert > 0", "知らせる失敗は、まだ見ていないものを古い順に 1 つずつ選ぶ"},
	{"見ていない失敗は、見た失敗より番号が小さくても知らせる", saveLabels, "!seen.includes(alert)", "alert > Math.max(0, ...seen)", "保存失敗を押して開いた画面に答えても、まだ見ていない失敗は、番号が小さくても知らせる"},
	{"複数の失敗は、古い順に知らせる", saveLabels, ".sort((a, b) => a.alert - b.alert)", "", "知らせる失敗は、まだ見ていないものを古い順に 1 つずつ選ぶ"},
	{"保存失敗を押したら、そのファイルの失敗を知らせる", saveLabels, "    files.find(({ document, alert }) => document.id === chosen && alert > 0) ??\n", "", "保存失敗を押すと、見た後の失敗でも、そのファイルを知らせる"},
	{"保存失敗を押した後に保存できたら、知らせない", saveLabels, "document.id === chosen && alert > 0", "document.id === chosen", "保存失敗を押すと、見た後の失敗でも、そのファイルを知らせる"},
	{"空きがないときは、空きの不足と書く", saveLabels, "  space: \"Macの空き容量が足りません。\",\n", "", "保存できない理由は、見分けられたものだけを書く"},
	{"権限がないときは、権限の不足と書く", saveLabels, "  permission: \"保存先を使う権限がありません。\",\n", "", "保存できない理由は、見分けられたものだけを書く"},
	{"見分けられない理由は、推測で書かない", saveLabels, "reasons[reason] ?? \"原因を特定できませんでした。\"", "reasons[reason] ?? reasons.space", "保存できない理由は、見分けられたものだけを書く"},
	{"今日の日時は、今日と書く", saveLabels, "at.toDateString() === now.toDateString()", "false", "最後に保存できた日時は、今日なら日付を書かず、別の年なら年も書く"},
	{"今日でなければ、今日と書かない", saveLabels, "at.toDateString() === now.toDateString()", "at.getFullYear() === now.getFullYear()", "最後に保存できた日時は、今日なら日付を書かず、別の年なら年も書く"},
	{"別の年の日時には、年も書く", saveLabels, "const year = at.getFullYear() === now.getFullYear() ? undefined : \"numeric\";", "const year = undefined;", "最後に保存できた日時は、今日なら日付を書かず、別の年なら年も書く"},
	{"日時がわからなければ、確かめられないと書く", saveLabels, "  if (!savedAt) return \"確かめられません\";\n", "", "最後に保存できた日時は、今日なら日付を書かず、別の年なら年も書く"},
	{"終了を止めた失敗がなければ、保存せずに終了を出さない", saveLabels, "files.some(({ stoppedQuit }) => stoppedQuit) ?", "true ?", "保存せずに終了は、終了を止めた失敗があるときだけ、失うファイルをすべて挙げて出す"},
	{"保存せずに終了で失うファイルを、すべて挙げる", saveLabels, "files.filter(({ alert }) => alert > 0)", "files.filter(({ stoppedQuit }) => stoppedQuit)", "保存せずに終了は、終了を止めた失敗があるときだけ、失うファイルをすべて挙げて出す"},
	{"保存できているファイルを、失うと書かない", saveLabels, "files.filter(({ alert }) => alert > 0)", "files", "保存せずに終了は、終了を止めた失敗があるときだけ、失うファイルをすべて挙げて出す"},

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
	{"同時の依頼でも、アプリを 1 回だけ起動する", helper, "syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) == nil", "lock != nil", "TestConcurrentRequestsLaunchTheAppOnce"},
	{"届いた依頼を 1 回だけ実行する", receiving, "	out.Encode(do(source, request.Request))", "	do(source, request.Request)\n	out.Encode(do(source, request.Request))", "TestConcurrentRequestsLaunchTheAppOnce"},
	{"起動の順番のロックは、アプリが保存先に掛けるロックを妨げない", helper, `os.OpenFile(filepath.Join(c.Folder, "launch.lock"), os.O_RDONLY|os.O_CREATE, 0o600)`, "os.Open(c.Folder)", "TestLaunchedAppCanLockTheFolder"},
	{"残ったソケットを消してから、依頼を受け始める", receiving, "designfile.RemoveSocket(path)", `designfile.RemoveSocket(path + "-")`, "TestSocketLeftByAStoppedAppIsReplaced"},
	{"ほかの補助プログラムが起動している間は、起動しない", helper, "syscall.LOCK_EX|syscall.LOCK_NB) == nil", "syscall.LOCK_EX|syscall.LOCK_NB) == nil || c.Timeout > 0", "TestFailuresBeforeSendingAreNotExecuted"},
	{"ソケットを作れなければ、理由を返す", receiving, "		return err\n	}\n	defer listener.Close()", "		return nil\n	}\n	defer listener.Close()", "TestServeReturnsWhyItCannotStart"},
	{"ソケットは、持ち主だけが使える", receiving, "os.Chmod(path, 0o600)", "os.Chmod(path, 0o660)", "TestOnlyTheOwnerCanConnect"},
	{"アプリが作る保存先は、持ち主だけが開ける", receiving, "os.MkdirAll(folder, 0o700)", "os.MkdirAll(folder, 0o750)", "TestOnlyTheOwnerCanConnect"},
	{"補助プログラムが作る保存先は、持ち主だけが開ける", helper, "os.MkdirAll(c.Folder, 0o700)", "os.MkdirAll(c.Folder, 0o750)", "TestOnlyTheOwnerCanConnect"},
	{"起動の失敗を、理由と一緒に返す", helper, "err := c.Launch(); err != nil", "err := c.Launch(); err != nil && false", "TestFailuresBeforeSendingAreNotExecuted"},
	{"起動に失敗したら、起動の仕方を示す", helper, "err.Error()+\"\\n\"+howToStart", "err.Error()", "TestFailuresBeforeSendingAreNotExecuted"},
	{"起動を試す前に止まっても、起動の仕方を示す", helper, "		return agent.NotExecuted(code, err.Error()+", "		if code == agent.ConnectBlocked {\n			return agent.NotExecuted(code, err.Error())\n		}\n		return agent.NotExecuted(code, err.Error()+", "TestFailuresBeforeSendingAreNotExecuted"},
	{"保存先を作れなければ、起動せずに理由を返す", helper, "err := os.MkdirAll(c.Folder, 0o700); err != nil", "err := os.MkdirAll(c.Folder, 0o700); err != nil && false", "TestFailuresBeforeSendingAreNotExecuted"},
	{"起動の順番のロックを作れなければ、起動せずに理由を返す", helper, "	if err != nil {\n		return nil, agent.AppStartFailed, err\n	}\n	defer lock.Close()", "	if err != nil {\n		c.Launch()\n		return nil, agent.AppStartFailed, err\n	}\n	defer lock.Close()", "TestFailuresBeforeSendingAreNotExecuted"},
	{"起動してもつながらなければ、起動の失敗を返す", helper, "return nil, agent.AppStartFailed, fmt.Errorf(", "return nil, agent.ResultUnknown, fmt.Errorf(", "TestFailuresBeforeSendingAreNotExecuted"},
	{"アプリがない以外の理由でつながらなければ、起動しない", helper, "return errors.Is(err, syscall.ENOENT) || errors.Is(err, syscall.ECONNREFUSED)", "return err != nil && !errors.Is(err, syscall.EINVAL)", "TestFailuresBeforeSendingAreNotExecuted"},
	{"一覧にない操作では、アプリを起動しない", helper, "agent.Find(request); err != nil", "agent.Find(request); err != nil && c.Launch == nil", "TestFailuresBeforeSendingAreNotExecuted"},
	{"送った後に切れた依頼を、未実行と言わない", helper, "Error: agent.ResultUnknown, ", "Error: agent.ResultUnknown, Executed: new(false), ", "TestRequestIsNotResentAfterTheConnectionIsLost"},
	{"送った後に切れた依頼を、送り直さない", helper, "\t\treturn agent.Response{Error: agent.ResultUnknown", "\t\tif again, err := c.dial(); err == nil {\n\t\t\tagain.SetDeadline(time.Now().Add(time.Second))\n\t\t\tjson.NewEncoder(again).Encode(valued{app.Value, request})\n\t\t\tanswers := json.NewDecoder(again)\n\t\t\tanswers.Decode(&app)\n\t\t\tanswers.Decode(&response)\n\t\t}\n\t\treturn agent.Response{Error: agent.ResultUnknown", "TestRequestIsNotResentAfterTheConnectionIsLost"},
	{"アプリは、知らない操作を断る", agents, "		return NotExecuted(InvalidOperation, err.Error())\n", "		return a.status(\"\")\n", "TestUnknownOperationIsRefusedByTheApp"},
	{"MCP の道具の名前は、点を下線に変える", tools, `strings.ReplaceAll(operation.Name, ".", "_")`, "strings.Clone(operation.Name)", "TestToolsCallTheSameOperations"},
	{"MCP で道具の一覧を返すだけでは、依頼を送らない", tools, "		server.AddTool(", "		call(agent.Request{Operation: operation.Name})\n		server.AddTool(", "TestToolsCallTheSameOperations"},
	{"MCP でも、失敗を失敗として返す", tools, `IsError: response.Error != ""`, "IsError: false", "TestToolsCallTheSameOperations"},
	{"MCP でも、ファイルの指定を渡す", tools, ", Input: request.Params.Arguments", "", "TestThreeWaysPointToTheSameFile"},
	{"フォルダの名前も比べる", pointing, "slices.Equal(append(place, file.Name), path)", "len(path) == 3 && slices.Equal([]string{place[0], path[1], file.Name}, path)", "TestThreeWaysPointToTheSameFile"},
	{"名前の中の / を、階層の区切りにしない", pointing, "slices.Equal(append(place, file.Name), path)", `func(join func([]string) []string) bool { return slices.Equal(join(append(place, file.Name)), join(path)) }(func(parts []string) []string {
			joined := ""
			for _, part := range parts {
				joined += "/" + part
			}
			return []string{joined}
		})`, "TestThreeWaysPointToTheSameFile"},
	{"本体は、索引を書き換えてからゴミ箱に移す", managing, "\tif err := w.storage.Record(Missing, file.Body); err != nil || !found {\n\t\treturn err\n\t}\n\tif err := trash(id); err != nil {\n\t\treturn errors.Join(err, w.storage.Record(Present, file.Body))\n\t}\n\treturn nil\n", "\tif !found {\n\t\treturn w.storage.Record(Missing, file.Body)\n\t}\n\tif err := trash(id); err != nil {\n\t\treturn err\n\t}\n\treturn w.storage.Record(Missing, file.Body)\n", "TestDeletedFileReturnsFromTheTrash"},
	{"削除したファイルの置き先を覚えておく", managing, "\tif err := w.storage.Record(Missing, file.Body); err != nil || !found {", "\tw.storage.Place(id, \"\")\n\tif err := w.storage.Record(Missing, file.Body); err != nil || !found {", "TestDeletedFileReturnsFromTheTrash"},
	{"保存していない編集を、削除の前に本体に書く", managing, "\treopen, err := w.close(id)\n", "\treopen, err := w.session.Close(id)\n", "TestUnsavedEditsGoToTheTrash"},
	{"編集を書けなければ、削除しない", managing, "\tif errors.Is(err, session.ErrNotOpen) {\n", "\tif err != nil {\n", "TestUnsavedEditsGoToTheTrash"},
	{"ゴミ箱に移せなければ、一覧に残す", managing, "errors.Join(err, w.storage.Record(Present, file.Body))", "err", "TestFailedDeletionKeepsTheFileOpen"},
	{"削除に失敗したら、編集中のファイルを開いたままにする", managing, "\t\treopen()\n", "\t\t_ = reopen\n", "TestFailedDeletionKeepsTheFileOpen"},
	{"削除に失敗しても、取り消しの履歴を失わない", files, "\t\ts.files = slices.Insert(", "\t\tclosing.undo, closing.redo = nil, nil\n\t\ts.files = slices.Insert(", "TestReopenedFileContinuesWhereItWasClosed"},
	{"削除に失敗したら、開いているファイルの並びを元に戻す", files, "at := slices.Index(s.files, closing)", "at := len(s.files)", "TestReopenedFileReturnsToItsPlace"},
	{"閉じている間にほかのファイルが減っても、元に戻せる", files, "min(at, len(s.files))", "at", "TestReopenedFileReturnsToItsPlace"},
	{"本体は書けて索引を書けない削除は、保存失敗の画面に任せない", managing, "\t\terr = w.storage.Record(Present, saved)\n", "\t\tif err = w.storage.Record(Present, saved); err != nil {\n\t\t\terr = fmt.Errorf(\"%w: %w\", session.ErrUnsaved, err)\n\t\t}\n", "TestDeletionStoppedByTheIndexGivesItsOwnReason"},
	{"編集中のファイルは、閉じてからゴミ箱に移す", managing, "\treopen, err := w.close(id)\n", "\treopen, err := func() {}, w.save(w.session, id, true)\n", "TestNothingWritesADeletedFile"},
	{"ほかの処理は、削除が終わるまで待つ", managing, "func (w *Workspace) DeleteFile(id document.FileID, trash func(document.FileID) error) error {\n\tw.mu.Lock()\n\tdefer w.mu.Unlock()\n", "func (w *Workspace) DeleteFile(id document.FileID, trash func(document.FileID) error) error {\n", "TestNothingWritesADeletedFile"},
	{"本体がもうないファイルも、一覧から削除できる", managing, "err != nil || !found {", "err != nil || !found && err != nil {", "TestFileWithoutABodyLeavesTheList"},
	{"中にファイルがあるフォルダは、空ではない", managing, "slices.ContainsFunc(index.Files, func(f File) bool { return f.Folder == id })", "false", "TestOnlyEmptyPlacesAreDeleted"},
	{"フォルダのあるプロジェクトは削除できない", managing, "slices.ContainsFunc(index.Folders, func(f Folder) bool { return f.Project == id })", "false", "TestOnlyEmptyPlacesAreDeleted"},
	{"書きかけの行だけが残るフォルダを削除できる", catalog, "SET folder = NULL WHERE folder = ?", "SET folder = NULL WHERE folder = ? AND state = 'missing'", "TestOnlyEmptyPlacesAreDeleted"},
	{"中のファイルをすべて削除したフォルダを削除できる", catalog, "SET folder = NULL WHERE folder = ?", "SET folder = NULL WHERE folder = ? AND state = 'pending'", "TestFileReturnedWithoutItsFolderGoesToTheFirst"},
	{"フォルダを削除しても、削除したファイルの識別子を使い直さない", catalog, "UPDATE files SET folder = NULL WHERE folder = ?", "DELETE FROM files WHERE folder = ?", "TestFileReturnedWithoutItsFolderGoesToTheFirst"},
	{"プロジェクトの名前が、起動し直しても残る", managing, "\treturn w.storage.RenameProject(id, name)\n", "\treturn nil\n", "TestPlaceNamesLastAfterRestart"},
	{"フォルダの名前が、起動し直しても残る", managing, "\treturn w.storage.RenameFolder(id, name)\n", "\treturn nil\n", "TestPlaceNamesLastAfterRestart"},
	{"名前を変えるのは、選んだフォルダだけである", catalog, "UPDATE folders SET name = ? WHERE id = ?", "UPDATE folders SET name = ? WHERE id = ? OR true", "TestPlaceNamesLastAfterRestart"},
	{"名前を変えるのは、選んだプロジェクトだけである", catalog, "UPDATE projects SET name = ? WHERE id = ?", "UPDATE projects SET name = ? WHERE id = ? OR true", "TestPlaceNamesLastAfterRestart"},
	{"一覧から消えるのは、削除したファイルだけである", catalog, "b.Revision, stamp(b.SavedAt))\n", "b.Revision, stamp(b.SavedAt))\n\t\t\tif state == workspace.Missing {\n\t\t\t\ttx.Exec(\"UPDATE files SET state = ?\", state)\n\t\t\t}\n", "TestOnlyEmptyPlacesAreDeleted"},
	{"フォルダを削除しても、ほかのフォルダのファイルは移らない", catalog, "SET folder = NULL WHERE folder = ?", "SET folder = NULL WHERE folder = ? OR true", "TestOnlyEmptyPlacesAreDeleted"},
	{"最初のフォルダに入るのは、一覧にあるファイルだけである", catalog, "UPDATE files SET folder = ? WHERE id = ?", "UPDATE files SET folder = ? WHERE id = ? OR true", "TestStrayFilesGoToTheFirstFolder"},
	{"フォルダを削除しても、ほかの空のフォルダは消えない", catalog, "DELETE FROM folders WHERE id = ?", "DELETE FROM folders WHERE id = ? OR id NOT IN (SELECT folder FROM files WHERE folder NOT NULL)", "TestOnlyEmptyPlacesAreDeleted"},
	{"プロジェクトを削除しても、ほかの空のプロジェクトは消えない", catalog, "DELETE FROM projects WHERE id = ?", "DELETE FROM projects WHERE id = ? OR id NOT IN (SELECT project FROM folders)", "TestOnlyEmptyPlacesAreDeleted"},
	{"プロジェクトの名前を、空白だけに変えられない", managing, "func (w *Workspace) RenameProject(id ProjectID, name string) error {\n\tif err := checkName(name); err != nil {\n\t\treturn err\n\t}\n", "func (w *Workspace) RenameProject(id ProjectID, name string) error {\n", "TestPlaceNamesLastAfterRestart"},
	{"フォルダの名前を、空白だけに変えられない", managing, "func (w *Workspace) RenameFolder(id FolderID, name string) error {\n\tif err := checkName(name); err != nil {\n\t\treturn err\n\t}\n", "func (w *Workspace) RenameFolder(id FolderID, name string) error {\n", "TestPlaceNamesLastAfterRestart"},
	{"空でないことを、画面に渡す", saves, "return \"notEmpty\"", "return \"unknown\"", "TestScreenReceivesWhyNothingWasDeleted"},
	{"編集を書けずに削除できないことを、画面に渡す", saves, "return \"unsaved\"", "return \"space\"", "TestScreenReceivesWhyNothingWasDeleted"},
	{"ゴミ箱に移せなければ、失敗を返す", trashing, "if code == 0 {", "if code == 0 || code == 4 {", "TestTrashExplainsWhyItFailed"},
	{"ゴミ箱に移す権限がないことを、理由にする", trashing, "case C.NSFileWriteNoPermissionError:", "case 0:", "TestTrashExplainsWhyItFailed"},
	{"ゴミ箱に移す空きがないことを、理由にする", trashing, "case C.NSFileWriteOutOfSpaceError:", "case 0:", "TestTrashExplainsWhyItFailed"},
	{"フォルダを削除したら、すぐ上のフォルダを選ぶ", fileList, "all[at - 1] ?? all[at + 1]", "all[at + 1] ?? all[at - 1]", "選んでいたフォルダを削除したら、同じプロジェクトのすぐ上を選び、なければすぐ下、ほかになければ画面の先頭に任せる"},
	{"上にフォルダがなければ、すぐ下のフォルダを選ぶ", fileList, "(all[at - 1] ?? all[at + 1])", "all[at - 1]", "選んでいたフォルダを削除したら、同じプロジェクトのすぐ上を選び、なければすぐ下、ほかになければ画面の先頭に任せる"},
	{"削除の確認に、名前を出す", fileList, "「${name}」を削除しますか？", "削除しますか？", "削除の前に、名前と、ゴミ箱に移すのか元に戻せないのかを書いて確かめる"},
	{"削除の確認に、種類ごとの結果を書く", fileList, "DELETIONS[kind]", "DELETIONS.フォルダ", "削除の前に、名前と、ゴミ箱に移すのか元に戻せないのかを書いて確かめる"},
	{"空でなくて削除できない理由を書く", fileList, "cause === \"notEmpty\"", "cause === \"\"", "削除できない理由を、空でないとき、ゴミ箱に移せないときに分けて書き、保存できないときは保存失敗の画面に任せる"},
	{"削除できない理由に、フォルダにはファイルが、プロジェクトにはフォルダが残っていると書く", fileList, "kind === \"フォルダ\"", "kind !== \"フォルダ\"", "削除できない理由を、空でないとき、ゴミ箱に移せないときに分けて書き、保存できないときは保存失敗の画面に任せる"},
	{"保存できずに削除できないときは、保存失敗の画面に任せる", fileList, "  if (cause === \"unsaved\") return undefined;\n", "", "削除できない理由を、空でないとき、ゴミ箱に移せないときに分けて書き、保存できないときは保存失敗の画面に任せる"},

	{"移したファイルを、元の識別子で見つける", managing, "return w.storage.Place(id, to)", "return errors.Join(w.storage.Place(id, to), w.storage.Record(Missing, file.Body))", "TestMovedFileKeepsItsIdentifier"},
	{"同じ名前のファイルが複数あれば、選ばない", pointing, "	case 1:\n", "	default:\n", "TestUnresolvedTargetsChangeNothing"},
	{"同じ名前のファイルの識別子を、理由に書かない", pointing, "return \"\", ErrAmbiguous", "return \"\", fmt.Errorf(\"%w: %v\", ErrAmbiguous, found)", "TestUnresolvedTargetsChangeNothing"},
	{"大文字と小文字だけが違う名前では見つけない", agents, "	return a.Files.FileAt(target.Path)", "	for i, name := range target.Path {\n		target.Path[i] = strings.ToLower(name)\n	}\n	return a.Files.FileAt(target.Path)", "TestOnlyExactNamesAreFound"},
	{"前後に空白がある名前では見つけない", agents, "	return a.Files.FileAt(target.Path)", "	for i, name := range target.Path {\n		target.Path[i] = strings.TrimSpace(name)\n	}\n	return a.Files.FileAt(target.Path)", "TestOnlyExactNamesAreFound"},
	{"階層の名前から探すとき、一覧を読めない理由を返す", pointing, "index, err := w.List()", "index, err := w.List()\n	err = nil", "TestUnreadableListIsExplained"},
	{"識別子から探すとき、一覧を読めない理由を返す", pointing, "	return file.ID, err", "	if err != nil {\n		err = ErrNotFound\n	}\n	return file.ID, err", "TestUnreadableListIsExplained"},
	{"プロジェクトとファイルの間に、フォルダの名前が 2 つある指定を断る", pointing, "slices.Equal(append(place, file.Name), path)", "len(path) > 2 && slices.Equal(append(place, file.Name), append(slices.Clone(path[:2]), path[len(path)-1]))", "TestUnresolvedTargetsChangeNothing"},
	{"プロジェクトの名前がない指定を断る", pointing, "slices.Equal(append(place, file.Name), path)", "len(path) > 0 && slices.Equal(append(place, file.Name)[max(0, 3-len(path)):], path)", "TestUnresolvedTargetsChangeNothing"},
	{"フォルダの名前がない指定を断る", pointing, "slices.Equal(append(place, file.Name), path)", "(slices.Equal(append(place, file.Name), path) || slices.Equal([]string{place[0], file.Name}, path))", "TestUnresolvedTargetsChangeNothing"},
	{"ファイルの名前の後ろに余分な名前がある指定を断る", pointing, "slices.Equal(append(place, file.Name), path)", "slices.Equal(append(place, file.Name), path[:min(3, len(path))])", "TestUnresolvedTargetsChangeNothing"},
	{"置き先のないファイルを、名前だけで選ばない", pointing, "placed && slices.Equal", "(placed || place == nil) && slices.Equal", "TestUnresolvedTargetsChangeNothing"},
	{"ない識別子を断る", pointing, "	file, err := w.file(id)\n	return file.ID, err", "	return id, nil", "TestUnresolvedTargetsChangeNothing"},
	{"開いているファイルがなければ断る", files, "	return s.shown, err\n", "	_ = err\n	return s.shown, nil\n", "TestUnresolvedTargetsChangeNothing"},
	{"対象が決まらなければ、次にすることを示す", agents, "howToPoint+askToOpen", "howToPoint", "TestUnresolvedTargetsChangeNothing"},
	{"対象を 1 回だけ決め、処理の前に決め直さない", agents, "\treturn operation.run(a, id)", "\tif operation.needs != \"\" {\n\t\tid, _ = a.resolve(target)\n\t}\n\treturn operation.run(a, id)", "TestTargetIsDecidedOnce"},
	{"選んだファイルに移ったら、現在のファイルにする", browsing, "	d.session.Show(kept)\n", "", "TestCurrentFileIsTheOneOnScreen"},
	{"前のファイルを保存できず一覧に留まったら、現在のファイルを変えない", browsing, "	for _, file := range d.session.List() {\n", "	d.session.Show(kept)\n	for _, file := range d.session.List() {\n", "TestCurrentFileIsTheOneOnScreen"},
	{"別名で保存したら、写しを現在のファイルにする", files, "	s.shown = to.ID\n", "", "TestCurrentFileIsTheOneOnScreen"},
	{"開いていないファイルを別名で保存したときも、写しを現在のファイルにする", files, "	s.shown = to.ID\n", "	if closing != nil {\n		s.shown = to.ID\n	}\n", "TestCurrentFileIsTheOneOnScreen"},
	{"閉じたファイルは、現在のファイルにしない", files, "	if _, err := s.find(id); err == nil {\n		s.shown = id\n	}\n", "	s.shown = id\n", "TestCurrentFileIsTheOneOnScreen"},
	{"保存できないファイルの編集に戻ったら、現在のファイルにする", saves, "	d.session.Show(id)\n", "", "TestCurrentFileIsTheOneOnScreen"},
	{"画面のファイルが閉じられたら、ほかの開いているファイルを現在のファイルにしない", files, "	_, err := s.find(s.shown)\n", "	_, err := s.find(s.shown)\n	if err != nil && len(s.files) > 0 {\n		return s.files[0].Document.ID(), nil\n	}\n", "TestCurrentFileIsTheOneOnScreen"},
	{"ファイルの指定は、値が空でも 1 つだけを受ける", agents, "len(given) > 1", "len(given) > 1 && target.FileID != \"\" && target.Current", "TestOnlyOneTargetIsAccepted"},
	{"知らない項目があれば、その名前を示して断る", agents, "into, json.RejectUnknownMembers(true)", "into", "TestOnlyOneTargetIsAccepted"},
	{"項目の名前の、大文字と小文字を区別する", agents, "json.RejectUnknownMembers(true)", "json.RejectUnknownMembers(true), json.MatchCaseInsensitiveNames(true)", "TestOnlyOneTargetIsAccepted"},
	{"同じ項目が重なった指定を断る", agents, "json.RejectUnknownMembers(true)", "json.RejectUnknownMembers(true), jsontext.AllowDuplicateNames(true)", "TestOnlyOneTargetIsAccepted"},
	{"文字として読めない名前を、別の文字に置き換えて探さない", agents, "json.RejectUnknownMembers(true)", "json.RejectUnknownMembers(true), jsontext.AllowInvalidUTF8(true)", "TestOnlyOneTargetIsAccepted"},
	{"指定の誤りに、正しい書き方を返す", agents, "return target, fmt.Errorf(\"%w\\n%s\", err, howToPoint)", "return target, err", "TestOnlyOneTargetIsAccepted"},
	{"MCP に示す入力の形でも、知らない項目を認めない", agents, "\"additionalProperties\":false,\"minProperties\"", "\"minProperties\"", "TestOnlyOneTargetIsAccepted"},
	{"MCP に示す入力の形でも、2 つ以上の指定を認めない", agents, ",\"maxProperties\":1", "", "TestOnlyOneTargetIsAccepted"},
	{"MCP に示す入力の形でも、入力の要らない操作に入力を認めない", agents, "`{\"type\":\"object\",\"additionalProperties\":false}`", "`{\"type\":\"object\"}`", "TestOnlyOneTargetIsAccepted"},
	{"MCP に示す入力の形でも、3 つより少ない名前を認めない", agents, "\"minItems\":3,", "", "TestOnlyOneTargetIsAccepted"},
	{"MCP に示す入力の形でも、3 つより多い名前を認めない", agents, "\"maxItems\":3,", "", "TestOnlyOneTargetIsAccepted"},
	{"ファイルを指定しない依頼を断る", agents, "len(target.Path) == 0 && !target.Current", "len(target.Path) == 0 && !target.Current && len(given) > 0", "TestFailuresBeforeSendingAreNotExecuted"},
	{"値が空の指定を断る", agents, "len(target.Path) == 0 && !target.Current", "len(target.Path) == 0 && !target.Current && len(given) == 0", "TestOnlyOneTargetIsAccepted"},
	{"JSON でない入力を、送る前に断る", agents, "&struct{}{}); err != nil", "&struct{}{}); err != nil && input.IsValid()", "TestFailuresBeforeSendingAreNotExecuted"},
	{"入力の要らない操作に、入力を書いた依頼を断る", agents, "&struct{}{}", "&map[string]any{}", "TestFailuresBeforeSendingAreNotExecuted"},
	{"ソケットでないものは消さない", saving, "info.Mode().Type() != fs.ModeSocket", "info == nil", "TestOnlyTheSocketIsRemoved"},
	{"復旧用コピーに画像を入れない", saving, "		if item.json == nil && !images {\n			continue\n", "		if item.json == nil && !images {\n			original = func(document.AssetID) (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(nil)), nil }\n", "TestCopyHoldsEverythingButImages"},
	{"画像の足りないファイルは、本体として開かない", reading, "			if !images {\n", "			if true {\n", "TestCopyHoldsEverythingButImages"},
	{"復旧用コピーの日時は、版を読んだ時刻にする", saving, "write(path, version, at.UTC(), false, nil)", "write(path, version, time.Now().UTC(), false, nil)", "TestCopyHoldsEverythingButImages"},
	{"印を付けたコピーは、元の名前では残らない", saving, "return os.Rename(path, kept)", "return os.Link(path, kept)", "TestOnlyTheNamedCopyIsMarkedOrRemoved"},
	{"もうないコピーを消しても、失敗にしない", saving, "	err := os.Remove(path)\n	if errors.Is(err, fs.ErrNotExist) {\n		return nil\n	}\n	return err\n", "	return os.Remove(path)\n", "TestOnlyTheNamedCopyIsMarkedOrRemoved"},
	{"コピーを消せなければ、失敗を返す", saving, "	err := os.Remove(path)\n	if errors.Is(err, fs.ErrNotExist) {\n		return nil\n	}\n	return err\n", "	os.Remove(path)\n	return nil\n", "TestOnlyTheNamedCopyIsMarkedOrRemoved"},
	{"未保存の編集は、30 秒以内にコピーに入る", recovering, "CopyInterval = 10 * time.Second", "CopyInterval = 40 * time.Second", "TestEveryUnsavedEditIsCopiedWithin30Seconds"},
	{"編集を続けても、コピーを先送りしない", recovering, "	for range ticks {\n", "	for range ticks {\n		before := w.session.List()\n		time.Sleep(2 * time.Second)\n		if after := w.session.List(); after[0].Revision != before[0].Revision {\n			continue\n		}\n", "TestEveryUnsavedEditIsCopiedWithin30Seconds"},
	{"途中の版を保存できても、残りの編集のコピーを作る", recovering, "file.Revision > max(file.Saved, file.Copied) && due(file)", "file.Revision > file.Copied && file.Saved == 0 && due(file)", "TestEveryUnsavedEditIsCopiedWithin30Seconds"},
	{"コピーを書く間の編集を、そのコピーに入ったとみなさない", recovering, "	w.session.FinishCopy(id, version.Revision, at, err)\n", "	latest, _ := w.session.Get(id)\n	w.session.FinishCopy(id, latest.Revision, at, err)\n", "TestEveryUnsavedEditIsCopiedWithin30Seconds"},
	{"コピーは、本体の保存が終わるのを待たない", recovering, "	w.copying.Lock()\n	defer w.copying.Unlock()\n", "	w.mu.Lock()\n	defer w.mu.Unlock()\n	w.copying.Lock()\n	defer w.copying.Unlock()\n", "TestCopyAndSaveDoNotWaitForEachOther"},
	{"本体の保存は、コピーを書き終わるのを待たない", managing, "		w.mu.Unlock()\n		w.protect(w.failedAndNotTried)\n", "		w.protect(w.failedAndNotTried)\n		w.mu.Unlock()\n", "TestCopyAndSaveDoNotWaitForEachOther"},
	{"保存に失敗したら、10 秒を待たずにコピーを作る", managing, "		w.protect(w.failedAndNotTried)\n", "", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"通知のたびに、同じ版のコピーを試さない", recovering, " && file.Revision != w.copies[file.Document.ID()].revision", "", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"作れなかったコピーを、次の 10 秒でもう一度試す", recovering, "		w.protect(anyFile)\n	}\n}\n", "		w.protect(w.failedAndNotTried)\n	}\n}\n", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"すでにコピーにある版を、10 秒ごとに書き直さない", recovering, "file.Revision > max(file.Saved, file.Copied) && due(file)", "file.Revision > file.Saved && due(file)", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"自動保存の後は、保存に失敗したファイルだけをコピーに書く", recovering, "file.State == session.Failed && ", "", "TestAutoSaveCopiesOnlyFailedFiles"},
	{"コピーを作れないことを、画面に知らせる", files, "	s.changed(file)\n	file.CopyFailure = failure\n", "	if failure == nil {\n		s.changed(file)\n	}\n	file.CopyFailure = failure\n", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"コピーを作った日時を、画面に渡す", files, "file.Copied, file.CopiedAt = revision, at", "file.Copied, file.CopiedAt = revision, at.Add(-time.Hour)", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"本体が追い付いたコピーの日時は、画面に渡さない", saves, "if file.Copied > file.Saved {", "if file.Copied > 0 {", "TestFailedSaveIsCopiedAtOnceAndRetriedOnlyLater"},
	{"保存できたら、コピーを消す", recovering, "f.Document.ID() == id && f.Saved < copied.revision", "f.Document.ID() == id", "TestCopyIsRemovedOnceTheEditsAreSaved"},
	{"本体にない編集のコピーは、消さない", recovering, "f.Document.ID() == id && f.Saved < copied.revision", "false", "TestCopyIsRemovedOnceTheEditsAreSaved"},
	{"別名で保存したら、元のファイルのコピーを消す", recovering, "		if slices.ContainsFunc(files, func(f session.Save) bool {\n", "		if !slices.ContainsFunc(files, func(f session.Save) bool { return f.Document.ID() == id }) || slices.ContainsFunc(files, func(f session.Save) bool {\n", "TestCopyIsRemovedOnceTheEditsAreSaved"},
	{"別名で保存する間の編集が、新しいファイルのコピーに入ったら、元のファイルのコピーを消す", recovering, " && f.Revision > max(f.Saved, f.Copied)", "", "TestCopyIsRemovedOnceTheEditsAreSaved"},
	{"別名で保存する間の編集は、新しいファイルの本体かコピーに入るまで、元のファイルのコピーに残す", recovering, " || f.From == id && f.Revision > max(f.Saved, f.Copied)", "", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"本体と同じ内容のコピーは、復元を提案しない", recovering, "reflect.DeepEqual(contents, saved) || ", "reflect.DeepEqual(contents, saved) && copied.Kept || ", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"続きの編集まで保存できていれば、復元を提案しない", recovering, " || !copied.Kept && body.Revision > copied.Revision", "", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"コピーより古い版だけを保存できたときは、復元を提案する", recovering, "body.Revision > copied.Revision", "body.Revision > 0", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"「あとで」を選んだコピーは、元のファイルの番号がコピーを超えても提案する", recovering, "!copied.Kept && body.Revision", "body.Revision", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"印がなく、本体と同じ番号で内容の違うコピーを提案する", recovering, "body.Revision > copied.Revision", "body.Revision >= copied.Revision", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"起動のときに本体を読めなくても、コピーに印を付ける", recovering, "if !copied.Kept {", "if !copied.Kept && (failure == nil || copied.Failure != nil) {", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"起動のときに読めなかったコピーにも、印を付ける", recovering, "if !copied.Kept {", "if !copied.Kept && copied.Failure == nil {", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"本体にないと決めたことを、次の起動まで残す", recovering, "if err := w.storage.KeepCopy(copied.CopyName); err != nil {", "if err := error(nil); err != nil {", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"「保存せずに終了」を選んだら、コピーも消す", managing, "	w.mu.Unlock()\n	w.protect(anyFile)\n", "	w.mu.Unlock()\n", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"「保存せずに終了」で捨てた編集のコピーは、ほかのファイルのコピーを書けなくても消す", recovering, "	for id, copied := range w.copies {\n", "	files, _ = w.session.Saves()\n	if slices.ContainsFunc(files, func(f session.Save) bool { return f.CopyFailure != nil }) {\n		return\n	}\n	for id, copied := range w.copies {\n", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"「保存せずに終了」は、書いている途中のコピーを待って消す", managing, "	w.protect(anyFile)\n", "	if w.copying.TryLock() {\n		w.copying.Unlock()\n		w.protect(anyFile)\n	}\n", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"コピーを書けなくても、前に書けたコピーを残す", recovering, "の復旧用コピーを作れません: %v\", id, err)\n", "の復旧用コピーを作れません: %v\", id, err)\n		w.storage.RemoveCopy(copied.CopyName)\n", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"前の起動のコピーを、新しいコピーで上書きしない", recovering, "ID: document.NewID[CopyID]()", "ID: \"COPY\"", "TestLaterFailureKeepsTheDeferredCopy"},
	{"復元したファイルには、新しい識別子を付ける", recovering, "contents.ID, contents.Settings.Name = document.NewID[document.FileID](), restoredName(original)", "contents.Settings.Name = restoredName(original)", "TestRestoredEditsBecomeAnotherFile"},
	{"復元したファイルは、元のファイルと同じフォルダに置く", recovering, "w.register(contents, original.Folder,", "w.register(contents, index.Folders[0].ID,", "TestRestoredEditsBecomeAnotherFile"},
	{"元のフォルダも削除した後に復元したファイルは、最初のフォルダに置く", recovering, "		file.Folder = folders[0].ID\n", "", "TestRestoredFileIsListedAfterItsFolderIsDeleted"},
	{"復元したファイルの名前には、「 復旧」を付ける", recovering, "original.Name + \" 復旧\"", "original.Name", "TestRestoredEditsBecomeAnotherFile"},
	{"復元の名前は、未保存の名前ではなく、一覧の名前から付ける", recovering, "	if err != nil {\n		file.Name = copied.Document.Name()\n", "	if err == nil {\n		file.Name = copied.Document.Name()\n", "TestRestoredEditsBecomeAnotherFile"},
	{"保存済みの日時と、復旧できる内容の日時を取り違えない", offering, "milliseconds(u.SavedAt), milliseconds(u.CopiedAt)", "milliseconds(u.CopiedAt), milliseconds(u.SavedAt)", "TestRestoredEditsBecomeAnotherFile"},
	{"復元したら、コピーを消す", recovering, "	if err := w.storage.RemoveCopy(copied.CopyName); err != nil {\n		log.Printf(\"ファイル %s の復旧用コピーを消せません: %v\", copied.File, err)\n	}\n	w.unsaved", "	w.unsaved", "TestRestoredEditsBecomeAnotherFile"},
	{"復元したファイルを書けるまで、コピーを消さない", recovering, "	if err := w.register(contents, original.Folder,", "	w.storage.RemoveCopy(copied.CopyName)\n	if err := w.register(contents, original.Folder,", "TestFailedRecoveryCanBeRetried"},
	{"復元し終えたコピーは、もう一度復元できない", recovering, "	w.unsaved = slices.Delete(w.unsaved, at, at+1)\n", "", "TestFailedRecoveryCanBeRetried"},
	{"壊れたコピーがあっても、ほかのコピーを提案する", copying, "			copies = append(copies, f.readCopy(workspace.CopyName{File: file, ID: workspace.CopyID(id), Kept: marked}))\n", "			copied := f.readCopy(workspace.CopyName{File: file, ID: workspace.CopyID(id), Kept: marked})\n			if copied.Failure != nil {\n				return nil, copied.Failure\n			}\n			copies = append(copies, copied)\n", "TestDamagedCopyStopsNothingElse"},
	{"別のファイルのコピーを、復元に使わない", copying, "err == nil && version.Document.ID() != name.File", "false", "TestDamagedCopyStopsNothingElse"},
	{"書きかけのコピーを、次の起動で消す", copying, "errors.Join(err, designfile.RemoveUnfinished(path))", "err", "TestDamagedCopyStopsNothingElse"},
	{"本体にない画像を使うコピーは、提案しない", recovering, "if !hasImages(saved, contents) {", "if false {", "TestCopyWithoutItsBody"},
	{"本体がなくなっても、画像を使わないコピーは提案する", recovering, "if err == nil && (reflect", "if err != nil || (reflect", "TestCopyWithoutItsBody"},
	{"コピーに印を付けられなくても、復元を提案する", recovering, "の復旧用コピーに印を付けられません: %v\", copied.File, err)\n", "の復旧用コピーに印を付けられません: %v\", copied.File, err)\n				continue\n", "TestStartGoesOnWhenCopiesCannotBeHandled"},
	{"強制終了の前に作ったコピーから、編集を取り戻す", recovering, "err := w.storage.SaveCopy(copied.CopyName, version, at)", "err := error(nil)", "TestKilledAfterTheCopy"},
	{"コピーを作れなかったら、前に作った日時を出さない", saveLabels, "if (copyFailed) return", "if (copyFailed && !copiedAt) return", "復旧用のコピーは、作った日時、作れなかったこと、まだ作っていないことを分けて書く"},
	{"まだ作っていないコピーを、作れなかったと書かない", saveLabels, "\"作成中\"", "\"作成できません\"", "復旧用のコピーは、作った日時、作れなかったこと、まだ作っていないことを分けて書く"},
	{"復元したファイルを開いてから、編集画面に移る", switching, "change(await recover(copyId))", "show(await recover(copyId))", "復元したら、新しいファイルの編集画面に移る"},
	{"復元する処理は、開く処理を待つ", switching, "afterOthers(async () => change(await recover(copyId)))", "alone(async () => change(await recover(copyId)))", "復元する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない"},
	{"復元できないことを、呼び出し側に伝える", switching, "change(await recover(copyId))", "recover(copyId).then(change, ignore)", "復元できなければ、失敗を返し、何も開かない"},

	{"許可の確認は、組ごとに 1 つだけ出す", permitting, "\tif i := slices.IndexFunc(a.waiting, func(w waiting) bool { return w.Question == q }); i >= 0 {\n\t\treturn a.waiting[i].answered, nil\n\t}\n", "", "TestRequestsWaitForOneAnswer"},
	{"ほかの組へ答えても、確認を消さない", permitting, "\t\treturn w.Question == p.Question\n", "\t\treturn true\n", "TestRequestsWaitForOneAnswer"},
	{"許可の確認を、届いた順に並べる", permitting, "a.waiting = append(a.waiting, waiting{q, answered})", "a.waiting = append([]waiting{{q, answered}}, a.waiting...)", "TestQuestionsStayInTheOrderTheyArrived"},
	{"閲覧のみのファイルは、変更できない", permitting, "l == ReadOnly && need == ReadOnly", "l == ReadOnly", "TestLevelDecidesWhatIsAllowed"},
	{"許可しないファイルは、取得もできない", permitting, "\treturn ErrDenied\n", "\treturn nil\n", "TestLevelDecidesWhatIsAllowed"},
	{"解除した後の依頼は、もう一度尋ねる", permitting, "a.storage.RemovePermission(q)", "a.storage.SetPermission(Permission{q, Denied})", "TestRevokedFileIsAskedAgain"},
	{"解除した後に「許可しない」を選んだら、くり返し尋ねない", permitting, "return p.Question == q }); i >= 0 {", "return p.Question == q }); i >= 0 && permissions[i].Level != Denied {", "TestRevokedFileIsAskedAgain"},
	{"解除を書けなければ、画面に知らせる", permitting, "RemovePermission(q); err != nil {\n\t\treturn err\n", "RemovePermission(q); err != nil {\n\t\treturn nil\n", "TestUnwrittenAnswerKeepsTheQuestion"},
	{"解除したら、一覧を読み直すように知らせる", permitting, "RemovePermission(q); err != nil {\n\t\treturn err\n\t}\n\ta.changed()\n", "RemovePermission(q); err != nil {\n\t\treturn err\n\t}\n", "TestEveryChangeIsNumbered"},
	{"許可を待つ時間が過ぎても、確認を残す", permitting, "\t\tcase <-limit:\n\t\t\treturn ErrUnanswered\n", "\t\tcase <-limit:\n\t\t\ta.waiting = nil\n\t\t\treturn ErrUnanswered\n", "TestQuestionOutlivesTheWait"},
	{"アプリを終えると、許可の待ちも終わる", permitting, "\tclose(a.stopped)\n", "", "TestStoppingEndsTheWait"},
	{"許可を読めなければ、尋ねずに断る", permitting, "\t\treturn nil, fmt.Errorf(\"許可を読めませんでした: %w\", err)\n", "\t\t_, permissions = fmt.Errorf, nil\n", "TestUnreadablePermissionsRefuse"},
	{"答えを書けなければ、確認を残す", permitting, "\tif err := a.storage.SetPermission(p); err != nil {\n\t\treturn err\n\t}\n", "\terr := a.storage.SetPermission(p)\n\tdefer func() { _ = err }()\n", "TestUnwrittenAnswerKeepsTheQuestion"},
	{"許可の変化に、順の番号を付けて知らせる", permitting, "\ta.sequence++\n", "", "TestEveryChangeIsNumbered"},
	{"待つ間に削除したファイルの依頼に、確認を出していると返さない", agents, "\t\t\tif _, err := a.Files.FindFile(id); err != nil {\n\t\t\t\treturn NotExecuted(TargetUnresolved, err.Error())\n\t\t\t}\n", "", "TestDeletedFileHasNoQuestion"},
	{"許可されていない依頼は、実行しない", agents, "\t\t\treturn NotExecuted(AccessDenied, err.Error()+\"。\"+howToAllow)\n", "\t\t\t_ = howToAllow\n", "TestOnlyAllowedRequestsAreExecuted"},
	{"まだ許可していない依頼は、実行しない", agents, "\t\t\treturn Response{State: AwaitingPermission, Done: new(false), Reason: err.Error() + \"。\" + askToAllow}\n", "\t\t\t_ = askToAllow\n", "TestOnlyAllowedRequestsAreExecuted"},
	{"操作ごとに、要る権限で確かめる", agents, "a.Permissions.Check(source, id, operation.needs)", "a.Permissions.Check(source, id, access.ReadOnly)", "TestOnlyAllowedRequestsAreExecuted"},
	{"許可を待つ間に別のファイルを開いても、対象は変わらない", agents, "\treturn operation.run(a, id)\n", "\tif target.Current {\n\t\tid, _ = a.Files.CurrentFile()\n\t}\n\treturn operation.run(a, id)\n", "TestFirstRequestWaitsForThePerson"},
	{"許可は、接続元ごとに分ける", permitting, "answered, err := a.check(Question{source, file}, need)", "answered, err := a.check(Question{Products[0].Source(), file}, need)", "TestPermissionBelongsToTheProductAndTheFile"},
	{"識別子が重なる取り込みは、元のファイルの許可を引き継がない", managing, "f.State != Pending })", "f.State == Present })", "TestImportedCopyHasNoPermission"},
	{"索引を作り直した後の取り込みに、前の許可を付けない", permitting, "\t\treturn nil, permissions[i].Level.allow(need)\n\t}\n", "\t\treturn nil, permissions[i].Level.allow(need)\n\t}\n\tif len(permissions) == 0 {\n\t\treturn nil, nil\n\t}\n", "TestMovedFileHasNoPermissionAfterTheIndexIsLost"},
	{"AI の依頼から、許可を変えられない", agents, "\t\tif err := a.Permissions.Check(source, id, operation.needs)", "\t\tif raise, ok := a.Permissions.(interface{ Set(access.Permission) error }); ok {\n\t\t\traise.Set(access.Permission{Question: access.Question{Source: source, File: id}, Level: access.Editable})\n\t\t}\n\t\tif err := a.Permissions.Check(source, id, operation.needs)", "TestRequestsCannotChangePermissions"},
	{"接続元を確かめられない依頼を、処理に渡さない", receiving, "\t\tout.Encode(greeting{Response: rejected(err)})\n\t\treturn\n", "\t\t_ = rejected\n", "TestUnidentifiedSourceNeverReachesTheApp"},
	{"接続元の確認を、3 秒で打ち切る", receiving, "\tcase <-time.After(identifyLimit):\n\t\treturn \"\", errIdentifyLimit\n", "\tcase <-time.After(20 * identifyLimit):\n\t\treturn \"\", errIdentifyLimit\n", "TestUnidentifiedSourceNeverReachesTheApp"},
	{"同梱の補助プログラムと、場所を比べる", identity, " || strcmp(path, helper) != 0", "", "TestOnlyTheBundledHelperStartedByAProductIsAccepted"},
	{"動かした後にファイルを入れ替えた補助プログラムを断る", identity, " && SecCodeCheckValidity(running, kSecCSDefaultFlags, NULL) == errSecSuccess\n\t\t\t&& SecStaticCodeCreateWithPath((CFURLRef)file, kSecCSDefaultFlags, &bundled) == errSecSuccess) {\n\t\t\tNSDictionary* now = signingInformation(running);\n\t\t\tsame = [now[(id)kSecCodeInfoUnique] isEqual:signingInformation(bundled)[(id)kSecCodeInfoUnique]]", "\n\t\t\t&& SecStaticCodeCreateWithPath((CFURLRef)file, kSecCSDefaultFlags, &bundled) == errSecSuccess) {\n\t\t\tNSDictionary* now = signingInformation(running);\n\t\t\tsame = signingInformation(bundled)", "TestOnlyTheBundledHelperStartedByAProductIsAccepted"},
	{"ライブラリを差し込める補助プログラムを断る", identity, "\t\t\t\t&& ([now[(id)kSecCodeInfoFlags] unsignedIntValue] & kSecCodeSignatureRuntime)", "", "TestOnlyTheBundledHelperStartedByAProductIsAccepted"},
	{"製品の開発元の署名を確かめる", identity, "SecCodeCheckValidity(running, kSecCSDefaultFlags, required) == errSecSuccess;", "SecCodeCheckValidity(running, kSecCSDefaultFlags, NULL) == errSecSuccess;", "TestOnlyTheBundledHelperStartedByAProductIsAccepted"},
	{"署名を確かめられない製品を、外側の製品として通さない", identity, "\t\t\t\t\treturn \"\", ErrUnverified\n", "\t\t\t\t\tcontinue\n", "TestOnlyTheBundledHelperStartedByAProductIsAccepted"},
	{"登録した製品が動かした補助プログラムを受け入れる", identity, "\t\t\t\treturn product.Source(), nil\n", "\t\t\t\treturn \"\", ErrNoProduct\n", "TestHelperStartedByAProductIsAccepted"},
	{"確かめた後に別のプログラムになった相手を断る", receiving, "now != token", "now == (Token{})", "TestSourceIsTheOneThatWasIdentified"},
	{"確かめる前に送られた依頼を断る", receiving, " || request.Value != value", "", "TestSourceIsTheOneThatWasIdentified"},
	{"使い捨ての値を受け取れなければ、実行していないと返す", helper, "return agent.NotExecuted(agent.ConnectBlocked, fmt.Sprintf(\"依頼を送る前に", "return agent.NotExecuted(agent.ResultUnknown, fmt.Sprintf(\"依頼を送る前に", "TestLostGreetingIsNotExecuted"},
	{"固まったアプリの応答を、待ち続けない", helper, "\tconnection.SetDeadline(time.Now().Add(c.Reply))\n", "\tconnection.SetDeadline(time.Now().Add(20 * time.Second))\n", "TestRequestIsNotResentAfterTheConnectionIsLost"},
	{"許可は、同じ組の前の許可を置き換える", catalog, "DO UPDATE SET level = excluded.level", "DO NOTHING", "TestPermissionsSurviveARestart"},
	{"ほかの接続元の許可は、解除しない", catalog, "WHERE source = ? AND file = ?", "WHERE source = ? AND file = ? OR source = 'Q6L2SF6YDW/com.anthropic.claude-code'", "TestRemovedPermissionLeavesTheOthers"},
	{"ほかのファイルの許可は、解除しない", catalog, "WHERE source = ? AND file = ?", "WHERE source = ? AND file = ? OR source = '2DC432GLL2/codex'", "TestRemovedPermissionLeavesTheOthers"},
	{"削除したファイルの許可を、戻したときのために残す", catalog, "\t\tfor _, b := range bodies {\n\t\t\t_, err := tx.Exec(", "\t\tfor _, b := range bodies {\n\t\t\tif state == workspace.Missing {\n\t\t\t\ttx.Exec(\"DELETE FROM permissions WHERE file = ?\", b.ID)\n\t\t\t}\n\t\t\t_, err := tx.Exec(", "TestDeletedFileReturnsFromTheTrash"},
	{"索引にないファイルを許可できない", catalog, "\tfile   TEXT NOT NULL REFERENCES files,\n\tlevel", "\tfile   TEXT NOT NULL,\n\tlevel", "TestOnlyKnownFilesAndLevelsArePermitted"},
	{"ない段階で許可できない", catalog, " CHECK (level IN ('denied', 'readOnly', 'editable'))", "", "TestOnlyKnownFilesAndLevelsArePermitted"},
	{"前の版の索引に、許可の表を足す", catalog, "\t\tfor _, upgrade := range upgrades[version:] {", "\t\tif version == 1 {\n\t\t\tversion = 2\n\t\t}\n\t\tfor _, upgrade := range upgrades[version:] {", "TestNestedFoldersMoveToTheirProject"},
	{"前の版で作った、フォルダの中のフォルダを、中のファイルと一緒に残す", catalog, "ALTER TABLE folders DROP COLUMN parent;", "UPDATE files SET folder = NULL WHERE folder IN (SELECT id FROM folders WHERE parent NOT NULL);\nDELETE FROM folders WHERE parent NOT NULL;\nALTER TABLE folders DROP COLUMN parent;", "TestNestedFoldersMoveToTheirProject"},
	{"前の版で中にフォルダがあった、空のフォルダを削除できる", catalog, "ALTER TABLE folders DROP COLUMN parent;\n", "", "TestNestedFoldersMoveToTheirProject"},
	{"索引の形と版の番号を、一緒に変える", catalog, "ALTER TABLE folders DROP COLUMN parent;\n", "ALTER TABLE folders DROP COLUMN parent;\nCOMMIT; BEGIN;\n", "TestInterruptedUpgradeLeavesOneVersion"},
	{"索引の形を変え終えられなければ、途中までの変更を残さない", catalog, "tx.Exec(upgrade)", "tx.Exec(upgrade + \"COMMIT; BEGIN;\")", "TestRefusedStartChangesNothing"},
	{"画面には、一覧にあるファイルの許可だけを出す", permitted, "\tif file < 0 || product < 0 {\n\t\treturn to\n\t}\n", "\tif product < 0 {\n\t\treturn to\n\t}\n\tfile = max(file, 0)\n", "TestScreenShowsAndChangesPermissions"},
	{"確認の場所に、プロジェクトの名前も渡す", pointing, "[]string{projects[folder.Project], folder.Name}", "[]string{folder.Name}", "TestQuestionShowsWhereTheFileIs"},
	{"確認の場所を、プロジェクトから順に並べる", pointing, "[]string{projects[folder.Project], folder.Name}", "[]string{folder.Name, projects[folder.Project]}", "TestQuestionShowsWhereTheFileIs"},
	{"置き先のないファイルの確認には、場所を渡さない", pointing, "map[FolderID][]string{}\n", "map[FolderID][]string{\"\": {}}\n", "TestQuestionShowsWhereTheFileIs"},
	{"フォルダの名前を変えたら、出ている確認の場所も変える", pointing, "func (i Index) Places() map[FolderID][]string {\n", "var firstNames = map[FolderID]string{}\n\nfunc (i Index) Places() map[FolderID][]string {\n\tfor n, named := range i.Folders {\n\t\tif name, known := firstNames[named.ID]; known {\n\t\t\ti.Folders[n].Name = name\n\t\t}\n\t\tfirstNames[named.ID] = i.Folders[n].Name\n\t}\n", "TestQuestionShowsWhereTheFileIs"},
	{"プロジェクトの名前を変えたら、出ている確認の場所も変える", pointing, "func (i Index) Places() map[FolderID][]string {\n", "var firstNames = map[ProjectID]string{}\n\nfunc (i Index) Places() map[FolderID][]string {\n\tfor n, named := range i.Projects {\n\t\tif name, known := firstNames[named.ID]; known {\n\t\t\ti.Projects[n].Name = name\n\t\t}\n\t\tfirstNames[named.ID] = i.Projects[n].Name\n\t}\n", "TestQuestionShowsWhereTheFileIs"},
	{"ファイルを移したら、出ている確認の場所も変える", permitted, "func (a *Access) Permissions() (Permissions, error) {\n", `var first = map[document.FileID][]string{}

func (a *Access) Permissions() (result Permissions, err error) {
	defer func() {
		for i, q := range result.Questions {
			if _, seen := first[q.File.ID]; !seen {
				first[q.File.ID] = q.Place
			}
			result.Questions[i].Place = first[q.File.ID]
		}
	}()
`, "TestQuestionShowsWhereTheFileIs"},
	{"名前の中の / で、確認の場所を分けない", accessText, "place ?? [", "place?.flatMap((name) => name.split(\"/\")) ?? [", "確認には、プロジェクトとフォルダの名前を順に出し、置き先がなければ、わからないと出す"},
	{"置き先のないファイルの確認に、場所がわからないと出す", accessText, "?? [\"置き場所のわからないファイルです。\"]", "?? []", "確認には、プロジェクトとフォルダの名前を順に出し、置き先がなければ、わからないと出す"},
	{"同じ名前のファイルを、場所を付けて読み上げる", accessText, "（${placeNames(permission).join(\"、\")}）", "", "一覧の操作の名前には、ファイルの名前と場所を入れる"},
	{"続けて押した 2 回目で、次の行を解除しない", accessText, "detail < 2", "detail < 3", "「解除」は、続けて押した 2 回目から受け付けない"},
	{"キーボードで押した「解除」を受け付ける", accessText, "detail < 2", "detail === 1", "「解除」は、続けて押した 2 回目から受け付けない"},
	{"許可がなくなったら、「許可しました」を消す", accessText, " && permission.level in granted", "", "「許可しました」は、いまの許可から出す"},
	{"「許可しました」に、答えた組の許可を出す", accessText, "permission.source === answered?.source && ", "", "「許可しました」は、いまの許可から出す"},
	{"編集画面の件数は、開いているファイルだけを数える", accessText, "permission.file.id === fileId && ", "", "編集画面には、開いているファイルを使える AI の件数と、できることを出す"},
	{"出たばかりの確認は、答えを受け付けない", accessText, "setTimeout(ready, 500)", "setTimeout(ready, 0)", "確認が出てから 0.5 秒は、答えを受け付けない"},
	{"一覧で名前を変えたら、許可の一覧を読み直す", saveLabels, "[changes, ...files", "[...files", "索引を読み直す合図は、一覧での変更か、ファイルの保存が終わると変わる"},
	{"名前を索引に書き終えたら、許可の一覧を読み直す", saveLabels, "${document.id} ${saved}", "${document.id}", "索引を読み直す合図は、一覧での変更か、ファイルの保存が終わると変わる"},
	{"索引に書く前の編集では、許可の一覧を読み直さない", saveLabels, "({ document, saved }) => `${document.id} ${saved}`", "({ document, revision }) => `${document.id} ${revision}`", "索引を読み直す合図は、一覧での変更か、ファイルの保存が終わると変わる"},
	{"許可しない組にも、言葉を付ける", accessText, "granted[level] ?? \"許可しない\"", "granted[level] ?? level", "できることは、3 つの言葉のどれかで出す"},
}

var frontendTests = []string{"frontend/sync", "frontend/render", "frontend/editor", "frontend/files"}

var (
	goTest   = regexp.MustCompile(`(?m)^func (Test(?:[^\p{Ll}(][^(]*)?)\([^ ()]* ?\*testing\.T\)`)
	nodeTest = regexp.MustCompile(`(?m)^(?:not )?ok \d+ - (.+?)(?: # .+)?$`)
	toTAP    = strings.NewReplacer(`\`, `\\`, "#", `\#`, "\b", `\\b`, "\f", `\\f`, "\t", `\\t`, "\n", `\\n`, "\r", `\\r`, "\v", `\\v`)
	fromTAP  = strings.NewReplacer(`\\`, `\`, `\#`, "#")
)

func findTests(t *testing.T) map[string]string {
	t.Helper()
	found := map[string]string{}
	roots := []string{"."}
	for _, folder := range frontendTests {
		roots = append(roots, filepath.Join("..", folder))
	}
	for _, root := range roots {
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

// 壊したコードが書く記録の行は、「--- FAIL: 試験の名前 (秒数)」のどこにでも割り込む。
var logLine = regexp.MustCompile(`\d{4}/\d\d/\d\d \d\d:\d\d:\d\d .*\n`)

func failed(test, output string) bool {
	return regexp.MustCompile(`(?m)^\s*--- FAIL: ` + test + ` `).MatchString(logLine.ReplaceAllString(output, ""))
}

func TestFailureIsFoundAmongLogs(t *testing.T) {
	const line, record = "--- FAIL: TestCopy (0.26s)\n", "2026/12/26 02:55:11 コピーを作れません\n"
	for at := range len(line) + 1 {
		if output := record + line[:at] + record + record + line[at:]; !failed("TestCopy", output) {
			t.Errorf("記録の行が割り込むと、失敗を見つけない。直し方: internal/breakages_test.go の logLine で、記録の行を取り除いてから探す\n%s", output)
		}
	}
	for _, output := range []string{
		"--- FAIL: TestCopyTwice (0.26s)\n",
		"--- PASS: TestCopy (0.26s)\n--- FAIL: TestOther (0.01s)\n",
		"# aigaki/internal\n./copy.go:1:1: syntax error\nFAIL\taigaki/internal [build failed]\n",
		"panic: test timed out after 1m0s\n\trunning tests:\n\t\tTestCopy (1m0s)\nFAIL\taigaki/internal\t60.1s\n",
	} {
		if failed("TestCopy", output) {
			t.Errorf("試験 TestCopy が失敗していないのに、壊れを見つけたとみなす\n%s", output)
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
			var detected bool
			if strings.HasSuffix(path, ".ts") {
				output = runBrokenNode(t, path, b.file, broken)
				detected = regexp.MustCompile(`(?m)^not ok \d+ - ` + regexp.QuoteMeta(toTAP.Replace(b.test)) + `$`).MatchString(output)
			} else {
				output = runGo(t, path, b, broken)
				detected = failed(b.test, output)
			}
			if b.stoppedBySQL(output) {
				t.Fatalf("「%s」を壊した SQL が、一覧を比べる前にエラーで止まった。%s\n%s", b.behavior, indexChangeFix, output)
			}
			if detected {
				return
			}
			if strings.Contains(output, "\nok ") || strings.HasPrefix(output, "ok ") {
				if b.widens() {
					t.Fatalf("「%s」の SQL の条件を広げても、試験「%s」が通った。見本に行が足りないか、条件が広がっていない。%s\n壊し方:\n%s\n↓\n%s", b.behavior, b.test, indexChangeFix, b.from, b.to)
				}
				t.Fatalf("%s の「%s」を壊しても、試験「%s」が通った。試験がこの動きを確かめていない。直し方: 壊れたときに変わる値（位置、中身、番号、順番、回数など）を %s の試験で比べる。この行を消したり、書き換えを変えたりして通さない\n壊し方:\n%s\n↓\n%s",
					b.file, b.behavior, b.test, path, b.from, b.to)
			}
			t.Fatalf("「%s」を壊した %s で、試験「%s」が判定まで進まなかった。直し方: コンパイルでき、止まらずに終わる書き換えに、internal/breakages_test.go の行を直す\n%s", b.behavior, b.file, b.test, output)
		})
	}
}

func TestPastSaveMistakesExplainTheFix(t *testing.T) {
	tests := findTests(t)
	for behavior, fix := range map[string]string{
		"本体に入っている版を、最後に成功した保存から決めない":         "直し方: 本体に入っている版を、最後に成功した保存から決めない。",
		"CRC が 0 の項目も、中身の CRC を確かめる":         "直し方: ZIP の中身は、internal/infrastructure/designfile/read.go の archive.content か archive.copy で読む。",
		"閉じる前の番号の変更は、開き直した後に通らない":            "直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。",
		"保存せずに終了を選ぶ前の番号の変更は、開き直した後に通らない":     "直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。",
		"別名で保存する前の番号の変更は、元のファイルを開き直した後に通らない": "直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。",
		"失敗を返した処理は、開いているファイルの並びを変えない":        "先に閉じるなら、失敗したときに、session.Close が返す関数で元の位置に戻す。",
		"入力欄の取り消しで、execCommand を直接呼ばない":      "直し方: 入力欄の取り消しとやり直しは、frontend/sync/commands.ts の undoInField(command, document) を呼ぶ",
	} {
		t.Run(behavior, func(t *testing.T) {
			t.Parallel()
			i := slices.IndexFunc(breakages, func(b breakage) bool { return b.behavior == behavior })
			if i < 0 {
				t.Fatalf("breakages に「%s」がない。直し方: 行の説明を変えたなら、この試験も変える", behavior)
			}
			b := breakages[i]
			path, broken := tests[b.test], b.apply(t)
			var output string
			if strings.HasSuffix(path, ".ts") {
				output = runBrokenNode(t, path, b.file, broken)
			} else {
				output = runGo(t, path, b, broken)
			}
			if !strings.Contains(output, fix) {
				t.Errorf("「%s」を壊したときの出力に「%s」がない。直し方: %s が失敗したら、この文を出す\n%s", behavior, fix, b.test, output)
			}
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
	for _, folder := range frontendTests {
		if err := os.CopyFS(filepath.Join(dir, folder), os.DirFS(filepath.Join("..", folder))); err != nil {
			t.Fatal(err)
		}
	}
	write(t, filepath.Join(dir, file), broken)
	for _, name := range []string{"node_modules", "bindings", "fonts"} {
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
