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
import { componentsOf, dragBy, dragOn, erasing, losesTexts, LosesTexts, lostTexts, ownSizes, placesIn, placesLabel, removing, textsOf } from "./components.ts";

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

const everyPlace = () => {
  const own = placed("a", { text: "ログイン", label: "保存" });
  const elements = {
    screen: element(0, 0, 9, 9, { frame: { mode: "" }, hidden: true, children: ["group"] }),
    group: element(0, 0, 0, 0, { group: {}, children: ["first", "again"] }),
    first: own,
    again: placed("a", null),
    locked: { ...placed("a", { text: "設定" }), locked: true },
    copy: own,
    twin: placed("a", { text: "設定" }),
    unchanged: placed("a", null),
    other: placed("b", { label: "別の部品" }),
    root: element(0, 0, 0, 0, { group: {}, children: ["flow", "plain", "pair"] }),
    mark: element(0, 0, 0, 0, { group: {}, children: ["badge"] }),
    text: words("題"),
    flow: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["text"] }),
    plain: words("変えない文字"),
    pair: element(0, 0, 0, 0, { group: {}, children: ["grouped", "labelled"] }),
    grouped: words("ボタン", "label"),
    labelled: words("ボタン", "label"),
    badge: words("印", "label"),
  };
  const page = (id: string, name: string, children: string[], component?: string) => ({ id, name, mode: "", children, component });
  const pages = [page("one", "ログイン", ["screen", "locked"]), page("two", "ログイン", ["copy"]), page("three", "設定", ["twin", "other"]), page("four", "空", ["unchanged"]), page("root", "ボタン", ["flow", "plain", "pair"], "a"), page("mark", "バッジ", ["badge"], "b")];
  return file(elements, [], { pages, components: { a: [{ choice: null, root: "root" }], b: [{ choice: null, root: "mark" }] } });
};

test("原本の文字を消す前に、個別の文字が消える所をページごとに数え、消える文字を並べる。非表示、ロック中、複製したページ、同じ名前のページも数え、変えていない所、ほかの部品、同じ役割の文字が原本に残るものは数えない", () => {
  const document = everyPlace();
  const lost = (...ids: string[]) => lostTexts(document, "a", ids);
  const texts = [["ログイン", "2か所"], ["ログイン", "1か所"], ["設定", "1か所"], ["消える文字", "「ログイン」「設定」"]];
  const labels = [["ログイン", "1か所"], ["ログイン", "1か所"], ["消える文字", "「保存」"]];
  assert.deepEqual([lost("text"), lost("flow")], [texts, texts]);
  assert.deepEqual([lost("grouped"), lost("grouped", "labelled"), lost("pair")], [[], labels, labels]);
  assert.deepEqual(lost("flow", "pair"), [...texts.slice(0, 3), ["消える文字", "「ログイン」「保存」「設定」"]]);
  assert.deepEqual([lost("plain"), lostTexts(document, undefined, ["text"])], [[], []]);
  assert.doesNotThrow(() => assert.deepEqual(lost("もうない文字"), []), "確かめている間に、ほかから文字が消えた");
  assert.deepEqual(lostTexts(document, "b", ["badge"]), [["設定", "1か所"], ["消える文字", "「別の部品」"]]);
});

test("個別の文字が消えるなら、見せた中身と同じときだけ消す。見せていないか、変わっていたら、消さずに確かめる", () => {
  const document = everyPlace();
  const seen = JSON.stringify(lostTexts(document, "a", ["text"]));
  const asks = (seen?: string) => (error: unknown) => error instanceof LosesTexts && assert.deepEqual([error.component, error.ids, error.revision], ["a", ["text"], 7], seen) === undefined;
  assert.throws(() => losesTexts({ document, revision: 7 }, "a", ["text"]), asks("見せていない"));
  assert.equal(losesTexts({ document, revision: 7 }, "a", ["text"], seen), true);
  document.elements!.twin!.instance!.texts!.text = "変えた";
  assert.throws(() => losesTexts({ document, revision: 7 }, "a", ["text"], seen), asks("変わった"));
  assert.deepEqual([losesTexts({ document, revision: 7 }, "a", ["plain"]), losesTexts({ document, revision: 7 }, "a", ["plain"], seen), losesTexts({ document, revision: 7 }, undefined, ["text"])], [false, false, false]);
  assert.deepEqual(erasing([["設定", "1か所"]]), { title: "原本から文字を消しますか？", text: "配置先ごとに変えた文字も消えます。⌘Zで元に戻せます。", rows: [["設定", "1か所"]], action: "文字を消す" });
});

