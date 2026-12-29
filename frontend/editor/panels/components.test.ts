import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element, Page } from "../../render/document.ts";
import { element, file, layout, rectangle } from "../tools/sample.ts";
import { laidOut } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import { partOf } from "../../render/scene.ts";
import { followConversion, leaveDraft, undoTarget } from "../../sync/commands.ts";
import { componentsOf, dragBy, dragOn, ownSizes, placesLabel, textInUse, textsOf } from "./components.ts";

const instance = (component: string, hidden = false) => element(0, 0, 0, 0, { hidden, instance: { component, choice: null, texts: null } });
const original = (id: string, component: string) => ({ id, name: component === "a" ? "ボタン" : "バッジ", mode: "", children: ["dot"], component });

test("部品ごとに、ファイルの中の置いた部品をすべて数える。ほかのページ、フレームの中、非表示も数え、なければ「未使用」にする", () => {
  const elements = { screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["inside"] }), inside: instance("a"), top: instance("a"), away: instance("a", true), dot: element(0, 0, 1, 1, rectangle()) };
  const document = file(elements, [], {
    pages: [{ id: "page", name: "", mode: "", children: ["screen", "top"] }, { id: "other", name: "", mode: "", children: ["away"] }, original("one", "a"), original("two", "b")],
  });
  const components = componentsOf(document);
  assert.deepEqual(components, [{ id: "a", original: "one", name: "ボタン", places: 3 }, { id: "b", original: "two", name: "バッジ", places: 0 }]);
  assert.deepEqual(components.map(({ places }) => placesLabel(places)), ["3か所", "未使用"]);
});

const words = (text: string, role = "", more: Partial<Element> = {}) =>
  element(3, 4, 16, 24, { name: `${text}の名前`, text: { text, role, color: { direct: { r: 0, g: 0, b: 0, a: 255 } }, fontSize: { direct: 16 }, font: "", lineHeight: { direct: 24 }, align: "", autoWidth: true }, ...more });
const placed = (component: string, texts: { [role: string]: string } | null) => element(0, 0, 0, 0, { instance: { component, choice: null, texts } });
const withTexts = () =>
  file(
    {
      first: placed("a", { title: "ログイン", secret: "見えない" }),
      second: placed("a", null),
      third: placed("b", { deep: "別の部品" }),
      root: element(0, 0, 0, 0, { group: {}, children: ["back", "title", "box", "covered", "gone"] }),
      back: element(0, 0, 9, 9, rectangle()),
      title: words("題"),
      box: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["deep"] }),
      deep: words("中", "label"),
      covered: element(0, 0, 0, 0, { group: {}, hidden: true, children: ["secret"] }),
      secret: words("秘"),
      gone: words("消", "", { hidden: true }),
      other: element(0, 0, 0, 0, { group: {}, children: ["deep2"] }),
      deep2: words("別", "deep"),
    },
    ["first", "second", "third"],
    { components: { a: [{ choice: null, root: "root" }], b: [{ choice: null, root: "other" }] } },
  );

test("置いた部品の文字は、原本の中の順に、個別の文字に替えて並べ、個別の文字か、非表示かを添える", () => {
  const rows = (id: string) => textsOf(withTexts(), id).map(({ id, role, name, text, own, hidden }) => [id, role, name, text, own, hidden]);
  assert.deepEqual(rows("first"), [
    ["title", "title", "題の名前", "ログイン", true, false],
    ["deep", "label", "中の名前", "中", false, false],
    ["secret", "secret", "秘の名前", "見えない", true, true],
    ["gone", "gone", "消の名前", "消", false, true],
  ]);
  assert.deepEqual(rows("second").map(([, , , text, own]) => [text, own]), [["題", false], ["中", false], ["秘", false], ["消", false]]);
  assert.deepEqual(rows("third").map(([, , , text, own]) => [text, own]), [["別の部品", true]]);
});

test("解除のときは、個別の文字だけの、測った幅と高さを、非表示のものも送る", async () => {
  const engine = createEngine(await CanvasKitInit(), new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer, async () => undefined);
  const document = withTexts();
  document.elements!.box!.frame!.layout = layout("vertical", [0, 0, 0, 0], 0);
  const laid = laidOut(document, engine);
  assert.ok(laid.parts!.has(partOf("first", "deep")));
  assert.deepEqual(ownSizes(laid, ["first", "second"]), { first: { title: { width: 64, height: 24 }, secret: { width: 64, height: 24 } }, second: {} });
});

