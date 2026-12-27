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
	layering   = "internal/domain/document/layers.go"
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
	arranging  = "internal/adapter/screen/layers.go"
	paging     = "internal/adapter/screen/pages.go"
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
	pictures   = "internal/usecase/workspace/images.go"
	taking     = "internal/adapter/screen/images.go"
	measuring  = "internal/infrastructure/appfolder/image.go"
	appFolder  = "internal/infrastructure/appfolder/folder.go"
	systemFont = "internal/infrastructure/fonts/fonts.go"
	coreText   = "internal/infrastructure/fonts/coretext.go"
	catalog    = "internal/infrastructure/appfolder/catalog.go"
	failures   = "internal/infrastructure/appfolder/failure_test.go"
	follow     = "frontend/sync/follow.ts"
	saveLabels = "frontend/sync/saves.ts"
	scene      = "frontend/render/scene.ts"
	painter    = "frontend/render/painter.ts"
	holding    = "frontend/render/images.ts"
	commands   = "frontend/sync/commands.ts"
	edits      = "frontend/sync/editing.ts"
	thumbnail  = "frontend/render/thumbnail.ts"
	pixels     = "frontend/render/pixels.ts"
	lettering  = "frontend/render/paragraph.ts"
	fonts      = "frontend/render/fonts.ts"
	texts      = "frontend/editor/tools/texts.ts"
	caret      = "frontend/editor/canvas/caret.ts"
	typing     = "frontend/editor/canvas/typing.ts"
	writing    = "frontend/editor/canvas/useTyping.ts"
	faces      = "frontend/editor/panels/faces.ts"
	choosing   = "frontend/editor/panels/choosing.ts"
	fileList   = "frontend/files/library.ts"
	switching  = "frontend/files/switching.ts"
	moving     = "frontend/files/moving.ts"
	webgl      = "frontend/render/webgl.ts"
	canvas     = "frontend/editor/canvas/Canvas.tsx"
	stage      = "frontend/editor/canvas/stage.ts"
	view       = "frontend/editor/canvas/view.ts"
	viewer     = "frontend/editor/canvas/viewer.ts"
	remembered = "frontend/editor/canvas/remembered.ts"
	editor     = "frontend/editor/EditorScreen.tsx"
	frames     = "frontend/editor/tools/frames.ts"
	labels     = "frontend/editor/tools/Frames.tsx"
	selecting  = "frontend/editor/tools/selection.ts"
	gestures   = "frontend/editor/tools/gestures.ts"
	aligning   = "frontend/editor/tools/alignment.ts"
	spots      = "frontend/editor/tools/pictures.ts"
	shapes     = "frontend/editor/tools/shapes.ts"
	values     = "frontend/editor/panels/values.ts"
	pages      = "frontend/editor/panels/pages.ts"
	hues       = "frontend/editor/panels/color.ts"
	picker     = "frontend/editor/panels/picker.ts"
	sections   = "frontend/editor/panels/sections.ts"
	layerList  = "frontend/editor/panels/layers.ts"
	grabbing   = "frontend/editor/panels/grab.ts"
	scrolling  = "frontend/editor/panels/scroll.ts"
	zooming    = "frontend/editor/canvas/zooming.ts"
	changes    = "internal/file_changes_test.go"
	builders   = "internal/dependencies_test.go"
	bundled    = "internal/bundled_libraries_test.go"
	parts      = "internal/breakage_parts_test.go"
	singleRead = "internal/single_read_test.go"
	strictRead = "internal/strict_input_test.go"
	pointing   = "internal/usecase/workspace/target.go"
	agents     = "internal/adapter/agent/agent.go"
	helper     = "internal/infrastructure/agentsocket/client.go"
	receiving  = "internal/infrastructure/agentsocket/server.go"
	windowing  = "internal/infrastructure/wails/app.go"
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
	{"不透明度は 100 を超えられない", check, "opacity <= 100", "true", "TestShapesAcceptOnlyValuesInRange"},
	{"不透明度は 0 より小さくできない", check, "opacity >= 0", "true", "TestShapesAcceptOnlyValuesInRange"},
	{"線の太さは 0 より小さくできない", check, " || stroke.Width < 0", "", "TestShapesAcceptOnlyValuesInRange"},
	{"太さ 0 の線を持てる", check, "stroke.Width < 0", "stroke.Width <= 0", "TestShapesAcceptOnlyValuesInRange"},
	{"直線の線と不透明度も確かめる", check, "return c.look(nil, &content.Stroke, content.Opacity)", "return nil", "TestShapesAcceptOnlyValuesInRange"},
	{"角の数は 3 より少なくできない", check, "content.Sides < 3", "content.Sides < 0", "TestShapesAcceptOnlyValuesInRange"},
	{"角の数は 60 より多くできない", check, " || content.Sides > 60", "", "TestShapesAcceptOnlyValuesInRange"},
	{"参照は操作が 1 つ終わるたびに確かめる", apply, "check(next.tables)\n		if err != nil {", "check(next.tables)\n		if err != nil && i == len(operations)-1 {", "TestLinkedFrameIsDeletedTogetherWithItsLinks"},
	{"祖先がロック中なら変更できない", operations, "id = d.places[id].element {", "id = \"\" {", "TestLockedElementsCannotBeEdited"},
	{"ロック中の子孫があれば削除できない", operations, "		if d.elements[id].Locked {\n			return ErrLocked\n		}\n	}\n	if err := d.remove", "		_ = id\n	}\n	if err := d.remove", "TestLockedElementsCannotBeEdited"},
	{"移動は指定した順番に入る", operations, "slices.Insert(*siblings, index, id)", "slices.Insert(*siblings, 0, id)", "TestMoveReordersFromBackToFront"},
	{"文字、画像、置いた部品は、子を持てない", check, "len(row.Children) > 0 && !isGroup", "false && !isGroup", "TestInvalidOperationsAreRefused"},
	{"長方形は、子を持てる", contents, "case Frame, Rectangle, Ellipse, Polygon:", "case Frame, Ellipse, Polygon:", "TestMovingToAnotherParentKeepsThePosition"},
	{"楕円は、子を持てる", contents, "case Frame, Rectangle, Ellipse, Polygon:", "case Frame, Rectangle, Polygon:", "TestShapesAndGroupsAreCopiedAndDeletedWithTheirChildren"},
	{"多角形は、子を持てる", contents, "case Frame, Rectangle, Ellipse, Polygon:", "case Frame, Rectangle, Ellipse:", "TestShapesAndGroupsAreCopiedAndDeletedWithTheirChildren"},
	{"直線は、子を持てない", contents, "case Frame, Rectangle, Ellipse, Polygon:", "case Frame, Rectangle, Ellipse, Polygon, Line:", "TestInvalidOperationsAreRefused"},
	{"直線の中へ移す依頼を断る", contents, "case Frame, Rectangle, Ellipse, Polygon:", "case Frame, Rectangle, Ellipse, Polygon, Line:", "TestOnlyFramesAndShapesWithAreaTakeMovedElements"},
	{"親を移っても、横の位置が変わらない", layering, "rebased(row.X, from[i].x, to.x)", "row.X", "TestMovingToAnotherParentKeepsThePosition"},
	{"親を移っても、縦の位置が変わらない", layering, "rebased(row.Y, from[i].y, to.y)", "row.Y", "TestMovingToAnotherParentKeepsThePosition"},
	{"位置は、離れた祖先まで足して求める", layering, "d.elements[id] != nil; id = d.places[id].element {", "id == parent.element && d.elements[id] != nil; id = d.places[id].element {", "TestMovingToAnotherParentKeepsThePosition"},
	{"同じ親の中で動かした要素の位置を、計算し直さない", layering, "	if from == to {\n		return value\n	}\n", "", "TestMovingToAnotherParentKeepsThePosition"},
	{"まとめて移した要素は、渡した順に並ぶ", layering, "d.insert(parent, index+i, id)", "d.insert(parent, index+i*0, id)", "TestMovingToAnotherParentKeepsThePosition"},
	{"グループにして解除すると、小数の位置も元の値に戻る", layering, "math.Round(value*1e6) / 1e6", "value", "TestGroupingKeepsPositionsAndUngroupingRestoresTheDocument"},
	{"グループは、一番手前の要素の所に置く", layering, "front := ids[len(ids)-1]", "front := ids[0]", "TestGroupIsPlacedInTheNearestParentOfAllElements"},
	{"親が違う要素のグループを、一方のフレームの中に入れない", layering, "holds[parent] < len(ids)", "holds[parent] == 0", "TestGroupIsPlacedInTheNearestParentOfAllElements"},
	{"グループの左上は、中の要素の左上に合わせる", layering, "corner = point{min(corner.x, at.x), min(corner.y, at.y)}", "corner = at", "TestGroupIsPlacedInTheNearestParentOfAllElements"},
	{"グループの横の位置に、足し引きの誤差を残さない", layering, "X: tidy(corner.x - base.x)", "X: corner.x - base.x", "TestGroupIsPlacedInTheNearestParentOfAllElements"},
	{"グループの縦の位置に、足し引きの誤差を残さない", layering, "Y: tidy(corner.y - base.y)", "Y: corner.y - base.y", "TestGroupIsPlacedInTheNearestParentOfAllElements"},
	{"入れ子のグループを一度に解除しても、元の文書を変えない", layering, "d.places = maps.Clone(d.places)", "_ = maps.Clone(d.places)", "TestUngroupingNestedGroupsAtOnce"},
	{"入れ子のグループを、一度に解除できる", layering, "d.places[child] = parent", "d.places[child] = d.places[parent.element]", "TestUngroupingNestedGroupsAtOnce"},
	{"解除した中の要素は、グループがあった順番に入る", layering, "d.origin(parent), slices.Index(*siblings, id))", "d.origin(parent), slices.Index(*siblings, id)*0)", "TestUngroupingPutsTheContentsInItsPlace"},
	{"非表示のグループを解除しても、中の要素が現れない", layering, "row.Hidden = row.Hidden || group.Hidden", "_ = row.Hidden", "TestUngroupingPutsTheContentsInItsPlace"},
	{"手前へ動かすと、1 つ手前の要素と入れ替わる", layering, "		if op.Forward {\n			slices.Reverse(*siblings)\n		}\n		for i", "		for i", "TestStepMovesOnePlaceInEachParent"},
	{"選んだ要素どうしは、追い越さない", layering, " && !moving[back] {", " && back != \"\" {", "TestStepMovesOnePlaceInEachParent"},
	{"使用中の識別子では、グループを作れない", layering, "	if d.elements[op.As] != nil {\n		return ErrDuplicateID\n	}\n", "", "TestLayerOperationsRefuseInvalidTargets"},
	{"グループでない要素は解除できない", layering, "			return ErrType\n", "			continue\n", "TestLayerOperationsRefuseInvalidTargets"},
	{"ロック中の要素は、順番を変えられない", layering, "	for _, id := range op.IDs {\n		if err := d.writable(id); err != nil {\n			return err\n		}\n		moving[id]", "	for _, id := range op.IDs {\n		if err := d.writable(id); err != nil && err != ErrLocked {\n			return err\n		}\n		moving[id]", "TestLayerOperationsRefuseLockedElements"},
	{"中にロック中の要素があるグループは、解除できない", layering, "		if err := d.writable(id); err != nil {\n			return err\n		}\n		from[i]", "		if err := d.writable(id); err != nil && d.elements[id] == nil {\n			return err\n		}\n		from[i]", "TestLayerOperationsRefuseLockedElements"},
	{"長方形を複製し、削除すると、中の要素も一緒になる", operations, "		ids = append(ids, d.elements[ids[i]].Children...)\n", "		if _, shape := d.elements[ids[i]].Content.(Rectangle); !shape {\n			ids = append(ids, d.elements[ids[i]].Children...)\n		}\n", "TestShapesAndGroupsAreCopiedAndDeletedWithTheirChildren"},
	{"グループを複製し、削除すると、中の要素も一緒になる", operations, "		ids = append(ids, d.elements[ids[i]].Children...)\n", "		if _, shape := d.elements[ids[i]].Content.(Group); !shape {\n			ids = append(ids, d.elements[ids[i]].Children...)\n		}\n", "TestShapesAndGroupsAreCopiedAndDeletedWithTheirChildren"},
	{"複製の中の遷移は、複製の中を指す", operations, "link.Frame = frame\n", "_ = frame\n", "TestDuplicateRenewsIDsAndRetargetsInnerLinks"},
	{"複製は、右へずらす量だけずれる", operations, "d.elements[as].X += op.DX", "_ = op.DX", "TestElementsDuplicatedTogetherPointToEachOther"},
	{"複製は、下へずらす量だけずれる", operations, "d.elements[as].Y += op.DY", "_ = op.DY", "TestElementsDuplicatedTogetherPointToEachOther"},
	{"一緒に複製した要素の行き先は、複製のほうになる", operations, "\tmaps.Copy(copies, op.As)\n\td.copyAs(copies)\n", "\tfor id, as := range op.As {\n\t\town := map[ElementID]ElementID{}\n\t\tfor _, inside := range d.subtree(id) {\n\t\t\town[inside] = copies[inside]\n\t\t}\n\t\town[id] = as\n\t\td.copyAs(own)\n\t}\n", "TestElementsDuplicatedTogetherPointToEachOther"},
	{"たどれない要素がある文書は開けない", check, "len(c.places) != len(c.elements)", "false", "TestNewRefusesBrokenDocuments"},
	{"ページの順番に、空の識別子を入れられない", check, "		if id == \"\" {\n			return fmt.Errorf(\"ページの識別子: %w\", ErrValue)\n		}\n", "", "TestNewRefusesBrokenDocuments"},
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
			_, move := operation.(document.MoveElements)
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
	{"画像を置くのを取り消すと、足した画像の行も戻す", patch, "put(t.assets, p.assets, forward)", "put(t.assets, p.assets, true)", "TestRandomEditsStaySoundAndReversible"},

	{"画面は、変わったファイルを fileId で受け取る", screen, "`json:\"fileId\"`", "`json:\"fileID\"`", "TestScreenReceivesDocumentsAndChangesAsJSON"},

	{"画面は、ページを決めた順番で受け取る", drawn, "to.Pages = append(to.Pages, Page{id, page.Name, string(page.Mode), page.Children})", "to.Pages = append([]Page{{id, page.Name, string(page.Mode), page.Children}}, to.Pages...)", "TestScreenReceivesEverythingItDraws"},

	{"要らなくなった一覧の見た目のために、画像を復号しない", thumbnail, "wanted() ? draw(engine, snapshot, box, wanted) : undefined", "draw(engine, snapshot, box, () => true)", "順番を待つ間に要らなくなった一覧の見た目は、画像を復号せずに飛ばす"},
	{"一覧の見た目は、最初のページを描く", thumbnail, "document.pages?.[0]", "document.pages?.at(-1)", "一覧の見た目は、最初のページの全体を、枠に収まる大きさに縮めて描く"},
	{"一覧の見た目は、ページの全体を枠に収める", thumbnail, "box.width / content.width, ", "", "一覧の見た目は、最初のページの全体を、枠に収まる大きさに縮めて描く"},
	{"読む権限がないことを、開けない理由に出す", fileList, "(error.cause === \"permission\"", "(error.cause === \"\"", "開けない理由を、読む権限がないときと、そのほかに分けて書く"},
	{"確定した値がまだ届いていないことを、開けない理由に出す", fileList, "cause === \"draft\"", "cause === \"\"", "確定した値がまだ届いていないために開けないときは、待てば開けることを書く"},
	{"権限がないことを、取り込めない理由に出す", fileList, "if (cause === \"permission\") return", "if (cause === \"\") return", "取り込めない理由を、権限がないとき、空きがないとき、そのほかに分けて書く"},
	{"空きがないことを、取り込めない理由に出す", fileList, "cause === \"space\" ? failureReason({ reason: cause }) : BROKEN", "BROKEN", "取り込めない理由を、権限がないとき、空きがないとき、そのほかに分けて書く"},
	{"前のファイルを閉じてから、編集画面に移る", switching, "await closeOthers(id).then(", "void turn.show(id);\n    await closeOthers(id).then(", "選んだファイルを開き、前のファイルを閉じてから、編集画面に移る"},
	{"前のファイルを保存できなければ、編集画面に移らない", switching, "        if (unconfirmed(error)) throw error;\n", "        if (unconfirmed(error)) throw error;\n        void turn.show(id);\n", "前のファイルを保存できなければ、編集画面に移らない"},
	{"確定した値がまだ届いていないことを、開いた人に返す", switching, "        if (unconfirmed(error)) throw error;\n", "        void error;\n", "確定した値がまだ届いていなければ、編集画面に移らず、失敗を返す"},
	{"別名で保存したら、ほかのファイルを保存できなくても、編集画面に移る", switching, "await closeOthers(copy).catch(ignore);\n        await turn.show(copy)", "await closeOthers(copy).then(() => turn.show(copy))", "別名で保存したら、ほかのファイルを保存できなくても、新しいファイルの編集画面に移る"},
	{"編集画面を離れる前に、確定を待つ", switching, "      await confirm();\n", "      confirm().catch(ignore);\n", "編集画面を離れる前に確定を待ち、断られたら離れない。離れた後は、前の編集画面を待たない"},
	{"ファイル一覧へ戻る前に、確定を待つ", "frontend/App.tsx", "void leaveFor({ name: \"files\" }).catch(ignore)", "setScreen({ name: \"files\" })", "画面を替える操作は、どれも確定を待つ"},
	{"AI接続の画面を開く前に、確定を待つ", "frontend/App.tsx", "void leaveFor({ name: \"access\" }).then(() => setAllowed(undefined), ignore)", "setScreen({ name: \"access\" })", "画面を替える操作は、どれも確定を待つ"},
	{"ほかのファイルを開く前に、確定を待つ", "frontend/App.tsx", "show({ name: \"editor\", fileId })", "(async () => setScreen({ name: \"editor\", fileId }))()", "画面を替える操作は、どれも確定を待つ"},
	{"ほかのファイルの保存失敗から「編集に戻る」前に、確定を待つ", "frontend/App.tsx", "leaveFor({ name: \"editor\", fileId })", "(async () => setScreen({ name: \"editor\", fileId }))()", "画面を替える操作は、どれも確定を待つ"},
	{"「<」で一覧へ戻るときは、押した順を覚えてから、確定を待つ", editor, "onClick={onBack}", "onClick={() => edits.finish().then(onBack, ignore)}", "編集画面の「<」は、先に確定を待たずに、画面を替える操作へつなぐ"},
	{"離れた後は、前の編集画面の確定を待たない", switching, "      return () => {\n        confirm = nothingHeld;\n      };\n", "      return () => {};\n", "編集画面を離れる前に確定を待ち、断られたら離れない。離れた後は、前の編集画面を待たない"},
	{"ファイルを開く途中で押した画面を、開き終わっても替えない", switching, "run(turn).finally(", "run({ chosen: () => true, show: (id) => choose().show(id) }).finally(", "画面を替える操作が重なったら、最後に受け付けた方の画面を残す"},
	{"受け付けなかった操作は、後から押したものに数えない", switching, "    if (accepted?.chosen()) return;\n    const turn = choose();\n", "    const taken = accepted?.chosen();\n    const turn = choose();\n    if (taken) return;\n", "画面を替える操作が重なったら、最後に受け付けた方の画面を残す"},
	{"開く途中で別の画面を選んだ後に押したファイルを、捨てない", switching, "if (accepted?.chosen()) return;", "if (accepted) return;", "開く途中で別の画面を選んだ後は、次に押した 1 つを待たせてから開く"},
	{"待たせている操作があれば、次の操作を受け付けない", switching, "    accepted = turn;\n    while", "    while", "開く途中で別の画面を選んだ後は、次に押した 1 つを待たせてから開く"},
	{"待つ間に別の画面を選んだら、待たせた操作をやめる", switching, "if (turn.chosen()) await start(run, turn);", "await start(run, turn);", "開く途中で別の画面を選んだ後は、次に押した 1 つを待たせてから開く"},
	{"確定を待つ間に押した、後の方の画面を残す", switching, "        if (!chosen()) throw new Error(\"後から押した画面を残しました\");\n", "", "画面を替える操作が重なったら、最後に受け付けた方の画面を残す"},
	{"ファイルを開く途中で別の画面を選んだら、ほかのファイルを閉じない", switching, "    if (!turn.chosen()) return;\n", "", "開く途中で別の画面を選んだら、ほかのファイルを閉じず、現在のファイルも替えない"},
	{"前のファイルを閉じる途中で別の画面を選んだら、現在のファイルを替えない", switching, "turn.show(id).then(() => show(id)).catch(ignore)", "turn.show(id).catch(ignore).then(() => show(id))", "開く途中で別の画面を選んだら、ほかのファイルを閉じず、現在のファイルも替えない"},
	{"選んだファイルに移ったら、現在のファイルにする", switching, "turn.show(id).then(() => show(id)).catch(ignore)", "turn.show(id).catch(ignore)", "選んだファイルを開き、前のファイルを閉じてから、編集画面に移る"},
	{"表示中のファイルの「編集に戻る」は、待っている一覧への移動を取りやめる", switching, "stay: async () => void choose()", "stay: async () => {}", "一覧へ戻るのを待つ間に、表示中のファイルの「編集に戻る」を選ぶと、編集画面に残る"},
	{"「編集に戻る」は、画面が替わるまで、現在のファイルを替えない", switching, "  await edit(id);\n  await show(id);\n", "  await show(id);\n  await edit(id);\n", "「編集に戻る」は、終了をすぐに取りやめ、画面が替わってから現在のファイルを替える。断られたら替えない"},
	{"「編集に戻る」は、確定を待たずに、終了を取りやめる", switching, "  keepEditing().catch(ignore);\n  await edit(id);\n", "  await edit(id);\n  keepEditing().catch(ignore);\n", "「編集に戻る」は、終了をすぐに取りやめ、画面が替わってから現在のファイルを替える。断られたら替えない"},
	{"「編集に戻る」で画面が替わったら、現在のファイルを替える", switching, "  await show(id);\n", "", "「編集に戻る」は、終了をすぐに取りやめ、画面が替わってから現在のファイルを替える。断られたら替えない"},
	{"ファイルを作るか開く間は、次の操作を受け付けない", switching, "    if (accepted?.chosen()) return;\n", "", "ファイルを作るか開く間は、次の操作を受け付けない"},
	{"ファイルを開けなかった後も、次の操作を受け付ける", switching, "run(turn).finally(", "run(turn).then(", "ファイルを開けなければ、失敗を返し、次の操作を受け付ける"},
	{"別名で保存する処理は、開く処理を待つ", switching, "    while (running) await running;\n    await start(run, choose());", "    await start(run, choose());", "別名で保存する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない"},
	{"入力欄に入力中の取り消しは、入力欄に行う", commands, "  if (isTyping(focused)) return \"text\";\n", "", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"入力欄の外での取り消しは、ファイルに行う", commands, "covered ? undefined : \"file\"", "covered ? undefined : \"text\"", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"ダイアログが出ている間は、ファイルを取り消さない", commands, "covered ? undefined : \"file\"", "\"file\"", "画面の上にダイアログが出ている間は、ファイルを取り消さない。ダイアログの入力欄は取り消す"},
	{"ダイアログの入力欄に入力中の取り消しは、入力欄に行う", commands, "isTyping(focused)) return", "isTyping(focused) && !covered) return", "画面の上にダイアログが出ている間は、ファイルを取り消さない。ダイアログの入力欄は取り消す"},
	{"ラジオボタンを選んでいるときの取り消しは、ファイルに行う", commands, ":not([type=radio])", "", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"入力欄の取り消しは、別の欄の入力を戻さない", commands, "    else event.preventDefault();\n", "", "入力欄の取り消しとやり直しは、いまの欄の入力だけを戻す"},
	{"入力欄の取り消しは、いまの欄の入力を戻す", commands, "if (event.target === focused) done = true;\n    else event", "event", "入力欄の取り消しとやり直しは、いまの欄の入力だけを戻す"},
	{"別の欄で止めた取り消しを、履歴に戻す", commands, "  if (page.execCommand(command) && !done) page.execCommand(command === \"undo\" ? \"redo\" : \"undo\");\n", "  page.execCommand(command);\n", "別の欄で取り消しかやり直しを止めても、もとの欄に戻れば、入力した順に取り消してやり直せる"},
	{"画面から外した欄の取り消しも、履歴に戻す", commands, "  let done = false;\n  const refuseOthers = (event: Event) => {\n    if (event.target === focused) done = true;\n    else event", "  let done = true;\n  const refuseOthers = (event: Event) => {\n    if (event.target === focused) done = true;\n    else done = false;\n    if (!done) event", "画面から外した欄の入力が履歴に残っていても、いまの欄の入力を 1 回でやり直せる"},
	{"別の欄で止めたやり直しを、履歴に戻す", commands, "command === \"undo\" ? \"redo\" : \"undo\"", "\"redo\"", "別の欄で取り消しかやり直しを止めても、もとの欄に戻れば、入力した順に取り消してやり直せる"},
	{"変換の途中で欄を離れたら、変換中と扱わない", commands, "\"compositionend\", \"focusout\"", "\"compositionend\"", "変換中かどうかは、変換の始まりから、終わるか欄を離れるまでとする"},
	{"入力欄の取り消しで、execCommand を直接呼ばない", "frontend/App.tsx", "undoInField(command, document)", "document.execCommand(command)", "execCommand を使うのは sync/commands.ts だけ"},
	{"別の部品の見た目の指定が、同じクラス名で効かない", "frontend/app.css", ".add-project {", ".tools {", "同じセレクターの見た目の指定は、1 か所だけに書く"},
	{"閉じかっこのない見た目の指定があれば、重なりを調べられたとみなさない", "frontend/app.css", ".add-project {", ".unclosed {\n.add-project {", "同じセレクターの見た目の指定は、1 か所だけに書く"},
	{"保存を、取り消しとして扱わない", commands, "command !== \"undo\" && command !== \"redo\"", "!command", "保存は、取り消しとして扱わない"},
	{"入力欄に入力中の複製と削除は、要素に行わない", commands, "isTyping(focused) ? undefined : ELEMENT_COMMANDS", "ELEMENT_COMMANDS", "複製、削除、グループ化、解除は、文字の入力欄に入力中なら要素に行わない"},
	{"delete で要素を削除する", commands, "  [\"backspace\", \"delete\"],\n", "", "削除のキーは、修飾キーなしの delete だけにする"},
	{"修飾キーを押した delete では、要素を削除しない", commands, "metaKey || ctrlKey", "ctrlKey", "削除のキーは、修飾キーなしの delete だけにする"},
	{"入力欄に入力中のキーで、図形のツールに変えない", commands, "command === \"delete\" || isTyping(focused) ? undefined", "command === \"delete\" ? undefined", "R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない"},
	{"確認の画面が出ているときは、図形のキーを効かせない", commands, "!ready || ", "", "R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない"},
	{"O で楕円のツールを選ぶ", commands, "[\"o\", \"ellipse\"]", "[\"e\", \"ellipse\"]", "R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない"},
	{"大文字の R でも、長方形のツールを選ぶ", commands, "key.toLowerCase()", "key", "R、O、L で図形のツールを選ぶ。大文字でも選び、修飾キーを押しているときと、文字の入力欄に入力中は選ばない"},
	{"共通部品の中の要素は、置いた部品のものになる", scene, "id: place.instance ?? id", "id", "描く要素は、どの要素のものかと、自分か祖先がロック中かを持つ。共通部品の中は、置いた部品のものになる"},
	{"ロック中の親の中の要素も、ロック中になる", scene, "nodes(element.children, { ...place, mode, locked })", "nodes(element.children, { ...place, mode })", "描く要素は、どの要素のものかと、自分か祖先がロック中かを持つ。共通部品の中は、置いた部品のものになる"},
	{"ロック中の図形の中の要素も、ロック中になる", scene, "const inside = () => nodes(element.children, { ...place, locked });", "const inside = () => nodes(element.children, place);", "描く要素は、どの要素のものかと、自分か祖先がロック中かを持つ。共通部品の中は、置いた部品のものになる"},
	{"ロック中のグループの中の要素も、ロック中になる", scene, "return inside();", "return nodes(element.children, place);", "描く要素は、どの要素のものかと、自分か祖先がロック中かを持つ。共通部品の中は、置いた部品のものになる"},
	{"原本のロックは、置いた部品をロックしない", scene, "(!place.instance && element.locked)", "element.locked", "描く要素は、どの要素のものかと、自分か祖先がロック中かを持つ。共通部品の中は、置いた部品のものになる"},
	{"要素への操作の前に、確定前の値を確定する", edits, "      confirm().catch(() => {});\n      return edit(send);", "      return edit(send);", "要素への操作は、確定前の値を先に確定してから送る。値を断られても送る"},
	{"確定前の値を断られても、続く操作を行う", edits, "      confirm().catch(() => {});\n      return edit(send);", "      return confirm().then(() => edit(send));", "要素への操作は、確定前の値を先に確定してから送る。値を断られても送る"},
	{"縦長のページも、全体を枠に収める", thumbnail, ", box.height / content.height", "", "縦長のデザインも、一覧の見た目の枠に収まる大きさに縮めて描く"},
	{"描いた一覧の見た目のメモリを残さない", pixels, "surface.dispose()", "surface.delete()", "一覧の見た目を何枚描いても、使うメモリが増えない"},
	{"描く途中で例外が出ても、面を片付ける", pixels, "  try {\n    paint(canvas);\n", "  paint(canvas);\n  try {\n", "描く途中で例外が出ても、面のメモリを残さない"},
	{"整数でない大きさの面を作らない", pixels, "!Number.isInteger(width) || !Number.isInteger(height)", "!Number.isInteger(height)", "整数でない大きさは、面を作る前に断る"},
	{"整数でない高さの面も作らない", pixels, "!Number.isInteger(width) || !Number.isInteger(height)", "!Number.isInteger(width)", "整数でない大きさは、面を作る前に断る"},
	{"メモリに描く面を、ほかのファイルで作らせない", thumbnail, "    const paint = () => drawPixels(CK, size, (canvas) => painter.draw(canvas, CK.TRANSPARENT, content, scale, size));\n", `    const paint = () => {
      const surface = CK.MakeSurface(size.width, size.height)!;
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
      return new Uint8ClampedArray(pixels);
    };
`, "メモリに描く面を作るのは render/pixels.ts だけ"},
	{"小さいデザインを、一覧の見た目で引き伸ばさない", thumbnail, "Math.min(1, ", "Math.min(", "小さいデザインは、一覧の見た目で引き伸ばさない"},
	{"何も置いていないファイルの見た目を空にする", thumbnail, "if (!content) return undefined;", "if (!content) return { width: 1, height: 1, pixels: new Uint8ClampedArray(4) };", "何も置いていないファイルの見た目は、空にする"},
	{"移したファイルのカードを、移した先の行へ動かす", moving, "${x}px, ${y}px", "0px, 0px", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"カードを、行の高さまで縮める", moving, "scale(${to.height / from.height})", "scale(1)", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"カードの絵も、写しに写す", moving, "if (art.width > 0) flying", "if (art.width < 0) flying", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"何も描いていないカードの絵は、写さない", moving, "if (art.width > 0) flying", "flying", "何も描いていないファイルのカードも、絵を写さずに動かす"},
	{"カードの所から動き始める", moving, "left: `${from.left}px`, top: `${from.top}px`", "left: `${from.top}px`, top: `${from.left}px`", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"写しは、クリックを受けない", moving, "  flying.inert = true;\n", "", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"着いてから、行を光らせる", moving, "    flying.remove();\n    light();\n", "    flying.remove();\n", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"着いたら、写しを消す", moving, "    flying.remove();\n    light();\n", "    light();\n", "続けて移したら、それぞれの行へ別々に動かし、着いた行を光らせる"},
	{"スクロールの外の行は、見える所に出してから測る", moving, "  row.scrollIntoView({ block: \"nearest\" });\n", "", "ファイルを移すと、カードの押せない写しを、移した先の行の真ん中へ縮めて動かし、着いてから行を光らせる"},
	{"「視差効果を減らす」が入でも、行を見える所に出す", moving, "  row.scrollIntoView(", "  if (!matchMedia(\"(prefers-reduced-motion: reduce)\").matches) row.scrollIntoView(", "「視差効果を減らす」が入のときと、カードがもう出ていないときは、行を見える所に出して、行だけを光らせる"},
	{"移し終えるまで、動かさない", moving, "  await moved;\n", "  await using last = { [Symbol.asyncDispose]: async () => void (await moved) };\n", "ファイルを移せなければ、動かさず、光らせず、失敗を返す"},
	{"閉じたプロジェクトは、開いてから行を探す", moving, "  openProject();\n  const row = document.getElementById(folderId);\n", "  const row = document.getElementById(folderId);\n  openProject();\n", "移した先のプロジェクトが閉じていれば、開いてから、行へ動かす"},
	{"「視差効果を減らす」が入なら、カードを動かさない", moving, "!card || matchMedia(\"(prefers-reduced-motion: reduce)\").matches", "!card", "「視差効果を減らす」が入のときと、カードがもう出ていないときは、行を見える所に出して、行だけを光らせる"},
	{"カードがもう出ていなくても、行を光らせる", moving, "!card || matchMedia(\"(prefers-reduced-motion: reduce)\").matches) return light();", "!card) return;\n  if (matchMedia(\"(prefers-reduced-motion: reduce)\").matches) return light();", "「視差効果を減らす」が入のときと、カードがもう出ていないときは、行を見える所に出して、行だけを光らせる"},
	{"行が出ていなければ、何もしない", moving, "  if (!row) return;\n", "  if (!row) throw new Error(\"行がない\");\n", "左の列が出ていなければ、何も動かさない"},
	{"移動先の候補に、ほかのプロジェクトのフォルダを出さない", fileList, "projects?.find(({ folders }) => folders?.some(({ id }) => id === current))?.folders ?? []", "projects?.flatMap(({ folders }) => folders ?? []) ?? []", "移動先の候補は、同じプロジェクトの、いま入っていないフォルダだけにする"},
	{"移動先の候補に、いま入っているフォルダを出さない", fileList, "id !== current", "id !== \"\"", "移動先の候補は、同じプロジェクトの、いま入っていないフォルダだけにする"},
	{"プロジェクトの名前を押すと、中のフォルダを閉じる", fileList, "[...closed, projectId]", "closed", "プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く"},
	{"閉じたプロジェクトの名前を押すと、開く", fileList, "? opened(closed, projectId) :", "? closed :", "プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く"},
	{"プロジェクトを閉じても、ほかのプロジェクトの開閉を変えない", fileList, "[...closed, projectId]", "[projectId]", "プロジェクトの名前を押すと、そのプロジェクトだけを閉じ、もう一度押すと開く"},
	{"フォルダを足しても、ほかのプロジェクトは閉じたままにする", fileList, "closed.filter((id) => id !== projectId)", "[]", "フォルダを足したプロジェクトだけを開き、開いていれば開いたままにする"},
	{"昨日の更新は「昨日」と出す", fileList, "now.getDate() - 1", "now.getDate() - 2", "更新日時は、今日なら時刻、昨日なら「昨日」、それより前なら日付で出す"},
	{"去年までの更新日時には、年を付ける", fileList, "at.getFullYear() === now.getFullYear()", "at.getFullYear() <= now.getFullYear()", "更新日時は、今日なら時刻、昨日なら「昨日」、それより前なら日付で出す"},

	{"子の位置に、親の位置を足す", scene, "x: place.x + element.x", "x: element.x", "一覧は背面から前面へ並び、親の位置を足した座標になる"},
	{"長方形の中の要素を、長方形のすぐ手前に描く", scene, "radius }, ...inside()]", "radius }]", "一覧は背面から前面へ並び、親の位置を足した座標になる"},
	{"楕円の中の要素を、楕円のすぐ手前に描く", scene, "lookOf(ellipse, place.mode) }, ...inside()]", "lookOf(ellipse, place.mode) }]", "一覧は背面から前面へ並び、親の位置を足した座標になる"},
	{"図形の不透明度を、中の要素に掛けない", scene, "lookOf(ellipse, place.mode) }, ...inside()]", "lookOf(ellipse, place.mode) }, ...inside().map((node) => (\"opacity\" in node ? { ...node, opacity: ellipse.opacity } : node))]", "一覧は背面から前面へ並び、親の位置を足した座標になる"},
	{"多角形の中の要素を、多角形のすぐ手前に描く", scene, "polygon.sides) }, ...inside()]", "polygon.sides) }]", "一覧は背面から前面へ並び、親の位置を足した座標になる"},
	{"非表示の要素を一覧に入れない", scene, "    if (element.hidden && !hiddenToo) return [];\n", "", "非表示の要素は、子も一覧に入らない"},
	{"フレームのモードを、ページとファイルより優先する", scene, "frame.mode || place.mode", "place.mode", "変数の値は、フレーム、ページ、ファイルの順に、最も近いモードで決まる"},
	{"ページのモードを、ファイルより優先する", scene, "page.mode || document.mode", "document.mode", "変数の値は、フレーム、ページ、ファイルの順に、最も近いモードで決まる"},
	{"角丸の変数に、モードの値を使う", scene, "pick(rectangle.cornerRadius, document.numbers, place.mode)", "pick(rectangle.cornerRadius, document.numbers, \"light\")", "数値の変数も、モードの値になる"},
	{"選んだ組み合わせの原本を置く", scene, "option === variant.choice![axis]", "option !== variant.choice![axis]", "共通部品は、選んだ組み合わせの原本を配置先の位置に置き、配置先の文字に替える"},
	{"配置先で変えた文字だけを替える", scene, "Object.hasOwn(place.texts, text.role)", "place.texts[text.role] !== undefined", "共通部品は、選んだ組み合わせの原本を配置先の位置に置き、配置先の文字に替える"},

	{"背面から前面へ描く", painter, "for (const mark of marks) if", "for (const mark of marks.toReversed()) if", "後ろの要素から順に描き、前の要素が上に重なる"},
	{"倍率を画素に反映する", painter, "      canvas.scale(scale, scale);\n", "", "文書の座標は、表示の位置と倍率に合わせて画素になる"},
	{"不透明度を色に反映する", painter, "CK.Color(r, g, b, a / 255)", "CK.Color(r, g, b, 1)", "半透明の色、角丸、塗りなしを描き分ける"},
	{"文字を要素の幅で折り返す", lettering, "UNBROKEN : width", "UNBROKEN : UNBROKEN", "文字は指定した幅で折り返す"},
	{"文字を、指定した位置に描く", painter, "drawParagraph(paragraph, x, y)", "drawParagraph(paragraph, x, 0)", "文字は、置いた位置に、色と大きさのとおりに描く"},
	{"文字の色だけが変わっても、並べ直す", painter, "fonts.runsOf(node), color, fontSize", "fonts.runsOf(node), fontSize", "文字は、置いた位置に、色と大きさのとおりに描く"},
	{"文字の大きさだけが変わっても、並べ直す", painter, "fonts.runsOf(node), color, fontSize", "fonts.runsOf(node), color", "文字は、置いた位置に、色と大きさのとおりに描く"},
	{"文字の中のタブを、空白にする", lettering, "      replaceTabCharacters: true,\n", "", "文字の中のタブは、空白として描く"},
	{"自動幅の文字を、要素の幅で折り返さない", lettering, "  if (autoWidth) paragraph.layout(Math.ceil(paragraph.getMaxIntrinsicWidth()));\n", "", "自動幅では、改行した所だけで行を分け、いちばん長い行の幅になる"},
	{"改行した所でも行を分ける", lettering, "builder.addText(run.text)", "builder.addText(run.text.replaceAll(\"\\n\", \" \"))", "固定幅では幅で折り返し、改行した所でも行を分ける"},
	{"大きさが 0 の文字でも、止まらない", lettering, "textStyle: base,", "textStyle: fontSize === 0 ? null! : base,", "大きさか行間が 0 でも、止まらずに並べる"},
	{"自動幅の文字の幅を、中身で決める", lettering, "letters.autoWidth ? paragraph.getMaxWidth() : width", "width", "自動幅では、改行した所だけで行を分け、いちばん長い行の幅になる"},
	{"行間を、文字の高さより大きくも小さくもできる", lettering, "{ heightMultiplier: lineHeight / fontSize, halfLeading: true }", "{ halfLeading: true }", "高さは、行の数と行間の積になる。行間がなければ書体の高さで並べる"},
	{"行間のない古い文字は、書体の高さで並べる", lettering, "lineHeight === undefined ? {} : { heightMultiplier: lineHeight / fontSize", "false ? {} : { heightMultiplier: (lineHeight ?? fontSize) / fontSize", "高さは、行の数と行間の積になる。行間がなければ書体の高さで並べる"},
	{"文字を右にそろえる", lettering, "right: CK.TextAlign.Right", "right: CK.TextAlign.Left", "左、中央、右にそろえる"},
	{"自動幅の短い行も、いちばん長い行の幅の中でそろえる", lettering, "autoWidth ? UNBROKEN : width", "width", "左、中央、右にそろえる"},
	{"小さい仮名と長音を、行の始まりに置ける", lettering, "builder.addText(run.text)", "builder.addText(run.text.replace(/(.)([っゃー])/g, \"$1\\u2060$2\"))", "行の始まりの小さい仮名と長音は、前の行に送らない"},
	{"折り返した所のカーソルを、前の行の終わりにも置ける", lettering, "? line - 1 : line", "? line : line", "カーソルは、文字の間、折り返した所の両側、改行の後ろ、空の文字に置ける"},
	{"改行の後ろのカーソルは、次の行に置く", lettering, "line === 0 ? 0 : metrics[line - 1]!.endIncludingNewline", "line === 0 ? 0 : metrics[line - 1]!.endIncludingNewline + 1", "カーソルは、文字の間、折り返した所の両側、改行の後ろ、空の文字に置ける"},
	{"文字がなくても、カーソルを置く", lettering, "  if (lines.length === 0) lines.push({ start: 0, end: 0, top: 0, height: paragraph.getHeight(), left: 0 });\n", "", "カーソルは、文字の間、折り返した所の両側、改行の後ろ、空の文字に置ける"},
	{"折り返した行の終わりは、前の行の側になる", lettering, "upstream: wrapped", "upstream: false", "行の両端は、折り返した行では折り返す前の側になる"},
	{"改行で終わる行の終わりは、改行の前になる", lettering, "endIndex > startOf(line) && text[endIndex - 1] === \"\\n\" ? endIndex - 1 : endIndex", "endIndex", "行の両端は、折り返した行では折り返す前の側になる"},
	{"押した位置が行のどちらの側かを返す", lettering, "affinity === CK.Affinity.Upstream", "false", "押した位置にいちばん近い文字の間を返す"},
	{"選んだ範囲を、行ごとに分ける", lettering, "getRectsForRange(from, to,", "getRectsForRange(from, from + 1,", "選んだ範囲は、行ごとの四角になる"},
	{"行間だけが変わっても、描き直す", painter, "fontSize, lineHeight, align, autoWidth ||", "fontSize, align, autoWidth ||", "行間、揃え、幅の種類、書体だけが変わっても、文字を描き直す"},
	{"揃えだけが変わっても、描き直す", painter, "lineHeight, align, autoWidth ||", "lineHeight, autoWidth ||", "行間、揃え、幅の種類、書体だけが変わっても、文字を描き直す"},
	{"幅の種類だけが変わっても、描き直す", painter, "autoWidth || width]", "width]", "行間、揃え、幅の種類、書体だけが変わっても、文字を描き直す"},
	{"書体が届いたら、描き直す", painter, "[fonts.runsOf(node), ", "[node.text, ", "行間、揃え、幅の種類、書体だけが変わっても、文字を描き直す"},
	{"WOFF と WOFF2 を、書体として渡さない", fonts, "!FONT_FILES.includes(new DataView(data).getUint32(0))", "data.byteLength < 4", "OpenType と TrueType だけを CanvasKit に渡し、WOFF と WOFF2、短いデータは渡さない"},
	{"読み込めない書体で、止まらない", fonts, "      .catch(() => {\n        reading.delete(name);\n      });\n", "", "ない書体、読み込めない書体、壊れた書体の文字は、同梱の書体で描く"},
	{"1 回失敗した書体を、読み直す", fonts, "        reading.delete(name);\n", "", "読み込みに失敗した書体は、次に使うときに読み直す"},
	{"WOFF2 を、CanvasKit に渡さない", fonts, "0x74727565]", "0x74727565, 0x774f4632]", "OpenType と TrueType だけを CanvasKit に渡し、WOFF と WOFF2、短いデータは渡さない"},
	{"読み込んでいない書体を、読み込んだことにしない", fonts, "names.filter((name) => registered.has(name))", "names", "Mac の書体は、読み込むまでは同梱の書体で、読み込んだ後はその書体で描く"},
	{"壊れた書体を、登録しない", fonts, "    if (!readable) return;\n    readable.delete();\n", "    readable?.delete();\n", "ない書体、読み込めない書体、壊れた書体の文字は、同梱の書体で描く"},
	{"書体のデータの合計に、上限がある", fonts, "    if (bytes + data.byteLength > most) return;\n", "", "読み込んだ書体の合計が上限を超えるなら、同梱の書体で描く"},
	{"1 つの書体を、2 回読み込まない", fonts, "    reading.set(name, started);\n", "", "1 つの書体は 1 回だけ読み込む"},
	{"絵文字がなければ、絵文字の書体を読み込まない", fonts, "emoji.test(text) ? [EMOJI] : []", "true ? [EMOJI] : []", "絵文字の書体は、絵文字を使った文字があるときだけ読み込む"},
	{"普通の文字に絵文字の印を付けたものも、絵文字の書体で描く", fonts, "|\\p{Emoji}\\uFE0F/u", "/u", "絵文字だけを、絵文字の書体で描く"},
	{"一覧の見た目は、書体を待って描く", thumbnail, "  await engine.fonts.prepare(textsIn(nodes));\n", "", "一覧の見た目は、文字の書体を読み込んでから描く。一覧を離れたら、書体の読み込みも描画も始めない"},
	{"一覧を離れた後は、書体を読み込まない", thumbnail, "wanted() ? draw(engine, snapshot, box, wanted) : undefined", "draw(engine, snapshot, box, wanted)", "一覧の見た目は、文字の書体を読み込んでから描く。一覧を離れたら、書体の読み込みも描画も始めない"},
	{"書体を読み込む間に一覧を離れたら、描かない", thumbnail, "  if (!wanted()) return undefined;\n", "", "一覧の見た目は、文字の書体を読み込んでから描く。一覧を離れたら、書体の読み込みも描画も始めない"},
	{"文字のツールで押した所に、文字を置く", gestures, "  if (press.kind === \"write\") return { write: press.from };\n", "", "文字のツールで押すと、押した高さを行の中央にして、その場所から文字を書き始める"},
	{"押した高さを、行の中央にする", texts, " - LINE_HEIGHT / 2", "", "文字のツールで押すと、押した高さを行の中央にして、その場所から文字を書き始める"},
	{"新しい文字を、いちばん手前のフレームに置く", selecting, "isCovered(holder, at))\n    .at(-1)", "isCovered(holder, at))\n    .at(0)", "新しい文字は、いちばん手前のフレームに置く。長方形には置かず、ロック中の要素の裏に隠れるフレームにも置かない"},
	{"新しい文字を、長方形の中に置かない", selecting, "holder.node.type === \"frame\" && ", "", "新しい文字は、いちばん手前のフレームに置く。長方形には置かず、ロック中の要素の裏に隠れるフレームにも置かない"},
	{"新しい文字を、ロック中の要素の裏に隠れるフレームに置かない", selecting, " && !isCovered(holder, at)", "", "新しい文字は、いちばん手前のフレームに置く。長方形には置かず、ロック中の要素の裏に隠れるフレームにも置かない"},
	{"新しい文字の位置を、フレームの中の位置にする", texts, "frame ? { x: frame.x, y: frame.y } : { x: 0, y: 0 }", "{ x: 0, y: 0 }", "新しい文字は、押した場所のフレームの中に置き、中で重ならない名前を付ける"},
	{"新しい文字の名前は、同じ親の中で重ならない", texts, "nextName(document, holder, \"文字\")", "nextName(document, page, \"文字\")", "新しい文字は、押した場所のフレームの中に置き、中で重ならない名前を付ける"},
	{"書いている途中の文字を、文書の代わりに見せる", texts, "{ [id]: { text } })[id]!);", "{ [id]: { text: \"\" } })[id]!);", "書いている途中の文字は、置く場所に、打った文字の大きさで見せる"},
	{"空白だけの文字も、空として扱う", texts, "if (text.trim())", "if (text)", "空か、空白と改行だけの文字は、新しければ作らず、あった文字なら削除する"},
	{"空にした文字を、削除する", texts, "(document.elements?.[id] ? remove(revision, [id]) : revision)", "revision", "空か、空白と改行だけの文字は、新しければ作らず、あった文字なら削除する"},
	{"描く一覧を作れない文書でも、文字を書ける", scene, "  try {\n    return textsIn(resolve(document, page, hiddenToo));\n  } catch {\n    return [];\n  }", "  return textsIn(resolve(document, page, hiddenToo));", "描く一覧を作れない文書でも、止まらずに文字を書ける"},
	{"文字が変わっていなければ、送らない", texts, "if (text !== from.text) ", "", "文字が変わっていなければ、何も送らない"},
	{"CRLF のある文字を開いて閉じただけでは、送らない", texts, ".replace(/\\r\\n?/g, \"\\n\")", "", "文字が変わっていなければ、何も送らない"},
	{"書いている途中に消えた文字を、作り直す", texts, "      if (document.elements?.[id]) {\n", "      if (true) {\n", "書いている途中に何が起きても、打った文字が文書に残る"},
	{"届く前の文字を、文書の代わりに見せる", texts, "writing.id, { text: writing.text });", "writing.id, {});", "届く前の文字を書き直すと、先に打った文字の続きになる。届いて表示されるまで、打った文字を見せる"},
	{"届いた文字だけを、文書の代わりに見せるのをやめる", texts, "kept.arriving.filter((one) => one !== writing)", "[]", "届く前の文字を書き直すと、先に打った文字の続きになる。届いて表示されるまで、打った文字を見せる"},
	{"断られた文字を持ち続ける", texts, "set({ refused: [...kept.refused.filter(({ id }) => id !== writing.id), writing] });", ";", "断られた文字は、人が捨てるまで持ち続ける。同じ文字は、最後に打った内容だけを持つ"},
	{"断られた削除で、空の文字を出さない", texts, "if (writing.text.trim()) set(", "set(", "断られた文字は、人が捨てるまで持ち続ける。同じ文字は、最後に打った内容だけを持つ"},
	{"同じ文字が 2 回断られたら、最後の内容だけを持つ", texts, "kept.refused.filter(({ id }) => id !== writing.id)", "kept.refused", "断られた文字は、人が捨てるまで持ち続ける。同じ文字は、最後に打った内容だけを持つ"},
	{"断られた文字を、人が捨てられる", texts, "discard: () => set({ refused: [] })", "discard: () => {}", "断られた文字は、人が捨てるまで持ち続ける。同じ文字は、最後に打った内容だけを持つ"},
	{"書体を読む間に進んだ変更番号で送る", texts, "if (revision === now.revision) return send();", "return send();", "書体を読む間にほかから変わっても、いまの文書を読み直して送る"},
	{"読み込めない書体には変えない", texts, "if (!engine.fonts.has(font)) throw", "if (false) throw", "読み込めない書体と、描けない大きさには変えない。もとの書体がなくても、打った文字は入れる"},
	{"描けない大きさには変えない", texts, "!(height > 0 && height < Infinity)", "!(height > 0)", "読み込めない書体と、描けない大きさには変えない。もとの書体がなくても、打った文字は入れる"},
	{"高さがなくなる大きさには変えない", texts, "!(height > 0 && height < Infinity)", "!(height < Infinity)", "読み込めない書体と、描けない大きさには変えない。もとの書体がなくても、打った文字は入れる"},
	{"親が残っていれば、その中に置き直す", texts, "  if (parent !== undefined && document.elements?.[parent]) return { parent, x: element.x, y: element.y };\n", "", "書いている途中に消えた文字は、見えていた場所に置き直す"},
	{"親も消えていたら、見えていた場所のページの位置にする", texts, "{ x: element.x + origin.x, y: element.y + origin.y }", "{ x: element.x, y: element.y }", "書いている途中に消えた文字は、見えていた場所に置き直す"},
	{"非表示の文字も、大きさを計算する", texts, "textsOf(document, page, true)", "textsOf(document, page)", "グループの大きさを変えると、中の文字は、非表示でも、位置と幅だけが同じ割合で変わる。高さは中身に合わせ、文字の大きさは変えない"},
	{"閉じたグループの中の文字は、選ぶ前に書き直さない", texts, "pressed && pressed.id === pressedUnit ?", "pressed ?", "閉じたグループの中の文字は、初めのダブルクリックでは選ぶだけにし、選んだ文字をダブルクリックすると書き直す"},
	{"選んだ文字をダブルクリックすると、書き直す", texts, "pressed && pressed.id === pressedUnit ? rewrite(document, page, pressed) : undefined", "undefined", "閉じたグループの中の文字は、初めのダブルクリックでは選ぶだけにし、選んだ文字をダブルクリックすると書き直す"},
	{"文字の大きさを、中身に合わせる", texts, ", ...sizeOf(engine, letters, width) }]", "}]", "文字の大きさは、中身に合わせて文書に書く。幅を変えると固定幅になる"},
	{"幅を変えた文字は、固定幅になる", texts, "...(width !== undefined && { autoWidth: false })", "...{}", "文字の大きさは、中身に合わせて文書に書く。幅を変えると固定幅になる"},
	{"同じ幅のままなら、固定幅にしない", texts, "change.width === node.width ? undefined : change.width", "change.width", "文字の大きさは、中身に合わせて文書に書く。幅を変えると固定幅になる"},
	{"高さを変えても、文字の上の辺を動かさない", texts, "height === undefined && y !== undefined", "y !== undefined", "文字の上の辺は動かさない。位置だけを変えるなら、大きさを計算しない"},
	{"位置だけの変更で、大きさを計算しない", texts, "Object.keys(lettersIn(change)).length > 0", "true", "文字の上の辺は動かさない。位置だけを変えるなら、大きさを計算しない"},
	{"選んだ文字の色を、右の欄に渡す", selecting, "letters?.color", "undefined", "選んだ文字は、色と、書体などの設定を、モードに合わせた値で持つ"},
	{"共通部品には、文字の設定を出さない", selecting, "element.text && node.type === \"text\"", "node.type === \"text\"", "原本の一番上が文字でも、置いた共通部品には、文字の設定と色を出さない"},
	{"変換を確定した Enter で、編集の操作をしない", caret, "isComposing || keyCode === 229", "isComposing", "変換中のキーでは、編集の操作をしない。変換を確定した直後に届く Enter も同じに扱う"},
	{"Enter では、編集を終えない", caret, "[\"Escape\"]", "[\"Escape\", \"Enter\"]", "変換していないときに編集を終えるキーは、Escape だけである"},
	{"下の矢印は、折り返した行も 1 行として動く", caret, "y: y + height * 1.5", "y: y + height * 2.5", "上下の矢印は、折り返した行も 1 行として動く。端の行では、文字の始まりと終わりへ動く"},
	{"上下に動く間、はじめの横の位置を覚える", caret, "goal ?? x", "x", "上下に続けて動くと、短い行を通っても、はじめの横の位置に戻る"},
	{"⌘ と右の矢印は、行の終わりへ動く", caret, "return lines.edges(line).end", "return lines.edges(lines.last).end", "⌘ と左右の矢印は、見えている行の端へ動く。折り返した行の終わりでは、次の行に移らない"},
	{"⌥ や ⌃ と一緒の矢印は、入力欄に任せる", caret, "  if (ctrlKey || altKey) return undefined;\n", "", "ほかの矢印は、入力欄に任せる"},
	{"折り返した所で前方削除しても、カーソルを前の行に移さない", caret, "now.focus === before.focus ? before.upstream : now.text", "now.text", "折り返した所のカーソルは、打つと前の行の終わりに、前方削除と矢印では次の行の始まりにある"},
	{"折り返した所まで打っても、カーソルを次の行に移さない", caret, "now.text !== before.text", "false", "折り返した所のカーソルは、打つと前の行の終わりに、前方削除と矢印では次の行の始まりにある"},
	{"変換中の範囲を、変換が進むたびに伝える", typing, "to: marked.from + data.length", "to: marked.from", "変換中の文字の範囲を、確定した文字と分けて伝える"},
	{"選んだ向きを伝える", typing, "selectionDirection === \"backward\"", "false", "後ろ向きに選んだ範囲では、始めの側にカーソルがある"},
	{"閉じた入力欄に届く入力を、受け取らない", typing, "      closing.abort();\n", "", "閉じると、変換中の文字も含めて返し、その後に届く入力は次の編集に混ざらない"},
	{"閉じるときに、入力欄から焦点を外す", typing, "      field.blur();\n", "", "閉じると、変換中の文字も含めて返し、その後に届く入力は次の編集に混ざらない"},
	{"スクロールした分も、変換の候補の位置をずらす", typing, " + field.scrollLeft}px", "}px", "入力欄の中が長い文字でスクロールしていても、変換の候補の位置を、描いた文字に合わせる"},
	{"ウィンドウが裏に回っただけでは、編集を終えない", typing, "if (document.activeElement !== field) onLeave();", "onLeave();", "ウィンドウが裏に回っても編集を続け、ほかの欄に移ったら終える"},
	{"ページが替わったら、書いている文字を確定して閉じる", writing, "[confirm, pageId]", "[confirm]", "ページが替わったら、変換の途中の文字も確定し、書き始めたページに入れて閉じる"},
	{"ページが替わっていなければ、書いている文字を閉じない", writing, "useEffect(() => confirm, [confirm, pageId]);", "useEffect(() => confirm);", "ページが替わったら、変換の途中の文字も確定し、書き始めたページに入れて閉じる"},
	{"同梱の書体を、一覧の先頭に出す", faces, "[BUNDLED.family, ...[", "[...[", "書体は、同梱の書体を先頭に、ファミリーを 1 回ずつ並べる"},
	{"ファミリーにない太さを出さない", faces, "filter((face) => face.family === family)", "filter(() => true)", "太さは、そのファミリーにある書体だけを選べる"},
	{"いまの値の行から始める", choosing, "return chosen < 0 ? usableOf(options)[0] : chosen;", "return usableOf(options)[0];", "開くと、いまの値の行から始め、混在と一覧にない値では、選べる最初の行から始める"},
	{"混在では、選べない行から始めない", choosing, "return chosen < 0 ? usableOf(options)[0] : chosen;", "return chosen < 0 ? 0 : chosen;", "開くと、いまの値の行から始め、混在と一覧にない値では、選べる最初の行から始める"},
	{"違う値が混ざっていることを、欄に出す", choosing, "value === MIXED ? \"混在\" : ", "", "欄に、いまの値の名前を出す"},
	{"選べる値がない欄を開かない", choosing, "usableOf(options).length > 0", "options.length > 0", "選べる値が 1 つもない欄は、開けない"},
	{"Escape で、選ばずに閉じる", choosing, "    if (key === \"Escape\") return close();\n", "", "Escape と Tab では、選ばずに閉じる"},
	{"Escape を WebKit に渡さない", choosing, "    event.preventDefault();\n    if (key === \"Escape\") return close();", "    if (key === \"Escape\") return close();\n    event.preventDefault();", "Escape と Tab では、選ばずに閉じる"},
	{"Tab で、次の欄へ移れる", choosing, "    if (key === \"Tab\") return close();\n    event.preventDefault();", "    event.preventDefault();\n    if (key === \"Tab\") return close();", "Escape と Tab では、選ばずに閉じる"},
	{"一覧で Delete を押しても、選んだ要素を消さない", choosing, "    event.stopPropagation();\n", "", "一覧で打ったキーは外に届けず、⌘、control、option と一緒のキーは届ける"},
	{"一覧を開いたままでも、⌘ のキーを使える", choosing, "metaKey || ctrlKey", "ctrlKey", "一覧で打ったキーは外に届けず、⌘、control、option と一緒のキーは届ける"},
	{"閉じた後も、欄からキーで続けられる", choosing, "  field.focus();\n", "", "閉じると、焦点を欄に戻す"},
	{"使えない選択肢を選ばない", choosing, "  if (disabled && value !== now) return;\n", "", "行を選ぶと閉じて値を渡し、いまの値なら渡さず、選べない行では何もしない"},
	{"いまの値を選んでも、変更を送らない", choosing, "if (value !== now) onChoose", "onChoose", "行を選ぶと閉じて値を渡し、いまの値なら渡さず、選べない行では何もしない"},
	{"下のキーで、選べない行を飛ばす", choosing, "options.flatMap(({ disabled }, index) => (disabled ? [] : [index]))", "options.map((_, index) => index)", "上下のキーは、選べる行だけを移り、端で止まる"},
	{"上のキーで、すぐ上の行に移る", choosing, "filter((index) => index < at).reverse()", "filter((index) => index < at)", "上下のキーは、選べる行だけを移り、端で止まる"},
	{"最後の行で、下のキーを押しても選ばない", choosing, "ahead.length) - 1] ?? at", "ahead.length) - 1]", "上下のキーは、選べる行だけを移り、端で止まる"},
	{"端の行へ、1 回で移る", choosing, ", End: Infinity, Home: -Infinity", "", "Home と End は端の選べる行へ、PageUp と PageDown は 9 行先の選べる行へ移る"},
	{"PageDown で、見えている行の数だけ移る", choosing, "PageDown: 9", "PageDown: 1", "Home と End は端の選べる行へ、PageUp と PageDown は 9 行先の選べる行へ移る"},
	{"行が足りないときは、端で止まる", choosing, "Math.min(Math.abs(step), ahead.length)", "Math.abs(step)", "Home と End は端の選べる行へ、PageUp と PageDown は 9 行先の選べる行へ移る"},
	{"行が入れ替わっても、焦点のある行を変えない", choosing, "focused < 0 ? startOf(options, value) : focused", "startOf(options, value)", "行が入れ替わって焦点が外れたら、始める行に戻し、始める行がなければ閉じる"},
	{"いまの値が選べない行でも、押すと閉じる", choosing, "if (disabled && value !== now) return;", "if (disabled) return;", "行を選ぶと閉じて値を渡し、いまの値なら渡さず、選べない行では何もしない"},
	{"欄で、上のキーでも開く", choosing, " || key === \"ArrowUp\"", "", "欄では、上下のキーで開き、押し続けた Enter と空白では開かない"},
	{"選んだ後も Enter を押し続けたとき、欄を開き直さない", choosing, "arrow || (repeat && (key === \"Enter\" || key === \" \"))", "arrow", "欄では、上下のキーで開き、押し続けた Enter と空白では開かない"},
	{"開いたときの Enter を押し続けても、すぐには選ばない", choosing, "if (!repeat) choose();", "choose();", "Enter と、文字の途中でない空白は、いまの行を選ぶ"},
	{"名前の途中の文字では移らない", choosing, "startsWith(typed)", "includes(typed)", "続けて打った文字で始まる、選べる行に移る"},
	{"続けて打った文字を、つなげて探す", choosing, "typed += key.toLowerCase()", "typed = key.toLowerCase()", "続けて打った文字で始まる、選べる行に移る"},
	{"大文字で打っても見つける", choosing, "typed += key.toLowerCase()", "typed += key", "続けて打った文字で始まる、選べる行に移る"},
	{"合う行がなければ、いまの行にとどまる", choosing, "startsWith(typed)) ?? at", "startsWith(typed))", "続けて打った文字で始まる、選べる行に移る"},
	{"1 秒空けた後は、新しい文字だけで探す", choosing, "now - last >= TYPED_TOGETHER", "false", "1 秒空けると、打った文字を最初から数え直す"},
	{"最後に打ったときから、1 秒を数える", choosing, "    last = now;\n", "    last ||= now;\n", "1 秒空けると、打った文字を最初から数え直す"},
	{"名前の中の空白を打てる", choosing, "(key === \" \" && !typed)", "key === \" \"", "Enter と、文字の途中でない空白は、いまの行を選ぶ"},
	{"空白で、いまの行を選ぶ", choosing, " || (key === \" \" && !typed)", "", "Enter と、文字の途中でない空白は、いまの行を選ぶ"},
	{"文字でないキーを、打った文字に数えない", choosing, "    if (key.length > 1) return at;\n", "", "ほかのキーでは移らず、打っている途中の文字も変えない"},
	{"Mac にない書体を、選べる行にしない", faces, "disabled: !!faces && !offered.includes(family)", "disabled: false", "一覧が届いたら、Mac にない書体の行を選べなくする"},
	{"一覧が届く前に、使っている書体を選べなくしない", faces, "!!faces && ", "", "一覧が届いたら、Mac にない書体の行を選べなくする"},
	{"同じ名前の太さを、見分けられるようにする", faces, "> 1 ? `${style}（${name}）` : style", "> 1 ? style : style", "同じ太さの名前が 2 つあれば、書体の名前を添える"},
	{"違う名前の太さには、書体の名前を添えない", faces, ".length > 1 ?", ".length > 0 ?", "同じ太さの名前が 2 つあれば、書体の名前を添える"},
	{"まとめて書体を変えるとき、太さをそろえない", sections, "faceOf(faces, letters!.font)", "faceOf(faces, chosen[0]!.letters!.font)", "まとめて書体を変えても、それぞれの太さを残す"},
	{"ファミリーを変えても、傾きを保つ", faces, "(face.italic === now.italic ? 0 : 10) + ", "", "ファミリーを変えると、傾きが同じで、太さが最も近い書体になる"},
	{"文字の大きさと行間に、0 を受け付けない", values, "size > 0 ?", "size >= 0 ?", "文字の大きさと行間は、0 より大きい数だけを受け付ける"},
	{"文字を選んだら、色と位置を出す", sections, "  if (chosen.length > 0 && chosen.every(({ text }) => text)) return [{ title: \"色\", items: [], paint: \"fill\", open: true }, { title: \"位置\", items: [\"x\", \"y\"] }];\n", "", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"文字を書いている間の取り消しは、書いている文字に行う", commands, ", textarea\"", "\"", "取り消しとやり直しは、文字の入力欄に入力中なら入力欄に、それ以外ではファイルに行う"},
	{"フレームの塗りを描く", painter, "      if (fill) canvas.drawColor(colorOf(CK, fill), CK.BlendMode.SrcOver);\n", "", "フレームの塗りは、中の要素の後ろに描く"},
	{"楕円を、枠の四角で描かない", painter, "canvas.drawOval(rect, paint)", "canvas.drawRect(rect, paint)", "長方形、楕円、多角形は、塗りを輪郭の内側だけに描く"},
	{"多角形を、枠の四角で描かない", painter, "canvas.drawPath(path, paint)", "canvas.drawRect(rect, paint)", "長方形、楕円、多角形は、塗りを輪郭の内側だけに描く"},
	{"多角形の最初の角を上に置く", scene, "y: -Math.cos(angle)", "y: Math.cos(angle)", "多角形は、最初の角を上に置き、枠いっぱいに描く"},
	{"多角形を枠いっぱいに広げる", scene, "((at.x - left) / (right - left)) * width", "((at.x + 1) / 2) * width", "多角形は、最初の角を上に置き、枠いっぱいに描く"},
	{"線を、塗りの上に描く", painter, "      if (stroke && stroke.width > 0) {\n", "      if (!fill && stroke && stroke.width > 0) {\n", "線は、輪郭の内側と外側に、半分ずつ描く"},
	{"太さ 0 の線を、1 画素で描かない", painter, "if (stroke && stroke.width > 0) {", "if (stroke) {", "太さ 0 の線は描かない"},
	{"右上がりの直線は、左下から右上へ描く", scene, "y: rising ? y : y + height", "y: y + height", "直線は、右下がり、右上がり、水平、垂直のどれも、両端を結ぶ"},
	{"塗りと線を、まとめて薄くする", painter, "      if (faded) {\n        paint.setColor(CK.Color(0, 0, 0, opacity / 100));\n", "      if (faded) {\n        paint.setColor(CK.Color(0, 0, 0, 1));\n", "不透明度は、塗りと線をまとめて薄くする"},
	{"塗りに線が透けないように、1 つの層で薄くする", painter, "        trace(canvas);\n      }\n      if (stroke", "        trace(canvas);\n        if (faded) {\n          canvas.restore();\n          paint.setColor(CK.Color(0, 0, 0, opacity / 100));\n          canvas.saveLayer(paint);\n        }\n      }\n      if (stroke", "不透明度は、塗りと線をまとめて薄くする"},
	{"縮小した細い線の端を、層の範囲で切らない", painter, "1 / canvas.getTotalMatrix()[0]!", "0", "細い線は、縮小しても、不透明度のとおりの濃さになる"},
	{"画面の外かどうかは、線の太さを含めて決める", scene, "const by = (stroke?.width ?? 0) / 2;", "const by = 0 * (stroke?.width ?? 0);", "枠の外にはみ出した線は、枠が画面の外でも描く"},
	{"多角形の届く範囲に、とがった角を含める", painter, "shape(node, stroked ?? node,", "shape(node, stroked ? grown(node, node.stroke) : node,", "枠の外にはみ出した線は、枠が画面の外でも描く"},
	{"鋭すぎる角を切り落とす", scene, "MITER_LIMIT = 4", "MITER_LIMIT = 100", "鋭すぎる角は切り落とし、それより開いた角はとがらせる"},
	{"開いた角はとがらせる", scene, "MITER_LIMIT = 4", "MITER_LIMIT = 1", "鋭すぎる角は切り落とし、それより開いた角はとがらせる"},
	{"描き直したときに、前の多角形の輪郭を解放する", painter, "      for (const path of old) path.delete();\n", "", "多角形の輪郭は、描き直したときと使い終わったときに解放する"},
	{"使い終わったときに、多角形の輪郭を解放する", painter, "      for (const path of paths) path.delete();\n", "", "多角形の輪郭は、描き直したときと使い終わったときに解放する"},
	{"線の色の変数に、モードの値を使う", scene, "pick(of.stroke.color, document.colors, mode)", "pick(of.stroke.color, document.colors, \"light\")", "図形の塗りと線の色の変数も、モードの値になり、形、太さ、不透明度をそのまま持つ"},
	{"図形の不透明度を、描く側へ渡す", scene, "opacity: of.opacity,", "opacity: 100,", "図形の塗りと線の色の変数も、モードの値になり、形、太さ、不透明度をそのまま持つ"},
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
	{"フレームからはみ出した子を切り取る", painter, "      canvas.clipRect(rect, CK.ClipOp.Intersect, true);\n      canvas.saveLayer();\n", "      canvas.saveLayer();\n", "フレームの外にはみ出した子は切り取る"},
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

	{"保存して開き直しても、ページの順序は変わらない", reading, "	return from.archive.read(everyImage)\n", `	version, err := from.archive.read(everyImage)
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

	{"形式の版は、ほかの項目より先に見て拒む", reading, "format.Version > formatVersion", "false", "TestBrokenFilesAreRefused"},
	{"版 1 のファイルも開く", reading, "format.Version < oldestVersion", "format.Version < formatVersion", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"版 1 のファイルに、上書きで保存できる", reading, "encode(a.manifest.FormatVersion, version, a.manifest.SavedAt)\n\tif err != nil {\n\t\treturn err\n\t}\n\treturn a.same(", "encode(formatVersion, version, a.manifest.SavedAt)\n\tif err != nil {\n\t\treturn err\n\t}\n\treturn a.same(", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"不透明度がないファイルは、不透明として読む", format, "	if opacity == nil {\n		return 100\n", "	if opacity == nil {\n		return 0\n", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"不透明度 100 は、ファイルに書かない", format, "opacity == 100", "false", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"直線の向きを保存する", format, "encodeOpacity(content.Opacity), content.Rising}", "encodeOpacity(content.Opacity), false}", "TestRandomDocumentsSurviveSaving"},
	{"多角形の角の数を保存する", format, "encodeOpacity(content.Opacity), content.Sides}", "encodeOpacity(content.Opacity), 5}", "TestRandomDocumentsSurviveSaving"},
	{"楕円の線を保存する", format, "&ellipseJSON{encodeFill(content.Fill), encodeStroke(content.Stroke),", "&ellipseJSON{encodeFill(content.Fill), nil,", "TestRandomDocumentsSurviveSaving"},
	{"前の版のファイルも、保存すると、いまの版になる", saving, "encode(formatVersion, version, savedAt)", "encode(oldestVersion, version, savedAt)", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"設定のない文字は、書体を書かずに保存する", format, "`json:\"font,omitzero\"`", "`json:\"font\"`", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"文字の書体を保存する", format, "Font: e.Text.Font", "Font: \"\"", "TestRandomDocumentsSurviveSaving"},
	{"文字の行間を保存する", format, "LineHeight: decodeLength(e.Text.LineHeight)", "LineHeight: nil", "TestRandomDocumentsSurviveSaving"},
	{"文字の揃えを保存する", format, "Align: e.Text.Align", "Align: \"\"", "TestRandomDocumentsSurviveSaving"},
	{"文字の幅の種類を保存する", format, "AutoWidth: e.Text.AutoWidth", "AutoWidth: false", "TestRandomDocumentsSurviveSaving"},
	{"Mac の書体の一覧に、スタイル名を入れる", coreText, "taken(from.style)", "\"\"", "TestInstalledFontsAreOffered"},
	{"斜体を、斜体として一覧に入れる", coreText, "from.slant != 0", "false", "TestInstalledFontsAreOffered"},
	{"Mac にない書体は、ないと答える", systemFont, "http.NotFound(w, r)\n", "\n", "TestOnlyTheFontAskedForIsSent"},
	{"別の書体が見つかったら、ないと答える", coreText, "f.Name != name", "false", "TestOnlyTheFontAskedForIsSent"},
	{"UTF-8 でない名前に、書体を返さない", coreText, "\t\tuse(nil)\n\t\treturn\n\t}\n\twanted", "\t\tname = \"HiraginoSans-W6\"\n\t}\n\twanted", "TestOnlyTheFontAskedForIsSent"},
	{"上限を超えた書体を、使うたびに読み直さない", fonts, "    if (bytes + data.byteLength > most) return;\n", "    if (bytes + data.byteLength > most) throw new Error();\n", "Mac にない書体と、上限を超えた書体は、読み直さない"},
	{"文書が名指しした可変書体を、渡さない", systemFont, "if faces = usable(faces); len(faces) == 0 {", "if len(faces) == 0 {", "TestVariableFontsAreNotSentEvenIfAFileNamesThem"},
	{"CanvasKit で読めない hvgl の書体を、一覧に入れない", systemFont, "\"hvgl\", ", "", "TestUnreadableFontsAreNotOffered"},
	{"可変書体を、一覧に入れない", systemFont, ", \"fvar\"", "", "TestUnreadableFontsAreNotOffered"},
	{"記号だけの書体を、一覧に入れない", systemFont, " || !f.unicode", "", "TestSymbolFontsAreNeitherOfferedNorSent"},
	{"記号用の対応表を、Unicode の表として数えない", systemFont, "(encoding == 1 || encoding == 10)", "(encoding == 0 || encoding == 1 || encoding == 10)", "TestFontsNeedACharacterMapForUnicode"},
	{"Windows の全 Unicode の表だけの書体を、外さない", systemFont, " || encoding == 10", "", "TestFontsNeedACharacterMapForUnicode"},
	{"対応表の数より後ろを、表として読まない", systemFont, " && at < 4+8*int(be.Uint16(cmap[2:]))", "", "TestFontsNeedACharacterMapForUnicode"},
	{"4 バイトに足りない表の終わりも、検査値に数える", systemFont, "sum := be.Uint32(append(slices.Clone(table.data[whole:]), 0, 0, 0, 0))", "sum := uint32(0)", "TestTablesAreJoinedIntoOneFontFile"},
	{"同じ名前の書体は、1 つだけ一覧に入れる", systemFont, "return a.Name == b.Name", "return a.path == b.path && a.Name == b.Name", "TestUnreadableFontsAreNotOffered"},
	{"太さの値が同じ書体は、usWeightClass の順に並べる", systemFont, "cmp.Compare(a.class, b.class), ", "", "TestUnreadableFontsAreNotOffered"},
	{"CFF の書体は、OpenType の印を付けて組み直す", systemFont, "version = 0x4f54544f", "_ = version", "TestTablesAreJoinedIntoOneFontFile"},
	{"組み直した書体の表に、検査値を付ける", systemFont, "sum += be.Uint32(table.data[i:])", "sum = be.Uint32(table.data[i:])", "TestTablesAreJoinedIntoOneFontFile"},
	{"組み直した書体の表を、4 バイトの境界に置く", systemFont, "return -len(t.data) & 3", "return 0", "TestTablesAreJoinedIntoOneFontFile"},
	{"知らない揃えの文字がある文書は開けない", check, "!slices.Contains([]Align{AlignLeft, AlignCenter, AlignRight}, content.Align)", "false", "TestNewRefusesBrokenDocuments"},
	{"文字の行間は、0 より小さくできない", check, "c.length(*content.LineHeight)", "error(nil)", "TestEveryValueIsCheckedDirectlyAndThroughVariables"},
	{"画面は、文字の書体を受け取る", drawn, "content.Font, length(content.LineHeight)", "\"\", length(content.LineHeight)", "TestScreenReceivesEverythingItDraws"},
	{"画面は、文字の行間を受け取る", drawn, "content.Font, length(content.LineHeight)", "content.Font, nil", "TestScreenReceivesEverythingItDraws"},
	{"画面は、文字の揃えを受け取る", drawn, "string(content.Align), content.AutoWidth,", "\"\", content.AutoWidth,", "TestScreenReceivesEverythingItDraws"},
	{"画面は、文字の幅の種類を受け取る", drawn, "string(content.Align), content.AutoWidth,", "string(content.Align), false,", "TestScreenReceivesEverythingItDraws"},
	{"文字の色だけを変えられる", framing, "\t\tcontent.Color = *fill\n", "", "TestChangeKeepsEverythingElse"},
	{"文字の色は、外せない", framing, "\t\tif fill == nil {\n\t\t\treturn nil\n\t\t}\n\t\tcontent.Color = *fill", "\t\tif fill == nil {\n\t\t\treturn content\n\t\t}\n\t\tcontent.Color = *fill", "TestRefusedEditChangesNothing"},
	{"文字の内容だけを変えられる", framing, "text.Text = *c.Text", "_ = *c.Text", "TestChangeKeepsEverythingElse"},
	{"文字の書体だけを変えられる", framing, "text.Font = *c.Font", "_ = *c.Font", "TestChangeKeepsEverythingElse"},
	{"文字の大きさだけを変えられる", framing, "text.FontSize = document.Direct(*c.FontSize)", "_ = *c.FontSize", "TestChangeKeepsEverythingElse"},
	{"文字の行間だけを変えられる", framing, "text.LineHeight = &height", "_ = &height", "TestChangeKeepsEverythingElse"},
	{"文字の揃えだけを変えられる", framing, "text.Align = document.Align(*c.Align)", "_ = *c.Align", "TestChangeKeepsEverythingElse"},
	{"文字の幅の種類だけを変えられる", framing, "text.AutoWidth = *c.AutoWidth", "_ = *c.AutoWidth", "TestChangeKeepsEverythingElse"},
	{"文字ではない種類の文字は変えない", framing, "\ttext, ok := content.(document.Text)\n\tif !ok {\n\t\treturn nil\n", "\ttext, ok := content.(document.Text)\n\tif !ok {\n\t\treturn content\n", "TestRefusedEditChangesNothing"},
	{"新しい文字を、指定した親の中に置く", framing, "document.InElement(*text.Parent), now.Elements[*text.Parent].Children", "document.InPage(text.Page), now.Pages[text.Page].Children", "TestNewTextKeepsItsSettingsAndEntersItsParent"},
	{"新しい文字を、一番手前に置く", framing, "ID:     text.ID,\n\t\t\tParent: parent,\n\t\t\tIndex:  len(siblings)", "ID:     text.ID,\n\t\t\tParent: parent,\n\t\t\tIndex:  0 * len(siblings)", "TestNewTextKeepsItsSettingsAndEntersItsParent"},
	{"新しい文字の書体を残す", framing, "Font: text.Text.Font", "Font: \"\"", "TestNewTextKeepsItsSettingsAndEntersItsParent"},
	{"新しい文字の行間を残す", framing, "LineHeight: lengthOf(text.Text.LineHeight)", "LineHeight: nil", "TestNewTextKeepsItsSettingsAndEntersItsParent"},
	{"新しい文字の揃えを残す", framing, "Align: document.Align(text.Text.Align)", "Align: \"\"", "TestNewTextKeepsItsSettingsAndEntersItsParent"},
	{"新しい文字の幅の種類を残す", framing, "AutoWidth: text.Text.AutoWidth", "AutoWidth: false", "TestNewTextKeepsItsSettingsAndEntersItsParent"},
	{"同じ名前のファイルが 2 つあれば拒む", reading, "a.files[file.Name] != nil", "false", "TestBrokenFilesAreRefused"},
	{"画像を除く中身は、合わせて 64 MB を超えたら拒む", reading, "		left -= file.UncompressedSize64\n", "", "TestBrokenFilesAreRefused"},
	{"manifest.json は、展開する前に大きさを確かめる", reading, "file != nil && file.UncompressedSize64 > maxJSONSize", "false && file != nil", "TestBrokenFilesAreRefused"},
	{"画像が圧縮されたファイルを拒む", reading, "file.Method != zip.Store", "false", "TestBrokenFilesAreRefused"},
	{"要素の識別子の重複を拒む", format, "_, used := all[e.ID]; used", "_, used := all[e.ID]; false && used", "TestBrokenFilesAreRefused"},
	{"必須の項目がないファイルを拒む", reading, "!bytes.Equal(stored, want)", "false && !bytes.Equal(stored, want)", "TestBrokenFilesAreRefused"},
	{"形式にないファイルが入っていれば拒む", reading, "!expected[name]", "false && !expected[name]", "TestBrokenFilesAreRefused"},
	{"同じページが並んでも、2 度は展開しない", reading, "if listed[id] {", "if false && listed[id] {", "TestRepeatedPagesAreNotUnpackedRepeatedly"},
	{"中身の大きさの合計がファイルの大きさを超えれば拒む", reading, "file.CompressedSize64 > left", "false && file.CompressedSize64 > left", "TestFilesSharingTheSameDataAreRefused"},
	{"どの 1 バイトが変わっても、違う中身としては開かない", reading, "	return version, a.matches(version, needed)", "	return version, nil", "TestDamagedBytesNeverChangeTheDocument"},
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
	{"画面は、直線の向きを受け取る", drawn, "content.Opacity, content.Rising}", "content.Opacity, false}", "TestScreenReceivesEverythingItDraws"},
	{"画面は、多角形の角の数を受け取る", drawn, "content.Opacity, content.Sides}", "content.Opacity, 5}", "TestScreenReceivesEverythingItDraws"},
	{"画面は、線の太さを受け取る", drawn, "&Stroke{color(from.Color), from.Width}", "&Stroke{color(from.Color), 1}", "TestScreenReceivesEverythingItDraws"},
	{"新しいフレームを、一番手前に置く", framing, "ID:     element.ID,\n\t\t\tParent: parent,\n\t\t\tIndex:  len(siblings)", "ID:     element.ID,\n\t\t\tParent: parent,\n\t\t\tIndex:  0 * len(siblings)", "TestNewFrameIsPlacedInFrontAndUndoneOnce"},
	{"新しいフレームは、指定した位置に置く", framing, "X: element.X, Y: element.Y", "X: element.Y, Y: element.X", "TestNewFrameIsPlacedInFrontAndUndoneOnce"},
	{"新しい図形を、指定した親の中に置く", framing, "document.InElement(*element.Parent), now.Elements[*element.Parent].Children", "document.InPage(element.Page), now.Pages[element.Page].Children", "TestNewShapesKeepTheirLookAndEnterTheirParent"},
	{"新しい長方形の角丸を残す", framing, "CornerRadius: numberOf(e.Rectangle.CornerRadius)", "CornerRadius: document.Direct(0.0)", "TestNewShapesKeepTheirLookAndEnterTheirParent"},
	{"新しい楕円の線を残す", framing, "Stroke: strokeOf(e.Ellipse.Stroke)", "Stroke: nil", "TestNewShapesKeepTheirLookAndEnterTheirParent"},
	{"新しい直線の向きを残す", framing, "Rising: e.Line.Rising", "Rising: false", "TestNewShapesKeepTheirLookAndEnterTheirParent"},
	{"新しい多角形の角の数を残す", framing, "Sides: e.Polygon.Sides", "Sides: 5", "TestNewShapesKeepTheirLookAndEnterTheirParent"},
	{"塗りを外せる", framing, "filled(to.Content, nil)", "to.Content", "TestChangeKeepsEverythingElse"},
	{"楕円の塗りを変えられる", framing, "\tcase document.Ellipse:\n\t\tcontent.Fill = fill\n", "\tcase document.Ellipse:\n", "TestChangeKeepsEverythingElse"},
	{"多角形の塗りを変えられる", framing, "\tcase document.Polygon:\n\t\tcontent.Fill = fill\n", "\tcase document.Polygon:\n", "TestChangeKeepsEverythingElse"},
	{"線を外せる", framing, "now == nil || c.NoStroke", "now == nil", "TestChangeKeepsEverythingElse"},
	{"もうある線を、付け直さない", framing, "\tif now == nil {\n\t\tnow = strokeOf(c.AddStroke)", "\tif c.AddStroke != nil {\n\t\tnow = strokeOf(c.AddStroke)", "TestChangeKeepsEverythingElse"},
	{"線の太さを変えても、色を残す", framing, "\tto := *now\n", "\tto := document.Stroke{Width: now.Width}\n", "TestChangeKeepsEverythingElse"},
	{"不透明度を変えられる", framing, "\tcase document.Line:\n\t\tcontent.Opacity = opacity\n", "\tcase document.Line:\n", "TestChangeKeepsEverythingElse"},
	{"角丸だけを変えられる", framing, "shape.CornerRadius = document.Direct(*c.CornerRadius)", "_ = *c.CornerRadius", "TestChangeKeepsEverythingElse"},
	{"角の数だけを変えられる", framing, "shape.Sides = *c.Sides", "_ = *c.Sides", "TestChangeKeepsEverythingElse"},
	{"直線の向きだけを変えられる", framing, "line.Rising = *c.Rising", "_ = *c.Rising", "TestChangeKeepsEverythingElse"},
	{"直線の線は外せない", framing, "if !c.NoStroke {", "if c.NoStroke {\n\t\t\treturn content\n\t\t} else {", "TestRefusedEditChangesNothing"},
	{"当てはまらない種類の項目は変えられない", framing, "\tif !ok {\n\t\treturn nil\n\t}\n\tchange(&of)", "\tif !ok {\n\t\treturn content\n\t}\n\tchange(&of)", "TestRefusedEditChangesNothing"},
	{"要素の名前だけを変えられる", framing, "to.Name = *c.Name", "_ = *c.Name", "TestChangeKeepsEverythingElse"},
	{"要素の X だけを変えられる", framing, "to.X = *c.X", "_ = *c.X", "TestChangeKeepsEverythingElse"},
	{"要素の Y だけを変えられる", framing, "to.Y = *c.Y", "_ = *c.Y", "TestChangeKeepsEverythingElse"},
	{"要素の幅だけを変えられる", framing, "to.Width = *c.Width", "_ = *c.Width", "TestChangeKeepsEverythingElse"},
	{"要素の高さだけを変えられる", framing, "to.Height = *c.Height", "_ = *c.Height", "TestChangeKeepsEverythingElse"},
	{"フレームの塗りだけを変えられる", framing, "\tcase document.Frame:\n\t\tcontent.Fill = fill\n", "\tcase document.Frame:\n", "TestChangeKeepsEverythingElse"},
	{"長方形の塗りだけを変えられる", framing, "\tcase document.Rectangle:\n\t\tcontent.Fill = fill\n", "\tcase document.Rectangle:\n", "TestChangeKeepsEverythingElse"},
	{"フレームの塗りを変えても、モードを残す", framing, "\tcase document.Frame:\n\t\tcontent.Fill = fill\n", "\tcase document.Frame:\n\t\tcontent = document.Frame{Fill: fill}\n", "TestChangeKeepsEverythingElse"},
	{"長方形の塗りを変えても、角丸を残す", framing, "\tcase document.Rectangle:\n\t\tcontent.Fill = fill\n", "\tcase document.Rectangle:\n\t\tcontent = document.Rectangle{Fill: fill}\n", "TestChangeKeepsEverythingElse"},
	{"要素を変えても、画面に渡していない項目を残す", framing, "to document.Attributes) document.Attributes {\n", "to document.Attributes) document.Attributes {\n\tto.Click = nil\n", "TestChangeKeepsEverythingElse"},
	{"フレームの大きさを変えても、中の要素を変えない", framing, "updates = append(updates, document.UpdateElement{ID: element, Attributes: change.of(now.Elements[element].Attributes)})", "updates = append(updates, document.UpdateElement{ID: element, Attributes: change.of(now.Elements[element].Attributes)})\n\t\t\tfor _, inside := range now.Elements[element].Children {\n\t\t\t\tif _, listed := changes[inside]; !listed {\n\t\t\t\t\trow := now.Elements[inside].Attributes\n\t\t\t\t\trow.Width *= 2\n\t\t\t\t\tupdates = append(updates, document.UpdateElement{ID: inside, Attributes: row})\n\t\t\t\t}\n\t\t\t}", "TestChangeKeepsEverythingElse"},
	{"消す要素の遷移を外すことと、削除を、1 件の変更にする", framing, "\tchanged, err := d.session.Apply(id, revision, change(file.Document.Contents())...)\n\treturn changed.Revision, err\n", "\tfor _, operation := range change(file.Document.Contents()) {\n\t\tchanged, err := d.session.Apply(id, revision, operation)\n\t\tif err != nil {\n\t\t\treturn 0, err\n\t\t}\n\t\trevision = changed.Revision\n\t}\n\treturn revision, nil\n", "TestDeleteRemovesElementsWithTheirLinks"},
	{"まとめての変更を、1 つの操作にする", framing, "return append(reparent(now, outermost(now, slices.Collect(maps.Keys(into))), into), updates)", "operations := reparent(now, outermost(now, slices.Collect(maps.Keys(into))), into)\n\t\tfor _, update := range updates {\n\t\t\toperations = append(operations, update)\n\t\t}\n\t\treturn operations", "TestChangingManyElementsIsOneOperation"},
	{"動かす前の位置に、動かした量を足す", framing, "shifted(to.X, dx)", "shifted(0, dx)", "TestMoveAddsTheSameDistanceOnceToEachElement"},
	{"動かした要素の子を、二重に動かさない", framing, "\t\t\t\tfound = append(found, id)\n\t\t\t} else {\n\t\t\t\tvisit(now.Elements[id].Children)\n\t\t\t}\n", "\t\t\t\tfound = append(found, id)\n\t\t\t}\n\t\t\tvisit(now.Elements[id].Children)\n", "TestMoveAddsTheSameDistanceOnceToEachElement"},
	{"グループの中の要素も動かす", framing, "\t\t\t\tvisit(now.Elements[id].Children)\n", "\t\t\t\t_ = visit\n", "TestMoveAddsTheSameDistanceOnceToEachElement"},
	{"外へ出した要素を、いちばん手前に置く", framing, "Index: to.children + added[to.parent]}", "Index: 0}", "TestElementsLeavingAFrameComeToTheFront"},
	{"外へ出した複数の要素の、重なり順を保つ", framing, "Index: to.children + added[to.parent]}", "Index: to.children + min(added[to.parent], 0)}", "TestElementsLeavingAFrameComeToTheFront"},
	{"移す先から出る要素の分を、順番に数えない", framing, "\t\t\tadded[placeOf(now, element).parent]--\n", "", "TestElementsLeavingAFrameComeToTheFront"},
	{"内側のフレームから出した要素を、外側のフレームに残す", framing, "to := destinationOf(now, element, holder)", "to := destinationOf(now, element, holder[:0])", "TestElementsLeavingAFrameComeToTheFront"},
	{"外へ出しても、動かした量を足す", framing, "return append([]document.Operation{update}, reparent(now, moved, into)...)", "return append([]document.Operation{slices.DeleteFunc(update, func(update document.UpdateElement) bool {\n\t\t\t_, changing := into[update.ID]\n\t\t\treturn changing\n\t\t})}, reparent(now, moved, into)...)", "TestElementsLeavingAFrameComeToTheFront"},
	{"揃えた要素も、フレームの外へ移す", framing, "into[element] = *change.Into", "_ = *change.Into", "TestArrangedElementsLeaveTheirFramesInOneChange"},
	{"揃えて外へ移した要素を、画面が決めた位置に置く", framing, "append(reparent(now, outermost(now, slices.Collect(maps.Keys(into))), into), updates)", "append([]document.Operation{updates}, reparent(now, outermost(now, slices.Collect(maps.Keys(into))), into)...)", "TestArrangedElementsLeaveTheirFramesInOneChange"},
	{"揃えて外へ移した複数の要素の、重なり順を保つ", framing, "outermost(now, slices.Collect(maps.Keys(into)))", "slices.Sorted(maps.Keys(into))", "TestArrangedElementsLeaveTheirFramesInOneChange"},
	{"ほかのページのフレームへ移す依頼を断る", framing, " || pageOf(now, holder) != page {", " {", "TestRefusedEditChangesNothing"},
	{"中に入れない種類の要素へ移す依頼を断る", framing, "!document.Holds(now.Elements[holder].Content) || ", "", "TestOnlyFramesAndShapesWithAreaTakeMovedElements"},
	{"どのフレームにも、ページから入れられる", framing, "|| pageOf(now, holder) != page {", "|| pageOf(now, holder) != page || placeOf(now, id) == page {", "TestElementsEnteringAnotherElementComeToTheFront"},
	{"フレームに入れた要素を、いちばん手前に置く", framing, "children: len(now.Elements[holder].Children)}", "children: 0}", "TestElementsEnteringAnotherElementComeToTheFront"},
	{"移したフレームへの遷移を外さない", layering, "\tfor i, id := range ids {\n\t\tif err := d.insert(", "\tfor _, id := range ids {\n\t\tfor _, row := range d.elements {\n\t\t\tif link, ok := row.Click.(GoTo); ok && link.Frame == id {\n\t\t\t\trow.Click = nil\n\t\t\t}\n\t\t}\n\t}\n\tfor i, id := range ids {\n\t\tif err := d.insert(", "TestFrameKeepsItsIncomingLinksWhenItLeaves"},
	{"いま見ているページにない要素も、複製する", framing, "\tfor _, page := range now.Settings.PageOrder {\n", "\tfor _, page := range now.Settings.PageOrder[:1] {\n", "TestDuplicateIsPlacedInFrontOfTheOriginal"},
	{"複製は、指定した分だけずらす", framing, "DX: dx, DY: dy", "DX: 0, DY: 0", "TestDuplicateIsPlacedInFrontOfTheOriginal"},
	{"一緒に複製した要素は、互いの複製を指す", framing, "\t\treturn []document.Operation{document.DuplicateElements{As: copies, DX: dx, DY: dy}}\n", "\t\tvar operations []document.Operation\n\t\tfor element, copied := range copies {\n\t\t\toperations = append(operations, document.DuplicateElements{As: map[document.ElementID]document.ElementID{element: copied}, DX: dx, DY: dy})\n\t\t}\n\t\treturn operations\n", "TestDuplicateIsPlacedInFrontOfTheOriginal"},
	{"親と一緒に選んだ子を、二重に複製しない", framing, "outermost(now, slices.Collect(maps.Keys(as)))", "slices.DeleteFunc(slices.Collect(maps.Keys(as)), func(id document.ElementID) bool { return len(now.Elements[id].Name) == 0 })", "TestDuplicateIsPlacedInFrontOfTheOriginal"},
	{"一緒に削除する要素の間の遷移を、先に外す", framing, "\t\t\t\trow.Click = nil\n", "", "TestDeleteRemovesElementsWithTheirLinks"},
	{"親と一緒に選んだ子の削除で、失敗しない", framing, "\t\troots := outermost(now, elements)\n", "\t\troots := elements\n", "TestDeleteRemovesElementsWithTheirLinks"},
	{"もうない要素は、複製の対象から除く", framing, "outermost(now, slices.Collect(maps.Keys(as)))", "slices.Collect(maps.Keys(as))", "TestNothingLeftToEditIsNotAChange"},
	{"もうない要素は、移動の対象から除く", framing, "moved := outermost(now, elements)\n", "moved := append(outermost(now, elements), slices.DeleteFunc(slices.Clone(elements), func(id document.ElementID) bool { _, found := now.Elements[id]; return found })...)\n", "TestNothingLeftToEditIsNotAChange"},
	{"もうない要素は、削除の対象から除く", framing, "roots := outermost(now, elements)\n", "roots := append(outermost(now, elements), slices.DeleteFunc(slices.Clone(elements), func(id document.ElementID) bool { _, found := now.Elements[id]; return found })...)\n", "TestNothingLeftToEditIsNotAChange"},
	{"画面が知っている番号で変更する", framing, "d.session.Apply(id, revision,", "d.session.Apply(id, file.Revision,", "TestRefusedEditChangesNothing"},
	{"塗りのない種類に、塗りを付けない", framing, "\t\tcontent.Color = *fill\n\t\treturn content\n\t}\n\treturn nil\n", "\t\tcontent.Color = *fill\n\t\treturn content\n\t}\n\treturn content\n", "TestRefusedEditChangesNothing"},
	{"移す先の番号は、動かす要素を除いて数える", arranging, "slices.Index(staying, *to.Before)", "slices.Index(children, *to.Before)", "TestPlacingFindsThePositionInTheCurrentDocument"},
	{"前に入れる要素を指定しなければ、一番手前に入れる", arranging, "index := len(staying)", "index := 0", "TestPlacingFindsThePositionInTheCurrentDocument"},
	{"一覧で移した要素を、横に寄せる", arranging, "row.X += by[element].X", "_ = by[element].X", "TestPlacingFindsThePositionInTheCurrentDocument"},
	{"一覧で移した要素を、縦に寄せる", arranging, "row.Y += by[element].Y", "_ = by[element].Y", "TestPlacingFindsThePositionInTheCurrentDocument"},
	{"指定した要素の前に入れる", arranging, "slices.Index(staying, *to.Before)", "slices.Index(staying, *to.Before) + 1", "TestPlacingFindsThePositionInTheCurrentDocument"},
	{"「背面へ」は、手前に動かさない", arranging, "Forward: forward", "Forward: true", "TestOrderVisibilityAndLockAreOneChange"},
	{"隠した要素の中の要素には、印を付けない", framing, "found = append(found, id)\n			} else {", "found = append(found, id)\n			}\n			if len(now.Elements[id].Children) > 0 {", "TestOrderVisibilityAndLockAreOneChange"},
	{"隠すと、非表示になる", arranging, "to.Hidden = hidden", "_ = hidden", "TestOrderVisibilityAndLockAreOneChange"},
	{"ロックすると、ロック中になる", arranging, "to.Locked = locked", "_ = locked", "TestOrderVisibilityAndLockAreOneChange"},
	{"非表示の要素を、表示に戻せる", arranging, "to.Hidden = hidden", "to.Hidden = to.Hidden || hidden", "TestShowingAndUnlockingBringBackTheDocument"},
	{"親と一緒に選んだ子は、親ごとグループに入れる", arranging, "grouped := outermost(now, elements)", "grouped := slices.DeleteFunc(slices.Clone(elements), func(id document.ElementID) bool { return len(now.Elements[id].Children) > 0 })", "TestGroupingAndUngroupingAreOneChange"},
	{"グループでない要素を一緒に選んでも、グループを解除する", arranging, "slices.DeleteFunc(outermost(now, elements), func", "slices.DeleteFunc(outermost(now, elements)[:min(1, len(elements))], func", "TestGroupingAndUngroupingAreOneChange"},
	{"もうない要素だけなら、グループを作らない", arranging, "		if len(grouped) == 0 {\n			return nil\n		}\n", "", "TestLayerEditsSkipElementsThatAreGone"},
	{"もうない要素の前へは移さない", arranging, "slices.Index(staying, *to.Before)", "max(0, slices.Index(staying, *to.Before))", "TestRefusedLayerEditsChangeNothing"},
	{"ロック中の要素は、画面からの操作でも隠せない", operations, "} else if err := d.writable(op.ID); err != nil {", "} else if err := d.writable(op.ID); err != nil && !op.Attributes.Hidden {", "TestRefusedLayerEditsChangeNothing"},
	{"画面は、グループかどうかを受け取る", drawn, "		to.Group = &Group{}\n", "", "TestScreenReceivesEverythingItDraws"},
	{"画面は、ロック中かどうかを受け取る", drawn, "Locked: row.Locked, ", "", "TestScreenReceivesEverythingItDraws"},
	{"フレームの名前が、開き直しても残る", managing, "\treturn w.session.Open(contents, version.Revision)\n", "\tfor id, row := range contents.Elements {\n\t\trow.Name = \"\"\n\t\tcontents.Elements[id] = row\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestFramesSurviveReopening"},
	{"フレームの大きさが、開き直しても残る", managing, "\treturn w.session.Open(contents, version.Revision)\n", "\tfor id, row := range contents.Elements {\n\t\trow.Width, row.Height = 0, 0\n\t\tcontents.Elements[id] = row\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestFramesSurviveReopening"},
	{"フレームの背景色が、開き直しても残る", managing, "\treturn w.session.Open(contents, version.Revision)\n", "\tfor id, row := range contents.Elements {\n\t\trow.Content = document.Frame{}\n\t\tcontents.Elements[id] = row\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestFramesSurviveReopening"},
	{"前の変更の応答を待ってから、次の変更を送る", edits, "before.then(() => send(revision))", "send(revision)", "続けて送った変更は、画面の更新を待たずに、順番どおりにすべて確定する"},
	{"次の変更に、前の変更で進んだ番号を付ける", edits, "send(revision)).then(learn)", "send(revision)).then(() => {})", "続けて送った変更は、画面の更新を待たずに、順番どおりにすべて確定する"},
	{"知っている番号を、古い番号に戻さない", edits, "Math.max(revision, known)", "known", "取り消しなどで進んだ番号を表示した後は、その番号で変更する"},
	{"表示した番号で変更する", edits, "    shown(known: number) {\n      learn(known);\n", "    shown(known: number) {\n", "取り消しなどで進んだ番号を表示した後は、その番号で変更する"},
	{"変更が断られた後も、次の変更を送る", edits, "      .catch(() => {\n        refused = true;\n      })\n", "", "まだ表示していない変更があれば失敗を返し、表示した後の変更は受け付ける"},
	{"欄を離れるのを待たずに、確定前の値を確定する", edits, "async () => {\n    confirmAll();\n", "async () => {\n", "確定は、すべての欄の値と、送っている途中の値が届くまで待つ"},
	{"確定した値が Go に届くまで待つ", edits, "    await Promise.all(sending);\n", "", "確定は、すべての欄の値と、送っている途中の値が届くまで待つ"},
	{"値を送る処理が待ってから edit を呼ぶことを、型の検査で止める", edits, "Promise<void> & { [queuedWithoutWaiting]: true }", "Promise<void> & { [queuedWithoutWaiting]?: true }", "値を送る処理が、edit を呼ぶ前に待つと、型の検査で止まる"},
	{"取り消しの前に、確定前の値を確定する", edits, "const confirmed = confirm();", "const confirmed = Promise.resolve();", "取り消しは、確定前の値を確定してから、続けて選んだ順に行う"},
	{"取り消しで進んだ番号を、次の取り消しに付ける", edits, "      const confirmed = confirm();\n", "      const confirmed = confirm();\n      const known = revision;\n      send = ((step) => () => step(known))(send);\n", "取り消しは、確定前の値を確定してから、続けて選んだ順に行う"},
	{"確定前の値が断られたら、その前の変更を取り消さない", edits, "        await confirmed;\n", "        await confirmed.catch(() => {});\n", "確定前の値が断られたら、その前の変更を取り消さない"},
	{"値の確定を待つ間に始めた変更を、先に押した取り消しより先に送らない", edits, "return edit(async (revision) => {\n        await confirmed;\n        return send(revision);\n      });", "return confirmed.then(() => edit(send));", "取り消しは、値の確定を待つ間に始めた変更より先に送る。値が断られて取り消さなくても、その変更は送る"},
	{"保存の前に、確定前の値を確定する", edits, "      await confirm().catch(() => {});\n", "", "保存は、確定前の値が届いてから行い、断られても行う"},
	{"確定前の値が断られても、保存する", edits, "await confirm().catch(() => {});", "await confirm();", "保存は、確定前の値が届いてから行い、断られても行う"},
	{"画面を離れる前に、確定前の値を確定する", edits, "    confirmAll();\n    const last = before;\n", "    if (unanswered.size === 0) return;\n    confirmAll();\n    const last = before;\n", "画面を離れる前に、確定前の値も、送っているほかの変更も届くまで待ち、断られたら知らせる"},
	{"画面を離れる前に、確定前の値でない変更も待つ", edits, "await Promise.all(unanswered);", "await Promise.all(sending);", "画面を離れる前に、確定前の値も、送っているほかの変更も届くまで待ち、断られたら知らせる"},
	{"画面を離れるのを待つ間に始めた入力も、届くまで待つ", edits, "waiting.size > 0 || before !== last", "before !== last", "画面を離れるのを待つ間に始めた入力と変更も、届くまで待ち、断られたら知らせる"},
	{"画面を離れるのを待つ間に始めた変更も、届くまで待つ", edits, "waiting.size > 0 || before !== last", "waiting.size > 0", "画面を離れるのを待つ間に始めた入力と変更も、届くまで待ち、断られたら知らせる"},
	{"届いた変更の失敗を、次に画面を離れるときまで残さない", edits, "        unanswered.delete(sent);\n", "", "画面を離れる前に、確定前の値も、送っているほかの変更も届くまで待ち、断られたら知らせる"},
	{"確定した値が Go に届くまで、確定前の値があると知らせる", edits, "waiting.size + unanswered.size > 0", "waiting.size > 0", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"確定前の値があることを知らせる", edits, "waiting.size + unanswered.size > 0", "unanswered.size > 0", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"断られたことを知らせる", edits, "        refused = true;\n", "", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"前に断られたことを、次の値に持ち越さない", edits, "    if (held && reported !== \"held\") refused = false;\n", "", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"変わったときだけ知らせる", edits, "    if (state === reported) return;\n", "", "確定前の値があるか、断られたかを、変わるたびに順番に知らせる"},
	{"欄を通らない変更を送り始めたら、確定前の値があると知らせる", edits, "    unanswered.add(sent);\n    tell();\n", "    unanswered.add(sent);\n", "欄を通らない変更も、送っている間は確定前の値があると知らせ、断られたらそう知らせる"},
	{"欄を通らない変更が届いたら、確定前の値がなくなったと知らせる", edits, "        unanswered.delete(sent);\n        tell();\n", "        unanswered.delete(sent);\n", "欄を通らない変更も、送っている間は確定前の値があると知らせ、断られたらそう知らせる"},
	{"欄を通らない変更が断られたら、断られたと知らせる", edits, "        refused = true;\n", "        refused = sending.size > 0;\n", "欄を通らない変更も、送っている間は確定前の値があると知らせ、断られたらそう知らせる"},
	{"確定した値を、新しい文書が出るまで欄に残す", edits, "({ at }) => at <= displayed", "() => true", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"取り消した後の文書だけが届いても、確定した値を欄に残さない", edits, "({ at }) => at <= displayed", "({ at }) => at === displayed", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"断られた値を、欄に残さない", edits, "            }, drop)", "            }, () => {})", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"読めない値を、欄に残さない", edits, "} else drop();", "}", "確定した値は、その変更より後の文書が表示されるまで欄に残し、断られたらすぐに捨てる"},
	{"左へドラッグしても、フレームを置ける", frames, "Math.round(Math.min(from.x, to.x))", "Math.round(from.x)", "どの向きにドラッグしても、角から角までのフレームになる"},
	{"上へドラッグしても、フレームを置ける", frames, "Math.round(Math.min(from.y, to.y))", "Math.round(from.y)", "どの向きにドラッグしても、角から角までのフレームになる"},
	{"置くフレームの位置を整数にする", frames, "Math.round(Math.min(from.x, to.x))", "Math.min(from.x, to.x)", "置くフレームの位置と大きさは、整数になる"},
	{"押しただけでは、フレームを置かない", frames, "  if (side(width, height) * zoom < SMALLEST_DRAG) return undefined;\n", "", "画面の上で 4 ポイントに満たないドラッグは、フレームにしない"},
	{"ドラッグの短さを、画面の上の長さで決める", frames, "side(width, height) * zoom", "side(width, height)", "画面の上で 4 ポイントに満たないドラッグは、フレームにしない"},
	{"置くのを断られたら、前の選択に戻す", frames, "now === refused ? back : now", "now", "置くか複製するのを断られたら、前の選択に戻す"},
	{"置くのを断られても、その間に選んだものは残す", frames, "now === refused ? back : now", "back", "置くか複製するのを断られたら、前の選択に戻す"},
	{"複製するものがなかったら、選択を戻すために知らせる", edits, "  if (next === revision) act();\n", "", "何も変わらなかった変更だけを知らせ、その後の変更は続けられる"},
	{"複製できたら、選択を戻さない", edits, "  if (next === revision) act();\n", "  act();\n", "何も変わらなかった変更だけを知らせ、その後の変更は続けられる"},
	{"複製できなかった複製に、選択を戻さない", frames, "known.get(before) ?? before", "before", "続けて複製して、どれも複製できなければ、最初の選択に戻す"},
	{"非表示のフレームの名前を出さない", frames, "frame && !hidden", "frame", "名前を出すのは、ページの直下にある、見えているフレームだけにする"},
	{"フレームではない要素の名前を出さない", frames, "frame && !hidden", "!hidden", "名前を出すのは、ページの直下にある、見えているフレームだけにする"},
	{"要素がないページでは、初めからフレームのツールにする", frames, "page && isEmpty(page) ? \"frame\" : \"select\"", "\"select\"", "ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる"},
	{"置いた後は、選択のツールに戻る", frames, "page && isEmpty(page) ? \"frame\" : \"select\"", "\"frame\"", "ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる"},
	{"選んだツールを使う", frames, "chosen ?? (page", "(page", "ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる"},
	{"ページにある名前を、新しいフレームに付けない", frames, "while (used.has(`${base}${number}`)) number++;", "number = used.size + 1;", "フレームの名前は、ページの中で空いている最も小さい番号にする"},
	{"ほかのページの名前は、番号に数えない", frames, "(page.children ?? []).map((id) => document.elements![id]!.name)", "Object.values(document.elements!).map((element) => element!.name)", "フレームの名前は、ページの中で空いている最も小さい番号にする"},
	{"新しいフレームの背景は白にする", shapes, "fill: solid(255, 255, 255)", "fill: solid(0, 0, 0)", "フレームのツールでは、要素の上から始めても、離した所までのフレームを置く"},
	{"図形を、見える塗りで置く", shapes, "solid(217, 217, 217)", "solid(255, 255, 255)", "図形のツールで引くと、その図形を、見える色で置く"},
	{"図形のボタンに、選んでいる図形の絵を出す", shapes, "?.shape ?? \"rectangle\"", " && \"rectangle\" || \"rectangle\"", "図形のボタンには、選んでいる図形の絵を出し、選んでいなければ長方形にする"},
	{"多角形は、五角形で置く", shapes, "sides: 5", "sides: 6", "図形のツールで引くと、その図形を、見える色で置く"},
	{"右上がりに引いた直線の向きを残す", shapes, "(to.x - from.x) * (to.y - from.y) < 0", "false", "図形も、どの向きへ引いても、角から角までになる。直線は、引いた向きを残す"},
	{"水平と垂直の直線を置ける", shapes, "tool === \"line\" ? Math.max : Math.min", "Math.min", "短すぎるドラッグでは図形を置かない。直線は、水平と垂直なら置く"},
	{"細すぎる図形は置かない", shapes, "tool === \"line\" ? Math.max : Math.min", "Math.max", "短すぎるドラッグでは図形を置かない。直線は、水平と垂直なら置く"},
	{"図形を、一番手前のフレームに置く", selecting, "if (enters) into = holder;", "if (enters) into ??= holder;", "図形は、押した所で一番手前のフレームの中に、その座標で置く。フレームの外ならページに置く"},
	{"図形の位置を、親の座標にする", shapes, "x: x - origin.x", "x", "図形は、押した所で一番手前のフレームの中に、その座標で置く。フレームの外ならページに置く"},
	{"フレームは、ほかのフレームの中に置かない", shapes, " && tool !== \"frame\"", "", "図形は、押した所で一番手前のフレームの中に、その座標で置く。フレームの外ならページに置く"},
	{"共通部品の中に図形を置かない", selecting, "Infinity).filter(({ holds }) => holds)", "Infinity)", "図形は、押した所で一番手前のフレームの中に、その座標で置く。フレームの外ならページに置く"},
	{"描く図形より大きくない長方形の中には置かない", selecting, "sizeOf(placed) < sizeOf(holder.node)", "sizeOf(placed) <= sizeOf(holder.node)", "図形は、描き始めた所の長方形、楕円、多角形の中に、それより小さければ置く"},
	{"描くと手前の要素に隠れる長方形の中には置かない", selecting, "endsBehind || !isHidden()", "true", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"長方形の外側のフレームに置いて隠れないなら、長方形の中には置かない", selecting, "!!into && !holder.within.includes(into.node.id)", "!!into", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"置かないと裏に回る長方形の中には、手前の要素に隠れても置く", selecting, "endsBehind || !isHidden()", "!isHidden()", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"入る先を、枠ではなく、描いた図形の形で決める", shapes, "nodeOf(onPage, look)", "nodeOf(onPage, {})", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"描くと手前の直線に隠れる長方形の中には置かない", selecting, "seen: piece.clip ? overlap(painted(piece.node), piece.clip) : painted(piece.node)", "seen: piece.seen", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"多角形の辺に沿って描いた直線は、中に置く", shapes, "stroke: { color: NEW_STROKE.color.direct, width: NEW_STROKE.width }, ", "", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"描いた図形が見えなくなるフレームの中には置かない", selecting, ".filter((holder) => meets(holder, placed))", "", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"ロック中の要素の裏に隠れるフレームの中には置かない", selecting, "=== \"frame\" ? !isCovered(holder, at) :", "=== \"frame\" ? true :", "描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない"},
	{"置く図形を、親の一番手前に描く", shapes, "[...(to.children ?? []), id]", "[id, ...(to.children ?? [])]", "ドラッグの途中と置いた直後は、置く要素を加えた文書を描く"},
	{"届いた要素を、二重に描かない", shapes, "elements?.[id] || ", "", "ドラッグの途中と置いた直後は、置く要素を加えた文書を描く"},
	{"置く先のフレームが消えても、止まらない", shapes, "(parent !== undefined && !holder)", "false", "ドラッグの途中と置いた直後は、置く要素を加えた文書を描く"},
	{"図形の名前を、種類で決める", shapes, "SHAPES.find(({ shape }) => drawn[shape])?.name", "undefined", "図形の名前は種類で決め、同じ親の中で空いている最も小さい番号にする"},
	{"図形の番号を、親の中で数える", shapes, "parent === undefined ? page : document.elements?.[parent]", "page", "図形の名前は種類で決め、同じ親の中で空いている最も小さい番号にする"},
	{"メニューのキーを、実際に効くキーと合わせる", shapes, "key: \"O\"", "key: \"E\"", "図形のメニューに出すキーは、その図形を選ぶキーと同じにする"},
	{"最初の画面に、スマホの大きさがある", frames, "{ name: \"スマホ\", width: 390, height: 844 }", "{ name: \"スマホ\", width: 375, height: 812 }", "最初の画面は、スマホ、Webサイト、正方形の大きさから選べる"},
	{"重なった要素は、手前のものを選ぶ", selecting, "pressed = piecesAt(pieces, at, zoom).at(-1)", "pressed = piecesAt(pieces, at, zoom).at(0)", "重なった要素は、手前を選ぶ"},
	{"フレームの中の要素も選べる", selecting, "node.type === \"frame\" ? node.children", "node.type !== \"frame\" ? []: false ? node.children", "押した所で一番手前にある要素を選ぶ。フレームの中の要素も、どの種類でも選べる"},
	{"ロック中の要素を選ばない", selecting, "if (!node.locked) found.push(", "if (true) found.push(", "非表示の要素と、自分か祖先がロック中の要素は選べず、後ろの要素を選ぶ"},
	{"切り取られた部分を選ばない", selecting, "(!clip || contains(clip, at)) && ", "", "親のフレームに切り取られた部分は選べない"},
	{"切り取られた部分を、囲む範囲に数えない", selecting, "clip ? overlap(node, clip) : node", "node", "範囲で選ぶのは、見えている部分がすべて入った要素にする。フレームが入ったら、中の要素は選ばない"},
	{"角丸の外側を選ばない", selecting, "return rounded === 0 || Math.hypot(dx, dy) <= rounded + outside", "return true", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"角丸を、描くときと同じ半径に抑える", selecting, "Math.min(node.radius, width / 2, height / 2)", "node.radius", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"フレームの端に接するだけの要素は、見えないとみなす", selecting, "seen.width >= Math.min(node.width, 1) / 2", "seen.width >= 0", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"フレームの下の端でも、見えるかどうかを決める", selecting, " && seen.height >= Math.min(node.height, 1) / 2", "", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"幅が 0 の要素を、フレームの中から出さない", selecting, "seen.width >= Math.min(node.width, 1) / 2", "seen.width >= 0.5", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"端の上に置いた水平と垂直の直線を、フレームの中から出さない", selecting, "  if (Math.min(node.width, node.height) < THINNEST) return true;\n", "", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"幅か高さがほぼ 0 の要素も、フレームの中から出さない", selecting, "Math.min(node.width, node.height) < THINNEST", "Math.min(node.width, node.height) === 0", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"角丸で切り取られた角だけが重なる要素は、見えないとみなす", selecting, "return covers(node, at, 1);", "return true;", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"多角形と斜めの直線は、枠だけが重なっても、見えないとみなす", selecting, "corners.some((corner) => depthOf(corner) > 0)", "corners.length > 0", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"斜めの直線が、フレームの角に触れるだけなら、見えないとみなす", selecting, "depthOf(corner) > 0", "depthOf(corner) >= 0", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"多角形と直線は、枠の中心に近い点だけで決めない", selecting, "  if (node.type === \"line\" || node.type === \"polygon\") {\n    const { x, y, width, height } = range;", "  if (node.type === \"frame\") {\n    const { x, y, width, height } = range;\n    const node = { type: \"line\", ends: [], corners: [] };", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"円の一部が見えていれば、フレームの中に残す", selecting, "Math.min(Math.max(center, start), start + length)", "start", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"範囲に触れただけの要素を選ばない", selecting, "!encloses(area, seen)", "overlap(area, seen).width <= 0 || overlap(area, seen).height <= 0", "範囲で選ぶのは、見えている部分がすべて入った要素にする。フレームが入ったら、中の要素は選ばない"},
	{"切り取られて見えない部分を、範囲の判定に数えない", selecting, "filter(({ seen }) => !encloses(area, seen))", "filter(({ node }) => !encloses(area, node))", "範囲で選ぶのは、見えている部分がすべて入った要素にする。フレームが入ったら、中の要素は選ばない"},
	{"フレームを範囲で選んだら、中の要素を選ばない", selecting, "return outermost(pieces, visible.map(unitOf).filter((id) => !outside.has(id)));", "return visible.map(unitOf).filter((id) => !outside.has(id));", "範囲で選ぶのは、見えている部分がすべて入った要素にする。フレームが入ったら、中の要素は選ばない"},
	{"範囲に入った要素を、要素ごとに全要素から探さない", selecting, "  const outside = new Set(visible.filter(({ seen }) => !encloses(area, seen)).map(unitOf));\n  return outermost(pieces, visible.map(unitOf).filter((id) => !outside.has(id)));", "  const outside = visible.filter(({ seen }) => !encloses(area, seen)).map(unitOf);\n  return outermost(pieces, visible.map(unitOf).filter((id) => !outside.includes(id)));", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"見えない要素を、範囲で選ばない", selecting, "seen[side] > 0 ||", "true ||", "見えない要素は、範囲で選ばない"},
	{"部品の一部だけが範囲に入っても、選ばない", selecting, "(id) => !outside.has(id)", "(id) => outside.size >= 0", "置いた共通部品は、部品 1 つとして選び、枠は描かれている大きさにする"},
	{"部品の枠は、中のすべての要素を囲む", selecting, "around([boxes.get(node.id) ?? node, node])!", "boxes.get(node.id) ?? around([node])!", "置いた共通部品は、部品 1 つとして選び、枠は描かれている大きさにする"},
	{"選んだ要素の枠を、要素ごとに全要素から探さない", selecting, "const box = boxes.get(id);", "const box = around(pieces.filter(({ node }) => node.id === id).map(({ node }) => node));", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"枠の幅に、計算の誤差を出さない", scene, "rect.x - x + rect.width", "rect.x + rect.width - x", "枠の大きさは、位置に小数があっても、文書の値と同じになる"},
	{"枠の高さに、計算の誤差を出さない", scene, "rect.y - y + rect.height", "rect.y + rect.height - y", "枠の大きさは、位置に小数があっても、文書の値と同じになる"},
	{"右の欄の大きさを、枠の下と違う桁で丸めない", selecting, "...neat(boxOf(element, node)), id", "...neat(boxOf(element, node)), width: Math.round(node.width), height: Math.round(node.height), id", "枠の大きさは、位置に小数があっても、文書の値と同じになる"},
	{"共通部品の大きさは変えられない", selecting, "if (!group) return !instance;", "if (!group) return true;", "置いた共通部品は、部品 1 つとして選び、枠は描かれている大きさにする"},
	{"祖先も選んでいる要素を、対象から除く", selecting, " && !within.some((id) => wanted.has(id))", "", "祖先も選んでいる要素は、祖先だけを対象にする。グループを挟んでも同じにする"},
	{"動かす対象を、選んだ識別子の一覧から要素ごとに探さない", selecting, "wanted.has(node.id) && !within", "ids.includes(node.id) && !within", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"グループの枠は、中の要素から求める", selecting, "...boxes.get(piece.node.id) }", "}", "選んだグループの枠は、中の見えている要素を囲む。見えている要素がなければ、グループの位置に大きさ 0 で出す"},
	{"入れ子のグループの枠も、外のグループの枠に入れる", selecting, "element.group ? [...inside, id]", "element.group ? [id]", "選んだグループの枠は、中の見えている要素を囲む。見えている要素がなければ、グループの位置に大きさ 0 で出す"},
	{"フレームからはみ出した要素を、グループの枠に入れない", selecting, "element.frame ? [] : inside", "inside", "選んだグループの枠は、中の見えている要素を囲む。見えている要素がなければ、グループの位置に大きさ 0 で出す"},
	{"グループの枠には、ロック中の要素も入れる", selecting, "for (const id of enclosing.get(node.id)!)", "for (const id of node.locked ? [] : enclosing.get(node.id)!)", "選んだグループの枠は、中の見えている要素を囲む。見えている要素がなければ、グループの位置に大きさ 0 で出す"},
	{"ロック中の要素が中にあるグループには、ハンドルを出さない", selecting, "!document.elements![id]!.locked && ", "", "中に、ロック中の要素か共通部品があるグループと、幅か高さがないグループには、ハンドルを出さない"},
	{"共通部品が中にあるグループには、ハンドルを出さない", selecting, " && !document.elements![id]!.instance", "", "中に、ロック中の要素か共通部品があるグループと、幅か高さがないグループには、ハンドルを出さない"},
	{"幅か高さがないグループには、ハンドルを出さない", selecting, "width > 0 && height > 0 && ", "", "中に、ロック中の要素か共通部品があるグループと、幅か高さがないグループには、ハンドルを出さない"},
	{"枠と欄の値を、小数第 3 位に丸める", selecting, "Math.round(value * 1e3) / 1e3", "value", "選択の枠と右の欄の値は、小数第 3 位に丸める"},
	{"選択の枠の値を、どの要素でも丸める", selecting, "...neat(box), id", "...box, id", "選択の枠と右の欄の値は、小数第 3 位に丸める"},
	{"右の欄の値を、どの要素でも丸める", selecting, "...neat(boxOf(element, node)), id", "...boxOf(element, node), id", "選択の枠と右の欄の値は、小数第 3 位に丸める"},
	{"範囲で選ぶとき、グループの枠の内側の、要素がない所は数えない", selecting, "seen: { ...at, width: 0, height: 0 }", "seen: { ...at, width: 999, height: 999 }", "グループの、要素がない所は押せない。範囲では、見えている要素がすべて入ったグループを選ぶ"},
	{"ロック中のグループを、選んでいるものとしない", selecting, "if (element.group && !fixed) {", "if (element.group) {", "非表示の要素と、自分か祖先がロック中の要素は、キャンバスと一覧のどちらで選んでも、選んでいないものとする"},
	{"祖先がロック中のグループを、選んでいるものとしない", selecting, "const fixed = locked || element.locked;", "const fixed = element.locked;", "非表示の要素と、自分か祖先がロック中の要素は、キャンバスと一覧のどちらで選んでも、選んでいないものとする"},
	{"非表示のグループを、選んでいるものとしない", selecting, "if (element.hidden) continue;", "if (element.hidden && !element.group) continue;", "非表示の要素と、自分か祖先がロック中の要素は、キャンバスと一覧のどちらで選んでも、選んでいないものとする"},
	{"グループも、中の要素の祖先として扱う", selecting, "within: ancestors.get(node.id)!", "within: ancestors.get(node.id)!.filter((other) => !document.elements![other]!.group)", "グループの中の要素は、グループも選んでいれば対象にしない"},
	{"グループの中の要素を押すと、グループを選ぶ", selecting, "within.find((id) => closed.has(id)) ?? node.id", "node.id", "グループの中の要素を押すと、いちばん外側のグループを選び、そのまま動かす。グループでない親は飛ばす"},
	{"入れ子のグループでは、いちばん外側を選ぶ", selecting, "within.find((id) => closed.has(id))", "within.findLast((id) => closed.has(id))", "グループの中の要素を押すと、いちばん外側のグループを選び、そのまま動かす。グループでない親は飛ばす"},
	{"グループでない親を、選ぶ単位にしない", selecting, "node.type === \"group\" && !opened", "!opened", "グループの中の要素を押すと、いちばん外側のグループを選び、そのまま動かす。グループでない親は飛ばす"},
	{"Shift を押しながら押したときも、選択の中のグループを開いたものとする", gestures, "elementAt(pieces, at, zoom, unitsIn(pieces, selected))", "elementAt(pieces, at, zoom, unitsIn(pieces, shift ? [] : selected))", "Shift を押しながらの足し引きは、グループを単位にする"},
	{"中を選んでいるグループでは、中の要素を 1 回で選べる", selecting, "node.type === \"group\" && !opened.has(node.id)", "node.type === \"group\"", "グループの中を選んでいる間は、同じグループの中を 1 回押すと選べる。外を押すと、元に戻る"},
	{"グループも選んでいれば、中を選んでいるものとしない", selecting, "new Set(outermost(pieces, selected))", "new Set(selected)", "グループの中を選んでいる間は、同じグループの中を 1 回押すと選べる。外を押すと、元に戻る"},
	{"ダブルクリックで、1 段内側を選ぶ", selecting, "entering ? [...within, node.id] : within", "within", "ダブルクリックすると、押した所にある、1 段内側のグループか要素を選ぶ"},
	{"続けて 3 回押しても、2 段内側へは入らない", gestures, "detail % 2 === 1", "detail === 1", "ダブルクリックすると、押した所にある、1 段内側のグループか要素を選ぶ"},
	{"Shift を押しながらのダブルクリックでは、内側へ入らない", gestures, " || shiftKey", "", "ダブルクリックの 2 回目でドラッグすると、グループを動かす。Shift を押しているときと、要素を押していないときは、何もしない"},
	{"範囲で囲むと、グループを選ぶ", selecting, "visible.map(unitOf).filter", "visible.map(itself).filter", "範囲で囲むと、グループを 1 つの要素として選ぶ。Shift を押しながらなら、中を選んでいるグループでは、中の要素を足す"},
	{"一部だけが範囲に入ったグループは選ばない", selecting, "!encloses(area, seen)).map(unitOf)", "!encloses(area, seen)).map(itself)", "範囲で囲むと、グループを 1 つの要素として選ぶ。Shift を押しながらなら、中を選んでいるグループでは、中の要素を足す"},
	{"Shift を押しながら囲むと、中を選んでいるグループでは、中の要素を足す", gestures, "unitsIn(pieces, press.kept)", "unitsIn(pieces, [])", "範囲で囲むと、グループを 1 つの要素として選ぶ。Shift を押しながらなら、中を選んでいるグループでは、中の要素を足す"},
	{"グループを、縦にも動かす", gestures, "y: shifted(element(id).y, dy) };", "y: element(id).y };", "グループをドラッグすると、中の要素が、どの種類でも、同じだけ動く"},
	{"グループの中の要素の位置を、割合で変える", gestures, "(element[start] - fixed) * ratio", "(element[start] - fixed)", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの中の要素の大きさを、割合で変える", gestures, "[side]: tidy(element[side] * ratio)", "[side]: element[side]", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの中の要素を、縦にも変える", gestures, ", [\"y\", \"height\"]] as const", "] as const", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの中の要素の値を、小数第 6 位まで残す", selecting, "Math.round(value * 1e6) / 1e6", "Math.round(value * 1e3) / 1e3", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの大きさを変えても、中の文字の高さは変えず、位置だけを変える", gestures, "side === \"width\" || !element.text", "true", "グループの大きさを変えると、中の文字は、非表示でも、位置と幅だけが同じ割合で変わる。高さは中身に合わせ、文字の大きさは変えない"},
	{"グループの入れ子の中も、同じ割合で変える", gestures, "          scale(child, 0);\n", "", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの入れ子の中にロック中の要素があっても、ハンドルを出さない", selecting, "[child, ...insideOf(document, child)]", "[child]", "中に、ロック中の要素か共通部品があるグループと、幅か高さがないグループには、ハンドルを出さない"},
	{"グループの中の非表示の要素も、同じ割合で変える", gestures, "          const element = document.elements![child]!;\n", "          const element = document.elements![child]!;\n          if (element.hidden) continue;\n", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの大きさを変えても、枠の左上を動かさない", gestures, "scale(id, offset)", "scale(id, 0)", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"グループの大きさを 0 にしない", gestures, "type === \"group\" ? { width: Math.min(1, width), height: Math.min(1, height) } :", "type === \"group\" ? { width: 0, height: 0 } :", "グループの大きさは 1 で止まり、裏返らない。もう一度引くと、割合を保って戻る"},
	{"もとから 1 より小さいグループは、その大きさで止める", gestures, "{ width: Math.min(1, width), height: Math.min(1, height) }", "{ width: 1, height: 1 }", "グループの大きさは 1 で止まり、裏返らない。もう一度引くと、割合を保って戻る"},
	{"幅がなくなったグループの、割合を求めない", gestures, "change[side] !== undefined && node[side] !== 0", "change[side] !== undefined", "グループの幅がなくなっていたら、つかんだまま動かしても、中の要素を変えない"},
	{"右の欄でも、グループの大きさを 0 にしない", gestures, "Math.max(leastOf(node)[side], length)", "length", "右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない"},
	{"グループの X に値を入れると、枠の左上をその値にする", gestures, "tidy(change[start] - offset)", "tidy(change[start])", "右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない"},
	{"グループの幅だけを変えたとき、グループの X を送らない", gestures, "if (change[start] !== undefined) add(id, { [start]: tidy(change[start] - offset) });", "add(id, { [start]: tidy((change[start] ?? boxOf(document.elements![id]!, node)[start]) - offset) });", "右の欄の値を、画面に届く前に続けて入れても、どちらも残る"},
	{"グループと中の要素を一緒に変えるとき、選んだ順で結果を変えない", gestures, "for (const [id, node] of nodes) {\n    const change = changes[id];\n    if (!change) continue;", "for (const [id, change] of Object.entries(changes)) {\n    const node = nodes.get(id)!;", "右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない"},
	{"グループの位置だけを変えるとき、中の要素を送らない", gestures, "      if (ratio === 1) continue;\n", "", "右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない"},
	{"グループの名前を変えられる", gestures, "    add(id, rest);\n", "", "右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない"},
	{"グループと中の要素を一緒に変えるとき、中の要素の、割合で変えた位置を残す", gestures, "rects[id] = { ...rects[id], ...rect };", "rects[id] = rect;", "右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない"},
	{"グループの角にある小さい要素の内側からも、グループの大きさを変えられる", gestures, "pieces.find(({ node }) => node.type === \"group\" && node.id === unitOf(piece)) ?? piece", "piece", "選んだグループの内側を押すと、中の要素が小さくても、グループを動かすか、グループの角で大きさを変える"},
	{"選んだ小さいグループの内側を押したら、大きさを変えない", gestures, "[...touched.map(unitOf), ", "[...touched.map(({ node }) => node.id), ", "選んだグループの内側を押すと、中の要素が小さくても、グループを動かすか、グループの角で大きさを変える"},
	{"選んだ小さいグループのすき間を押したら、大きさを変えない", gestures, "[...touched.map(unitOf), groupAround(pieces, at, outlines.map(({ id }) => id), zoom)]", "touched.map(unitOf)", "選んだグループの内側を押すと、中の要素が小さくても、グループを動かすか、グループの角で大きさを変える"},
	{"グループの中で選んだ小さい要素の内側を押したら、大きさを変えない", gestures, "unitsIn(pieces, outlines.map(({ id }) => id))", "unitsIn(pieces, [])", "選んだグループの内側を押すと、中の要素が小さくても、グループを動かすか、グループの角で大きさを変える"},
	{"選んだグループのすき間をつかむと、グループを動かす", gestures, "groupAround(pieces, at, selected, zoom) ?? ", "", "選んだグループの枠の中の、すき間を押すと、グループを押したことにする。見えている別の要素は選べる"},
	{"選んだグループのすき間をダブルクリックしても、グループを選んだままにする", gestures, "groupAround(pieces, from, clicked, zoom) ?? ", "", "選んだグループの枠の中の、すき間を押すと、グループを押したことにする。見えている別の要素は選べる"},
	{"選んだグループのすき間をつかんでも、フレームへ入れられる", gestures, "grabbed: pressed", "grabbed: elementAt(pieces, at, zoom)!", "選んだグループの枠の中の、すき間を押すと、グループを押したことにする。見えている別の要素は選べる"},
	{"選んだグループのすき間に見えている別の要素は選べる", selecting, "(!front || within.includes(front.node.id))", "true", "選んだグループの枠の中の、すき間を押すと、グループを押したことにする。見えている別の要素は選べる"},
	{"選んだグループの枠の外を押したら、グループを押したことにしない", selecting, "contains(node, at) && (!front", "(!front", "選んだグループの枠の中の、すき間を押すと、グループを押したことにする。見えている別の要素は選べる"},
	{"グループが文書に戻ったら、グループを選ぶ", layerList, "[...new Set(selected.map((id) => groupOf(id) ?? id))]", "selected", "グループが文書に戻ったら、選んでいた中の要素の代わりに、グループを選ぶ"},
	{"前からあるグループの中を選んでいたら、選択を変えない", layerList, "!before.has(above) && ", "", "グループが文書に戻ったら、選んでいた中の要素の代わりに、グループを選ぶ"},
	{"フレームが文書に戻っても、選択を変えない", layerList, " && layers.get(above)!.element.group", "", "グループが文書に戻ったら、選んでいた中の要素の代わりに、グループを選ぶ"},
	{"グループの大きさは、枠の大きさを出す", selecting, "width: node.width, height: node.height };", "width, height };", "グループの位置と大きさは、枠の左上と大きさを、親の座標で出す。値を入れると、選んだすべてを、その値にする"},
	{"値を入れると、選んだすべてを変える", sections, "  changeAll(chosen, ({ image }) => (item", "  changeAll(chosen.slice(0, 1), ({ image }) => (item", "グループの位置と大きさは、枠の左上と大きさを、親の座標で出す。値を入れると、選んだすべてを、その値にする"},
	{"グループの枠のずれは、グループの位置から数える", selecting, "x: x + node.x - node.origin.x", "x: x + node.x", "グループの位置と大きさは、枠の左上と大きさを、親の座標で出す。値を入れると、選んだすべてを、その値にする"},
	{"グループ化のキーを、要素に行う", commands, "\"delete\", \"group\", \"ungroup\"]", "\"delete\", \"ungroup\"]", "複製、削除、グループ化、解除は、文字の入力欄に入力中なら要素に行わない"},
	{"解除のキーを、要素に行う", commands, "\"delete\", \"group\", \"ungroup\"]", "\"delete\", \"group\"]", "複製、削除、グループ化、解除は、文字の入力欄に入力中なら要素に行わない"},
	{"一覧は、手前の要素を上に出す", layerList, "let index = ids.length - 1; index >= 0; index--", "let index = 0; index < ids.length; index++", "一覧は、上ほど手前になる順に並べ、開いた親の中だけを 1 段ずらして出す"},
	{"閉じた親の中は、開いた子の中も出さない", layerList, "within.every((id) => opened.has(id))", "within.length === 0 || opened.has(within.at(-1)!)", "一覧は、上ほど手前になる順に並べ、開いた親の中だけを 1 段ずらして出す"},
	{"選んだ要素の親だけでなく、祖先をすべて開く", layerList, "layers.get(id)?.within ?? []", "layers.get(id)?.within.slice(-1) ?? []", "一覧を開くために、選んだ要素の祖先をすべて求める"},
	{"祖先が非表示の要素は、一覧で選べない", layerList, "const covered = above.locked || above.hidden;", "const covered = above.locked;", "一覧で選べる要素は、キャンバスで選べる要素と同じになる"},
	{"祖先がロック中の要素は、一覧で選べない", layerList, "const covered = above.locked || above.hidden;", "const covered = above.hidden;", "一覧で選べる要素は、キャンバスで選べる要素と同じになる"},
	{"非表示の要素は、一覧で選べない", layerList, "fixed: covered || element.locked || element.hidden", "fixed: covered || element.locked", "一覧で選べる要素は、キャンバスで選べる要素と同じになる"},
	{"ロック中の要素は、一覧で選べない", layerList, "fixed: covered || element.locked || element.hidden", "fixed: covered || element.hidden", "一覧で選べる要素は、キャンバスで選べる要素と同じになる"},
	{"祖先がロック中の要素は、一覧から戻せない", layerList, "fix: above.locked ? undefined : element.locked", "fix: element.locked", "非表示とロックは、文書が受け付けるものだけを、一覧から戻せる"},
	{"ロック中で非表示の要素は、先にロックを解除する", layerList, "element.locked ? \"unlock\" : element.hidden ? \"show\" : undefined", "element.hidden ? \"show\" : element.locked ? \"unlock\" : undefined", "非表示とロックは、文書が受け付けるものだけを、一覧から戻せる"},
	{"祖先が非表示でも、自分の非表示を戻せる", layerList, "above.locked ? undefined :", "covered ? undefined :", "非表示とロックは、文書が受け付けるものだけを、一覧から戻せる"},
	{"行の上の端では、その手前に入る", layerList, "staying(below ? id : front)", "staying(id)", "行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る"},
	{"行の下の端では、その奥に入る", layerList, "staying(below ? id : front)", "staying(front)", "行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る"},
	{"一覧でも、ページの直下のフレームを、長方形へ入れない", layerList, "if (holder && !holder.frame && ", "if (false && ", "ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない"},
	{"一覧でも、ページの直下のフレームを、楕円と多角形へ入れない", layerList, "holder && !holder.frame && moving", "holder?.rectangle && moving", "ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない"},
	{"一覧で寄せるとき、水平と垂直の直線も、隠すものに数える", layerList, "some.filter(isInSight)", "some.filter(({ seen }) => seen.width > 0 && seen.height > 0)", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"長方形の中のフレームへは、ページの直下のフレームも入れられる", layerList, "layers.get(holderIn(layers, parents) ?? \"\")?.element;", "layers.get(parents.find((id) => layers.get(id)!.element.rectangle) ?? \"\")?.element;", "ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない"},
	{"長方形の中のグループへも、ページの直下のフレームを入れない", layerList, "holder && !holder.frame && ", "holder && !holder.frame && !layers.get(parents.at(-1)!)!.element.group && ", "ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない"},
	{"長方形の中にないグループへは、ページの直下のフレームも入れられる", layerList, "holderIn(layers, parents) ?? \"\"", "parents.at(-1) ?? \"\"", "ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない"},
	{"ページの直下にないフレームは、長方形へ入れられる", selecting, "!!frame && within.length === 0", "!!frame", "ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない"},
	{"1 個でも見えなくなるなら、まとめて寄せる", layerList, "ids.every((id) => shows(id, still))", "ids.some((id) => shows(id, still))", "複数を移すと、1 個でも見えなくなるときは、位置の関係を保ってまとめて寄せる。入りきらない要素だけは、別に寄せる"},
	{"一部でも見える要素は、寄せない", layerList, "    if (enters(still) && ids.every((id) => shows(id, still))) return settle(still);\n", "", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"まとめて寄せても見えない要素は、別に寄せる", layerList, "kept.includes(id) ? by : place([id], by).by", "by", "複数を移すと、1 個でも見えなくなるときは、位置の関係を保ってまとめて寄せる。入りきらない要素だけは、別に寄せる"},
	{"まとめて寄せて見える要素は、位置の関係を保つ", layerList, "kept.includes(id) ? by : place([id], by).by", "place([id], by).by", "複数を移すと、1 個でも見えなくなるときは、位置の関係を保ってまとめて寄せる。入りきらない要素だけは、別に寄せる"},
	{"切り取られて見えない所を、中とみなさない", layerList, "clip ? overlap(clip, box) : box", "box", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"外のフレームの外にあるフレームへ移しても、そのフレームの中へ寄せる", layerList, "clip = isSeen ? seen : box", "clip = seen", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"寄せる量は、フレームの中に入りきる整数にする", layerList, "Math.ceil(least)", "Math.floor(least)", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"寄せる量は、右と下からも、フレームの中に入りきる整数にする", layerList, "Math.floor(most)", "Math.ceil(most)", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"フレームより大きい要素も、一番近い所へ寄せる", layerList, ".sort((a, b) => a - b) as [number, number]", " as [number, number]", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"入れ物が変わらない要素は、寄せない", layerList, " && holderIn(layers, layers.get(id)!.within) !== holderIn(layers, path)", "", "入れ物のフレームか長方形が変わらなければ、一覧で移しても位置を変えない"},
	{"空のグループは、寄せない", layerList, "drawn.has(id) && holderIn", "holderIn", "グループと置いた部品は、描かれている所で、見えるかどうかを決める"},
	{"中身が左右に離れたグループは、中の 1 つが見える所へ寄せる", layerList, ", own[0]!].flatMap", "].flatMap", "グループと置いた部品は、描かれている所で、見えるかどうかを決める"},
	{"離れた長方形へ移した要素を寄せる", layerList, "    room = isSeen ? seen : clip;", "    if (element.frame) room = clip;", "一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる"},
	{"長方形の中のグループへ移しても、長方形に重なる所まで寄せる", layerList, "    if (!holds(element)) continue;\n", "", "一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる"},
	{"見えない長方形へ移した要素は、外のフレームの中へ寄せる", layerList, "room = isSeen ? seen : clip", "room = isSeen ? seen : box", "一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる"},
	{"長方形へ一緒に移した複数は、どれか 1 つが重なればよい", layerList, "isSeen(own, room, by)", "ids.every((id) => isSeen(drawn.get(id)!, room, by))", "一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる"},
	{"長方形からはみ出した子も、入る所へ寄せる", layerList, "drawnIn(pieces, true)", "drawnIn(pieces)", "長方形を一覧で移すと、はみ出した子も入る所へ寄せる。入りきらなければ、長方形だけで決める"},
	{"子が離れすぎているなら、長方形だけで決める", layerList, "fits ? box : around(own)!", "box", "長方形を一覧で移すと、はみ出した子も入る所へ寄せる。入りきらなければ、長方形だけで決める"},
	{"はみ出した子だけが見えていても、長方形を寄せる", selecting, "whole || types.get(id)", "true || types.get(id)", "長方形を一覧で移すと、はみ出した子も入る所へ寄せる。入りきらなければ、長方形だけで決める"},
	{"はみ出した子だけが長方形に重なっていても、寄せる", layerList, "isSeen(own, room, by)", "isSeen(ids.flatMap((id) => whole.get(id)!), room, by)", "長方形を一覧で移すと、はみ出した子も入る所へ寄せる。入りきらなければ、長方形だけで決める"},
	{"まとめて移した要素も、はみ出した子だけが見えているなら、寄せる", layerList, "isSeen(drawn.get(id)!, clip, by)", "isSeen(whole.get(id)!, clip, by)", "長方形を一覧で移すと、はみ出した子も入る所へ寄せる。入りきらなければ、長方形だけで決める"},
	{"寄せる先で、ほかの要素を隠さない", layerList, "behind.some((other) => encloses(part, other)) || ", "", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"寄せる先で、ほかの要素に隠れない", layerList, "front.some((other) => encloses(other, part))", "false", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"寄せる先で、移した要素の子も隠れない", layerList, " || isCovered(part)", "", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"一緒に移した要素どうしも、隠さない", layerList, "      for (const id of kept) placed.set(id, parts(whole.get(id)!, by));\n", "", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"手前の要素に隠れるかは、見えている部分だけで比べる", layerList, "overlap(node, clip) : []", "node : []", "隠すか、隠れるかは、移した先のフレームの中に見えている部分だけで比べる"},
	{"切り取られて見えない部品は、隠れたと数えない", layerList, "showsIn(clip, node) ? overlap(node, clip) : []", "overlap(node, clip)", "隠すか、隠れるかは、移した先のフレームの中に見えている部分だけで比べる"},
	{"残りが切り取られて、隠れた部品しかないグループは、見えないとみなす", layerList, "!parts(drawn.get(id)!, by).every(isCovered)", "shows(id, by) && !(parts(drawn.get(id)!, by).length === drawn.get(id)!.length && parts(drawn.get(id)!, by).every(isCovered))", "隠すか、隠れるかは、移した先のフレームの中に見えている部分だけで比べる"},
	{"一緒に移した要素の、端に見えている所を隠さない", layerList, "placed.set(id, parts(whole", "placed.set(id, moved(whole", "隠すか、隠れるかは、移した先のフレームの中に見えている部分だけで比べる"},
	{"はみ出した子だけが見えるなら、長方形は見えないとみなす", layerList, "!parts(drawn.get(id)!, by).every(isCovered)", "!parts(whole.get(id)!, by).every(isCovered)", "隠すか、隠れるかは、移した先のフレームの中に見えている部分だけで比べる"},
	{"寄せる先の重なり順は、落とした行の順で決める", layerList, "others.findIndex((piece) => isIn(piece, before))", "-1", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"移した先の手前に重なる要素にも、隠れない", layerList, ".lastIndexOf(true) + 1 || others.length", ".lastIndexOf(true) + 99", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"塗りのない要素も、ほかの要素に数える", layerList, "some.filter(isInSight).map(", "some.filter(isInSight).filter(({ node }) => node.type !== \"rectangle\" || node.fill).map(", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"文字も、ほかの要素に数える", layerList, "some.filter(isInSight).map(", "some.filter(isInSight).filter(({ node }) => node.type !== \"text\").map(", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"空のグループへ移した要素も、外の長方形の手前に置く", layerList, "+ 1 || others.length", "+ 1", "一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる"},
	{"ロック中の要素を、寄せる先で隠すか隠れる相手に数えない", selecting, "if (!node.locked) found.push(", "if (true) found.push(", "寄せる先で隠すか隠れるかを決めるとき、非表示かロック中の要素は数えない。落とした行のすぐ手前がその要素なら、一番手前に落としたとみなす"},
	{"すぐ手前の行を数えないなら、移した先の一番手前に落としたとみなす", layerList, "const at = next < 0 ?", "const at = before === undefined ?", "寄せる先で隠すか隠れるかを決めるとき、非表示かロック中の要素は数えない。落とした行のすぐ手前がその要素なら、一番手前に落としたとみなす"},
	{"寄せる向きへずらす量に、上限を置く", layerList, "/ STEP)", "/ STEP) * 9", "寄せる向きへずらすのは、移した先と枠の、幅の合計と高さの合計の大きいほうに届く手前までにする"},
	{"どこへ寄せても隠れるなら、一番近い所へ寄せる", layerList, " ?? unique.find((by) => shows(ids[0]!, by))", "", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"まとめて寄せると全部が隠れる要素だけを、別に寄せる", layerList, "!parts(drawn.get(id)!, by).every(isCovered)", "shows(id, by)", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"元からある要素を隠すだけなら、並びを保つ", layerList, "free ?? best[0] ?? ", "free ?? ", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"並びを保ったまま、ほかの要素を隠さない所へ寄せる", layerList, "free ?? best[0] ?? ", "best[0] ?? ", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"まとめて寄せるときは、見える要素が一番多い所にする", layerList, "mostOf(tries, ({ kept }) => kept.length)", "tries", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"画面の中身を全部移すときは、元からある要素を隠しても、元の画面と同じ所に入れる", layerList, "({ by }) => uncut(by).length", "() => 0", "画面の中身を全部、別の画面へ移すと、元からある要素を隠しても、元の画面と同じ所に入る"},
	{"画面から少しはみ出す中身も、元の画面と同じ所に入れる", layerList, "uncut(by).length", "Math.floor(uncut(by).length / ids.length)", "画面の中身を全部、別の画面へ移すと、元からある要素を隠しても、元の画面と同じ所に入る"},
	{"元からある要素を隠さないためだけに、端を切らない", layerList, "({ by }) => uncut(by).length", "() => 0", "見える数が同じなら、全部が切れずに入る所へ寄せる。元からある要素を隠さないためだけに、端を切らない"},
	{"端が切れないかは、はみ出した子も数える", layerList, "moved(whole.get(id)!, by).every(", "moved(drawn.get(id)!, by).every(", "見える数が同じなら、全部が切れずに入る所へ寄せる。元からある要素を隠さないためだけに、端を切らない"},
	{"並びから外した要素は、並びの中の所に近い所から探す", layerList, ".sort((a, b) => far(a) - far(b))", "", "並びから外した要素は、並びの中の所に一番近い、隠れない所へ寄せる。一緒に移した要素にも隠れない"},
	{"並びから外した要素は、一緒に移した手前の要素にも隠れない", layerList, "[...fore, ...settled(entering.slice(order))]", "fore", "並びから外した要素は、並びの中の所に一番近い、隠れない所へ寄せる。一緒に移した要素にも隠れない"},
	{"並びの中の所がフレームの外なら、隠れる要素もフレームの中へ寄せる", layerList, "unique.find((by) => shows(ids[0]!, by))", "(beside ?? unique.find((by) => shows(ids[0]!, by)))", "並びから外した要素は、並びの中の所に一番近い、隠れない所へ寄せる。一緒に移した要素にも隠れない"},
	{"長方形に合わせるとはみ出す並びは、フレームに合わせる", layerList, ".concat(clip ? spotsIn(clip, clip, box) : [])", "", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"フレームに合わせるときも、はみ出した子を入れる", layerList, "spotsIn(clip, clip, box)", "spotsIn(clip, clip, around(own)!)", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"ずらす途中でフレームに収まらない所は、飛ばす", layerList, "return spots.filter((by, index) => index === 0 || !clip || encloses(clip, { ...box, x: box.x + by.x, y: box.y + by.y }));", "const end = spots.findIndex((by, index) => index > 0 && !!clip && !encloses(clip, { ...box, x: box.x + by.x, y: box.y + by.y })); return end < 0 ? spots : spots.slice(0, end);", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"別に寄せても隠れる要素は、並びに残す", layerList, "[beside ?? still, ...spots]", "[still, ...spots]", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"一部だけが隠れる要素は、並びから外さない", layerList, ".every(isCovered)", ".some(isCovered)", "まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる"},
	{"長方形に重ねると必ず隠すなら、見えている要素は動かさない", layerList, "[beside ?? still, ...spots]", "[...(beside ? [beside] : []), ...spots]", "一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる"},
	{"寄せる向きへずらす量は、16 ずつにする", layerList, "const STEP = 16;", "const STEP = 8;", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"ずらした要素を、フレームの外へ出さない", layerList, "index === 0 || !clip || ", "index === 0 || !!clip || ", "一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない"},
	{"ページの直下の長方形では、長方形からはみ出す所までずらす", layerList, "!clip || encloses(clip,", "encloses(clip ?? room,", "寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす"},
	{"行を押しただけなら、並びが変わってもやめない", layerList, "? { ...press, rows } : undefined", "? undefined : undefined", "行を押しただけなら、並びが変わっても、押した行をつかんだままにする"},
	{"押した行がなくなったら、つかんだままにしない", layerList, "!press.moved && press.ids.every((id) => choosable.has(id))", "!press.moved", "行を押しただけなら、並びが変わっても、押した行をつかんだままにする"},
	{"押した行を選べなくなったら、つかんだままにしない", layerList, "rows.filter(({ fixed }) => !fixed).map", "rows.map", "行を押しただけなら、並びが変わっても、押した行をつかんだままにする"},
	{"一緒に選んだ行を選べなくなったら、つかんだままにしない", layerList, "press.ids.every((id) => choosable.has(id))", "choosable.has(press.id)", "行を押しただけなら、並びが変わっても、押した行をつかんだままにする"},
	{"並びが変わっても、クリックで押した行を選ぶ", layerList, "under ?? pressed", "under", "押してから行の並びが変わっても、選ぶのも、右クリックのメニューも、押した行にする"},
	{"並びが変わっても、メニューを押した行に出す", layerList, "pressed ?? under", "under", "押してから行の並びが変わっても、選ぶのも、右クリックのメニューも、押した行にする"},
	{"キーボードや読み上げで求めたメニューも出す", layerList, "pressed ?? under", "pressed", "押してから行の並びが変わっても、選ぶのも、右クリックのメニューも、押した行にする"},
	{"一覧の端から離れていれば、自動で動かさない", scrolling, "if (inside >= EDGE) return 0;\n  ", "", "ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない"},
	{"一覧の端に近いほど、速く動かす", scrolling, "Math.min(FASTEST, Math.ceil((EDGE - inside) / 4))", "FASTEST", "ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない"},
	{"一覧の外では、決めた速さより速く動かさない", scrolling, "Math.min(FASTEST, Math.ceil((EDGE - inside) / 4))", "Math.ceil((EDGE - inside) / 4)", "ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない"},
	{"一覧の上の端では、上へ動かす", scrolling, "? -step : step", "? step : step", "ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない"},
	{"つかんだ行の複製は、横にもカーソルに付いてくる", grabbing, "left + clientX - from.clientX", "left", "つかんだ行の複製は、行の幅のまま、つかんだ所をカーソルの下に保って動く"},
	{"つかんだ行の複製は、つかんだ所をカーソルの下に保つ", grabbing, "top + clientY - from.clientY", "clientY", "つかんだ行の複製は、行の幅のまま、つかんだ所をカーソルの下に保って動く"},
	{"つかんだ行の複製は、元の行と同じ幅にする", grabbing, "  width,\n", "  width: 0,\n", "つかんだ行の複製は、行の幅のまま、つかんだ所をカーソルの下に保って動く"},
	{"レイヤーのドラッグの途中でモーダルが出ると、やめる", layerList, "if (covered || !press) return", "if (!press) return", "ドラッグの途中で行の並びが変わるか、モーダルが出ると、ドラッグをやめる"},
	{"レイヤーのドラッグの途中で行の並びが変わると、やめる", layerList, "if (sameRows(press.rows, rows)) return press;", "return press;", "ドラッグの途中で行の並びが変わるか、モーダルが出ると、ドラッグをやめる"},
	{"カーソルに付ける行に、移す個数を出す", layerList, "ids.length > 1 ?", "ids.length > 9 ?", "カーソルに付ける行は、つかんだ 1 行にし、複数なら個数を名前の前に出す"},
	{"グループの中央では、その中に入る", layerList, "holds: holds(element) || !!element.group", "holds: holds(element)", "行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る"},
	{"フレームの中央では、その中に入る", layerList, "holds: holds(element) || !!element.group", "holds: !!element.group", "行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る"},
	{"一覧でも、長方形の中に入れられる", layerList, "holds: holds(element) || !!element.group", "holds: !!element.frame || !!element.group", "長方形の中にも、一覧から入れて外へ出せる。中に入れられる種類は、キャンバスと同じにする"},
	{"開いた親の下の端では、中の一番手前に入る", layerList, "(holds && below && opened.has(id) && !!element.children?.length)", "(holds && below && opened.size < 0 && !!element.children?.length)", "行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る"},
	{"最後の行より下では、ページの一番奥に入る", layerList, "return { before: staying(rows.filter(({ within }) => within.length === 0).at(-1)?.id), row", "return { before: staying(rows.at(-1)?.id), row", "行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る"},
	{"落とす先を、動かす要素で示さない", layerList, "while (found !== undefined && moved.has(found)) found", "if (found !== undefined && moved.has(found)) found", "落とす先は、動かす要素を除いた並びで示す"},
	{"行の奥に落とすときは、行の下に線を出す", layerList, "row: below && !inside ? row + 1 : row", "row", "落とす所の線と、親の強調は、実際に入る所に出す"},
	{"線は、入る親の段に出す", layerList, "depth: parents.length, inside", "depth: within.length, inside", "落とす所の線と、親の強調は、実際に入る所に出す"},
	{"動かす要素の中には落とせない", layerList, "moved.has(above) || ", "", "自分の中、子孫の中、ロック中の親の中には落とせない"},
	{"ロック中の親の中には落とせない", layerList, " || layers.get(above)!.element.locked", "", "自分の中、子孫の中、ロック中の親の中には落とせない"},
	{"行が増えるか減ったら、ドラッグをやめる", layerList, "a.length === b.length && ", "", "ドラッグの途中で、行の要素、段、選べるかどうかが変わったことを見分ける"},
	{"同じ場所の要素が替わったら、ドラッグをやめる", layerList, "id === b[index]!.id && ", "", "ドラッグの途中で、行の要素、段、選べるかどうかが変わったことを見分ける"},
	{"行の段が変わったら、ドラッグをやめる", layerList, "within.length === b[index]!.within.length && ", "", "ドラッグの途中で、行の要素、段、選べるかどうかが変わったことを見分ける"},
	{"途中で選べなくなったら、ドラッグをやめる", layerList, " && fixed === b[index]!.fixed", "", "ドラッグの途中で、行の要素、段、選べるかどうかが変わったことを見分ける"},
	{"名前は、1 個を選んだときだけ変えられる", layerList, "...(others.length === 0 ? ([\"rename\"] as const) : []),", "\"rename\" as const,", "メニューには、選んだ要素に効く操作だけを出す"},
	{"グループを含むときだけ、解除を出す", layerList, "chosen.some(({ element }) => element.group)", "chosen.length > 0", "メニューには、選んだ要素に効く操作だけを出す"},
	{"動かせない向きの項目を出さない", layerList, " && !picked.has(layer[side])", "", "メニューには、選んだ要素に効く操作だけを出す"},
	{"もうない要素だけなら、項目を出さない", layerList, "if (!first) return [];", "if (!first) return [\"delete\"];", "メニューには、選んだ要素に効く操作だけを出す"},
	{"非表示かロック中の要素に、ほかの操作を出さない", layerList, "if (chosen.some(({ fixed }) => fixed))", "if (chosen.length < 0)", "非表示かロック中の要素のメニューには、元に戻す操作だけを出す"},
	{"解除した後は、中の要素を選ぶ", layerList, "return element?.group ? (element.children ?? []) : [id];", "return element?.group ? [] : [id];", "グループを解除したら、中の要素を選ぶ。一緒に選んでいた要素は残す"},
	{"一覧のドラッグでは、選べない要素を動かさない", layerList, "editable(layers, selected.includes(id) ? selected : [...(adding ? selected : []), id])", "selected.includes(id) ? selected : [...(adding ? selected : []), id]", "選択に選べない要素が残っていても、ドラッグの線と結果は、動く要素だけで決まる"},
	{"Shift を押さずに選んでいない行を動かすと、その行だけを動かす", layerList, "(adding ? selected : [])", "selected", "選択に選べない要素が残っていても、ドラッグの線と結果は、動く要素だけで決まる"},
	{"一覧がスクロールしたら、カーソルの下の行に落とす", layerList, "height) + scrolled) / ROW", "height)) / ROW", "落とす所は、カーソルの下の行にし、一覧の外では、見えている端の行の間にする"},
	{"一覧の上の外では、見えない行に落とさない", layerList, "Math.max(y - top, 0)", "(y - top)", "落とす所は、カーソルの下の行にし、一覧の外では、見えている端の行の間にする"},
	{"一覧の下の外では、見えない行に落とさない", layerList, "Math.min(Math.max(y - top, 0), height)", "Math.max(y - top, 0)", "落とす所は、カーソルの下の行にし、一覧の外では、見えている端の行の間にする"},
	{"一覧の外では、端に見えている長方形やフレームの中へ入れない", layerList, "y > top + height ? Math.round(at)", "y > top + height ? at", "落とす所は、カーソルの下の行にし、一覧の外では、見えている端の行の間にする"},
	{"落とす所の線を、一覧の上端より上に出さない", layerList, "Math.max(row * ROW - 2, scrolled)", "(row * ROW - 2)", "落とす所の線は、一覧の見えている範囲に出す"},
	{"落とす所の線を、一覧の下端より下に出さない", layerList, "Math.min(Math.max(row * ROW - 2, scrolled), scrolled + height - 2)", "Math.max(row * ROW - 2, scrolled + height * 0)", "落とす所の線は、一覧の見えている範囲に出す"},
	{"ドラッグを始めても、親を開いて行をずらさない", layerList, "dragging ? opened : new Set", "new Set", "ドラッグの途中は、選んだ要素の親を開かない"},
	{"選択が変わったら、親を開く", layerList, "dragging ? opened : new Set([...opened, ...above])", "dragging ? opened : opened.union(new Set(above.slice(above.length)))", "ドラッグの途中は、選んだ要素の親を開かない"},
	{"祖先と子孫を一緒に選んだメニューで、効かない項目を出さない", selecting, "return targets.length > 0 ? targets : ids;", "return ids;", "祖先と子孫を一緒に選んだときのメニューは、キーの操作と同じく、祖先だけを対象にする"},
	{"ロック中の要素だけのメニューでも、対象を失わない", selecting, "return targets.length > 0 ? targets : ids;", "return targets;", "祖先と子孫を一緒に選んだときのメニューは、キーの操作と同じく、祖先だけを対象にする"},
	{"離した通知が来なくても、行のドラッグを残さない", layerList, "buttons & 1 ?", "buttons >= 0 ?", "行のドラッグは、画面の上で 4 ポイント動いたら始め、ボタンを押していなければやめる"},
	{"ほかのボタンだけを押しているときも、行のドラッグをやめる", layerList, "buttons & 1 ?", "buttons ?", "行のドラッグは、画面の上で 4 ポイント動いたら始め、ボタンを押していなければやめる"},
	{"一覧がスクロールしただけでは、行を動かさない", layerList, "Math.abs(clientY - press.from) >= SMALLEST_DRAG", "at !== press.at", "行のドラッグは、画面の上で 4 ポイント動いたら始め、ボタンを押していなければやめる"},
	{"動き始めた行は、近くに戻しても動かす", layerList, "press.moved || Math", "Math", "行のドラッグは、画面の上で 4 ポイント動いたら始め、ボタンを押していなければやめる"},
	{"ドラッグの直後も、キーボードで行を選べる", layerList, "dragged && detail > 0", "dragged", "ドラッグの終わりのクリックだけを無視し、キーボードで押したときは受ける"},
	{"ドラッグの終わりのクリックで、行を選び直さない", layerList, "dragged && detail > 0", "false", "ドラッグの終わりのクリックだけを無視し、キーボードで押したときは受ける"},
	{"入れ子が深すぎる文書でも、一覧の処理で止まらない", layerList, "  } catch {\n    return new Map();\n  }", "  } catch (error) {\n    throw error;\n  }", "一覧を作れない文書でも、画面を止めない"},
	{"選べなくなった要素の設定を出さない", selecting, "const node = nodes.get(id);", "const node = nodes.get(id) ?? (document.elements![id] && ({} as Node));", "文書から消えた要素と、選べなくなった要素は、選んでいないものとする"},
	{"文書が届く前の複製も、続けて複製できる", selecting, "  ...selected.filter((id) => !document.elements?.[id]),\n", "", "複製と削除の対象には、まだ文書が届いていない複製も入れる。選べなくなった要素は入れない"},
	{"もうない要素を、選んだ要素ごとに全要素から探さない", selecting, "!document.elements?.[id]),", "!document.elements?.[id] && !pieces.some(({ node }) => node.id === id)),", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"選べなくなった要素を、複製と削除の対象にしない", selecting, "selected.filter((id) => !document.elements?.[id])", "selected.filter((id) => !pieces.some(({ node }) => node.id === id))", "複製と削除の対象には、まだ文書が届いていない複製も入れる。選べなくなった要素は入れない"},
	{"ページの直下かどうかを、選んだ要素ごとにページの一覧から探さない", selecting, "placed.has(id)", "new Set(page?.children).has(id)", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"フレームの中の要素を、要素ごとに同じフレームの中から探さない", selecting, "({ id }) => node.locked || id !== node.id", "({ id }, at) => node.locked || (id !== node.id && node.children.findIndex((child) => child.id === id) === at)", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"楕円の外側を選ばない", selecting, "if (node.type === \"ellipse\") {", "if (node.type === \"ellipse\" && false) {", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"多角形の外側を選ばない", selecting, "if (node.type === \"polygon\") {", "if (node.type === \"polygon\" && false) {", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"輪郭からはみ出した線を選べる", selecting, "const outside = (stroke?.width ?? 0) / 2;", "const outside = 0 * (stroke?.width ?? 0);", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"とがった角の先まで押せる", selecting, "const pointed = (bend / 2) * MITER_LIMIT ** 2 >= 1;", "const pointed = false;", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"切り落とした角の先を押せない", selecting, "const pointed = (bend / 2) * MITER_LIMIT ** 2 >= 1;", "const pointed = true;", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"角を切り落とす境目を、描く形と同じにする", selecting, "* MITER_LIMIT ** 2 >= 1", "* (MITER_LIMIT + 2) ** 2 >= 1", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"平たい楕円の線を、輪郭からの距離で選ぶ", selecting, "fromEllipse(dx, dy, width / 2, height / 2) <= outside", "Math.hypot(dx / (width / 2 + outside), dy / (height / 2 + outside)) <= 1", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"幅か高さが 0 の図形で、描かれていない所を選ばない", selecting, "Math.min(width, height) < THINNEST", "false", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"幅か高さがほぼ 0 の図形も、描かれるとおりに押せる", selecting, "Math.min(width, height) < THINNEST", "Math.min(width, height) === 0", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"不透明度が 0 の線の所を選ばない", selecting, "node.opacity > 0 && node.stroke", "node.stroke", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"透明な色の線の所を選ばない", selecting, "node.stroke?.color.a ? node.stroke", "node.stroke ? node.stroke", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"塗りのない図形も、輪郭の内側を選べる", selecting, "(contains(node, at) && holdsPoint(node.corners, at))", "(!!node.fill && contains(node, at) && holdsPoint(node.corners, at))", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"画像の代わりの対角線を、枠の外へ描かない", painter, "canvas.clipRect(rect, CK.ClipOp.Intersect, true);\n                canvas.drawLine", "canvas.drawLine", "描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる"},
	{"直線を押せる範囲を、画面の上の長さで決める", selecting, "distance * zoom <= LINE_REACH", "distance <= LINE_REACH", "直線は、画面の上で線から 4 ポイント以内か、線の太さの中で選べる"},
	{"太い直線は、描いた太さの中を選べる", selecting, " || (along >= 0 && along <= 1 && distance < outside)", "", "直線は、画面の上で線から 4 ポイント以内か、線の太さの中で選べる"},
	{"太い直線の端の先を選ばない", selecting, "along >= 0 && along <= 1 && ", "", "直線は、画面の上で線から 4 ポイント以内か、線の太さの中で選べる"},
	{"水平と垂直の直線を、範囲で選べる", selecting, " || (node.type === \"line\" && node[side] === 0 && seen[side] === 0)", "", "水平と垂直の直線も、範囲で選べる。フレームで切り取られて見えない直線は選ばない"},
	{"切り取られて見えない直線を、範囲で選ばない", selecting, "node[side] === 0 && seen[side] === 0", "node[side] === 0", "フレームの端に接しただけの直線は、範囲で選ばない。端の上に置いた水平と垂直の直線は選ぶ"},
	{"フレームの端に接しただけの直線を、範囲で選ばない", selecting, "node[side] === 0 && seen[side] === 0", "seen[side] === 0", "フレームの端に接しただけの直線は、範囲で選ばない。端の上に置いた水平と垂直の直線は選ぶ"},
	{"変数を割り当てた角丸に、いまの値を出す", selecting, "id, fill, stroke, radius, letters, screen", "id, fill, stroke, radius: element.rectangle?.cornerRadius.direct ?? undefined, letters, screen", "線の色、角丸の欄にも、変数とモードを当てはめた、いまの値を出す"},
	{"変数を割り当てた塗りに、いまの色を出す", selecting, "id, fill, stroke, radius, letters, screen", "id, fill: letters ? fill : ((element.frame ?? element.rectangle)?.fill?.direct ?? undefined), stroke, radius, letters, screen", "塗りの欄には、変数とモードを当てはめた、いまの色を出す"},
	{"画面として扱うのは、ページの直下のフレームだけにする", selecting, " && placed.has(id)", "", "塗りの欄には、変数とモードを当てはめた、いまの色を出す"},
	{"一覧を作れない文書でも、画面を止めない", selecting, "  } catch {\n    return [];\n  }", "  } catch (error) {\n    throw error;\n  }", "描く一覧を作れない文書では、何も選べない"},
	{"選んだ要素の 1 つを押して離すと、それだけを選ぶ", gestures, "clicked: shift ? toggled(selected, pressed) : [pressed]", "clicked: added", "押して離すと、押した要素だけを選ぶ。何もない所では、選択を外す"},
	{"選んでいない要素を、Shift を押しながら動かすと、選択に足して動かす", gestures, "[...(shift ? selected : []), pressed]", "[pressed]", "Shift を押しながら押すか囲むと、いまの選択に足す"},
	{"Shift を押しながら囲むと、選択に足す", gestures, "kept: shift ? selected : []", "kept: []", "Shift を押しながら押すか囲むと、いまの選択に足す"},
	{"Shift を押しながら、選んである要素を押すと、選択から外す", selecting, "selected.filter((other) => other !== id)", "selected", "選んである要素を、Shift を押しながら押して離すと、その要素だけを選択から外す"},
	{"Shift を押しながら押したとき、ほかの要素は選んだまま残す", selecting, "selected.filter((other) => other !== id)", "[]", "選んである要素を、Shift を押しながら押して離すと、その要素だけを選択から外す"},
	{"Shift を押しながら、選んでいない要素を押すと、選択に足す", selecting, "[...selected, id]", "selected", "Shift を押しながら押すか囲むと、いまの選択に足す"},
	{"Shift を押しながらドラッグしたら、押した要素を外さない", gestures, "ids: added, grabbed: pressed", "ids: shift ? toggled(selected, pressed) : added, grabbed: pressed", "選んである要素を、Shift を押しながらドラッグすると、外さずに、選んだすべてを動かす"},
	{"上へ囲んでも選べる", gestures, "y: Math.min(from.y, to.y)", "y: from.y", "範囲は、どの向きに囲んでも同じになる"},
	{"選んでいない要素を動かすと、それだけが動く", gestures, "selected.includes(pressed) ? selected", "selected.length > 0 ? selected", "選んでいない要素を押したら、押したときに選んで、そのまま動かす"},
	{"選んだ要素のどれかを押すと、すべてが動く", gestures, "selected.includes(pressed) ? selected", "selected.includes(pressed) ? [pressed]", "選んだ要素のどれかを動かすと、親が違う要素も、画面の上で同じだけ動く"},
	{"ドラッグ中に、子を二重に動かさない", gestures, "movedRects(document, outermost(pieces, press.ids)", "movedRects(document, press.ids", "親と子を一緒に選んでも、子が二重に動かない"},
	{"動かすかどうかを、画面の上の長さで決める", gestures, "distance * zoom >= SMALLEST_DRAG", "distance >= SMALLEST_DRAG", "画面の上で 4 ポイント動くまでは動かさない。動き始めたら、4 ポイント以内に戻しても動かす"},
	{"動き始めたら、近くに戻しても動かす", gestures, "press.moved || distance", "distance", "画面の上で 4 ポイント動くまでは動かさない。動き始めたら、4 ポイント以内に戻しても動かす"},
	{"動かす量を整数にする", aligning, "by: Math.round(by)", "by", "途中の移動が届かなくても、ボタンを離した所まで動かす。量は整数にする"},
	{"大きさを変える量を整数にする", gestures, "dx: Math.round(to.x - from.x)", "dx: to.x - from.x", "途中の移動が届かなくても、ボタンを離した所まで動かす。量は整数にする"},
	{"左のハンドルは、右の辺を動かさない", gestures, "{ x: x + left, width: width - left }", "{ width: width - left }", "角のハンドルは、向かい側の角を動かさずに、変わる項目だけを変える"},
	{"上のハンドルは、下の辺を動かさない", gestures, "{ y: y + top, height: height - top }", "{ height: height - top }", "角のハンドルは、向かい側の角を動かさずに、変わる項目だけを変える"},
	{"右と下のハンドルで、位置を変えない", gestures, ": { width: Math.max(least.width, width + dx) }", ": { x: x + dx, width: Math.max(least.width, width + dx) }", "角のハンドルは、向かい側の角を動かさずに、変わる項目だけを変える"},
	{"右のハンドルで、幅を負にしない", gestures, "Math.max(least.width, width + dx)", "width + dx", "大きさは 0 で止まり、裏返らない"},
	{"左のハンドルで、幅を負にしない", gestures, "Math.min(dx, width - least.width)", "dx", "大きさは 0 で止まり、裏返らない"},
	{"ハンドルを押せる範囲を、画面の上の長さで決める", gestures, "(corner.includes(\"w\") ? x : x + width)) * zoom", "(corner.includes(\"w\") ? x : x + width))", "ハンドルを押せる範囲は、倍率によらず画面の上で同じになる。要素の外側でも押せる"},
	{"小さい要素の内側を押したら、大きさを変えない", gestures, "(sideOf(outline, side) * zoom) / 2 - HANDLE_REACH", "HANDLE_REACH", "画面の上で幅か高さが 12 以下の要素は、選んだ要素とどう重なっても、内側のどこを押しても動く"},
	{"要素が小さいかどうかを、画面の上の長さで決める", gestures, "(sideOf(outline, side) * zoom) / 2 - HANDLE_REACH", "sideOf(outline, side) / 2 - HANDLE_REACH", "選んだ要素の内側を押すと、小さくても動く。角の外側からは、一番近い角で大きさを変える"},
	{"普通の大きさの要素は、角の内側からも大きさを変えられる", gestures, "(sideOf(outline, side) * zoom) / 2 - HANDLE_REACH", "0", "選んだ要素の内側を押すと、小さくても動く。角の外側からは、一番近い角で大きさを変える"},
	{"最初の角ではなく、一番近い角の大きさを変える", gestures, "\n    .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))", "", "要素が並ぶか重なっていても、小さい要素の内側でなければ、一番近い角で大きさを変える"},
	{"幅が 0 の要素を、左へも右へも広げられる", gestures, "width === 0 ? dx < 0 : corner.includes(\"w\")", "corner.includes(\"w\")", "大きさが 0 の要素は、どの側から押しても、引いた向きへ広げられる"},
	{"高さが 0 の要素を、上へも下へも広げられる", gestures, "height === 0 ? dy < 0 : corner.includes(\"n\")", "corner.includes(\"n\")", "大きさが 0 の要素は、どの側から押しても、引いた向きへ広げられる"},
	{"隣の要素のハンドルが届いても、押した要素を動かす", gestures, ".filter(({ dx, dy }) => dx < reachX && dy < reachY)", ".filter(({ id, dx, dy }) => (under.has(id) ? dx < reachX && dy < reachY : Math.max(dx, dy) < HANDLE_REACH))", "画面の上で幅か高さが 12 以下の要素は、選んだ要素とどう重なっても、内側のどこを押しても動く"},
	{"中の要素に覆われた小さいフレームの大きさを、内側から変えない", gestures, "({ id }) => under.has(id)", "({ id }) => id === elementAt(pieces, at)", "フレームの中や手前にある小さい要素も、まん中の近くを押すと動く"},
	{"選んでいない小さい要素を押したら、近くの要素の大きさを変えない", gestures, ", ...front.map(({ node }) => node)]", "]", "画面の上で幅か高さが 12 以下の要素は、選んだ要素とどう重なっても、内側のどこを押しても動く"},
	{"選べなくなった要素を、移動の対象にしない", gestures, "targetsOf(document, pieces, press.ids)", "press.ids", "動かすときも、選べなくなった要素と、祖先も選んでいる要素は送らない"},
	{"続けて操作しても、前の操作の仮の値を消さない", gestures, "{ ...below[id], ...rect }", "rect", "確定を待つ間に続けて操作しても、前の操作の仮の値を残す"},
	{"ハンドルを押しただけでは、大きさを変えない", gestures, "  if (!press.moved) return {};\n", "", "ハンドルを押しただけなら、大きさを変えない"},
	{"フレームのツールでは、要素の上から始めても置く", gestures, "if (tool !== \"select\") return", "if (tool !== \"select\" && !elementAt(pieces, at, zoom)) return", "フレームのツールでは、要素の上から始めても、離した所までのフレームを置く"},
	{"ドラッグの途中で大きさの対象が消えても、止まらない", gestures, "pieces.find(({ node }) => node.id === press.id)?.node", "pieces.find(({ node }) => node.id === press.id)!.node", "ドラッグの途中で対象がなくなったら、残った要素だけを動かす"},
	{"直線のハンドルは、両端だけに出す", selecting, "line.rising ? [\"ne\", \"sw\"] : [\"nw\", \"se\"]", "CORNERS", "直線は、両端のハンドルだけを持ち、つかんだ端だけが動く。反対の端を越えると、向きが変わる"},
	{"端を反対側へ越えたら、直線の向きを変える", gestures, "rising !== (across.over !== down.over)", "rising", "直線は、両端のハンドルだけを持ち、つかんだ端だけが動く。反対の端を越えると、向きが変わる"},
	{"左の端が右の端を越えても、右の端を動かさない", gestures, "next < 0 === fromStart ? kept :", "!fromStart ? start :", "直線は、両端のハンドルだけを持ち、つかんだ端だけが動く。反対の端を越えると、向きが変わる"},
	{"水平な直線の端を押せる", gestures, "\"ends\" in outline ? Math.hypot(outline.width, outline.height) : outline[side]", "outline[side]", "水平、垂直、短い直線の端も動かせる。まん中を押すと、直線が動く"},
	{"動かしている間も、直線の向きを描く", texts, "rising !== undefined && line", "false", "水平、垂直、短い直線の端も動かせる。まん中を押すと、直線が動く"},
	{"図形をドラッグで動かせる", selecting, "(node.type === \"line\" && distance * zoom <= LINE_REACH) ||", "false &&", "4 種類とも、ドラッグで動かせて、フレームを動かすとついてくる"},
	{"もうない要素に、仮の位置を当てない", gestures, "Object.entries(rects).filter(([id]) => document.elements?.[id])", "Object.entries(rects)", "仮の位置と大きさは、描く文書だけに当て、元の文書を変えない"},
	{"仮の位置を当てる要素を、動かす要素ごとに文書の一覧から探さない", gestures, "filter(([id]) => document.elements?.[id])", "filter(([id]) => Object.keys(document.elements ?? {}).includes(id))", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"揃える相手を、要素ごとに、動かす要素の一覧から探さない", aligning, "some((id) => moved.has(id))", "some((id) => [...moved].includes(id))", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"大きさを変えている間、文字の要素ごとに全要素から探さない", texts, "const node = nodes.get(id);", "const node = (document.pages ?? []).flatMap((page) => textsOf(document, page, true)).find((node) => node.id === id);", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"カーソルの処理に新しい関数を足したら、読む回数の見本にも入れる", gestures, "export const areaOf", "export const nodeNamed = (pieces: Piece[], id: string) => pieces.find(({ node }) => node.id === id)?.node;\n\nexport const areaOf", "frontend/editor/tools と、レイヤーの一覧の関数は、すべて読む回数の見本に入れる"},
	{"ハンドルの位置を、選んだ要素ごとに全要素から探さない", gestures, ".flatMap(({ id, x, y, width, height, handles }) =>\n", ".map((outline) => ({ ...outline, ...pieces.filter(({ node }) => node.id === outline.id)[0]!.node }))\n    .flatMap(({ id, x, y, width, height, handles }) =>\n", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"一覧でドラッグしている間、行ごとに、移す要素の中を探さない", layerList, "moved.has(found)", "moving.includes(found)", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"キャンバスを描くたびに、選んだ要素ごとに枠を探さない", canvas, "outlinesOf(document, shown, drawn ? [drawn.id] : selected, tool === \"select\" && !drawn)", "Array.from(selected, (id) => outlinesOf(document, shown, [id], tool === \"select\")).flat()", "Canvas.tsx と Frames.tsx は、要素の一覧の中を自分で探さない"},
	{"カーソルを動かしたとき、選んだ要素ごとに枠を探さない", canvas, "    if (press) setPress(", "    if (selected.some((id) => outlines.some((outline) => outline.id === id && outline.width < 0))) return;\n    if (press) setPress(", "Canvas.tsx と Frames.tsx は、要素の一覧の中を自分で探さない"},
	{"フレームの名前を描くとき、フレームごとに枠を探さない", labels, "className=\"frame\" style", "className={outlines.some(({ id }) => id === frame.id) ? \"frame\" : \"frame \"} style", "Canvas.tsx と Frames.tsx は、要素の一覧の中を自分で探さない"},
	{"フレームの外で離した要素を、外へ移す", gestures, "if (!changes) return [id, at];", "if (changes || !changes) return [id, at];", "フレームの外で離した要素は、離した所に見え、もう一度動かせる"},
	{"どの種類の要素も、外へ移す", gestures, "...destination(id) })", "...(element(id).instance ? { into: \"\", changes: false } : destination(id)) })", "どの種類の要素も、フレームの外で離すと、離した所に見えて押せる"},
	{"一番外側ではなく、一番近いフレームへ移す", gestures, "!cursorLeft && stays ? parent : outer", "!cursorLeft && stays ? parent : undefined", "フレームの外で離すと、カーソルの位置を含む一番近いフレームかページの、いちばん手前に移す。画面の上の位置は変えない"},
	{"グループの位置も足して、画面の上の横の位置を保つ", gestures, "at.x += element(next).x;", "if (element(next).frame) at.x += element(next).x;", "フレームの外で離すと、カーソルの位置を含む一番近いフレームかページの、いちばん手前に移す。画面の上の位置は変えない"},
	{"グループの位置も足して、画面の上の縦の位置を保つ", gestures, "at.y += element(next).y;", "if (element(next).frame) at.y += element(next).y;", "フレームの外で離すと、カーソルの位置を含む一番近いフレームかページの、いちばん手前に移す。画面の上の位置は変えない"},
	{"フレームの、切り取られて見えない部分は外とみなす", gestures, "!isAt(holder(parent), to)", "!isAt({ ...holder(parent), clip: undefined }, to)", "複数を動かすと、カーソルが出たフレームの要素はすべて外へ移り、重なり順を保つ"},
	{"フレームの切り取られた所へ出て、見えなくなる要素も外へ移す", gestures, "meets(holder(into),", "meets({ ...holder(into), seen: holder(into).node },", "複数を動かすと、カーソルが出たフレームの要素はすべて外へ移り、重なり順を保つ"},
	{"カーソルが出たフレームの要素を、一部が見えていても外へ移す", gestures, "!cursorLeft && stays ? parent", "stays ? parent", "複数を動かすと、カーソルが出たフレームの要素はすべて外へ移り、重なり順を保つ"},
	{"カーソルが入っていなかったフレームの要素は、外へ移さない", gestures, "isAt(holder(parent), from) && !isAt(", "!isAt(", "複数を動かすと、カーソルが出たフレームの要素はすべて外へ移り、重なり順を保つ"},
	{"フレームの端の内側にカーソルがある間は、外へ移さない", gestures, "!isAt(holder(parent), to)", "!isAt(holder(parent), { x: to.x - 10, y: to.y - 10 })", "フレームを出たとみなすのは、カーソルが端を越えたときだけにする"},
	{"一緒に外へ移した要素の、重なり順を保つ", gestures, "Object.fromEntries(carried)", "Object.fromEntries(carried.reverse())", "複数を動かすと、カーソルが出たフレームの要素はすべて外へ移り、重なり順を保つ"},
	{"ドラッグの途中も、移した要素をいちばん手前に描く", gestures, "[...new Set([...(row.children ?? []).filter((id) => (parents.get(id) ?? own) === own), ...(arrived.get(own) ?? [])])]", "[...new Set([...(arrived.get(own) ?? []), ...(row.children ?? []).filter((id) => (parents.get(id) ?? own) === own)])]", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"続けて外へ出した要素の順番を、出した順にする", gestures, "above[id]?.into === undefined", "true", "応答を待つ間に続けて外へ出しても、最後に出したほうが手前になる"},
	{"外で動かしただけの要素の順番を、変えない", gestures, "above[id]?.into === undefined", "!above[id]", "応答を待つ間に続けて外へ出しても、最後に出したほうが手前になる"},
	{"外へ移した要素を、ほかのページに置かない", gestures, "reordered(page, page.id)", "reordered(page, page.id && [...parents.values()][0]!)", "外へ移した要素は、いまのページだけに置く"},
	{"カーソルが中にあっても、見えなくなる要素は外へ移す", gestures, "!cursorLeft && stays ? parent", "!cursorLeft ? parent", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"グループの中の要素を、フレームの中で動かしただけでは外へ出さない", gestures, "const now = within.at(-1);", "const now = holder(id).within.at(-1);", "入る先が変わらなければ、親と重なり順を変えない"},
	{"フレームの外へ出した要素を、間にあるグループからも出す", gestures, "holder(id).within.filter((id) => parts.get(id)?.[0]!.holds)", "holder(id).within", "フレームの外で離すと、カーソルの位置を含む一番近いフレームかページの、いちばん手前に移す。画面の上の位置は変えない"},
	{"選んだグループが見えるかどうかは、中の要素で決める", selecting, "...unclipped.filter((id) => whole || types.get(id) === \"group\")", "", "選んだグループも、中の要素が見えるかどうかで、フレームの外へ移す"},
	{"空のグループを、フレームの中で動かしただけでは外へ出さない", gestures, "const stays = !own || shows(parent)", "const stays = shows(parent)", "選んだグループも、中の要素が見えるかどうかで、フレームの外へ移す"},
	{"動かす前から長方形と離れている子を、外へ出さない", gestures, " || (wasApart(parent) && outer === within[index - 1])", "", "動かす前から長方形と離れている子は、少し動かしても外へ出ない。フレームの外へ出すか、別のフレームか長方形の上で離すと移る"},
	{"長方形と離れている子も、外のフレームから出たら外へ移す", gestures, "wasApart(parent) && outer === within[index - 1]", "wasApart(parent)", "動かす前から長方形と離れている子は、少し動かしても外へ出ない。フレームの外へ出すか、別のフレームか長方形の上で離すと移る"},
	{"動かす前に重なっていた子は、離れたら外へ移す", gestures, " && !own?.some((node) => meets(holder(parent), node))", "", "長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる"},
	{"初めから見えていないフレームの中の子は、外へ移す", gestures, "holder(parent).node.type !== \"frame\" && !own", "!own", "動かす前から長方形と離れている子は、少し動かしても外へ出ない。フレームの外へ出すか、別のフレームか長方形の上で離すと移る"},
	{"空のグループを、一緒に動かした要素が入る所へ入れない", gestures, "const shows = (into: string) => own?.some((node)", "const shows = (into: string) => !own || own.some((node)", "選んだグループも、フレームか長方形の上で離すと中に入る。グループの枠ではなく、中の要素で決める"},
	{"グループの枠ではなく、中の要素が隠れるかどうかで決める", gestures, "root && piece.node.type !== \"group\" && ", "root && ", "選んだグループも、フレームか長方形の上で離すと中に入る。グループの枠ではなく、中の要素で決める"},
	{"グループの枠は、中の長方形からはみ出した要素も囲む", selecting, "element.frame ? [] : inside", "[]", "選んだグループの枠は、中の見えている要素を囲む。見えている要素がなければ、グループの位置に大きさ 0 で出す"},
	{"グループと要素を一緒に外へ移しても、重なり順を保つ", selecting, "[...ancestors.keys()].flatMap((id) => pieces.get(id) ?? [])", "[...pieces.values()].flat()", "選んだグループも、中の要素が見えるかどうかで、フレームの外へ移す"},
	{"見えるかどうかを、動かした後の位置で決める", selecting, "({ ...at, x: at.x + dx, y: at.y + dy })", "at", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"動かした量が丸めて 0 なら、選ぶだけにする", gestures, "  if (dx === 0 && dy === 0) return { select: press.ids };\n", "", "拡大した画面で、動かした量が丸めて 0 になったら、選んだままにして、何も変えない"},
	{"動かした量が丸めて 0 なら、離す前の表示も変えない", gestures, "    if (dx === 0 && dy === 0) return {};\n", "", "拡大した画面で、動かした量が丸めて 0 になったら、選んだままにして、何も変えない"},
	{"動かした量が丸めて 0 なら、選んだほかの要素を外さない", gestures, "{ select: press.ids }", "{ select: press.clicked }", "拡大した画面で、動かした量が丸めて 0 になったら、選んだままにして、何も変えない"},
	{"横か縦のどちらかが動けば、動かす", gestures, "if (dx === 0 && dy === 0) return { select", "if (dx === 0 || dy === 0) return { select", "拡大した画面で、動かした量が丸めて 0 になったら、選んだままにして、何も変えない"},
	{"フレームの上で離した要素を、中へ入れる", gestures, "follows ? entered.filter(shows).at(-1) : undefined", "undefined", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"フレームが重なった所では、手前のフレームへ入れる", gestures, "entered.filter(shows).at(-1)", "entered.filter(shows).at(0)", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"共通部品の中のフレームへは入れない", selecting, "holds: holds(document.elements![node.id]!)", "holds: node.type === \"frame\"", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"ロック中のフレームへは入れない", selecting, "if (!node.locked) found.push(", "if (!node.locked || holds) found.push(", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"非表示のフレームへは入れない", scene, "if (element.hidden && !hiddenToo) return [];", "", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"入った先のフレームの位置を引いて、画面の上の横の位置を保つ", gestures, "shifted(at.x, was.x - now.x)", "shifted(at.x, was.x)", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"入った先のフレームの位置を引いて、画面の上の縦の位置を保つ", gestures, "shifted(at.y, was.y - now.y)", "shifted(at.y, was.y)", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"どの種類の要素も、フレームへ入れる", gestures, "...destination(id) })", "...(element(id).image && destination(id).into !== \"\" ? { into: \"\", changes: false } : destination(id)) })", "どの種類の要素も、フレームの上で離すと中に入り、離した所に見えて押せる"},
	{"入る先が変わらない要素の順番を、変えない", gestures, "changes: into !== now", "changes: true", "入る先が変わらなければ、親と重なり順を変えない"},
	{"動かすフレームを、自分の中へ入れない", gestures, "[...within, node.id].some(", "within.some(", "入る先が変わらなければ、親と重なり順を変えない"},
	{"動かすフレームを、自分の中のフレームへ入れない", gestures, "[...within, node.id].some(", "[node.id].some(", "入る先が変わらなければ、親と重なり順を変えない"},
	{"入っているフレームの後ろに重なるフレームへは入れない", gestures, "under.slice(Math.max(-1, ...holding.map((id) => under.findIndex(({ node }) => node.id === id))) + 1)", "under.filter(({ node }) => !holding.includes(node.id))", "入る先が変わらなければ、親と重なり順を変えない"},
	{"カーソルの下にあっても、中に見えなければ入れない", gestures, "entered.filter(shows)", "entered", "入る先が変わらなければ、親と重なり順を変えない"},
	{"手前にロック中の要素があるフレームへは入れない", gestures, "isCovered(shape, to, carried) ? [] : roots", "roots", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"入る先の中にあるロック中の要素では、断らない", selecting, "locked.slice(0, above).filter(({ within }) => !within.includes(node.id))", "locked.slice(0, above)", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"入る先の後ろにあるロック中の要素では、断らない", selecting, "for (const piece of [...pieces].reverse()) {", "locked.push(...pieces.filter(({ node }) => node.locked));\n  for (const piece of [...pieces].reverse()) {", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"塗りのない共通部品でも、中の要素が手前にあれば入れない", selecting, "node.locked || id !== node.id", "id !== node.id", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"塗りのないロック中の要素は、入れるのを妨げない", selecting, "return !!node.fill?.a;", "return true;", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"塗りの項目がないロック中の要素も、手前にあれば入れない", selecting, "if (node.type === \"text\" || node.type === \"image\") return true;", "if (node.type === \"text\" || node.type === \"image\") return false;", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"ロック中の直線は、線の色で、手前にあるかを決める", selecting, "node.type === \"line\" ? node.stroke?.color : node.fill", "node.fill", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"塗りがないか透明なロック中の図形は、入れるのを妨げない", selecting, "!!(node.type === \"line\" ? node.stroke?.color : node.fill)?.a", "true", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"不透明度が 0 のロック中の図形は、入れるのを妨げない", selecting, "return node.opacity > 0 && ", "return ", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"直線の端も、動かした後の位置で、中に見えるかを決める", selecting, "ends: [by(node.ends[0]), by(node.ends[1])]", "ends: node.ends", "どの種類の要素も、フレームの上で離すと中に入り、離した所に見えて押せる"},
	{"多角形の角も、動かした後の位置で、中に見えるかを決める", selecting, "corners: node.corners.map(by)", "corners: node.corners", "どの種類の要素も、フレームの上で離すと中に入り、離した所に見えて押せる"},
	{"カーソルにかからないロック中の要素では、断らない", selecting, "piecesAt(lockedAbove(), at, Infinity).some(", "lockedAbove().some(", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"一緒に動かすフレームの中のロック中の要素では、断らない", selecting, "Infinity).some(({ within }) => !within.some((id) => carried.has(id)))", "Infinity).length > 0", "入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く"},
	{"押した所ですでに重なっていたフレームへは入れない", gestures, "if (!wasUnder(holder)) ", "", "入る先が変わらなければ、親と重なり順を変えない"},
	{"入っているフレームの後ろのフレームへは、押した所で重なっていても入れる", gestures, "const overlapped = inFrontAt(from);", "const overlapped = holdersAt(pieces, from);", "フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない"},
	{"長方形の中へ入れられる", selecting, "!!(frame || rectangle || ellipse || polygon)", "!!(frame || ellipse || polygon)", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"長方形の中の要素に重なっていても、長方形へ入れる", selecting, ".filter(({ within }) => !within.includes(shape.node.id))", "", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"透明な要素は、長方形へ入れるのを妨げない", selecting, "...shape.lockedAbove()].filter(paints)", "...shape.lockedAbove()]", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"手前の図形の、描かれていない所に重なるだけなら、長方形へ入れる", selecting, " && reaches(painted(node, painted(other)), node)", "", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"水平と垂直の直線も、手前の要素に隠れるなら、長方形へ入れない", gestures, "near.some((piece) => meets(piece, node))", "near.some((piece) => sizeOf(node) > 0 && meets(piece, node))", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"手前の要素の、切り取られて見えない所に重なるだけなら、長方形へ入れる", selecting, "showsIn(seen, other) && ", "", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"手前の要素の線が、切り取られて見えない所に重なるだけなら、長方形へ入れる", selecting, "piece.clip ? overlap(painted(piece.node), piece.clip) : painted(piece.node)", "painted(piece.node, piece.seen)", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"重ねて置いてある長方形へも入れる", gestures, "new Set(overlapped.filter(isFrame).map(", "new Set(overlapped.map(", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"重ねて置いてあるフレームの中でも、まだ重なっていない長方形へは入れる", gestures, "overlapped.includes(holder) && ", "", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"文字、画像、置いた部品、直線の中へは入れない", selecting, "!!(frame || rectangle || ellipse || polygon)", "true", "どの種類の要素も、長方形、楕円、多角形の中に入る。文字、画像、置いた部品、直線の中には入らない"},
	{"楕円の中へ入れられる", selecting, "!!(frame || rectangle || ellipse || polygon)", "!!(frame || rectangle || polygon)", "どの種類の要素も、長方形、楕円、多角形の中に入る。文字、画像、置いた部品、直線の中には入らない"},
	{"多角形の中へ入れられる", selecting, "!!(frame || rectangle || ellipse || polygon)", "!!(frame || rectangle || ellipse)", "どの種類の要素も、長方形、楕円、多角形の中に入る。文字、画像、置いた部品、直線の中には入らない"},
	{"同じ大きさの長方形へは入れない", gestures, "sizeOf(box) < sizeOf(shape.node)", "sizeOf(box) <= sizeOf(shape.node)", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"一緒に動かす要素の 1 つでも長方形より大きければ、入れない", gestures, "boxes.every(", "boxes.some(", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"入れると手前の要素に隠れる長方形へは入れない", selecting, "[...outside, ", "[", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"入れると手前のロック中の要素に隠れる長方形へは入れない", selecting, "[...outside, ...shape.lockedAbove()]", "[...outside]", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"一緒に動く要素は、長方形へ入れるのを妨げない", gestures, ".filter((piece) => !isCarried(piece));\n    const joins", ";\n    const joins", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"親と一緒に選んだ子をつかんだら、親をつかんだとみなす", gestures, "[...pressed.within, pressed.node.id].find((id) => ids.includes(id))", "pressed.node.id", "長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる"},
	{"入れない要素があっても、ほかの要素は長方形へ入れる", gestures, "joins(id) && !isHidden(id)", "joins(id) && !roots.some(isHidden)", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"一緒に動かして入れない要素の裏になるなら、長方形へ入れない", gestures, "above.push(...dropped.get(id)!.filter(paints).map((piece) => ({ ...piece, seen: painted(piece.node) })));", "", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"手前の直線と枠線の太さも、要素を隠す所に数える", selecting, "seen: piece.clip ? overlap(painted(piece.node), piece.clip) : painted(piece.node)", "seen: piece.seen", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"手前の斜めの直線の太さも、要素を隠す所に数える", selecting, "painted(node, painted(other))", "painted(other)", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"一緒に動かして入れない直線の太さも、要素を隠す所に数える", gestures, "seen: painted(piece.node)", "seen: piece.node", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"はみ出した所をつかみ、形が重ならない所へ動かした要素は、枠が重なっていても外へ移す", selecting, " && reaches(painted(node, painted(other)), node)", "", "長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる"},
	{"多角形の辺に沿った直線は、中に残す", selecting, "painted(node, painted(other))", "painted(node, other)", "長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる"},
	{"右と下の端にある、大きさのない要素も、中に残す", selecting, "center - Math.abs(Math.min(Math.max(center, start), start + length) - center)", "Math.min(Math.max(center, start), start + length)", "カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す"},
	{"一緒に動かして入れない要素に隠れるかを、動かした後の位置で決める", gestures, "({ ...piece, seen: painted(piece.node) })", "piece", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の外へ一緒に動かす要素の裏になるなら、長方形へ入れない", gestures, "joins(id) && !isHidden(id)", "!isHidden(id)", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"初めから長方形の中にある要素は、一緒に動かしても、長方形へ入れるのを妨げない", gestures, "(!enters && !endsInside(shape, into))", "!enters", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"中の長方形から外側の長方形へ出る要素は、外側の長方形へ入れるのを妨げない", gestures, "into === shape.node.id || pieces", "pieces", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の中から外へ出る要素の裏になるなら、長方形へ入れない", gestures, "!endsInside(shape, into)", "!endsInside(shape, id)", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の中から、手前の長方形へ移る要素の裏になるなら、長方形へ入れない", gestures, " || later.some((holder) => joins(id, holder))", "", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"手前の小さな長方形に掛かるだけの要素は、長方形へ入れるのを妨げない", gestures, "!isFrame(holder) && fits(holder) && ", "!isFrame(holder) && ", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の外から、手前の長方形へ移る要素の裏になるなら、長方形へ入れない", gestures, "|| later.some((holder) => joins(id, holder))", "|| (!enters && later.some((holder) => joins(id, holder)))", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の中から、手前のフレームへ移る要素は、長方形へ入れるのを妨げない", gestures, "!isFrame(holder) && fits(holder) && ", "fits(holder) && ", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"初めから重なっていたフレームの中の長方形に掛かるだけの要素は、長方形へ入れるのを妨げない", gestures, "fits(holder) && !wasUnder(holder) && ", "fits(holder) && ", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の中の要素を、その外側の長方形へ移さない", gestures, "next && !(kept && holder(kept).within.includes(next))", "next", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"長方形の中から、その中の長方形へ移る要素は、長方形へ入れるのを妨げない", gestures, "> layers.get(shape.node.id)! && !holder.within.includes(shape.node.id)", "> layers.get(shape.node.id)!", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"手前の長方形の中に残る要素は、後ろの長方形に重なっていても、手前の長方形へ入れるのを妨げない", gestures, "layers.get(holder.node.id)! > layers.get(shape.node.id)!", "holder !== shape", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"動かす要素から離れた要素とは、重なるかを調べない", gestures, "above.filter(isNear(dropped.get(id)!))", "above", "長方形へ入れるとき、動かす要素から離れた要素とは、重なるかを調べない"},
	{"手前の要素からはみ出した線も、離れているとみなさない", gestures, "return ({ seen }) =>", "return ({ node: seen }) =>", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"動かす要素からはみ出した子の近くも、離れているとみなさない", gestures, "const nodes = parts.map(", "const nodes = parts.slice(0, 1).map(", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"左の端に接する要素を、離れているとみなさない", gestures, "seen.x <= right", "seen.x < right", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"右の端に接する要素を、離れているとみなさない", gestures, "seen.x + seen.width >= left", "seen.x + seen.width > left", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"上の端に接する要素を、離れているとみなさない", gestures, "seen.y <= bottom", "seen.y < bottom", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"下の端に接する要素を、離れているとみなさない", gestures, "seen.y + seen.height >= top", "seen.y + seen.height > top", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"一緒に動かす塗りのない要素は、長方形へ入れるのを妨げない", gestures, ".filter(paints)", "", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"動かす長方形からはみ出した子が隠れるなら、長方形へ入れない", gestures, "[...piece.within, piece.node.id].find((id) => dropped.has(id))", "[piece.node.id].find((id) => dropped.has(id))", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"動かすフレームに切り取られて見えない所は、長方形へ入れるのを妨げない", gestures, " && !piece.within.some((id) => framed.has(id))", "", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"入れないと長方形の裏に回る要素は、手前の要素に隠れても入れる", gestures, "endsBehind(shape, into) || ", "", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"つかんでいない要素も、入れないと長方形の裏に回るなら入れる", gestures, "const enters = endsBehind(shape, into) || ", "const enters = (id === grabbed[0]?.node.id && endsBehind(shape, into)) || ", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"後ろのフレームへ入ると長方形の裏に回る要素は、長方形へ入れる", gestures, "changes } = destination(id, entered.get(id)!);", "changes } = destination(id, []);", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"長方形を含むフレームへ入る要素は、長方形の裏に回るとみなさない", gestures, " && !shape.within.includes(into)", "", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"外へ移る要素は、長方形の裏に回るとみなさない", gestures, "endsBehind(shape, into) || ", "endsBehind(shape, into || id) || ", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"ページの直下のフレームは、長方形へ入れない", gestures, "hasScreen || ", "", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"画面の中のフレームは、長方形へ入れる", selecting, "!!frame && within.length === 0", "!!frame", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"ページの直下にあっても、フレームでない要素は、長方形へ入れる", selecting, "!!frame && within.length === 0", "within.length === 0", "長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない"},
	{"重ねて置いてあるフレームの中の、すでに重なっている長方形へは入れない", gestures, "[...holder.within, holder.node.id].some((id) => overlappedFrames", "[holder.node.id].some((id) => overlappedFrames", "入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない"},
	{"角丸の外は、長方形の中とみなさない", selecting, "covers(node, at, zoom);", "contains(node, at);", "長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる"},
	{"長方形からはみ出した所をつかんでも、別の長方形へ入れる", gestures, "id === grabbed[0]?.node.id || ", "", "長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる"},
	{"長方形と、その中の要素を一緒に選んでも、二重に動かさない", selecting, "visit(element.children, at, [...within, id],", "visit(element.children, at, within,", "長方形を動かすと、中の要素も一緒に、同じだけ動く"},
	{"大きさを変えても、中の要素を動かさない", gestures, "      add(id, change);\n", "      add(id, change);\n      for (const child of document.elements![id]?.children ?? []) add(child, { x: 0 });\n", "フレームか長方形の大きさを変えても、中の要素の大きさと、左上からの位置は変えない"},
	{"範囲に長方形が入ったら、中の要素は選ばない", selecting, "visit(element.children, at, [...within, id],", "visit(element.children, at, within,", "長方形の中の要素は、はみ出した所でも選べる。長方形がロック中か非表示なら選べない"},
	{"つかんだ要素が初めから入っているフレームへ、ほかの要素を入れない", gestures, "  return (id: string) => destination(id, entered.get(id)!);\n", "  for (const list of entered.values()) list.push(...holding);\n  return (id: string) => destination(id, entered.get(id)!);\n", "複数をフレームの上で離すと、カーソルと一緒に動いた要素のうち、そのフレームの中に見えるものが入る"},
	{"カーソルが入っていなかったフレームに見えている要素は、別のフレームへ入れない", gestures, "const follows = id === grabbed[0]?.node.id || kept !== now || !now || isAt(holder(now), from);", "const follows = true;", "複数をフレームの上で離すと、カーソルと一緒に動いた要素のうち、そのフレームの中に見えるものが入る"},
	{"手前のフレームでは見えない要素を、後ろのフレームへ入れる", gestures, "entered.filter(shows)", "entered.slice(-1).filter(shows)", "複数をフレームの上で離すと、カーソルと一緒に動いた要素のうち、そのフレームの中に見えるものが入る"},
	{"外側のフレームの要素も、中のフレームへ入れる", gestures, " || isAt(holder(now), from);", ";", "複数をフレームの上で離すと、カーソルと一緒に動いた要素のうち、そのフレームの中に見えるものが入る"},
	{"カーソルが入っていなかったフレームで見えなくなる要素も、カーソルの下のフレームへ入れる", gestures, "id === grabbed[0]?.node.id || kept !== now || !now", "id === grabbed[0]?.node.id || !now", "複数をフレームの上で離すと、カーソルと一緒に動いた要素のうち、そのフレームの中に見えるものが入る"},
	{"外へ移した仮の状態を、確定した文書に二重に当てない", gestures, "[...new Set([...(row", "[...([...(row", "外へ移した仮の状態は、確定した文書に当てても変わらない。続けて動かすと、後から出したほうが手前になる"},
	{"移す先がもうなくても、要素を消さない", gestures, "into && document.elements![into] && into", "into", "外へ移した仮の状態は、確定した文書に当てても変わらない。続けて動かすと、後から出したほうが手前になる"},
	{"全角の数字を読む", values, "text.normalize(\"NFKC\")", "text", "大きさは、0 以上の数だけを受け付け、全角の数字も読む"},
	{"負の大きさを受け付けない", values, "length !== undefined && length >= 0", "length !== undefined", "大きさは、0 以上の数だけを受け付け、全角の数字も読む"},
	{"大きさを空にしても、0 にしない", values, "/^-?\\d+(\\.\\d+)?$/.test(plain) && ", "", "大きさは、0 以上の数だけを受け付け、全角の数字も読む"},
	{"負の位置を受け付ける", values, "/^-?\\d+", "/^\\d+", "位置は、負の数も受け付け、全角の数字とマイナス記号も読む"},
	{"マイナス記号を、負の数として読む", values, ".replace(\"−\", \"-\")", "", "位置は、負の数も受け付け、全角の数字とマイナス記号も読む"},
	{"長音記号を、マイナスとして読まない", values, ".replace(\"−\", \"-\")", ".replace(/[−ー]/, \"-\")", "位置は、負の数も受け付け、全角の数字とマイナス記号も読む"},
	{"1 つでも違う値があれば、混在にする", values, "values.every(", "values.some(", "選んだ要素の値がすべて同じならその値、1 つでも違えば混在になる"},
	{"「混在」という名前を、混在と区別する", values, "unique symbol = Symbol(\"混在\")", "string = \"混在\"", "選んだ要素の値がすべて同じならその値、1 つでも違えば混在になる"},
	{"共通部品を選んだら、大きさを出さない", sections, "chosen.every(({ resizable }) => resizable)", "chosen.length > 0", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"ページの直下のフレームは、画面として設定を出す", sections, "&& !!first?.screen", "&& !first", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"塗りのない種類を一緒に選んだら、塗りを出さない", sections, "chosen.every(({ frame, rectangle, ellipse, polygon })", "chosen.some(({ frame, rectangle, ellipse, polygon })", "複数を選ぶと、すべてに当てはまる設定だけを出す"},
	{"画面とほかの要素を一緒に選んだら、画面として扱わない", sections, "others.length === 0 && ", "", "複数を選ぶと、すべてに当てはまる設定だけを出す"},
	{"直線には、塗りも角丸も出さない", sections, "frame || rectangle || ellipse || polygon);", "frame || rectangle || ellipse || polygon || true);", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"角丸は、長方形だけに出す", sections, "chosen.every(({ rectangle }) => rectangle)", "true", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"角の数は、多角形だけに出す", sections, "chosen.every(({ polygon }) => polygon)", "true", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"画面の背景は外せない", sections, "removable: !framed", "removable: true", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"直線の線は外せないように出す", sections, "removable: !chosen.some(({ line }) => line)", "removable: true", "1 個を選ぶと、種類に合う設定だけを出す。ページの直下のフレームは、画面の大きさと背景として出す"},
	{"図形以外を一緒に選んだら、線を出さない", sections, "(chosen.every(shapeOf) ? [stroke] : [])", "[stroke]", "複数を選ぶと、すべてに当てはまる設定だけを出す"},
	{"塗りを付けるまで、欄を閉じておく", sections, "framed || chosen.some(({ fill }) => fill)", "true", "塗りと線は、付けるまで閉じておき、付けると開く"},
	{"線を付けるまで、欄を閉じておく", sections, "open: chosen.some(({ stroke }) => stroke)", "open: true", "塗りと線は、付けるまで閉じておき、付けると開く"},
	{"1 つでも線があれば、線の欄を開く", sections, "open: chosen.some(({ stroke }) => stroke)", "open: chosen.every(({ stroke }) => stroke)", "塗りと線は、付けるまで閉じておき、付けると開く"},
	{"不透明度の欄に、いまの値を出す", sections, "shapeOf(element)!.opacity", "0", "欄には、要素の値を出す"},
	{"線の色を変えても、透明度を残す", sections, "withHex(hex, stroke?.color)", "withHex(hex)", "線の色と太さは、線のない図形にも、見える線を付けて入れる"},
	{"線のない図形に太さを入れたら、線を付ける", sections, "({ addStroke: NEW_STROKE, strokeWidth })", "({ strokeWidth })", "線の色と太さは、線のない図形にも、見える線を付けて入れる"},
	{"「−」で線を外す", sections, "{ noStroke: true }", "{ strokeWidth: 0 }", "「＋」は見える塗りと線を付け、「−」は選んだすべてから外す"},
	{"複数を選んだら、名前を出さない", sections, "chosen.length === 1 ? chosen[0]!.name : undefined", "chosen[0]?.name", "名前は、1 個を選んだときだけ出す"},
	{"まとめて色を変えるとき、透明度をそろえない", sections, "withHex(hex, fill)", "withHex(hex, chosen[0]!.fill)", "まとめて色を変えても、それぞれの透明度を残す"},
	{"左と上の端が合ったことを示す", aligning, "    { at, center: false },\n", "", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"右と下の端が合ったことを示す", aligning, "    { at: at + length, center: false },\n", "", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"中心が合ったことを示す", aligning, "    { at: at + length / 2, center: true },\n", "", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"端と中心は合わせない", aligning, "line.center === center", "line.center === line.center", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"左右の位置を合わせる", aligning, "x: along(\"x\")", "x: []", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"上下の位置を合わせる", aligning, "y: along(\"y\")", "y: []", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"近いかどうかを、画面の上の長さで決める", aligning, "SNAP_REACH / zoom", "SNAP_REACH", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"近づいたら、ぴったり合う位置に置く", aligning, "near = { by: lasting(stop.by), distance }", "near = { by: Math.round(by), distance }", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"合っていない線のガイドを出さない", aligning, ">= 0.001) continue", ">= 6) continue", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"ガイドを、合った相手までのばす", aligning, "...around([known, box])!", "...known", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"ボタンを離したときも、ガイドで合わせた位置に置く", gestures, "const { dx, dy } = snapped(press, stopsOf(pieces, press.ids, holdersAfter(press, document, pieces)), zoom);", "const { dx, dy } = distanceOf(press);", "端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す"},
	{"ドラッグの途中も、離したときと同じ位置に描く", gestures, "pieces: Piece[], { dx, dy } = distanceOf(press)): Rects {", "pieces: Piece[]): Rects {\n  const { dx, dy } = distanceOf(press);", "親のフレームの端と中央にも合う。合った線は、相手と動かした要素の両方にかかる長さで、すべて出す"},
	{"親のフレームにも合わせる", aligning, "shared.has(node.id) || ", "", "親のフレームの端と中央にも合う。合った線は、相手と動かした要素の両方にかかる長さで、すべて出す"},
	{"合った線を、1 本だけでなくすべて出す", aligning, "return [...lines.values()];", "return [...lines.values()].slice(0, 1);", "親のフレームの端と中央にも合う。合った線は、相手と動かした要素の両方にかかる長さで、すべて出す"},
	{"端だけが合ったときは、中央に揃ったと出さない", aligning, "guides.some(({ center }) => center)", "guides.length > 0", "中心が合ったら、大きさの代わりに、中央に揃ったと出す"},
	{"縦か横の中心が合ったら、中央に揃ったと出す", aligning, "guides.some(({ center }) => center)", "false", "中心が合ったら、大きさの代わりに、中央に揃ったと出す"},
	{"最後に見つけた線ではなく、いちばん近い線に合わせる", aligning, "distance <= near.distance", "distance <= SNAP_REACH / zoom", "いちばん近い線に合わせる"},
	{"切り取られて見えない要素に合わせない", aligning, "\n    .filter(isInSight)", "", "合わせる相手は、同じフレームの中で見えている要素だけにする"},
	{"水平と垂直の直線にも合わせる", aligning, ".filter(isInSight)", ".filter(({ seen }) => seen.width > 0 && seen.height > 0)", "水平と垂直の直線にも合わせる。フレームの端に接しただけの直線には合わせない"},
	{"フレームの端に接しただけの直線に合わせない", selecting, "node[side] === 0 && seen[side] === 0", "seen[side] === 0", "水平と垂直の直線にも合わせる。フレームの端に接しただけの直線には合わせない"},
	{"別のフレームの中の要素に合わせない", aligning, " && (shared.has(node.id) || shared.has(frameOf(within)))", "", "合わせる相手は、同じフレームの中で見えている要素だけにする"},
	{"動かしている要素の、前の位置に合わせない", aligning, "!paths.get(node.id)!.some((id) => moved.has(id)) && ", "", "複数を動かすと、全体を囲む枠で合わせ、動かしている要素どうしと、その中の要素には合わせない"},
	{"動かしている長方形の中の要素の、前の位置に合わせない", aligning, "!paths.get(node.id)!.some((id) => moved.has(id))", "!moved.has(node.id)", "複数を動かすと、全体を囲む枠で合わせ、動かしている要素どうしと、その中の要素には合わせない"},
	{"複数を、1 つ目の枠ではなく全体の枠で合わせる", aligning, "around([...moved].map((id) => boxes.get(id)!));", "boxes.get([...moved][0]!);", "複数を動かすと、全体を囲む枠で合わせ、動かしている要素どうしと、その中の要素には合わせない"},
	{"祖先と一緒に動く要素の周りに合わせない", aligning, "new Set(outermost(pieces, ids))", "new Set(ids)", "複数を動かすと、全体を囲む枠で合わせ、動かしている要素どうしと、その中の要素には合わせない"},
	{"ガイドに合って元の位置に戻ったら、動かしたことにしない", gestures, "  if (dx === 0 && dy === 0) return { select: press.ids };\n", "  if (press.to.x === press.from.x && press.to.y === press.from.y) return { select: press.ids };\n", "ガイドに合って元の位置に戻ったら、選んだままにして、何も変えない"},
	{"動かし始めるまで、ガイドを出さない", gestures, "!stops || !press.moved", "!stops", "動かし始めるまでは、ガイドを出さない"},
	{"動かしている途中に文書が変わったら、合わせる位置を作り直す", aligning, "export function stopsOf(pieces: Piece[], ids: string[], into: string[]): Stops | undefined {\n", "const kept = new Map<string, Stops | undefined>();\n\nexport function stopsOf(pieces: Piece[], ids: string[], into: string[]): Stops | undefined {\n  const key = ids.join();\n  if (!kept.has(key)) kept.set(key, find(pieces, ids, into));\n  return kept.get(key);\n}\n\nfunction find(pieces: Piece[], ids: string[], into: string[]): Stops | undefined {\n", "動かしている途中に文書が変わったら、変わった後の位置に合わせる。動かす要素が消えても止まらない"},
	{"動かしている要素がすべて消えても、止まらない", aligning, "  if (!moving) return undefined;\n", "", "動かしている途中に文書が変わったら、変わった後の位置に合わせる。動かす要素が消えても止まらない"},
	{"左と上に揃える", aligning, "start: 0,", "start: 1,", "左、左右の中央、右、上、上下の中央、下に揃える。親が違っても、画面の上で揃う"},
	{"中央に揃える", aligning, "center: 0.5,", "center: 0,", "左、左右の中央、右、上、上下の中央、下に揃える。親が違っても、画面の上で揃う"},
	{"右と下に揃える", aligning, "end: 1 }", "end: 0 }", "左、左右の中央、右、上、上下の中央、下に揃える。親が違っても、画面の上で揃う"},
	{"上下に揃えるときは、上下だけを変える", aligning, "[`d${axis}`]: by", "dx: by", "左、左右の中央、右、上、上下の中央、下に揃える。親が違っても、画面の上で揃う"},
	{"親が違う要素も、画面の上で揃える", gestures, "{ x: shifted(element(id).x, dx), y: shifted(element(id).y, dy) };", "{ x: shifted(element(id).x + originOf(parents.get(id)).x, dx), y: shifted(element(id).y, dy) };", "左、左右の中央、右、上、上下の中央、下に揃える。親が違っても、画面の上で揃う"},
	{"等間隔は、並んでいる順に置く", aligning, "[...boxes].sort((a, b) => a[axis] - b[axis] || a[length] - b[length])", "[...boxes]", "等間隔にすると、両端の要素を動かさず、間の要素だけを動かして、間隔を等しくする"},
	{"等間隔の端は、いちばん右か下まである要素にする", aligning, "rest.reduce((far, box) => (end(box) > end(far) ? box : far))", "rest.at(-1)!", "等間隔にすると、両端の要素を動かさず、間の要素だけを動かして、間隔を等しくする"},
	{"大きさが違っても、間隔を等しくする", aligning, "next += box[length] + gap;", "next += gap;", "等間隔にすると、両端の要素を動かさず、間の要素だけを動かして、間隔を等しくする"},
	{"2 個では、等間隔にしない", aligning, "rest.filter((box) => box !== last)", "rest", "2 個では等間隔にせず、1 個では揃えない。祖先も選んでいる要素、非表示とロック中の要素は、数に入れない"},
	{"1 個では、揃えない", aligning, "boxes.length < 2", "boxes.length < 1", "2 個では等間隔にせず、1 個では揃えない。祖先も選んでいる要素、非表示とロック中の要素は、数に入れない"},
	{"祖先も選んでいる要素と、選べなくなった要素を、揃える数に入れない", aligning, "outermost(pieces, selected).map((id)", "selected.filter((id) => known.has(id)).map((id)", "2 個では等間隔にせず、1 個では揃えない。祖先も選んでいる要素、非表示とロック中の要素は、数に入れない"},
	{"計算の誤差だけ動いた要素を、動かしたことにしない", aligning, "Math.abs(by) < 2e-6 ? 0 : tidy(by)", "tidy(by)", "ガイドに合って元の位置に戻ったら、選んだままにして、何も変えない"},
	{"揃えて見えなくなる要素を、外へ移す", gestures, "changes: kept !== holders.at(-1)", "changes: false", "揃えるか等間隔にした結果、フレームの中に見える部分がなくなる要素は、外へ移す。画面の上では、揃えた所に見える"},
	{"揃えても見える部分が残る要素を、外へ移さない", gestures, "drawn.some((node) => meets(", "drawn.some((node) => node.x + by.dx < holder.seen.x && meets(", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて外へ移す要素を、まだ見えるフレームの中に残す", gestures, "kept?.node.id ?? \"\"", "\"\"", "揃えるか等間隔にした結果、フレームの中に見える部分がなくなる要素は、外へ移す。画面の上では、揃えた所に見える"},
	{"揃えて中心がフレームの外へ出る要素を、外へ移す", gestures, " || !isCentered(holder, from)", " || true", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃える前から中心がフレームの外にある要素は、見える部分がある限り残す", gestures, " || !isCentered(holder, from)", "", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて、中心がフレームの左右のちょうど端に来る要素を残す", gestures, "x: at.x + (inward.x - at.x) * INWARD", "x: at.x", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて、中心がフレームの上下のちょうど端に来る要素を残す", gestures, "y: at.y + (inward.y - at.y) * INWARD", "y: at.y", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて、中心がフレームの左へ出る要素も、外へ移す", gestures, "{ x: from.x + by.dx,", "{ x: Math.max(holder.seen.x, from.x + by.dx),", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて、中心がフレームの上へ出る要素も、外へ移す", gestures, "y: from.y + by.dy }", "y: Math.max(holder.seen.y, from.y + by.dy) }", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"等間隔で、同じ位置から始まる要素は、短いほうを先にする", aligning, " || a[length] - b[length]", "", "等間隔にした後に、もう一度押しても動かない。並びの端が同じ位置なら、短い要素を先にする"},
	{"もう揃っていて動かない要素を、外へ移さない", aligning, "moves.filter(({ by }) => lasting(by) !== 0)", "moves", "揃えるか等間隔にした結果、フレームの中に見える部分がなくなる要素は、外へ移す。画面の上では、揃えた所に見える"},
	{"中心が図形の中にあっても、どの形も重ならない要素は外へ移す", gestures, "!isCentered(holder, from)) && shows(holder)", "!isCentered(holder, from)) && (!isFrame(holder) || shows(holder))", "部品がいくつかの形に分かれる共通部品は、揃えて、どの形も見えなくなるときだけ外へ移す"},
	{"中心がフレームの中にあっても、見えなくなる要素は外へ移す", gestures, "!isCentered(holder, from)) && shows(holder)", "!isCentered(holder, from))", "部品がいくつかの形に分かれる共通部品は、揃えて、どの形も見えなくなるときだけ外へ移す"},
	{"揃えて中心が長方形の外へ出る要素を、外へ移す", gestures, "const stays = (holder: Piece) =>\n", "const stays = (holder: Piece) =>\n    holder.node.type === \"rectangle\" ||\n", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて中心が楕円の外へ出る要素を、外へ移す", gestures, "const stays = (holder: Piece) =>\n", "const stays = (holder: Piece) =>\n    holder.node.type === \"ellipse\" ||\n", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えて中心が多角形の外へ出る要素を、外へ移す", gestures, "const stays = (holder: Piece) =>\n", "const stays = (holder: Piece) =>\n    holder.node.type === \"polygon\" ||\n", "揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す"},
	{"揃えた要素の中心が図形の中にあるかを、描かれる形で決める", gestures, "return isAt(holder,", "return isAt({ ...holder, node: { ...holder.node, type: \"image\" } },", "揃えた要素の中心が図形の中にあるかは、囲む枠ではなく、描かれる形で決める"},
	{"揃えた要素を、中心が中に残る内側の図形から出さない", gestures, "isFrame(holder) && !stays(holder)", "!stays(holder)", "重なった入れ物の中の要素を揃えると、中心が中に残る、いちばん内側のフレームか図形に入れる。外側のフレームから出たら、その中の図形からも出す"},
	{"揃えてフレームの外へ出る要素を、そのフレームの中の図形に残さない", gestures, "(cut < 0 ? holders : holders.slice(0, cut))", "holders", "重なった入れ物の中の要素を揃えると、中心が中に残る、いちばん内側のフレームか図形に入れる。外側のフレームから出たら、その中の図形からも出す"},
	{"揃えて内側の図形から出る要素を、外側の入れ物に残す", gestures, ".filter(stays).at(-1)", ".slice(-1).filter(stays)[0]", "重なった入れ物の中の要素を揃えると、中心が中に残る、いちばん内側のフレームか図形に入れる。外側のフレームから出たら、その中の図形からも出す"},
	{"揃えた要素を、残れるいちばん内側の入れ物に残す", gestures, ".filter(stays).at(-1)", ".filter(stays).at(0)", "重なった入れ物の中の要素を揃えると、中心が中に残る、いちばん内側のフレームか図形に入れる。外側のフレームから出たら、その中の図形からも出す"},
	{"揃えた要素を、揃えた所にある別のフレームや図形の中へ入れない", gestures, "    const cut = holders.findIndex(", "    const under = pieces.find((piece) => piece.holds && piece.node.id !== id && !holders.includes(piece) && meets(piece, movedBy(known.get(id)!.node as Node, by)));\n    if (under) return { into: under.node.id, changes: true };\n    const cut = holders.findIndex(", "揃えるか等間隔にしても、揃えた所にある別のフレームや図形の中へは入れない"},
	{"文字、画像、共通部品も、揃えて見えなくなるなら外へ移す", gestures, "changes: kept !== holders.at(-1)", "changes: kept !== holders.at(-1) && known.get(id)!.holds", "どの種類の要素も、揃えて見えなくなるなら外へ移す"},
	{"いくつかの形に分かれる共通部品も、どの形も見えなくなるなら外へ移す", gestures, "changes: kept !== holders.at(-1)", "changes: kept !== holders.at(-1) && pieces.filter(({ node }) => node.id === id).length === 1", "部品がいくつかの形に分かれる共通部品は、揃えて、どの形も見えなくなるときだけ外へ移す"},
	{"いくつかの形に分かれる共通部品は、1 つの形でも見えるなら、外へ移さない", gestures, "drawn.some((node) => meets(", "drawn.slice(0, 1).some((node) => meets(", "部品がいくつかの形に分かれる共通部品は、揃えて、どの形も見えなくなるときだけ外へ移す"},
	{"揃えて外へ移す要素を、間のグループへ入れない", gestures, "known.get(id)?.holds ?", "known.get(id) ?", "選んだグループは、枠で 1 つの要素として揃える。枠の中心がフレームか図形の外へ出るか、中の要素がどれも重ならなくなると、グループごと外へ移す"},
	{"揃えて中に残る要素を、間のグループから出さない", gestures, "known.get(id)?.holds ?", "known.get(id) ?", "重なった入れ物の中の要素を揃えると、中心が中に残る、いちばん内側のフレームか図形に入れる。外側のフレームから出たら、その中の図形からも出す"},
	{"グループが見えるかどうかは、枠ではなく、中の要素で決める", gestures, "drawn.some((node) => meets(holder, movedBy(node, by)))", "drawn.some((node) => meets(holder, movedBy({ ...node, ...boxes.get(id)! } as Node, by)))", "選んだグループは、枠で 1 つの要素として揃える。枠の中心がフレームか図形の外へ出るか、中の要素がどれも重ならなくなると、グループごと外へ移す"},
	{"中がロック中の要素だけのグループを、揃えただけで外へ移さない", gestures, "!drawn || drawn.some((node) => meets(", "(drawn ?? []).some((node) => meets(", "選んだグループは、枠で 1 つの要素として揃える。枠の中心がフレームか図形の外へ出るか、中の要素がどれも重ならなくなると、グループごと外へ移す"},
	{"相手のグループを、中の要素ごとではなく、枠で 1 つに数える", aligning, "shared.has(piece.node.id) ? piece.node.id : unitInFrame(piece)", "piece.node.id", "相手のグループは、枠で 1 つの要素として比べる。開いているグループの中の要素は、1 つずつ比べる"},
	{"開いているグループの中の要素は、1 つずつ比べる", aligning, "unitsIn(pieces, ids)", "unitsIn(pieces, [])", "相手のグループは、枠で 1 つの要素として比べる。開いているグループの中の要素は、1 つずつ比べる"},
	{"フレームの中の要素を、フレームの外のグループの枠で比べない", aligning, "within: piece.within.slice(piece.within.lastIndexOf(frameOf(piece.within)) + 1)", "within: piece.within", "相手のグループは、枠で 1 つの要素として比べる。開いているグループの中の要素は、1 つずつ比べる"},
	{"グループの中にあるフレームの端にも合わせる", aligning, "shared.has(piece.node.id) ? piece.node.id : unitInFrame(piece)", "unitInFrame(piece)", "相手のグループは、枠で 1 つの要素として比べる。開いているグループの中の要素は、1 つずつ比べる"},
	{"等間隔の両端は、フレームの外にあっても、外へ移さない", aligning, "moves.filter(({ by }) => lasting(by) !== 0)", "[...(to === \"even\" ? boxes.map(({ id }) => ({ id, by: 0 })) : []), ...moves.filter(({ by }) => lasting(by) !== 0)]", "揃えるか等間隔にした結果、フレームの中に見える部分がなくなる要素は、外へ移す。画面の上では、揃えた所に見える"},
	{"揃えた位置に、計算の誤差を残さない", selecting, "Math.round(value * 1e6) / 1e6", "value", "揃えた位置と動かした位置に、計算の誤差を残さない"},
	{"動かした位置に、計算の誤差を残さない", gestures, "x: shifted(element(id).x, dx)", "x: element(id).x + dx", "揃えた位置と動かした位置に、計算の誤差を残さない"},
	{"動かして確定した位置に、計算の誤差を残さない", framing, "math.Round((at+by)*1e6) / 1e6", "at + by", "TestMoveLeavesNoCalculationError"},
	{"上下に動かした位置に、計算の誤差を残さない", gestures, "y: shifted(element(id).y, dy)", "y: element(id).y + dy", "揃えた位置と動かした位置に、計算の誤差を残さない"},
	{"動かしていない向きの値と、もう揃っている位置を丸めない", aligning, "lasting(by) === 0 ? at : ", "", "動かしていない向きの値と、もう揃っている位置は変えない"},
	{"動かして確定しても、動かしていない向きの値を丸めない", framing, "\tif math.Abs(by) < 2e-6 {\n\t\treturn at\n\t}\n", "", "TestMoveKeepsTheDirectionThatDidNotMove"},
	{"ちょうど並べられるとき、計算の誤差で等間隔をやめない", aligning, "tidy(gap) < 0", "gap < 0", "等間隔にすると、両端の要素を動かさず、間の要素だけを動かして、間隔を等しくする"},
	{"重なりが避けられなければ、等間隔にしない", aligning, "  if (tidy(gap) < 0) return [];\n", "", "重なりが避けられなければ、等間隔にしても動かさない"},
	{"下に切り取られて見えない要素に合わせない", selecting, "([\"width\", \"height\"] as const).every((side) => seen[side] > 0", "([\"width\"] as const).every((side) => seen[side] > 0", "合わせる相手は、同じフレームの中で見えている要素だけにする"},
	{"ガイドを、いま入っている所ではなく、離すと入る先の要素に合わせる", gestures, "outermost(pieces, press.ids).map((id) => destination(id).into)", "outermost(pieces, press.ids).map((id) => pieces.find(({ node }) => node.id === id)!.within.at(-1) ?? \"\")", "ガイドは、離すと入る先の中の要素に合わせる。合わせて置いた要素は、見えて押せる"},
	{"入る先が分かれるときは、どの入る先の要素にも合わせる", gestures, "outermost(pieces, press.ids).map((id) => destination(id).into)", "outermost(pieces, press.ids).slice(0, 1).map((id) => destination(id).into)", "ガイドは、離すと入る先の中の要素に合わせる。合わせて置いた要素は、見えて押せる"},
	{"ボタンを離したときも、離すと入る先の要素に合わせる", gestures, "stopsOf(pieces, press.ids, holdersAfter(press, document, pieces))", "stopsOf(pieces, press.ids, [\"\"])", "ガイドは、離すと入る先の中の要素に合わせる。合わせて置いた要素は、見えて押せる"},
	{"長方形に入る所と入らない所で、相手を替えない", aligning, "pieces.filter(({ node }) => node.type === \"frame\")", "pieces.filter(({ holds }) => holds)", "長方形に入っても出ても、同じフレームの中の要素に合わせ続ける"},
	{"長方形へ入るときも、その長方形があるフレームの中の要素に合わせる", aligning, "frameOf(paths.get(id) ?? [])", "id", "長方形に入っても出ても、同じフレームの中の要素に合わせ続ける"},
	{"グループの中の要素にも合わせる", aligning, "path.filter((id) => frames.has(id)).at(-1)", "path.at(-1)", "ガイドは、離すと入る先の中の要素に合わせる。合わせて置いた要素は、見えて押せる"},
	{"フレームの外へ移すかを、ガイドに合わせた後の位置で決める", gestures, "destinationsAfter(press, { dx, dy }, document, pieces)", "destinationsAfter(press, distanceOf(press), document, pieces)", "合わせて置いた結果、フレームの中に見える部分がなくなったら、フレームの外へ移す"},
	{"フレームの外へ移した横の位置に、計算の誤差を残さない", gestures, "x: shifted(at.x, was.x - now.x)", "x: at.x + was.x - now.x", "揃えた位置と動かした位置に、計算の誤差を残さない"},
	{"フレームの外へ移した縦の位置に、計算の誤差を残さない", gestures, "y: shifted(at.y, was.y - now.y)", "y: at.y + was.y - now.y", "揃えた位置と動かした位置に、計算の誤差を残さない"},
	{"ガイドに合わせてフレームの外へ出す移動を、1 件の変更にする", framing, "\tchanged, err := d.session.Apply(id, revision, change(file.Document.Contents())...)\n\treturn changed.Revision, err\n", "\tfor _, operation := range change(file.Document.Contents()) {\n\t\tchanged, err := d.session.Apply(id, revision, operation)\n\t\tif err != nil {\n\t\t\treturn 0, err\n\t\t}\n\t\trevision = changed.Revision\n\t}\n\treturn revision, nil\n", "TestElementLeavesAFrameAtTheGuideInOneChange"},
	{"揃えるときは、前の変更が届いた後の文書から計算する", edits, "async () => send(await load())", "((now) => async () => send(await now))(load())", "最新の文書から作る変更は、前の変更が届いてから文書を読み、読んだ文書の番号で送る"},
	{"不透明度の「%」を読む", values, ".replace(/[%％]$/, \"\")", "", "不透明度は 0 から 100 まで、角の数は 3 から 60 までの整数だけを受け付ける"},
	{"100 を超える不透明度を受け付けない", values, " && opacity <= 100", "", "不透明度は 0 から 100 まで、角の数は 3 から 60 までの整数だけを受け付ける"},
	{"角の数は 3 以上にする", values, "sides! >= 3 && ", "", "不透明度は 0 から 100 まで、角の数は 3 から 60 までの整数だけを受け付ける"},
	{"角の数は 60 以下にする", values, " && sides! <= 60", "", "不透明度は 0 から 100 まで、角の数は 3 から 60 までの整数だけを受け付ける"},
	{"角の数は整数にする", values, "Number.isInteger(sides)", "sides !== undefined", "不透明度は 0 から 100 まで、角の数は 3 から 60 までの整数だけを受け付ける"},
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
	{"低いウィンドウで、一覧を欄に重ねない", picker, "Math.max(top, screen.height - top - height)", "screen.height", "一覧の高さは、欄の上と下の、広いほうの空きに収める"},
	{"欄の上のほうが広ければ、上の空きに合わせる", picker, "Math.max(top, screen.height - top - height)", "screen.height - top - height", "一覧の高さは、欄の上と下の、広いほうの空きに収める"},
	{"欄が隠れていても、一覧をウィンドウより高くしない", picker, "Math.min(Math.max(top, screen.height - top - height), screen.height)", "Math.max(top, screen.height - top - height)", "一覧の高さは、欄の上と下の、広いほうの空きに収める"},
	{"下に入らなければ、欄の上に開く", picker, "fits ? below : field.top - GAP - picker.height", "below", "選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く"},
	{"右の端で、選ぶ画面を切らない", picker, "inScreen(field.left, picker.width, screen.width)", "field.left", "選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く"},
	{"欄が隠れていても、選ぶ画面を切らない", picker, "Math.max(GAP, Math.min(at, limit - size - GAP))", "Math.min(at, limit - size - GAP)", "選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く"},
	{"描いた倍率と位置を伝える", stage, "    onView(view);\n", "", "描くたびに、描いた倍率と位置を伝える"},
	{"最初の画面を置くとき、その大きさが収まる表示にする", viewer, "fit(content, size)", "fit(shown?.content, size)", "描くたびに、描いた倍率と位置を伝える"},

	{"新しいページを、末尾に足す", operations, "len(d.settings.PageOrder), Page{Name", "0, Page{Name", "TestPageEditsChangeOnlyTheirPage"},
	{"ページの名前だけを変える", operations, "	page := *d.pages[op.ID]\n", "	page := Page{Children: d.pages[op.ID].Children}\n", "TestPageEditsChangeOnlyTheirPage"},
	{"ページの移動は、指定した順番に入る", operations, "slices.Insert(settings.PageOrder, index, id)", "slices.Insert(settings.PageOrder, 0, id)", "TestPageEditsChangeOnlyTheirPage"},
	{"ページの削除で、中の要素をほかのページに移さない", operations, "	for _, id := range d.subtree(page.Children...) {\n		delete(d.elements, id)\n	}\n", "	rest := clone(*d.pages[d.settings.PageOrder[0]])\n	rest.Children = append(rest.Children, page.Children...)\n	d.pages[d.settings.PageOrder[0]] = &rest\n", "TestPageEditsChangeOnlyTheirPage"},
	{"ページを変えても、前の版のページの順番は変わらない", operations, "	settings := clone(*d.settings)\n	settings.PageOrder = slices.DeleteFunc", "	settings := *d.settings\n	settings.PageOrder = slices.DeleteFunc", "TestPageEditsChangeOnlyTheirPage"},
	{"複製したページの要素に、新しい識別子を付ける", operations, "	copies := newIDs(d.subtree(original.Children...))\n	d.copyAs(copies)\n	page := clone(*original)\n	page.Name = op.Name\n	retarget(page.Children, copies)\n", "	page := clone(*original)\n	page.Name = op.Name\n	d.pages[op.ID] = &Page{Name: original.Name, Mode: original.Mode}\n", "TestDuplicatedPageRenewsIDsAndRetargetsInnerLinks"},
	{"複製したページのフレームどうしの遷移は、複製の中を指す", operations, "	copies := newIDs(d.subtree(original.Children...))\n	d.copyAs(copies)\n", "	copies := newIDs(d.subtree(original.Children...))\n	for _, child := range original.Children {\n		part := map[ElementID]ElementID{}\n		for _, id := range d.subtree(child) {\n			part[id] = copies[id]\n		}\n		d.copyAs(part)\n	}\n", "TestDuplicatedPageRenewsIDsAndRetargetsInnerLinks"},
	{"複製しても、範囲の外への遷移を残す", operations, "				row.Click = link\n			}\n", "				row.Click = link\n			} else {\n				row.Click = nil\n			}\n", "TestDuplicatedPageRenewsIDsAndRetargetsInnerLinks"},
	{"複製したページを、元のページのすぐ下に置く", operations, "slices.Index(d.settings.PageOrder, op.ID)+1, page)", "len(d.settings.PageOrder), page)", "TestDuplicatedPageRenewsIDsAndRetargetsInnerLinks"},
	{"ほかのページが使っている識別子では、追加も複製もできない", operations, "	if d.pages[id] != nil {\n		return ErrDuplicateID\n	}\n", "", "TestInvalidPageOperationsAreRefused"},
	{"ページを、範囲の外の順番へ移せない", operations, "	if index < 0 || index > len(d.settings.PageOrder) {\n		return ErrStructure\n	}\n", "	index = max(0, min(index, len(d.settings.PageOrder)))\n", "TestInvalidPageOperationsAreRefused"},
	{"複製したページは、元のページのモードを引き継ぐ", operations, "	page := clone(*original)\n", "	page := clone(*original)\n	page.Mode = Inherit\n", "TestDuplicatedPageRenewsIDsAndRetargetsInnerLinks"},
	{"最後の 1 ページは削除できない", check, "len(c.settings.PageOrder) == 0", "false", "TestInvalidPageOperationsAreRefused"},
	{"ページがない文書は開けない", check, "len(c.settings.PageOrder) == 0", "false", "TestNewRefusesBrokenDocuments"},
	{"ロック中の要素があっても、ページを削除できる", operations, "	for _, id := range d.subtree(page.Children...) {\n		delete(d.elements, id)\n	}\n", "	for _, id := range d.subtree(page.Children...) {\n		if d.elements[id].Locked {\n			return ErrLocked\n		}\n		delete(d.elements, id)\n	}\n", "TestLocksDoNotStopDeletingThePage"},
	{"ほかのページからの遷移を、黙って外して削除しない", operations, "	for _, id := range d.subtree(page.Children...) {\n		delete(d.elements, id)\n	}\n", "	for id, row := range d.elements {\n		if link, ok := row.Click.(GoTo); ok && d.places[link.Frame].page == op.ID {\n			unlinked := clone(*row)\n			unlinked.Click = nil\n			d.elements[id] = &unlinked\n		}\n	}\n	for _, id := range d.subtree(page.Children...) {\n		delete(d.elements, id)\n	}\n", "TestInvalidPageOperationsAreRefused"},
	{"削除したページは、1 回の取り消しで戻る", paging, "	return d.edit(id, revision, func(document.Contents) []document.Operation {\n		return []document.Operation{document.DeletePage", "	revision, err := d.RenamePage(id, revision, page, \"\")\n	if err != nil {\n		return 0, err\n	}\n	return d.edit(id, revision, func(document.Contents) []document.Operation {\n		return []document.Operation{document.DeletePage", "TestEachPageEditIsUndoneOnce"},
	{"ページを、選んだ向きに 1 つ移す", paging, "page) + by}", "page) - by}", "TestEachPageEditIsUndoneOnce"},
	{"ページを、離れた順番へ 1 回で移す", paging, "page) + by}", "page) + max(-1, min(by, 1))}", "TestEachPageEditIsUndoneOnce"},
	{"続けて追加しても、ページの名前は重ならない", paging, "for used[numbered(number)] {", "for number < 2 && used[numbered(number)] {", "TestNewPagesTakeTheSmallestUnusedName"},
	{"新しいページの名前は、空いている最も小さい番号にする", paging, "number := 1\n", "number := len(now.Pages)\n", "TestNewPagesTakeTheSmallestUnusedName"},
	{"複製したページの名前に「コピー」を付ける", paging, ".Name + \" コピー\"", ".Name", "TestNewPagesTakeTheSmallestUnusedName"},
	{"ページも、画面が知っている番号で変更する", paging, "by int) (int, error) {\n", "by int) (int, error) {\n	if now, err := d.session.Get(id); err == nil {\n		revision = now.Revision\n	}\n", "TestRefusedPageEditChangesNothing"},
	{"画面は、ページの名前を受け取る", drawn, "page.Name, string", "\"\", string", "TestScreenReceivesEverythingItDraws"},
	{"ページの名前が、開き直しても残る", managing, "\treturn w.session.Open(contents, version.Revision)\n", "\tfor id, page := range contents.Pages {\n\t\tpage.Name = \"\"\n\t\tcontents.Pages[id] = page\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestPagesSurviveReopening"},
	{"ページの順番が、開き直しても残る", managing, "\treturn w.session.Open(contents, version.Revision)\n", "\tif order := contents.Settings.PageOrder; len(order) == 2 {\n\t\torder[0], order[1] = order[1], order[0]\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestPagesSurviveReopening"},
	{"追加や複製をしたページと要素が、開き直しても残る", managing, "\treturn w.session.Open(contents, version.Revision)\n", "\tif order := contents.Settings.PageOrder; len(order) == 2 {\n\t\tcontents.Settings.PageOrder = order[:1]\n\t\tfor _, id := range contents.Pages[order[1]].Children {\n\t\t\tdelete(contents.Elements, id)\n\t\t}\n\t\tdelete(contents.Pages, order[1])\n\t}\n\treturn w.session.Open(contents, version.Revision)\n", "TestPagesSurviveReopening"},
	{"選んだページを出す", pages, "opened.find((id) => pages.some((page) => page.id === id))", "pages.find(({ id }) => opened.includes(id))?.id", "ファイルを開くと先頭のページを出し、選ぶとそのページに変わる"},
	{"最初に出したページも、並べ替えで変えない", pages, "pages.find(({ id }) => id === existing(pages, opened))", "opened.length > 1 ? pages.find(({ id }) => id === existing(pages, opened)) : pages[0]", "ページを並べ替えても、出しているページは変わらない"},
	{"ページの追加を取り消すと、前に見ていたページに戻る", pages, "[id, ...opened.filter((other) => other !== id)]", "[id]", "追加したページは、文書に入ったときから出し、取り消すと前に見ていたページに戻り、やり直すとまた出す"},
	{"ページを削除すると、前に見ていたページを出す", pages, "[id, ...opened.filter((other) => other !== id)]", "[id]", "出しているページを削除すると前に見ていたページを出し、取り消すと削除したページに戻る"},
	{"最初に出したページの削除も、取り消すとそのページに戻る", pages, "[...opened, pages[0]!.id]", "[pages[0]!.id, ...opened]", "前に見ていたページがなければ、先頭のページを出し、並べ替えても変えない"},
	{"ページが替わると、選択を外す", frames, ": { page, selected: [] });", ": { page, selected: now.selected });", "出しているページが替わると、選択を外し、ツールを初めのものに戻す。替わらなければ変えない"},
	{"ページが替わると、ツールを初めのものに戻す", frames, ": { page, selected: [] });", ": { page, selected: [], chosen: now.chosen });", "出しているページが替わると、選択を外し、ツールを初めのものに戻す。替わらなければ変えない"},
	{"ページが替わらなければ、選択とツールを変えない", frames, "now.page === page ? now", "now.page === page ? { page }", "出しているページが替わると、選択を外し、ツールを初めのものに戻す。替わらなければ変えない"},
	{"ドラッグの途中でページが替わると、ドラッグをやめる", frames, "press?.page === page ? press : undefined", "press", "ドラッグの途中で出しているページが替わると、ドラッグをやめる。文書だけが変わったら続ける"},
	{"ドラッグの途中で文書だけが変わったときは、ドラッグを続ける", frames, "press?.page === page ? press : undefined", "undefined", "ドラッグの途中で出しているページが替わると、ドラッグをやめる。文書だけが変わったら続ける"},
	{"先頭のページは上へ移せない", pages, "up: at > 0", "up: true", "端のページはその向きに移せず、1 ページだけなら削除できない"},
	{"末尾のページは下へ移せない", pages, "down: at < pages.length - 1", "down: true", "端のページはその向きに移せず、1 ページだけなら削除できない"},
	{"1 ページだけのときの「削除」は押せない", pages, "remove: pages.length > 1", "remove: true", "端のページはその向きに移せず、1 ページだけなら削除できない"},
	{"行の下半分でも、次の行との境目に入れる", pages, "(top + bottom) / 2", "bottom", "ページを、カーソルに一番近い行の境目へ、1 回で移す"},
	{"高さが違う行でも、その行の中央で境目を分ける", pages, "(top + bottom) / 2", "top + 16", "ページを、カーソルに一番近い行の境目へ、1 回で移す"},
	{"下へ動かすページは、自分が抜けた分を数えない", pages, "above > from ? above - from - 1 : above - from", "above - from", "ページを、カーソルに一番近い行の境目へ、1 回で移す"},
	{"ドラッグの線を、入る場所の境目に出す", pages, "rows[above - 1]!.bottom", "rows[above - 1]!.top", "ページを、カーソルに一番近い行の境目へ、1 回で移す"},
	{"一覧より上で離すと、先頭へ移す", pages, "y >= (top + bottom) / 2", "y >= (top + bottom) / 2 || y < 0", "一覧より上で離すと先頭へ、下で離すと末尾へ移す"},
	{"一覧より下で離すと、末尾へ移す", pages, "y >= (top + bottom) / 2", "y >= (top + bottom) / 2 && y < 500", "一覧より上で離すと先頭へ、下で離すと末尾へ移す"},
	{"順番が変わらない所では、ページを移さない", pages, "by === 0 ? undefined : ", "", "自分のすぐ上と下、1 ページだけのときは、移す先がない"},
	{"4 ポイント動くまでは、ページのドラッグにしない", pages, "Math.abs(y - drag.from) >= SMALLEST_DRAG", "y !== drag.from", "4 ポイント動くまではドラッグにせず、動いた後は、押した所に戻ってもドラッグのままにする"},
	{"上へ 4 ポイント動いても、ページのドラッグにする", pages, "Math.abs(y - drag.from)", "(y - drag.from)", "4 ポイント動くまではドラッグにせず、動いた後は、押した所に戻ってもドラッグのままにする"},
	{"ページのドラッグは、押した所に戻っても続ける", pages, "drag.moved || Math.abs", "Math.abs", "4 ポイント動くまではドラッグにせず、動いた後は、押した所に戻ってもドラッグのままにする"},
	{"ドラッグの途中でページが増えると、ドラッグをやめる", pages, "drag?.order.length === pages.length", "drag?.order.length <= pages.length", "ドラッグの途中でページが増減するか順番が変わると、ドラッグをやめる。名前だけが変わったら続ける"},
	{"ドラッグの途中でページの順番が変わると、ドラッグをやめる", pages, "drag.order.every((id, at) => id === pages[at]!.id)", "drag.order.every((id) => pages.some((page) => page.id === id))", "ドラッグの途中でページが増減するか順番が変わると、ドラッグをやめる。名前だけが変わったら続ける"},
	{"ドラッグの途中でモーダルが出ると、ドラッグをやめる", pages, "!covered && ", "", "ドラッグの途中でモーダルが出ると、ドラッグをやめる"},
	{"ドラッグの途中で名前だけが変わったときは、ドラッグを続ける", pages, "=== pages[at]!.id) ? drag", "=== pages[at]!.id) && pages.every(({ name }) => name === \"\") ? drag", "ドラッグの途中でページが増減するか順番が変わると、ドラッグをやめる。名前だけが変わったら続ける"},
	{"押したまま一覧だけが動いても、ページのドラッグにしない", pages, "Math.abs(y - drag.from)", "Math.abs(y - listTop - drag.from)", "押したまま一覧だけが動いても、ドラッグにしない。ドラッグの後は、動いた一覧の中で入る場所を決める"},
	{"一覧が動いた後も、カーソルの下の行に合わせて入れる", pages, "y - listTop", "y", "押したまま一覧だけが動いても、ドラッグにしない。ドラッグの後は、動いた一覧の中で入る場所を決める"},
	{"離した通知が来なければ、次の移動でドラッグをやめる", pages, "(buttons & 1 ? drag : undefined)", "drag", "左のボタンを押していない移動では、ドラッグをやめる。右のボタンも一緒に押していても続ける"},
	{"右のボタンだけでは、ドラッグを続けない", pages, "buttons & 1 ?", "buttons ?", "左のボタンを押していない移動では、ドラッグをやめる。右のボタンも一緒に押していても続ける"},
	{"右のボタンを一緒に押しても、ドラッグを続ける", pages, "buttons & 1 ?", "buttons === 1 ?", "左のボタンを押していない移動では、ドラッグをやめる。右のボタンも一緒に押していても続ける"},
	{"ドラッグの後のクリックでは、ページを切り替えない", pages, "detail === 0 || !dragged", "detail >= 0", "ドラッグの後のクリックでは切り替えず、押しただけのクリックと、キーボードでは切り替える"},
	{"押しただけなら、ページを切り替える", pages, "detail === 0 || !dragged", "detail === 0", "ドラッグの後のクリックでは切り替えず、押しただけのクリックと、キーボードでは切り替える"},
	{"ドラッグの直後でも、キーボードで切り替える", pages, "detail === 0 || !dragged", "!dragged", "ドラッグの後のクリックでは切り替えず、押しただけのクリックと、キーボードでは切り替える"},
	{"ページを変える前に、確定前の値を確定する", edits, "      confirm().catch(() => {});\n      return edit(send);", "      return edit(send);", "ページの変更は、確定前の値の後に送り、値が断られても送る。続く取り消しは、その後に送る"},
	{"確定前の値が断られても、ページを変える", edits, "      confirm().catch(() => {});\n      return edit(send);", "      return confirm().then(() => edit(send));", "ページの変更は、確定前の値の後に送り、値が断られても送る。続く取り消しは、その後に送る"},
	{"ページを変えた直後の取り消しは、その変更を取り消す", edits, "      confirm().catch(() => {});\n      return edit(send);", "      return confirm()\n        .catch(() => {})\n        .then(() => edit(send));", "ページの変更は、確定前の値の後に送り、値が断られても送る。続く取り消しは、その後に送る"},
	{"選んだページの要素だけを描く", viewer, "page: Page | undefined) {\n", "page: Page | undefined) {\n      page = document.pages?.[0];\n", "選んだページの要素だけを描き、倍率と位置もそのページのものにする"},

	{"production のタグが付いたファイルも、内側だけを参照する", "internal/domain/document/production.go", "", "//go:build production\n\npackage document\n\nimport _ \"github.com/wailsapp/wails/v3/pkg/application\"\n", "TestLayersDependOnlyInward"},

	{"新規ファイルを、指定したフォルダに置く", managing, "w.storage.Place(contents.ID, folder)", "w.storage.Place(contents.ID, \"\")", "TestCreatedFileIsSavedWithoutAskingWhere"},
	{"新規ファイルは、最初のページを持つ", managing, "{Name: \"ページ1\"}", "{}", "TestCreatedFileIsSavedWithoutAskingWhere"},
	{"名前を変えても、識別子は変わらない", managing, "		return w.save(files, id, true)\n", "		renamed, err := files.Get(id)\n		if err != nil {\n			return err\n		}\n		contents := renamed.Document.Contents()\n		contents.ID = document.NewID[document.FileID]()\n		return w.register(contents, \"\", w.images(renamed.Document))\n", "TestRenamingAndMovingKeepTheID"},
	{"ファイルの移動が、起動し直しても残る", managing, "	return w.storage.Place(id, to)\n", "	return nil\n", "TestRenamingAndMovingKeepTheID"},
	{"名前の変更は、番号を進める", managing, "		return w.save(files, id, true)\n", "		renamed, err := files.Get(id)\n		if err != nil {\n			return err\n		}\n		renamed.Revision = current.Revision\n		_, err = w.storage.Save(renamed, w.images(renamed.Document))\n		return err\n", "TestRenamingAdvancesTheRevision"},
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
		if err := w.register(contents, file.Folder, w.images(current.Document)); err != nil {
			return session.Snapshot{}, err
		}
	}