test("使っている原本を削除しようとしたら、ページごとの数と、見る先を出す。非表示とロック中も数える。使っていなければ、削除を確かめる", () => {
  const places = placesIn(everyPlace(), "a");
  assert.deepEqual(places.map(({ id, ids }) => [id, ...ids]), [["one", "first", "again", "locked"], ["two", "copy"], ["three", "twin"], ["four", "unchanged"]]);
  assert.deepEqual(removing("ボタン", places), {
    title: "「ボタン」は使用中なので削除できません",
    text: "先に、使っている場所を消すか、連動を解除してください。",
    rows: [["ログイン", "3か所"], ["ログイン", "1か所"], ["設定", "1か所"], ["空", "1か所"]],
    cancel: "閉じる",
    action: "使っている場所を見る",
  });
  assert.deepEqual(removing("ボタン", []), { title: "「ボタン」を削除しますか？", text: "使っている場所はありません。⌘Zで元に戻せます。", action: "原本を削除" });
});

test("編集画面は、置いた部品を 1 つだけ選んだときに文字の欄を出し、打った文字を役割と一緒に送る", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /ownTexts[ =]|ownSizes\(|const lay = /), [
    "const ownTexts = file && selected.length === 1 && instances.length === 1 ? { id: instances[0]!, texts: textsOf(file.document, instances[0]!) } : undefined;",
    "const lay = async (document: Contents) => (needsLayout(document) ? laidOutWithFonts(await loadEngine(), document) : laidOut(document));",
    "return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));",
    "ownTexts={ownTexts && { ...ownTexts, onText: (role, text) => changeEach({ [ownTexts.id]: { texts: { [role]: text } } }) }}",
  ]);
  assert.deepEqual(linesOf("TextFields.tsx", /onText\(/), ["if (readName(text)) onText(chosen[0]!.id, text);"], "文字の要素の欄は、空にしても送らない");
});

test("編集画面は、原本の文字を削除したときも、空にして終えたときも、消える個別の文字を確かめる。中身が変わったら出し直し、前の答えで、新しい確認や知らせを閉じない", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /[Ll]osesTexts|lost\b|loadedAt|sendDeletion|refused\.|withTexts/), [
    "import { componentsOf, erasing, losesTexts, LosesTexts, lostTexts, ownSizes, placesIn, removing, textsOf } from \"./panels/components.ts\";",
    "const [refused, setRefused] = useState<typeof NOT_CHANGED | LosesTexts>();",
    "const lost = loaded && refused instanceof LosesTexts ? lostTexts(loaded.document, refused.component, refused.ids) : undefined;",
    "if (lost?.length === 0) setRefused(undefined);",
    "if (error instanceof LosesTexts) return edits.whenShown(error.revision, () => setRefused((now) => (now && !(now instanceof LosesTexts) ? now : error)));",
    "const loadedAt = async (revision: number) => (loaded!.revision === revision ? loaded! : source.load());",
    "const { document } = await loadedAt(revision);",
    "const sendDeletion = async (revision: number, ids: string[], component = page?.component, seen?: string) => {",
    "const now = await loadedAt(revision);",
    "const withTexts = losesTexts(now, component, ids, seen);",
    "return deleteElements(fileId, revision, ids, laidRects(now.document, await lay(now.document)), withTexts);",
    "remove: sendDeletion,",
    "change((revision) => sendDeletion(revision, ids), NOT_DELETED).catch(ignore);",
    "{lost && refused instanceof LosesTexts && (",
    "key={JSON.stringify(lost)}",
    "{...erasing(lost)}",
    "run={() => change(onLatest(source.load, ({ revision }) => sendDeletion(revision, refused.ids, refused.component, JSON.stringify(lost))), NOT_DELETED).catch(ignore)}",
    "{refused && !(refused instanceof LosesTexts) && (",
    "reason={kept.refused.length > 0 ? TYPED : refused.reason}",
    "typed={kept.refused.map(({ text }) => text)}",
  ]);
  assert.deepEqual(linesOf("../EditorScreen.tsx", /now === refused/), ["onClose={() => setRefused((now) => (now === refused ? undefined : now))}"]);
  assert.match(readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8"), /<ConfirmDialog\n\s+key=\{JSON\.stringify\(lost\)\}\n\s+arrived\n/, "出てから 0.5 秒は答えにしない");
});

