import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { element, file, layout, rectangle } from "../tools/sample.ts";
import { laidOut } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import { partOf } from "../../render/scene.ts";
import { followConversion, leaveDraft, undoTarget } from "../../sync/commands.ts";
import { componentsOf, dragBy, dragOn, editedIn, originalInUse, ownSizes, placesLabel, textInUse, textsOf } from "./components.ts";
import { layersOf } from "./layers.ts";

const instance = (component: string, hidden = false) => element(0, 0, 0, 0, { hidden, instance: { component, choice: null, texts: null } });
const original = (name: string, children: string[] = []) => element(0, 0, 0, 0, { name, group: {}, children });
const roots = (...components: string[]) => Object.fromEntries(components.map((id) => [id, [{ choice: null, root: `${id}の原本` }]]));

test("部品ごとに、ファイルの中の置いた部品をすべて数える。ほかのページ、フレームの中、非表示も数え、なければ「未使用」にする", () => {
  const elements = { screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["inside"] }), inside: instance("a"), top: instance("a"), away: instance("a", true), aの原本: original("バッジ"), bの原本: original("ボタン") };
  const document = file(elements, [], {
    pages: [{ id: "page", name: "", mode: "", children: ["screen", "top", "aの原本"] }, { id: "other", name: "", mode: "", children: ["away", "bの原本"] }],
    components: roots("a", "b"),
  });
  const components = componentsOf(document);
  assert.deepEqual(components, [{ id: "a", original: "aの原本", name: "バッジ", places: 3 }, { id: "b", original: "bの原本", name: "ボタン", places: 0 }]);
  assert.deepEqual(components.map(({ places }) => placesLabel(places)), ["3か所", "未使用"]);
});

test("部品の名前は、原本の名前にし、名前の順に並べる。原本の名前を変えると、一覧の名前と並びも変わる。同じ名前なら、識別子の順にする", () => {
  const elements = { placed: { ...instance("a"), name: "置いた側の名前" }, aの原本: original("ボタン"), bの原本: original("バッジ"), cの原本: original("あ") };
  const listed = (more: { [id: string]: Element } = {}) =>
    componentsOf(file({ ...elements, ...more }, ["placed"], { components: roots("c", "b", "a") })).map(({ id, name }) => `${id} ${name}`);
  assert.deepEqual(listed(), ["c あ", "b バッジ", "a ボタン"]);
  assert.deepEqual(listed({ aの原本: original("い") }), ["c あ", "a い", "b バッジ"]);
  assert.deepEqual(listed({ aの原本: original("あ"), bの原本: original("あ") }), ["a あ", "b あ", "c あ"]);
});

test("原本か、1 つの原本の中だけを選んだときに、その部品を求める。置いた部品、ほかの要素、2 つの原本にまたがる選択では求めない", () => {
  const elements = { aの原本: original("ボタン", ["frame"]), frame: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["deep", "side"] }), deep: element(0, 0, 1, 1), side: element(0, 0, 1, 1), bの原本: original("バッジ", ["other"]), other: element(0, 0, 1, 1), placed: instance("a"), plain: element(0, 0, 1, 1) };
  const document = file(elements, ["aの原本", "bの原本", "placed", "plain"], { components: roots("a", "b") });
  const edited = (...selected: string[]) => editedIn(componentsOf(document), layersOf(document, document.pages![0]), selected)?.id;
  assert.deepEqual([edited("aの原本"), edited("frame"), edited("deep"), edited("aの原本", "deep", "side"), edited("other")], ["a", "a", "a", "a", "b"]);
  assert.deepEqual([edited("placed"), edited("plain"), edited("deep", "other"), edited("deep", "plain"), edited("gone"), edited()], Array(6).fill(undefined));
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
  const document = withTexts();
  const elements = {
    ...document.elements,
    screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["second", "group"] }),
    group: element(0, 0, 0, 0, { group: {}, children: ["first"] }),
    first: { ...document.elements!.first!, name: "入口" },
    again: { ...placed("a", { title: "保存" }), name: "控え" },
    other: { ...document.elements!.other!, children: ["deep2", "same"] },
    same: words("同じ役割", "title"),
    shared: placed("b", { title: "別の部品" }),
  };
  const now = { ...document, elements, pages: [{ id: "one", name: "ログイン", mode: "", children: ["screen"] }, { id: "two", name: "設定", mode: "", children: ["shared", "third", "again"] }, { id: "parts", name: "", mode: "", children: ["root", "other"] }] };
  const layers = layersOf(now, now.pages[2]);
  const reason = (...ids: string[]) => textInUse(now, layers, ids, "消")?.reason.split("、消そうとした")[0];
  assert.deepEqual(textInUse(now, layers, ["title"], "消"), {
    title: "削除できませんでした",
    reason:
      "「ログイン」のページの「入口」と、ほか1か所で、消そうとした文字を変えています。変えた文字の欄を空にすると、削除できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。",
  });
  assert.deepEqual([reason("back", "title"), reason("covered"), reason("deep2")], ["「ログイン」のページの「入口」と、ほか1か所で", "「ログイン」のページの「入口」で", "「設定」のページの「」で"]);
  assert.deepEqual([reason("back"), reason("box"), reason("gone"), reason("新しい文字"), reason("first")], Array(5).fill(undefined));
  assert.equal(reason("root"), undefined, "原本を消せないのは、個別の文字のためではない");
});