`, "TestFailuresLeaveNothingBehind"},
	{"別名保存の途中で元のファイルが閉じても、コピーを開く", files, "	edited := err == nil && ", "	if err != nil {\n		return Snapshot{}, err\n	}\n	edited := err == nil && ", "TestFailuresLeaveNothingBehind"},
	{"索引を書けなかった別名保存も、元のファイルを書き換えない", managing, "		return session.Snapshot{}, err\n	}\n	defer w.dropClosedOriginals()\n", "		w.storage.Save(current, w.images(current.Document))\n		return session.Snapshot{}, err\n	}\n	defer w.dropClosedOriginals()\n", "TestFailuresLeaveNothingBehind"},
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
	{"別名保存は、元のファイルを書き換えない", managing, "	return w.session.Switch(", "	w.storage.Save(current, w.images(current.Document))\n	return w.session.Switch(", "TestSaveAsEditsTheCopyAndKeepsTheOriginal"},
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
	{"版の番号が負の数の索引は、対応していない版だと伝える", catalog, "if version < 0 || version > len(upgrades) {", "if version = max(0, version); version > len(upgrades) {", "TestRefusedStartChangesNothing"},
	{"新しい版の索引を書き換えない", catalog, "if version < 0 || version > len(upgrades) {", "if version = min(version, len(upgrades)); version < 0 {", "TestRefusedStartChangesNothing"},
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
	{"何も渡さなければ、壊し方の行をすべて動かす", parts, "return rows, nil", "return rows[1:], nil", "TestPartsRunEveryBreakageOnce"},
	{"いくつに分けても、動かない行を作らない", parts, "i%count == at", "i%(count+1) == at", "TestPartsRunEveryBreakageOnce"},
	{"いくつに分けても、同じ行を 2 回動かさない", parts, "i%count == at", "i%count <= at", "TestPartsRunEveryBreakageOnce"},
	{"1 行も動かさない番号を断る", parts, "len(part) == 0", "false", "TestPartsThatRunNothingAreRefused"},
	{"決めた形と違う分け方を断る", parts, `fmt.Sprintf("%d/%d", at, count) != which`, "false", "TestPartsThatRunNothingAreRefused"},
	{"分け方を断ったら、直し方を伝える", parts, "直し方: 「番号/分ける数」を渡す。", "", "TestPartsThatRunNothingAreRefused"},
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
	{"本体を書けなかった別名保存は、編集中のファイルを替えない", managing, "	if err := w.register(contents, file.Folder, w.images(current.Document)); err != nil {\n		return session.Snapshot{}, err\n	}\n", "	w.register(contents, file.Folder, w.images(current.Document))\n", "TestSaveAsRefusesToDropUnreadableImages"},
	{"別名で保存するとき、画像を読めない失敗を捨てない", appFolder, "		return designfile.ReadImage(body, id, kind)\n", "		content, _ := designfile.ReadImage(body, id, kind)\n		return content, nil\n", "TestSaveAsRefusesToDropUnreadableImages"},
	{"別名で保存するとき、画像を取り違えない", pictures, "	return func(id document.AssetID) (io.ReadCloser, error) {\n", "	return func(id document.AssetID) (io.ReadCloser, error) {\n		for other := range assets {\n			id = min(id, other)\n		}\n", "TestImagePlacedBeforeSavingIsInTheCopy"},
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
	{"別名保存は、確定している途中の値を待つ", saves, "\tif err := d.workspace.AwaitDraft(); err != nil {\n\t\treturn \"\", err\n\t}\n", "", "TestSwitchingFilesWaitsForTheValueBeingConfirmed"},
	{"別のファイルを開くとき、確定している途中の値を待つ", browsing, "\tif err := d.workspace.AwaitDraft(); err != nil {\n\t\treturn err\n\t}\n", "", "TestSwitchingFilesWaitsForTheValueBeingConfirmed"},
	{"値が届かないまま 2 秒たっても、ファイルを替えない", drafts, "!held.settles() || held.refused", "held.settles() && held.refused", "TestFilesAreNotSwitchedUntilTheValueIsConfirmed"},
	{"値を断られたら、ファイルを替えない", drafts, "!held.settles() || held.refused", "!held.settles()", "TestFilesAreNotSwitchedUntilTheValueIsConfirmed"},
	{"ファイルを替えられない理由が、確定していない値だと画面に伝える", saves, "\tcase errors.Is(failure, workspace.ErrDraft):\n\t\treturn \"draft\"\n", "", "TestFilesAreNotSwitchedUntilTheValueIsConfirmed"},
	{"ファイルを替えられなかった後も、確定前の値があると覚えておく", drafts, "!held.settles() || held.refused", "(!held.settles() && func() bool { w.SetDraft(NoDraft); return true }()) || held.refused", "TestFilesAreNotSwitchedUntilTheValueIsConfirmed"},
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
	{"保存せずに終了を選んだら、本体を変えない", managing, "	w.session.Discard(ids)\n", "	for _, id := range ids {\n		if version, err := w.session.Get(id); err == nil {\n			w.storage.Save(version, w.images(version.Document))\n		}\n	}\n	w.session.Discard(ids)\n", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んだ後に開き直すと、捨てた編集は出ない", files, "	s.files = append(s.files, &file{Save: Save{Snapshot: opened, State: Idle, Saved: opened.Revision, attempted: opened.Revision}})\n	return opened, nil\n}\n", "	if left := last[[2]any{s, doc.ID()}]; left != nil {\n		opened.Document = left.Document\n	}\n	s.files = append(s.files, &file{Save: Save{Snapshot: opened, State: Idle, Saved: opened.Revision, attempted: opened.Revision}})\n	last[[2]any{s, doc.ID()}] = s.files[len(s.files)-1]\n	return opened, nil\n}\n\nvar last = map[[2]any]*file{}\n", "TestQuittingWithoutSavingKeepsTheBodies"},
	{"保存せずに終了を選んでも、画面に出していないファイルは捨てない", saves, "	d.workspace.Discard(ids)\n", "	for _, file := range d.session.List() {\n		ids = append(ids, file.Document.ID())\n	}\n	d.workspace.Discard(ids)\n", "TestQuittingWithoutSavingKeepsFilesNotShown"},
	{"保存せずに終了を選ぶ間に保存できたファイルは、その後の編集も捨てない", files, "err == nil && file.State == Failed", "err == nil", "TestQuittingWithoutSavingWaitsForTheRetry"},
	{"保存せずに終了を選んだら、書いている途中の保存を待ってから捨てる", managing, "\tw.mu.Lock()\n\tw.session.Discard(ids)\n\tw.dropClosedOriginals()\n\tw.mu.Unlock()\n", "\tw.session.Discard(ids)\n\tw.dropClosedOriginals()\n", "TestQuittingWithoutSavingWaitsForTheRetry"},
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
	{"別名で保存の間は、ほかのモーダルを重ねない", saveLabels, "\"copying\", ", "", "別名で保存、名前の入力、削除の確認の間は、保存失敗を重ねず、復旧の提案は最後に出す"},
	{"名前の入力の間は、ほかのモーダルを重ねない", saveLabels, "\"naming\", ", "", "別名で保存、名前の入力、削除の確認の間は、保存失敗を重ねず、復旧の提案は最後に出す"},
	{"削除の確認の間は、ほかのモーダルを重ねない", saveLabels, "\"asking\", ", "", "別名で保存、名前の入力、削除の確認の間は、保存失敗を重ねず、復旧の提案は最後に出す"},
	{"保存失敗を、復旧の提案より先に出す", saveLabels, "\"failure\", \"unsaved\"", "\"unsaved\", \"failure\"", "別名で保存、名前の入力、削除の確認の間は、保存失敗を重ねず、復旧の提案は最後に出す"},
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
	{"ページの削除の確認に、⌘Z で戻せることを書く", fileList, "中の要素も消えます。⌘Zで元に戻せます。", "削除すると元に戻せません。", "削除の前に、名前と、ゴミ箱に移すのか元に戻せないのかを書いて確かめる"},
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
	{"前のファイルを閉じただけでは、現在のファイルを替えない", browsing, "			}\n		}\n	}\n	return nil\n", "			}\n		}\n	}\n	d.session.Show(kept)\n	return nil\n", "TestCurrentFileIsTheOneOnScreen"},
	{"前のファイルを保存できず一覧に留まったら、現在のファイルを変えない", browsing, "	for _, file := range d.session.List() {\n", "	d.session.Show(kept)\n	for _, file := range d.session.List() {\n", "TestCurrentFileIsTheOneOnScreen"},
	{"別名で保存したら、写しを現在のファイルにする", files, "	s.shown = to.ID\n", "", "TestCurrentFileIsTheOneOnScreen"},
	{"開いていないファイルを別名で保存したときも、写しを現在のファイルにする", files, "	s.shown = to.ID\n", "	if closing != nil {\n		s.shown = to.ID\n	}\n", "TestCurrentFileIsTheOneOnScreen"},
	{"閉じたファイルは、現在のファイルにしない", files, "	if _, err := s.find(id); err == nil {\n		s.shown = id\n	}\n", "	s.shown = id\n", "TestCurrentFileIsTheOneOnScreen"},
	{"保存できないファイルの編集に戻ったら、現在のファイルにする", saves, "	d.session.Show(id)\n", "", "TestCurrentFileIsTheOneOnScreen"},
	{"「編集に戻る」を選んだだけでは、現在のファイルを替えない", saves, "	d.session.KeepEditing()\n", "	d.session.Show(d.session.List()[0].Document.ID())\n	d.session.KeepEditing()\n", "TestCurrentFileIsTheOneOnScreen"},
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
	{"復旧用コピーには、渡した画像だけを入れる", saving, "item.json == nil && !needed(item.image)", "false", "TestCopyHoldsOnlyTheGivenImages"},
	{"復旧用コピーに、渡した画像を入れる", saving, "return images[id] != nil", "return false", "TestCopyHoldsOnlyTheGivenImages"},
	{"画像の足りないファイルは、本体として開かない", reading, "a.files[item.name] == nil && !needed(item.image)", "a.files[item.name] == nil", "TestCopyHoldsOnlyTheGivenImages"},
	{"復旧用コピーの中の画像が壊れていたら、読まない", reading, "a.files[item.name] == nil && !needed(item.image)", "!needed(item.image)", "TestCopyHoldsOnlyTheGivenImages"},
	{"復旧用コピーの日時は、版を読んだ時刻にする", saving, "write(path, version, at.UTC(), held,", "write(path, version, time.Now().UTC(), held,", "TestCopyHoldsOnlyTheGivenImages"},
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
	{"本体にもコピーにもない画像を使うコピーは、提案しない", recovering, "if !copied.hasImages(saved) {", "if false {", "TestCopyWithoutItsBody"},
	{"コピーに入れた画像は、本体になくても復元できる", recovering, " && !c.Held[id]", "", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"本体にない画像は、コピーから復元する", recovering, "		if copied.Held[id] {\n", "		if false {\n", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"本体にある画像は、コピーに入れない", pictures, "; taken && !held {", "; taken && !(held && false) {", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"保存できた画像は、本体にあるとみなす", pictures, "		file.inBody = body.Contents().Assets\n", "", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"取り消した版を書き始めたら、その版にない画像は、本体にあるとみなさない", pictures, "			return !kept\n", "			return false && !kept\n", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"書いている版にも残る画像は、本体にあるとみなしたままにする", pictures, "			return !kept\n", "			return true || !kept\n", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"別名で保存した本体に入った画像は、新しいファイルのコピーに入れない", pictures, "&taken{o.files[from].images, inBody}", "&taken{o.files[from].images, nil}", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"復元を待つコピーが使う画像は、使っていなくても本体から消さない", managing, "	w.keepForCopies(id, contents.Assets, held)\n", "	_ = held\n", "TestRecoveredFileHoldsItsImagesAndPages"},
	{"復元を待つコピーがあっても、コピーが使わない画像は本体から消す", managing, "	contents.DropUnusedAssets()\n", "	if len(w.unsaved) == 0 {\n		contents.DropUnusedAssets()\n	}\n", "TestOnlyEditsMissingFromTheBodyAreOffered"},
	{"本体がなくなっても、画像を使わないコピーは提案する", recovering, "if err == nil && (reflect", "if err != nil || (reflect", "TestCopyWithoutItsBody"},
	{"コピーに印を付けられなくても、復元を提案する", recovering, "の復旧用コピーに印を付けられません: %v\", copied.File, err)\n", "の復旧用コピーに印を付けられません: %v\", copied.File, err)\n				continue\n", "TestStartGoesOnWhenCopiesCannotBeHandled"},
	{"強制終了の前に作ったコピーから、編集を取り戻す", recovering, "err := w.storage.SaveCopy(copied.CopyName, version, w.originals.unsaved(version.Document), at)", "err := error(nil)", "TestKilledAfterTheCopy"},
	{"コピーを作れなかったら、前に作った日時を出さない", saveLabels, "if (copyFailed) return", "if (copyFailed && !copiedAt) return", "復旧用のコピーは、作った日時、作れなかったこと、まだ作っていないことを分けて書く"},
	{"まだ作っていないコピーを、作れなかったと書かない", saveLabels, "\"作成中\"", "\"作成できません\"", "復旧用のコピーは、作った日時、作れなかったこと、まだ作っていないことを分けて書く"},
	{"復元したファイルを開いてから、編集画面に移る", switching, "change(await recover(copyId), turn)", "turn.show(await recover(copyId))", "復元したら、新しいファイルの編集画面に移る"},
	{"復元する処理は、開く処理を待つ", switching, "afterOthers(async (turn) => change(await recover(copyId), turn))", "alone(async (turn) => change(await recover(copyId), turn))", "復元する処理は、開く処理が終わるのを待つ。その間は、次の操作を受け付けない"},
	{"復元できないことを、呼び出し側に伝える", switching, "change(await recover(copyId), turn)", "recover(copyId).then((id) => change(id, turn), ignore)", "復元できなければ、失敗を返し、何も開かない"},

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
	{"許可は、ファイルごとに分ける", permitting, "slices.IndexFunc(permissions, func(p Permission) bool { return p.Question == q })", "slices.IndexFunc(permissions, func(p Permission) bool { return p.Source == q.Source })", "TestPermissionStaysWithTheFile"},
	{"ファイルを編集して保存しても、許可は残る", catalog, "\t\t\t\tb.ID, state, b.Name, b.Revision, stamp(b.SavedAt))\n", "\t\t\t\tb.ID, state, b.Name, b.Revision, stamp(b.SavedAt))\n\t\t\ttx.Exec(\"DELETE FROM permissions WHERE file = ?\", b.ID)\n", "TestPermissionStaysWithTheFile"},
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
	{"索引の変更の確定に失敗したら、起動をやめる", catalog, "\treturn tx.Commit()\n", "\ttx.Commit()\n\treturn nil\n", "TestInterruptedUpgradeLeavesOneVersion"},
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
	{"版 1 にない項目は、値がなければ書かない", format, "`json:\"file,omitzero\"`", "`json:\"file\"`", "TestFilesOfTheFirstVersionOpenAndAreSavedInTheNewOne"},
	{"種類は、拡張子ではなく先頭のバイトで決める", measuring, "\tif _, _, err := kindOf(content.Bytes()); err != nil {", "\tif _, _, err := kindOf(content.Bytes()); err != nil || path[len(path)-4:] == \".pdf\" {", "TestImagesAreReadByTheirContents"},
	{"PNG と JPEG のほかの種類は断る", measuring, "\treturn \"\", nil, workspace.ErrImageType\n", "\treturn document.PNG, func([]byte) (uint32, uint32, bool) { return 1, 1, true }, nil\n", "TestImagesAreReadByTheirContents"},
	{"1 億画素までの画像は断らない", measuring, "> mostPixels", ">= mostPixels", "TestImagesAreReadByTheirContents"},
	{"1 億画素を超える画像は断る", measuring, "uint64(width)*uint64(height) > mostPixels", "width*height > mostPixels", "TestImagesAreReadByTheirContents"},
	{"寸法が 0 の画像は断る", measuring, " || width == 0 || height == 0", "", "TestImagesAreReadByTheirContents"},
	{"絵のデータがない PNG は断る", measuring, "return width, height, drawn\n\t\t}\n\t\trest = sum[4:]", "return width, height, drawn || true\n\t\t}\n\t\trest = sum[4:]", "TestImagesAreReadByTheirContents"},
	{"256 MB を超えるファイルは、読まずに断る", measuring, "info.Size() > designfile.MostImageBytes", "info.Size() > designfile.MostImageBytes+1", "TestImagesAreReadByTheirContents"},
	{"寸法が 2 つある JPEG は断る", measuring, "if sized || len(body) < 5", "if false && sized || len(body) < 5", "TestImagesAreReadByTheirContents"},
	{"寸法の区切りの長さが違う PNG は断る", measuring, "length != 13 || ", "", "TestImagesAreReadByTheirContents"},
	{"寸法の区切りが先頭にない PNG と、2 つある PNG は断る", measuring, " || len(rest) != len(first)", " || false && len(rest) != len(first)", "TestImagesAreReadByTheirContents"},
	{"順に細かくなる JPEG の寸法も読む", measuring, "0xc0, 0xc1, 0xc2:", "0xc0, 0xc1:", "TestImagesAreReadByTheirContents"},
	{"PNG の中身を CRC で確かめる", measuring, "crc32.ChecksumIEEE(named) != binary.BigEndian.Uint32(sum)", "false && crc32.ChecksumIEEE(named) != binary.BigEndian.Uint32(sum)", "TestImagesCutAnywhereAreRefused"},
	{"終わりの印がない PNG は断る", measuring, "\t\trest = sum[4:]\n\t}\n\treturn 0, 0, false\n", "\t\trest = sum[4:]\n\t}\n\treturn width, height, drawn\n", "TestImagesCutAnywhereAreRefused"},
	{"終わりの印がない JPEG は断る", measuring, "mark+1 == len(rest) {\n\t\t\treturn 0, 0, false", "mark+1 == len(rest) {\n\t\t\treturn width, height, drawn", "TestImagesCutAnywhereAreRefused"},
	{"256 MB までの画像は断らない", reading, "file.CompressedSize64 > MostImageBytes", "file.CompressedSize64 >= MostImageBytes", "TestLargeImageIsNotRead"},
	{"画像 1 枚が 256 MB を超えるデザインファイルは、画像を読まずに断る", reading, "file.CompressedSize64 > MostImageBytes", "file.CompressedSize64 > MostImageBytes+1", "TestLargeImageIsNotRead"},
	{"アプリの付けた形でない画像の識別子は、中身と比べない", measuring, "hash.MatchString(string(id)) && id != ", "id != ", "TestImportedImagesAreCheckedLikePlacedOnes"},
	{"画像の識別子がアプリの付けた形なら、中身と合うことを確かめる", measuring, "hash.MatchString(string(id)) && id != ", "false && id != ", "TestImportedImagesAreCheckedLikePlacedOnes"},
	{"取り込んだ画像の行は、縦横が入れ替わっていてもよい", measuring, "row != asset && row != asset.Turned()", "row != asset", "TestImportedImagesAreCheckedLikePlacedOnes"},
	{"取り込んだ画像の種類と寸法が、文書の行と違えば断る", measuring, "row != asset && row != asset.Turned()", "false && row != asset", "TestImportedImagesAreCheckedLikePlacedOnes"},
	{"取り込んだファイルの中の画像も、置くときと同じように確かめる", appFolder, "\t\tif err == nil {\n\t\t\terr = checkImage(id, row, content)", "\t\tif err == nil && len(content) == 0 {\n\t\t\terr = checkImage(id, row, content)", "TestImportedImagesAreCheckedLikePlacedOnes"},
	{"落とした所が画像の中央になる", taking, "math.Round(at.X-width/2)", "math.Round(at.X)", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"複数を落とすと、右と下へずらす", taking, "Y: math.Round(at.Y-height/2) + float64(apart*i)", "Y: math.Round(at.Y-height/2)", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"親のフレームの幅に収まるまで縮める", taking, "min(1, room.Width/width, room.Height/height)", "min(1, room.Height/height)", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"親のフレームの高さに収まるまで縮める", taking, "min(1, room.Width/width, room.Height/height)", "min(1, room.Width/width)", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"親のフレームより小さい画像は、元の大きさで置く", taking, "min(1, room.Width/width, room.Height/height)", "min(room.Width/width, room.Height/height)", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"置いた画像の名前は、ファイル名から拡張子だけを除いたものにする", taking, "\tif name := strings.TrimSuffix(file, filepath.Ext(file)); name != \"\" {", "\tif name, _, _ := strings.Cut(file, \".\"); name != \"\" {", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"拡張子だけの名前のファイルも、名前を空にしない", taking, "name != \"\" {\n\t\treturn name", "true {\n\t\treturn name", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"置いた画像は、親の一番手前に、渡した順に並ぶ", taking, "len(siblings) + i", "len(siblings)", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"縮めた大きさは、小数第 2 位に丸める", taking, "cents(width*scale), cents(height*scale)", "width*scale, height*scale", "TestDroppedImagesAreCenteredAndShiftedInOneChange"},
	{"一部を取り込めなくても、読める分を置く", taking, "RefusedImage{file, refusal(err)})\n\t\t\tcontinue\n", "RefusedImage{file, refusal(err)})\n\t\t\treturn taken\n", "TestRefusedFilesAreNamedWithReasons"},
	{"取り込めない理由を、種類ごとに返す", taking, "\t\treturn \"broken\"\n", "\t\treturn \"type\"\n", "TestRefusedFilesAreNamedWithReasons"},
	{"大きすぎる画像の理由を返す", taking, "\t\treturn \"large\"\n", "\t\treturn \"broken\"\n", "TestRefusedFilesAreNamedWithReasons"},
	{"読めないファイルの理由を返す", taking, "\treturn \"unreadable\"\n", "\treturn \"type\"\n", "TestRefusedFilesAreNamedWithReasons"},
	{"受け取った番号は、1 回使ったら捨てる", windowing, "a.received.LoadAndDelete(received)", "a.received.Load(received)", "TestReceivedFilesAreHandedOverOnce"},
	{"もう行がある画像を置くときは、その行の寸法に合わせる", taking, "; held {", "; false && held {", "TestImageAlreadyInTheFileKeepsItsRow"},
	{"画面で横倒しに見えた画像は、寸法の縦と横を入れ替える", taking, "if image.Turned {", "if false && image.Turned {", "TestTurnedImagesArePlacedOnTheirSide"},
	{"受け取っていない画像は置かない", taking, "\tasset := d.workspace.Taken(file, image.Asset)\n", "\tasset := d.workspace.Taken(file, image.Asset)\n\tif asset.Width == 0 {\n\t\tasset = document.Asset{Type: document.PNG, Width: 1, Height: 1}\n\t}\n", "TestRefusedFilesAreNamedWithReasons"},
	{"同じ画像を何か所に置いても、元データは 1 つになる", pictures, "id := ImageID(content)", "id := ImageID([]byte(path))", "TestSameImageIsStoredOnce"},
	{"同じ画像でも、置いた要素ごとにファイルの名前を残す", taking, "\t\t\t\t\tContent: document.Image{Asset: image.Asset, File: image.File},", "\t\t\t\t\tContent: document.Image{Asset: image.Asset, File: images[0].File},", "TestSameImageIsStoredOnce"},
	{"消した画像を、閉じるまで本体に残す", managing, "\tsaved, err := w.storage.Save(version, ", "\tcontents := version.Document.Contents()\n\tcontents.DropUnusedAssets()\n\tversion.Document, err = document.New(contents)\n\tsaved, err := w.storage.Save(version, ", "TestDeletedImageReturnsUntilTheFileIsClosed"},
	{"使っていない画像は、次に開くときに除く", managing, "\tcontents.DropUnusedAssets()\n", "", "TestDeletedImageReturnsUntilTheFileIsClosed"},
	{"使っている画像の行は、開くときに除かない", contents, "return !used[id]", "return true || !used[id]", "TestSameImageIsStoredOnce"},
	{"置いて取り消した画像も、やり直して保存できる", pictures, "\tif image, taken := w.originals.find(from, id); taken {\n\t\treturn io.NopCloser(bytes.NewReader(image.content)), nil\n\t}\n", "\tif image, taken := w.originals.find(from, id); taken {\n\t\tw.originals.mu.Lock()\n\t\tdelete(w.originals.files[from].images, id)\n\t\tw.originals.mu.Unlock()\n\t\treturn io.NopCloser(bytes.NewReader(image.content)), nil\n\t}\n", "TestImageIsSavedAgainAfterUndoAndRedo"},
	{"削除したファイルの元データを、メモリに残さない", managing, "	defer w.dropClosedOriginals()\n	reopen, err := w.close(id)\n", "	reopen, err := w.close(id)\n", "TestOriginalsLastUntilTheFileIsDeleted"},
	{"ゴミ箱に移せなかったファイルの元データは、メモリに残す", managing, "	if err := w.moveToTrash(id, trash); err != nil {\n", "	w.dropClosedOriginals()\n	if err := w.moveToTrash(id, trash); err != nil {\n", "TestOriginalsLastUntilTheFileIsDeleted"},
	{"置いた画像は、保存する前に別名で保存しても、コピーに入る", managing, "w.register(contents, file.Folder, w.images(current.Document))", "w.register(contents, file.Folder, func(id document.AssetID) (io.ReadCloser, error) {\n\t\treturn w.storage.Image(current.Document.ID(), id, contents.Assets[id].Type)\n\t})", "TestImagePlacedBeforeSavingIsInTheCopy"},
	{"別名で保存する途中に置いた画像も、コピーに入る", pictures, "&taken{o.files[from].images, inBody}", "&taken{map[document.AssetID]original{}, inBody}", "TestImagePlacedWhileSavingAsMovesToTheCopy"},
	{"差し替えると、新しい画像の比に高さを合わせる", taking, "\t\tto.Height = cents(to.Width * float64(asset.Height) / float64(asset.Width))\n", "", "TestReplacedImageKeepsItsCornerAndWidth"},
	{"差し替えても、名前は変えない", taking, "\t\tto.Content = document.Image", "\t\tto.Name = layerName(image.File)\n\t\tto.Content = document.Image", "TestReplacedImageKeepsItsCornerAndWidth"},
	{"まだ保存していない画像も、画面に渡す", pictures, "; taken {", "; taken && false {", "TestScreenReceivesTheOriginalOfAnImage"},
	{"ない画像を頼まれたら、ないと答える", taking, "\tif err != nil {\n\t\thttp.NotFound(w, r)\n", "\tif err != nil {\n", "TestScreenReceivesTheOriginalOfAnImage"},
	{"PNG と JPEG のほかの種類の画像は返さない", taking, " || kind != document.PNG && kind != document.JPEG", "", "TestScreenReceivesTheOriginalOfAnImage"},
	{"アプリが作った形でない識別子のファイルから、画像を読まない", taking, "!document.IsGenerated(file) || ", "", "TestScreenReceivesTheOriginalOfAnImage"},
	{"画像の元データを、付けた種類と違うものとして読ませない", taking, "\tw.Header().Set(\"X-Content-Type-Options\", \"nosniff\")\n", "", "TestScreenReceivesTheOriginalOfAnImage"},
	{"画像の元データに、種類を付けて返す", taking, "\tw.Header().Set(\"Content-Type\", \"image/\"+string(kind))\n", "", "TestScreenReceivesTheOriginalOfAnImage"},
	{"画像の場所には、文書と画像の識別子と種類を入れる", holding, "new URLSearchParams({ file, asset, type })", "new URLSearchParams({ file, asset })", "画像は、元データの場所と、元の大きさを持つ"},
	{"画像の元の大きさを、表示の大きさと取り違えない", scene, "width: image.width, height: image.height", "width: box.width, height: box.height", "画像は、元データの場所と、元の大きさを持つ"},
	{"届いた画像を、要素の大きさに合わせて描く", painter, "if (image) return drawPicture(canvas, image, rect);", "if (image) return drawPicture(canvas, image, CK.XYWHRect(x, y, image.width(), image.height()));", "画像は、届くまで灰色の枠を描き、届いたら要素の大きさに合わせて描く"},
	{"届いた画像は、灰色の枠に替えて描く", painter, "if (image) return drawPicture(canvas, image, rect);", "if (image) drawPicture(canvas, image, rect);", "画像は、届くまで灰色の枠を描き、届いたら要素の大きさに合わせて描く"},
	{"画像は、表示の倍率に足りる大きさで持つ", painter, "pictures.use(picture, shown * Math.max", "pictures.use(picture, 0.5 * Math.max", "画像は、届くまで灰色の枠を描き、届いたら要素の大きさに合わせて描く"},
	{"表示に足りる一番小さい大きさで復号する", holding, "const enough = 2 ** Math.max(0, Math.floor(Math.log2(1 / scale)));", "const enough = 1;", "画像は、表示に足りる一番小さい大きさで持ち、足りなくなったときだけ復号し直す"},
	{"表示に足りない大きさまでは縮めない", holding, "Math.floor(Math.log2(1 / scale))", "Math.ceil(Math.log2(1 / scale))", "画像は、表示に足りる一番小さい大きさで持ち、足りなくなったときだけ復号し直す"},
	{"大きく持っている画像を、縮小しただけで復号し直さない", holding, "parts <= parts)", "parts === parts)", "画像は、表示に足りる一番小さい大きさで持ち、足りなくなったときだけ復号し直す"},
	{"同じ画像は、描く中で一番大きいほうの大きさで持つ", holding, "Math.max(scale, used.get(picture.source)?.scale ?? 0)", "scale", "同じ画像を違う大きさで何か所に描いても、大きいほうを 1 つだけ持つ"},
	{"持つ画像の合計を、上限までにする", holding, "      makeRoom(bytesOf(size), wanted);\n", "", "持つ画像の合計は上限を超えず、見えていない画像から、古い順に放す"},
	{"上限を超えない間は、見えていない画像を放さない", holding, "if (total() > limit) drop(source)", "drop(source)", "持つ画像の合計は上限を超えず、見えていない画像から、古い順に放す"},
	{"見えている画像より先に、見えていない画像を放す", holding, "filter((source) => !wanted.has(source))", "filter(() => true)", "持つ画像の合計は上限を超えず、見えていない画像から、古い順に放す"},
	{"見えている画像だけで上限を超えるなら、すべてを小さくする", holding, "  while (total() > limit) for (const [source, part] of parts) parts.set(source, part * 2);\n", "", "見えている画像だけで上限を超えるときは、すべてを小さくして、どれも描く"},
	{"必要より大きく持っている画像を放して、上限に収める", holding, "[...hidden, ...larger]", "hidden", "見えている画像だけで上限を超えるときは、すべてを小さくして、どれも描く"},
	{"長い辺を、WebGL のテクスチャの上限に収める", holding, "Math.max(enough, fitting)", "enough", "1 億画素の画像も、細長い画像も、上限に収まる大きさで持つ"},
	{"縮めた画像の短い辺も、1 画素は残す", holding, "height: Math.max(1, Math.round(height / parts))", "height: Math.round(height / parts)", "1 億画素の画像も、細長い画像も、上限に収まる大きさで持つ"},
	{"復号に失敗した画像を、何度も復号しない", holding, "{ bytes: 0, ...held.get(source), parts: 0 }", "{ bytes: 0, ...held.get(source), parts: Infinity }", "復号できない画像は、1 回だけ試してあきらめ、ほかの画像は描く"},
	{"片付けた後に届いた画像を放す", holding, "        image?.delete();\n        return false;", "        return false;", "片付けた後に届いた画像も放す"},
	{"画像は 1 枚ずつ復号する", holding, "if (loading || closed || !next)", "if (closed || !next)", "画像を続けて頼まれても、同時に復号するのは 1 枚だけである"},
	{"PNG と JPEG のほかの種類を、WebKit に渡さない", holding, "  if (!isPicture(new Uint8Array(await original.slice(0, 8).arrayBuffer()))) return undefined;\n", "", "PNG と JPEG 以外のデータと、届かなかったデータは、WebKit に復号させない"},
	{"届かなかった元データを、WebKit に渡さない", holding, "  if (!response.ok) throw new Error(`画像を読み込めません: ${response.status}`);\n", "", "PNG と JPEG 以外のデータと、届かなかったデータは、WebKit に復号させない"},
	{"届かなかった画像があっても、ほかの画像を待たせない", holding, "if (missed.has(source)) return this.load();", "if (missed.has(source)) return false;", "元データが届かなかった画像は覚えず、次に描くときにもう一度試す。ほかの画像は待たせない"},
	{"届かなかった画像を、次に描くときにもう一度試す", holding, "      missed.clear();\n", "", "元データが届かなかった画像は覚えず、次に描くときにもう一度試す。ほかの画像は待たせない"},
	{"ない画像を、描くたびに取り直さない", holding, "  if (response.status === 404) return undefined;\n", "", "PNG と JPEG 以外のデータと、届かなかったデータは、WebKit に復号させない"},
	{"復号できない画像を、届かなかった画像と区別する", holding, "createImageBitmap(original, options).catch(() => undefined)", "createImageBitmap(original, options)", "PNG と JPEG 以外のデータと、届かなかったデータは、WebKit に復号させない"},
	{"透明な画素に、色の不透明度を掛けてから描く", holding, "    premultiply(data);\n", "", "透明な部分がある画像を拡大、縮小しても、縁の色が変わらない"},
	{"半透明の色に、不透明度を 2 回掛けない", holding, "alphaType: CK.AlphaType.Premul", "alphaType: CK.AlphaType.Unpremul", "透明な部分がある画像を拡大、縮小しても、縁の色が変わらない"},
	{"CanvasKit の中の、画像を読むライブラリを使わない", holding, "    const { data } = context.getImageData", "    CK.MakeImageFromEncoded(new Uint8Array());\n    const { data } = context.getImageData", "CanvasKit の中の復号を使わない"},
	{"一覧の見た目は、画像がそろってから描く", thumbnail, "      while (await pictures.load());\n", "", "一覧の見た目には、画像がそろってから描いた絵を使う。画像の復号は 1 枚ずつ行う"},
	{"一覧の見た目は、1 ファイルずつ描く", thumbnail, "const drawn = before.then(() => (wanted() ? draw(engine, snapshot, box, wanted) : undefined));", "const drawn = Promise.resolve(wanted() ? draw(engine, snapshot, box, wanted) : undefined);", "一覧の見た目には、画像がそろってから描いた絵を使う。画像の復号は 1 枚ずつ行う"},
	{"画像の比は、いまの幅と高さではなく、元の画像から求める", gestures, "sized(ratio, side, free[side], round)", "sized({ width, height }, side, free[side], round)", "画像は、どの角を何度ドラッグしても、元の画像の縦横比を保ち、向かい側の角を動かさない"},
	{"画像の大きさは、小数第 2 位に丸める", spots, "round((length * ratio[other]) / ratio[side])", "(length * ratio[other]) / ratio[side]", "画像の幅か高さを決めると、もう一方を元の画像の比に合わせる。ほかの要素では変えない"},
	{"画像でない要素は、もう一方の辺を変えない", spots, "  if (!ratio) return { [side]: length };\n", "  if (!ratio) return { width: length, height: length };\n", "画像の幅か高さを決めると、もう一方を元の画像の比に合わせる。ほかの要素では変えない"},
	{"画像の角をドラッグしても、縦横比を保つ", gestures, "  if (ratio) {\n", "  if (ratio && dx === dy) {\n", "画像は、どの角を何度ドラッグしても、元の画像の縦横比を保ち、向かい側の角を動かさない"},
	{"画像の角のドラッグは、倍率が大きいほうの辺に合わせる", gestures, "times(\"width\") > times(\"height\") ? \"width\" : \"height\"", "free.width > free.height ? \"width\" : \"height\"", "画像は、どの角を何度ドラッグしても、元の画像の縦横比を保ち、向かい側の角を動かさない"},
	{"画像の左の角をドラッグしても、右の辺が動かない", gestures, "...(west && { x: round(x + width - size.width) }), ", "", "画像は、どの角を何度ドラッグしても、元の画像の縦横比を保ち、向かい側の角を動かさない"},
	{"画像の上の角をドラッグしても、下の辺が動かない", gestures, "...(north && { y: round(y + height - size.height) }) ", "", "画像は、どの角を何度ドラッグしても、元の画像の縦横比を保ち、向かい側の角を動かさない"},
	{"画像は、一番手前のフレームに置く", selecting, "    .filter((holder) => holder.node.type === \"frame\" && !isCovered(holder, at))\n    .at(-1)?.node;", "    .filter((holder) => holder.node.type === \"frame\" && !isCovered(holder, at))\n    .at(0)?.node;", "落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く"},
	{"画像を、ロック中の要素の裏に隠れるフレームに置かない", selecting, " && !isCovered(holder, at)", "", "落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く"},
	{"画像を、長方形の中に置かない", selecting, "holder.node.type === \"frame\" && ", "", "落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く"},
	{"画像を、楕円の中に置かない", selecting, "holder.node.type === \"frame\" && ", "(holder.node.type === \"frame\" || holder.node.type === \"ellipse\") && ", "落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く"},
	{"画像を置く所を決めるとき、選んだ要素ごとに全要素から探さない", spots, "known.has(id)", "pieces.some(({ node }) => node.id === id)", "すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む"},
	{"画像を、多角形の中に置かない", selecting, "holder.node.type === \"frame\" && ", "(holder.node.type === \"frame\" || holder.node.type === \"polygon\") && ", "落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く"},
	{"画像の位置は、置くフレームの中の座標にする", spots, "x: at.x - frame.x, y: at.y - frame.y", "x: at.x, y: at.y", "落とした所で一番手前のフレームに、そのフレームの中の位置で置く。フレームがなければ、ページに置く"},
	{"取り込んだ画像を選ぶ", frames, "? { page, selected: placed } : now", "? { page, selected: now.selected } : now", "取り込んだ画像を選び、ツールを初めのものに戻す。待つ間にページが替わっていたら、選択もツールも変えない"},
	{"画像を取り込んだら、ツールを初めのものに戻す", frames, "? { page, selected: placed } : now", "? { ...now, selected: placed } : now", "取り込んだ画像を選び、ツールを初めのものに戻す。待つ間にページが替わっていたら、選択もツールも変えない"},
	{"画像を取り込む間にページが替わったら、選択もツールも変えない", frames, "? { page, selected: placed } : now", "? { page, selected: placed } : { ...now, selected: placed }", "取り込んだ画像を選び、ツールを初めのものに戻す。待つ間にページが替わっていたら、選択もツールも変えない"},
	{"画像のツールは、選んだフレームの中央に置く", spots, "  if (chosen?.frame) return { page: page.id, parent: id, x: chosen.width / 2, y: chosen.height / 2 };\n", "", "画像のツールは、1 個だけ選んだフレームの中央に置き、そうでなければ見えている範囲の中央に置く"},
	{"フレームを何個も選んでいるときは、見えている範囲の中央に置く", spots, "id !== undefined && others.length === 0", "id !== undefined", "画像のツールは、1 個だけ選んだフレームの中央に置き、そうでなければ見えている範囲の中央に置く"},
	{"画像が入ったグループは、縦横比を保つ", selecting, "document.elements![inner]!.image) ? { width, height } : undefined", "document.elements![inner]!.image) ? undefined : undefined", "画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える"},
	{"画像が入っていないグループの、縦横比を縛らない", selecting, "document.elements![inner]!.image) ? { width, height } : undefined", "document.elements![inner]!.image) ? { width, height } : { width, height }", "グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない"},
	{"中のグループやフレームに入った画像も数えて、比を保つ", selecting, "insideOf(document, id).some((inner) => document.elements![inner]!.image)", "(document.elements![id]!.children ?? []).some((inner) => document.elements![inner]!.image)", "画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える"},
	{"画像が入ったグループは、一方の辺だけを変えても、もう一方を同じ割合で変える", gestures, "both ?? (isAsked(side)", "(isAsked(side)", "画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える"},
	{"画像が入ったグループの位置だけを変えても、大きさは変わらない", gestures, " && (isAsked(\"width\") || isAsked(\"height\")) ? ", " ? ", "画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える"},
	{"画像が入ったグループを縮めるとき、短い辺を 1 で止め、比を保つ", gestures, "Math.max(times(\"width\", change.width), times(\"height\", change.height))", "times(change.width === undefined ? \"height\" : \"width\", change.width ?? change.height)", "画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える"},
	{"高さがないグループをつかんだまま動かしても、比を 0 で割らない", gestures, "(ratio[side] === 0 ? 0 : free[side] / ratio[side])", "free[side] / ratio[side]", "高さか幅がないグループでも、右の欄で変えるか、つかんだまま動かすと、中の見えない画像の比を保つ"},
	{"高さがないグループの幅を、右の欄で小さくできる", gestures, "(node[side] === 0 ? 0 : Math.max(", "(node[side] === 0 ? 1 : Math.max(", "高さか幅がないグループでも、右の欄で変えるか、つかんだまま動かすと、中の見えない画像の比を保つ"},
	{"幅も高さもないグループの、比を求めない", selecting, "width + height > 0 && ", "", "高さか幅がないグループでも、右の欄で変えるか、つかんだまま動かすと、中の見えない画像の比を保つ"},
	{"画像が入ったグループの大きさを、小数第 2 位に丸めて、比をずらさない", gestures, "node.type === \"group\" ? tidy : cents", "cents", "画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える"},
	{"画面で復号できない画像は置かない", spots, "    if (!size) return { reason: \"broken\" };\n", "    if (!size) return { turned: false };\n", "画面が復号した寸法が、元の寸法と同じ比か、縦横を入れ替えた比の画像だけを置く"},
	{"縦横が入れ替わって見える画像を見分ける", spots, "{ turned: true }", "{ turned: false }", "画面が復号した寸法が、元の寸法と同じ比か、縦横を入れ替えた比の画像だけを置く"},
	{"元の寸法と比が違って見える画像は置かない", spots, "  } catch {}\n", "    return { turned: false };\n  } catch {}\n", "画面が復号した寸法が、元の寸法と同じ比か、縦横を入れ替えた比の画像だけを置く"},
	{"密度で割った寸法の端数を、比の違いとみなさない", spots, " <= Math.max(width, height)", " === 0", "画面が復号した寸法が、元の寸法と同じ比か、縦横を入れ替えた比の画像だけを置く"},
	{"正方形に近い画像の縦横を取り違えない", spots, " <= Math.max(width, height)", " <= 3 * Math.max(width, height)", "正方形に近い画像も、縦横の入れ替わりを見分ける"},
	{"取り込めないファイルは、1 行ずつ出す", spots, ".join(\"\\n\")", ".join(\"\")", "取り込めないファイルは、名前と理由を 1 行ずつ出す"},
	{"欄で画像の幅を変えると、高さも変える", sections, "item === \"width\" || item === \"height\"", "item === \"height\"", "画像の幅か高さを変えると、もう一方も元の画像の比で変える"},
	{"欄で画像の高さを変えると、幅も変える", sections, "item === \"width\" || item === \"height\"", "item === \"width\"", "画像の幅か高さを変えると、もう一方も元の画像の比で変える"},
	{"画像の名前と元の大きさは、1 個だけ選んだときに出す", sections, "chosen.length === 1 ? chosen[0]!.image", "chosen.length > 0 ? chosen[0]!.image", "画像の名前と元の大きさは、画像を 1 個だけ選んだときに出す"},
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
	rows, err := choosePart(breakages, os.Getenv(breakagePart))
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"../go.mod", "../frontend/package-lock.json"} {
		if _, err := os.ReadFile(path); err != nil {
			t.Fatal(err)
		}
	}
	tests := findTests(t)
	// go test の -timeout は、試験の中の go list -export が外部のパッケージをコンパイルする時間も数える。キャッシュが空でも超えないように、先に済ませる。
	findChanges(t, "..")
	for _, b := range rows {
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
		"枠の幅に、計算の誤差を出さない":                    "直し方: frontend/render/scene.ts の around で、位置どうしを先に引いてから、大きさを足す",
		"枠の高さに、計算の誤差を出さない":                   "直し方: frontend/render/scene.ts の around で、位置どうしを先に引いてから、大きさを足す",
		"右の欄の大きさを、枠の下と違う桁で丸めない":              "右の欄は chosenOf と frontend/editor/panels/sections.ts の valueOf で出す。どちらも、文書の値を selection.ts の neat で 1 回だけ丸める",
		"マイナス記号を、負の数として読む":                   "直し方: frontend/editor/panels/values.ts の readPosition か、それを使う readLength、readOpacity、readSides を直す。日本語入力で入る数字と記号は、半角の数字と「-」に直してから読む",
		"本体に入っている版を、最後に成功した保存から決めない":         "直し方: 本体に入っている版を、最後に成功した保存から決めない。",
		"CRC が 0 の項目も、中身の CRC を確かめる":         "直し方: ZIP の中身は、internal/infrastructure/designfile/read.go の archive.content か archive.copy で読む。",
		"閉じる前の番号の変更は、開き直した後に通らない":            "直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。",
		"保存せずに終了を選ぶ前の番号の変更は、開き直した後に通らない":     "直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。",
		"別名で保存する前の番号の変更は、元のファイルを開き直した後に通らない": "直し方: 開いているファイルを外す処理は、internal/usecase/session/session.go の Session.close を通す。",
		"小さい要素の内側を押したら、大きさを変えない":             "直し方: frontend/editor/tools/gestures.ts の handleAt で、押した所で一番手前の要素と、押した所にある選んだ要素の、幅と高さのまん中の 12 ポイントを、ハンドルの範囲から除く。",
		"選んでいない小さい要素を押したら、近くの要素の大きさを変えない":    "直し方: frontend/editor/tools/gestures.ts の handleAt で、押した所で一番手前の要素と、押した所にある選んだ要素の、幅と高さのまん中の 12 ポイントを、ハンドルの範囲から除く。",
		"失敗を返した処理は、開いているファイルの並びを変えない":        "先に閉じるなら、失敗したときに、session.Close が返す関数で元の位置に戻す。",
		"幅か高さが 0 の図形で、描かれていない所を選ばない":         "直し方: frontend/editor/tools/selection.ts の covers を、frontend/render/painter.ts が描く形に合わせる。",
		"入力欄の取り消しで、execCommand を直接呼ばない":      "直し方: 入力欄の取り消しとやり直しは、frontend/sync/commands.ts の undoInField(command, document) を呼ぶ",
		"別の部品の見た目の指定が、同じクラス名で効かない":           "直し方: 別の部品の指定なら、片方のクラス名を、CSS と className の両方で、部品がわかる名前に変える",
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