test("編集画面は、原本を出している間、「原本を削除」を受ける。使っている場所を見るときは、最後に見ていたページを開き、レイヤーの一覧に替えてから、置いた部品をすべて選び、キャンバスに収める", () => {
  const source = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(linesOf("../EditorScreen.tsx", /removal|removing\(|placesIn\(|onRemove|seeing|NOT_REMOVED/), [
    'const NOT_REMOVED = { title: "原本を削除できませんでした", reason: "もう一度試してください。" };',
    "const seeing = useRef<(ids: string[]) => void>(null);",
    "const places = deleting?.component === undefined ? undefined : placesIn(file!.document, deleting.component);",
    "const removal = places && removing(deleting!.name, places);",
    "seeing.current?.(ids);",
    "seeing={seeing}",
    "onRemove={editingOriginal && (() => (leave(), setDeleting(editingOriginal.original)))}",
    "{removal && (",
    "key={JSON.stringify(removal)}",
    "{...removal}",
    "run={() => (places!.length > 0 ? seePlaces(places!) : change((revision) => deleteComponent(fileId, revision, deleting!.component!), NOT_REMOVED)).catch(ignore)}",
    "{deleting && !removal && (",
  ]);
  assert.deepEqual(source.match(/const seePlaces = [\s\S]*?\n  \};/)?.[0].split("\n").slice(1, -1).map((line) => line.trim()), [
    "await edits.turnPage();",
    "const next = openChanged(known, places.map(({ id }) => id));",
    "const { ids } = places.find(({ id }) => id === next[0])!;",
    "flushSync(() => {",
    "setOpened(next);",
    'setListing("layers");',
    "});",
    "setSelected(ids);",
    "seeing.current?.(ids);",
  ]);
  assert.match(source, /<ConfirmDialog\n\s+key=\{JSON\.stringify\(removal\)\}\n\s+arrived\n/, "出てから 0.5 秒は答えにしない");
  assert.equal(linesOf("../EditorScreen.tsx", /^ +arrived$/).length, 2, "ページの削除は、人が自分で開くので、すぐに答えられる");
  assert.equal(linesOf("../EditorScreen.tsx", /^ +onClose=\{\(\) => setDeleting\(undefined\)\}$/).length, 2);
  assert.deepEqual(linesOf("DesignPanel.tsx", /onClick=\{onRemove\}/), ['<button type="button" className="button quiet" onMouseDown={(event) => event.preventDefault()} onClick={onRemove}>'], "押し始めに、書いている文字が確定すると、欄が増えてボタンが動き、1 回目が効かない");
  assert.deepEqual(linesOf("../canvas/Canvas.tsx", /const seen = around|stage\?\.fit\(seen\)/), ["const seen = around(outlinesOf(document, shown, ids, false));", "if (seen) stage?.fit(seen);"]);
});

test("部品の行は、どの向きへも少し動かすとドラッグになる。ボタンを離したか、ダイアログが出たか、部品がなくなったら、やめる", () => {
  const press = { id: "a", from: { clientX: 50, clientY: 60 }, moved: false };
  const at = (clientX: number, clientY: number, buttons = 1) => dragBy(press, { buttons, clientX, clientY });
  assert.deepEqual([at(50, 63), at(46, 60), at(50, 64)].map((drag) => drag?.moved), [false, true, true]);
  assert.equal(dragBy({ ...press, moved: true }, { buttons: 1, clientX: 50, clientY: 60 })!.moved, true, "元の所へ戻しても、ドラッグのまま");
  assert.deepEqual([at(90, 60, 0), dragBy(undefined, { buttons: 1, clientX: 90, clientY: 60 })], [undefined, undefined]);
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
    "save: (name) => edits.confirmThenEdit((revision) => registerComponent(fileId, revision, ids[0]!, crypto.randomUUID(), crypto.randomUUID(), name)),",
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
    "onRemove={editingOriginal && (() => (leave(), setDeleting(editingOriginal.original)))}",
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

test("部品のドラッグは、左ボタンだけで始め、通知が途切れたらやめる。ドラッグ中の Escape は、ほかの処理より先に受ける", () => {
  assert.deepEqual(linesOf("ComponentList.tsx", /onEscape\(|event\.button|onPointerCancel/), [
    "useEffect(() => onEscape(moving, window, () => setPressed(undefined), true), [moving]);",
    "if (event.button !== 0 || event.ctrlKey) return;",
    "onPointerCancel={() => setPressed(undefined)}",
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