test("原本の文字を消せなかったら、その文字を変えた部品を、画面やグループの中も、ページの順に探し、最初の 1 つのページと名前、残りの数、直し方を出す。ほかの部品と、変えていない文字は数えない", () => {
  const { pages: [, ...originals], ...document } = withTexts() as Contents & { pages: Page[] };
  const elements = {
    ...document.elements,
    screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["second", "group"] }),
    group: element(0, 0, 0, 0, { group: {}, children: ["first"] }),
    first: { ...document.elements!.first!, name: "入口" },
    again: { ...placed("a", { title: "保存" }), name: "控え" },
  };
  const now = { ...document, elements, pages: [{ id: "one", name: "ログイン", mode: "", children: ["screen"] }, { id: "two", name: "設定", mode: "", children: ["third", "again"] }, ...originals] };
  const reason = (component: string | undefined, ...ids: string[]) => textInUse(now, component, ids)?.reason.split("、消そうとした")[0];
  assert.deepEqual(textInUse(now, "a", ["title"]), {
    title: "削除できませんでした",
    reason:
      "「ログイン」のページの「入口」と、ほか1か所で、消そうとした文字を変えています。変えた文字の欄を空にすると、削除できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。",
  });
  assert.deepEqual([reason("a", "back", "title"), reason("a", "covered"), reason("b", "deep2")], ["「ログイン」のページの「入口」と、ほか1か所で", "「ログイン」のページの「入口」で", "「設定」のページの「」で"]);
  assert.deepEqual([reason("a", "back"), reason("a", "box"), reason("a", "gone"), reason("a", "新しい文字"), reason(undefined, "title"), reason("a", "deep2")], Array(6).fill(undefined));
});

test("編集画面は、置いた部品を 1 つだけ選んだときに文字の欄を出し、打った文字を役割と一緒に送る。個別の文字がある原本の文字を消せなかったら、理由を出す", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /ownTexts[ =]|notDeleted|ownSizes\(|const lay = /), [
    "const ownTexts = file && selected.length === 1 && instances.length === 1 ? { id: instances[0]!, texts: textsOf(file.document, instances[0]!) } : undefined;",
    "const lay = async (document: Contents) => (needsLayout(document) ? laidOutWithFonts(await loadEngine(), document) : laidOut(document));",
    "const notDeleted = (ids: string[], failure: typeof NOT_CHANGED) => textInUse(file!.document, page?.component, ids) ?? failure;",
    "writing.text.trim() ? NOT_CHANGED : notDeleted([writing.id], NOT_CHANGED),",
    "change((revision) => sendDeletion(revision, ids), notDeleted(ids, NOT_DELETED)).catch(ignore);",
    "return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));",
    "ownTexts={ownTexts && { ...ownTexts, onText: (role, text) => changeEach({ [ownTexts.id]: { texts: { [role]: text } } }) }}",
  ]);
  assert.deepEqual(linesOf("TextFields.tsx", /onText\(/), ["onSave={(text) => (readName(text) ? onText(chosen[0]!.id, text) : undefined)}"], "文字の要素の欄は、空にしても送らない");
});

test("部品の行は、どの向きへも少し動かすとドラッグになる。ダイアログが出たか、部品がなくなったら、やめる", () => {
  const press = { id: "a", from: { clientX: 50, clientY: 60 }, moved: false };
  const at = (clientX: number, clientY: number) => dragBy(press, { clientX, clientY });
  assert.deepEqual([at(50, 63), at(46, 60), at(50, 64)].map((drag) => drag?.moved), [false, true, true]);
  assert.equal(dragBy({ ...press, moved: true }, { clientX: 50, clientY: 60 })!.moved, true, "元の所へ戻しても、ドラッグのまま");
  assert.equal(dragBy(undefined, { clientX: 90, clientY: 60 }), undefined);
  const components = [{ id: "a", original: "one", name: "ボタン", places: 0 }];
  assert.deepEqual([dragOn(press, components, false), dragOn(press, components, true), dragOn(press, [], false)], [press, undefined, undefined]);
});

const linesOf = (path: string, wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, path), "utf8")
    .split("\n")
    .filter((line) => wanted.test(line))
    .map((line) => line.trim());

