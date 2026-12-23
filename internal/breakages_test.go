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
	follow     = "frontend/sync/follow.ts"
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
	{"壊れた文書は開かない", files, "	if err != nil {\n		return Snapshot{}, err\n	}\n	s.mu.Lock()\n	defer s.mu.Unlock()\n	if _, err := s.find", "	_ = err\n	s.mu.Lock()\n	defer s.mu.Unlock()\n	if _, err := s.find", "TestBrokenDocumentIsNotOpened"},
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

	{"production のタグが付いたファイルも、内側だけを参照する", "internal/domain/document/production.go", "", "//go:build production\n\npackage document\n\nimport _ \"github.com/wailsapp/wails/v3/pkg/application\"\n", "TestLayersDependOnlyInward"},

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