test("使用中の原本を消せなかったら、原本の名前と、消せるようにする方法を出す。画面、グループ、ページの中の原本でも同じにし、置いた部品をすべて一緒に消すか、使っていなければ、出さない", () => {
  const elements = {
    screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["pack", "first"] }),
    pack: element(0, 0, 0, 0, { group: {}, children: ["aの原本"] }),
    aの原本: original("ボタン"),
    bの原本: original("バッジ"),
    cの原本: original("未使用"),
    first: instance("a"),
    away: instance("a", true),
    badge: instance("b"),
  };
  const document = file(elements, [], { pages: [{ id: "one", name: "", mode: "", children: ["screen", "bの原本", "cの原本"] }, { id: "two", name: "", mode: "", children: ["away", "badge"] }], components: roots("a", "b", "c") });
  const reason = (...ids: string[]) => originalInUse(document, ids)?.reason.split("は、")[0];
  assert.deepEqual(originalInUse(document, ["aの原本"]), {
    title: "削除できませんでした",
    reason: "「ボタン」は、置いている共通部品の原本です。置いた部品をすべて消すか、連動を解除すると、削除できます。",
  });
  assert.deepEqual([reason("pack"), reason("screen"), reason("aの原本", "first"), reason(...document.pages![0]!.children!)], ["「ボタン」", "「ボタン」", "「ボタン」", "「ボタン」「バッジ」"]);
  assert.deepEqual([reason("cの原本"), reason("aの原本", "first", "away"), reason("first"), reason("まだない要素"), reason()], Array(5).fill(undefined));
});

test("原本の文字を外へ動かせなかったら、消せなかったときと同じ理由を、「変更できませんでした」として出す", () => {
  const document = withTexts();
  assert.deepEqual(textInUse(document, layersOf(document, document.pages![1]), ["title"], "動か"), {
    title: "変更できませんでした",
    reason:
      "「」のページの「」で、動かそうとした文字を変えています。変えた文字の欄を空にすると、変更できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。",
  });
});