test("編集画面は、原本を除いてページを並べ、原本を出している間は、戻るページに印を付ける。レイヤーと部品をタブで切り替える。打った名前で登録し、選んだ部品をまとめて解除する", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /listed|home|editingOriginal|original[ =]|pages=|listing [=&]|onDrop=|registerComponent\(|detachInstances\(|actionsOf\(|detachable\(|targetsIn\(|setMenu\(\{|onDetach=/), [
    "const listed = withoutOriginals(pages);",
    "const home = shownPage(known, listed) ?? listed[0];",
    "const actions = menu ? actionsOf(layers, menu.ids, page?.component !== undefined) : [];",
    "const instances = detachable(layers, selected);",
    "const original = others.length === 0 && file ? pageOf(file.document, root) : undefined;",
    "const editingOriginal = components.find(({ original }) => original === page?.id);",
    "drawn.instance && editingOriginal ? NOT_PLACED : NOT_CHANGED,",
    "addCopies(copied.current, send, editingOriginal ? NOT_PLACED : NOT_CHANGED);",
    "save: (name) => edits.edit((revision) => registerComponent(fileId, revision, ids[0]!, crypto.randomUUID(), crypto.randomUUID(), name)),",
    "return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));",
    "setMenu({ ids: menuTargets(layers, ids), x, y });",
    "const ids = targetsIn(layers, selected);",
    "pages={listed}",
    "shown={home}",
    '<button type="button" aria-pressed={listing === "layers"} onClick={() => setListing("layers")}>',
    '<button type="button" aria-pressed={listing === "components"} onClick={() => setListing("components")}>',
    '<Activity mode={listing === "layers" ? "visible" : "hidden"}>',
    '{listing === "components" && (',
    "<ComponentList components={components} shown={page?.id} covered={covered || !!refused} onOpen={open} onDrop={(id, at) => dropping.current?.(id, at)} />",
    "{editingOriginal && <OriginalBar {...editingOriginal} onDone={() => open(home!.id)} />}",
    "original={original && { name: original.name, onEdit: () => open(original.id) }}",
    'onDetach={instances.length > 0 ? () => (leave(), act("detach", instances)) : undefined}',
  ]);
  assert.deepEqual(linesOf("LayerMenu.tsx", /"(register|detach)"/), ['{ action: "register", label: "共通部品に登録" },', '{ action: "detach", label: "連動を解除" },']);
  assert.deepEqual(linesOf("InstanceFields.tsx", /onClick=/), ['<button type="button" className="button quiet" onClick={onEdit}>', '<button type="button" className="button quiet" onMouseDown={(event) => event.preventDefault()} onClick={onDetach}>']);
  assert.deepEqual(linesOf("OriginalBar.tsx", /onClick=/), ['<button type="button" className="button" onClick={onDone}>']);
});

test("右の欄の「連動を解除」は、欄から出てから解除する。変換の途中でも、続けた ⌘Z は解除を戻す", () => {
  const did: string[] = [];
  const page = new EventTarget();
  const converting = followConversion(page);
  const field = {
    matches: (selector: string) => selector.startsWith("input"),
    blur() {
      did.push("欄から出る");
      focused = null;
      page.dispatchEvent(new Event("focusout"));
    },
  };
  let focused: typeof field | null = field;
  page.dispatchEvent(new Event("compositionstart"));
  const [pressed] = linesOf("../EditorScreen.tsx", /onDetach=/).map((line) => line.match(/\? \(\) => (.+) : undefined\}$/)![1]!);
  new Function("leave", "act", "instances", pressed!)(() => leaveDraft(focused), () => did.push("解除する"), ["a"]);
  assert.deepEqual([did, undoTarget("undo", focused), converting()], [["欄から出る", "解除する"], "file", false]);
});

test("部品のドラッグは、左ボタンだけで始め、離した所に置く。ドラッグ中の Escape は、ほかの処理より先に受ける", () => {
  assert.deepEqual(linesOf("ComponentList.tsx", /onEscape\(|event\.button|follow\(|onDrop\(/), [
    "useEffect(() => onEscape(moving, window, () => setPressed(undefined), true), [moving]);",
    "if (event.button !== 0 || event.ctrlKey) return;",
    "const next = follow(event);",
    "const next = follow(event);",
    "if (next) onDrop(next.id, event);",
  ]);
});

test("部品の行を押すと原本を開く。ドラッグした後に行の上で離しても、開かない", () => {
  assert.deepEqual(linesOf("ComponentList.tsx", /dragged|onOpen\(/), [
    "const dragged = useRef(false);",
    "dragged.current = false;",
    "if (next?.moved) dragged.current = true;",
    "if (clickOpens(event.detail, dragged.current)) onOpen(component.original);",
  ]);
});