test("編集画面は、置いた部品を 1 つだけ選んだときに文字の欄を出し、打った文字を役割と一緒に送る。個別の文字がある原本の文字を消せなかったら、理由を出す", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /ownTexts[ =]|notDeleted|ownSizes\(|const lay = /), [
    "const ownTexts = file && selected.length === 1 && instances.length === 1 ? { id: instances[0]!, texts: textsOf(file.document, instances[0]!) } : undefined;",
    "const lay = async (document: Contents) => (needsLayout(document) ? laidOutWithFonts(await loadEngine(), document) : laidOut(document));",
    'const notDeleted = (ids: string[], failure: typeof NOT_CHANGED) => originalInUse(file!.document, ids) ?? textInUse(file!.document, layers, ids, "消") ?? failure;',
    "writing.text.trim() ? NOT_CHANGED : notDeleted([writing.id], NOT_CHANGED),",
    "change((revision) => sendDeletion(revision, ids), notDeleted(ids, NOT_DELETED)).catch(ignore);",
    "return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));",
    "ownTexts={ownTexts && { ...ownTexts, onText: (role, text) => changeEach({ [ownTexts.id]: { texts: { [role]: text } } }) }}",
    "run={() => changePages((revision) => deletePage(fileId, revision, deleting.id), notDeleted(deleting.children ?? [], NOT_DELETED))}",
  ]);
  assert.deepEqual(linesOf("TextFields.tsx", /onText\(/), ["if (readName(text)) onText(chosen[0]!.id, text);"], "文字の要素の欄は、空にしても送らない");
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

test("編集画面は、レイヤーと部品をタブで切り替え、部品の行と「原本を見る」で原本を出し、選んだ部品をまとめて解除する", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /const (original|components) |(original|edited)=|pages=|listing [=&]|onDrop=|detachInstances\(|actionsOf\(|detachable\(|targetsIn\(|setMenu\(\{|onDetach=/), [
    "const actions = menu ? actionsOf(layers, menu.ids) : [];",
    "const instances = detachable(layers, selected);",
    "const original = others.length === 0 && root !== undefined ? { name: file!.document.elements![root]!.name, onShow: () => showOriginal(root) } : undefined;",
    "const components = useMemo(() => (file ? componentsOf(file.document) : []), [file]);",
    "return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));",
    "setMenu({ ids: menuTargets(layers, ids), x, y });",
    "const ids = targetsIn(layers, selected);",
    "pages={pages}",
    '<button type="button" aria-pressed={listing === "layers"} onClick={() => setListing("layers")}>',
    '<button type="button" aria-pressed={listing === "components"} onClick={() => setListing("components")}>',
    '<Activity mode={listing === "layers" ? "visible" : "hidden"}>',
    '{listing === "components" && (',
    "<ComponentList components={components} selected={selected} covered={covered || !!refused} onShow={showOriginal} onDrop={(id, at) => dropping.current?.(id, at)} />",
    "edited={editedIn(components, layers, marked(layers, selected))}",
    "original={original}",
    'onDetach={instances.length > 0 ? () => (leave(), act("detach", instances)) : undefined}',
  ]);
  assert.deepEqual(linesOf("LayerMenu.tsx", /"(register|detach)"/), ['{ action: "register", label: "共通部品に登録" },', '{ action: "detach", label: "連動を解除" },']);
  assert.deepEqual(linesOf("InstanceFields.tsx", /onClick=/), ['<button type="button" className="button quiet" onClick={onShow}>', '<button type="button" className="button quiet" onMouseDown={(event) => event.preventDefault()} onClick={onDetach}>']);
});

const linesFrom = (start: string, count: number) => {
  const lines = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim());
  const at = lines.indexOf(start);
  assert.ok(at >= 0, start);
  return lines.slice(at + 1, at + count + 1);
};

test("登録すると、最新の文書から原本の位置を決め、打った名前で送り、原本を選ぶ。原本の全体が見える所まで表示を動かし、登録できなければ選択を戻す", () => {
  assert.deepEqual(linesFrom("const register = (id: string, name: string) => {", 11), [
    "const [component, root] = [crypto.randomUUID(), crypto.randomUUID()];",
    "const placed: string[] = [root];",
    "flushSync(() => setSelected(placed));",
    "const send = onLaid(async ({ document, revision }) => {",
    "const { x, y } = besideGroup(document, pageOf(document, page!.id)!, id);",
    "const next = await registerComponent(fileId, revision, id, component, root, name, x, y);",
    "edits.whenShown(next, () => reveal.current?.([root, id]));",
    "return next;",
    "});",
    "return onRefused(edits.edit(send), () => setSelected(selectionBefore(placed, selected)));",
    "};",
  ]);
  assert.deepEqual(linesOf("../EditorScreen.tsx", /register\(/), ["save: (name) => register(ids[0]!, name),"]);
});

test("原本へ移ると、原本があるページを出し、原本を選ぶ。見えていなければページの全体を出し、非表示かロック中なら、レイヤーの一覧と、原本のある所を出す", () => {
  assert.deepEqual(linesFrom("const showOriginal = (root: string) => {", 14), [
    "const { document } = file!;",
    "const { id } = pages.find((page) => layersOf(document, page).has(root))!;",
    "const { fixed } = layersOf(document, pageOf(document, id)).get(root)!;",
    "const show = () => {",
    "flushSync(() => {",
    "setOpened((opened) => openPage(opened, id));",
    "setWorking({ page: id, selected: [root] });",
    'if (fixed) setListing("layers");',
    "});",
    "requestAnimationFrame(() => reveal.current?.(fixed ? [root] : undefined));",
    "};",
    "edits.turnPage().then(show, ignore);",
    "};",
    "const changePages = (send: Send, failure = NOT_CHANGED) => change(send, failure).catch(ignore);",
  ]);
});

test("動かせなかったときと、グループにできなかったときは、個別の文字がある原本の文字かを調べる。ページを消せなかったときは、使用中の原本かを調べる", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /notMoved\(|const notMoved|NOT_DELETED\)/), [
    'const notMoved = (ids: string[]) => textInUse(file!.document, layers, ids, "動か") ?? NOT_CHANGED;',
    "}, notMoved(Object.keys(newParents(changes))));",
    "change(async (revision) => moveElements(fileId, revision, ids, dx, dy, into, await laidAt(revision)), notMoved(Object.keys(into)));",
    "change(send, notMoved(selected)).catch(ignore);",
    "change(onLaid(({ document, revision }, rects) => changeElements(fileId, revision, positioned(document, page?.id, changes), rects)), notMoved(Object.keys(changes)));",
    "change((revision) => sendDeletion(revision, ids), notDeleted(ids, NOT_DELETED)).catch(ignore);",
    "change(whenUnchanged(send, giveUp), notMoved(ids)).catch(giveUp);",
    "change(async (revision) => placeElements(fileId, revision, moving, { page: page!.id, parent, before }, by, await laidAt(revision)), notMoved(moving)).catch(ignore);",
    "run={() => changePages((revision) => deletePage(fileId, revision, deleting.id), notDeleted(deleting.children ?? [], NOT_DELETED))}",
  ]);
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

test("部品の行を押すと原本を出す。ドラッグした後に行の上で離しても、出さない", () => {
  assert.deepEqual(linesOf("ComponentList.tsx", /dragged|onShow\(/), [
    "const dragged = useRef(false);",
    "dragged.current = false;",
    "if (next?.moved) dragged.current = true;",
    "if (clickOpens(event.detail, dragged.current)) onShow(component.original);",
  ]);
});
