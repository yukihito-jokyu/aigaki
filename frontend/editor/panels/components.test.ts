import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { element, file, layout, rectangle, words } from "../tools/sample.ts";
import { laidOut } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import { partOf } from "../../render/scene.ts";
import { followConversion, leaveDraft, undoTarget } from "../../sync/commands.ts";
import { componentsOf, dragBy, dragOn, editedIn, erasing, LosesTexts, losesTexts, originalInUse, ownSizes, placesLabel, textInUse, textsOf } from "./components.ts";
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
  assert.deepEqual(components, [
    { id: "a", name: "バッジ", places: 3, originals: [{ root: "aの原本", name: "バッジ", places: 3 }] },
    { id: "b", name: "ボタン", places: 0, originals: [{ root: "bの原本", name: "ボタン", places: 0 }] },
  ]);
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

test("原本か、1 つの原本の中だけを選んだときに、その原本を求める。置いた部品、ほかの要素、2 つの原本にまたがる選択では求めない", () => {
  const elements = { aの原本: original("ボタン", ["frame"]), frame: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["deep", "side"] }), deep: element(0, 0, 1, 1), side: element(0, 0, 1, 1), bの原本: original("バッジ", ["other"]), other: element(0, 0, 1, 1), placed: instance("a"), plain: element(0, 0, 1, 1) };
  const document = file(elements, ["aの原本", "bの原本", "placed", "plain"], { components: roots("a", "b") });
  const edited = (...selected: string[]) => editedIn(componentsOf(document), layersOf(document, document.pages![0]), selected)?.root;
  assert.deepEqual([edited("aの原本"), edited("frame"), edited("deep"), edited("aの原本", "deep", "side"), edited("other")], ["aの原本", "aの原本", "aの原本", "aの原本", "bの原本"]);
  assert.deepEqual([edited("placed"), edited("plain"), edited("deep", "other"), edited("deep", "plain"), edited("gone"), edited()], Array(6).fill(undefined));
});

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

test("原本の文字を外へ動かせなかったら、その文字を変えた部品を、画面やグループの中も、ページの順に探し、最初の 1 つのページと名前、残りの数、直し方を出す。ほかの部品と、変えていない文字は数えない", () => {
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
  const reason = (...ids: string[]) => textInUse(now, layers, ids)?.reason.split("、動かそうとした")[0];
  assert.deepEqual(textInUse(now, layers, ["title"]), {
    title: "変更できませんでした",
    reason:
      "「ログイン」のページの「入口」と、ほか1か所で、動かそうとした文字を変えています。変えた文字の欄を空にすると、変更できます。欄が出ないときは、レイヤーの一覧で、部品と、それを入れた画面やグループを表示し、ロックを解除してください。",
  });
  assert.deepEqual([reason("back", "title"), reason("covered"), reason("deep2")], ["「ログイン」のページの「入口」と、ほか1か所で", "「ログイン」のページの「入口」で", "「設定」のページの「」で"]);
  assert.deepEqual([reason("back"), reason("box"), reason("gone"), reason("新しい文字"), reason("first")], Array(5).fill(undefined));
  assert.equal(reason("root"), undefined, "原本ごと動かせないのは、個別の文字のためではない");
});

test("使用中の原本を消せなかったら、原本の名前、ページごとの使っている数、使っている場所を出す。画面、グループ、ページの中の原本でも同じにし、非表示とロック中も数え、一緒に消すものは数えない。使っていなければ、出さない", () => {
  const elements = {
    screen: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["pack", "first"] }),
    pack: element(0, 0, 0, 0, { group: {}, children: ["aの原本"] }),
    aの原本: original("ボタン"),
    bの原本: original("バッジ"),
    cの原本: original("未使用"),
    first: instance("a"),
    away: instance("a", true),
    badge: instance("b"),
    again: { ...instance("a"), locked: true },
  };
  const pages = [
    { id: "one", name: "部品", mode: "", children: ["screen", "bの原本", "cの原本"] },
    { id: "two", name: "設定", mode: "", children: ["away", "badge", "again"] },
    { id: "three", name: "空", mode: "", children: [] },
  ];
  const document = file(elements, [], { pages, components: roots("a", "b", "c") });
  assert.deepEqual(originalInUse(document, ["aの原本"]), {
    title: "「ボタン」は使用中なので削除できません",
    reason: "先に、使っている場所を消すか、連動を解除してください。",
    rows: [["部品", "1か所"], ["設定", "2か所"]],
    places: [{ page: pages[0], ids: ["first"] }, { page: pages[1], ids: ["away", "again"] }],
  });
  const found = (...ids: string[]) => {
    const { title, rows } = originalInUse(document, ids) ?? {};
    return title && [title.split("は使用中")[0], ...rows!.flat()];
  };
  assert.deepEqual(found("pack"), ["「ボタン」", "部品", "1か所", "設定", "2か所"]);
  assert.deepEqual([found("screen"), found("aの原本", "first")], Array(2).fill(["「ボタン」", "設定", "2か所"]));
  assert.deepEqual([found("aの原本", "first", "again"), found("bの原本", "cの原本")], [["「ボタン」", "設定", "1か所"], ["「バッジ」", "設定", "1か所"]]);
  assert.deepEqual(found(...pages[0]!.children), ["「ボタン」「バッジ」", "設定", "3か所"]);
  assert.deepEqual([found("cの原本"), found("aの原本", "first", "away", "again"), found("first"), found("まだない要素"), found()], Array(5).fill(undefined));
});

const everyPlace = () => {
  const own = placed("a", { text: "ログイン", say: "保存" });
  const elements = {
    screen: element(0, 0, 9, 9, { frame: { mode: "" }, hidden: true, children: ["group"] }),
    group: element(0, 0, 0, 0, { group: {}, children: ["first", "again"] }),
    first: own,
    again: placed("a", null),
    locked: { ...placed("a", { text: "設定" }), locked: true },
    copy: own,
    twin: placed("a", { text: "設定" }),
    other: placed("b", { badge: "別の部品" }),
    aの原本: original("ボタン", ["flow", "plain", "say"]),
    flow: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["text"] }),
    text: words("題"),
    plain: words("変えない文字"),
    say: words("ボタン"),
    bの原本: original("バッジ", ["badge"]),
    badge: words("印"),
    cの原本: original("使用中", ["dot"]),
    dot: element(0, 0, 1, 1),
    used: instance("c"),
  };
  const page = (id: string, name: string, children: string[]) => ({ id, name, mode: "", children });
  const pages = [page("one", "ログイン", ["screen", "locked", "aの原本", "bの原本", "cの原本"]), page("two", "ログイン", ["copy"]), page("three", "設定", ["twin", "other"]), page("four", "空", ["used"])];
  return file(elements, [], { pages, components: roots("a", "b", "c") });
};

const askedOf = (document: Contents, ids: string[], seen?: LosesTexts["rows"]) => {
  try {
    return losesTexts(document, ids, seen);
  } catch (error) {
    assert.ok(error instanceof LosesTexts && error.ids === ids);
    return error.rows;
  }
};

test("原本の文字を消す前に、消える文字を一番上に並べ、個別の文字が消える所をページごとに数える。非表示、ロック中、複製したページ、同じ名前のページも数え、変えていない所、ほかの部品、一緒に消す部品は数えない", () => {
  const asked = (...ids: string[]) => askedOf(everyPlace(), ids);
  const places = [["ログイン", "2か所"], ["ログイン", "1か所"], ["設定", "1か所"]];
  const texts = [["消える文字", "「ログイン」「設定」"], ...places];
  assert.deepEqual([asked("text"), asked("flow")], [texts, texts]);
  assert.deepEqual(asked("flow", "say"), [["消える文字", "「ログイン」「保存」「設定」"], ...places]);
  assert.deepEqual(asked("text", "badge"), [["消える文字", "「ログイン」「設定」「別の部品」"], ...places.slice(0, 2), ["設定", "2か所"]]);
  assert.deepEqual(asked("text", "screen", "copy"), [["消える文字", "「設定」"], ["ログイン", "1か所"], ["設定", "1か所"]]);
  assert.deepEqual([asked("plain"), asked("screen"), asked("bの原本", "other"), asked("もうない文字"), asked()], Array(5).fill(false));
  assert.deepEqual([asked("aの原本"), asked("text", "cの原本")], [false, false], "使用中の原本も消すときは、確かめても消せない");
});

test("個別の文字が消えるなら、見せた中身と同じときだけ消す。見せていないか、変わっていたら、消さずに確かめる", () => {
  const document = everyPlace();
  const seen = askedOf(document, ["say"]) as LosesTexts["rows"];
  assert.deepEqual(seen, [["消える文字", "「保存」"], ["ログイン", "1か所"], ["ログイン", "1か所"]]);
  assert.equal(askedOf(document, ["say"], seen), true);
  document.elements!.twin!.instance!.texts!.say = "変えた";
  const now = askedOf(document, ["say"], seen);
  assert.deepEqual(now, [["消える文字", "「保存」「変えた」"], ...seen.slice(1), ["設定", "1か所"]]);
  assert.equal(askedOf(document, ["plain"], seen), false);
  assert.deepEqual(erasing(seen), { title: "原本から文字を消しますか？", reason: "配置先ごとに変えた文字も消えます。⌘Zで元に戻せます。", rows: seen, close: "やめる" });
});

test("編集画面は、置いた部品を 1 つだけ選んだときに文字の欄を出し、打った文字を役割と一緒に送る", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /ownTexts[ =]|ownSizes\(|const lay = |const laid = /), [
    "const ownTexts = file && selected.length === 1 && instances.length === 1 ? { id: instances[0]!, texts: textsOf(file.document, instances[0]!) } : undefined;",
    "const lay = async (document: Contents) => {",
    "const laid = engine ? await laidOutWithFonts(engine, document) : laidOut(document);",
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
  const components = [{ id: "a", name: "ボタン", places: 0, originals: [] }];
  assert.deepEqual([dragOn(press, components, false), dragOn(press, components, true), dragOn(press, [], false)], [press, undefined, undefined]);
});

const linesOf = (path: string, wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, path), "utf8")
    .split("\n")
    .filter((line) => wanted.test(line))
    .map((line) => line.trim());

test("編集画面は、レイヤーと部品をタブで切り替え、部品の行と「原本を見る」で原本を出し、選んだ部品をまとめて解除する", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /const (original|component|components|edited|named|variants|\[root, \.\.\.others\]) |(original|edited|axes|variants)=|pages=|listing === "(layers|components)"|onDrop=|detachInstances\(|actionsOf\(|detachable\(|targetsIn\(|setMenu\(\{|onDetach=/), [
    "const actions = menu ? actionsOf(layers, menu.ids) : [];",
    "const instances = detachable(layers, selected);",
    "const [root, ...others] = new Set(instances.map((id) => originalOf(file!.document, layers.get(id)!.element.instance!)));",
    "const components = useMemo(() => (file ? componentsOf(file.document) : []), [file]);",
    "const component = others.length === 0 && components.find(({ originals }) => originals.some((one) => one.root === root));",
    "const original = component ? { name: component.name, onShow: () => showOriginal(root!) } : undefined;",
    "const variants = file && choicesOf(file.document, instances);",
    "const edited = editedIn(components, layers, marked(layers, selected));",
    "const named = chosenElements.length === 1 && chosenElements[0]!.id === edited?.root ? edited.root : undefined;",
    "const component = crypto.randomUUID();",
    "return send(onLaid(({ document, revision }) => detachInstances(fileId, revision, ids, ownSizes(document, ids))));",
    "setMenu({ ids: menuTargets(layers, ids), x, y });",
    "const ids = targetsIn(layers, selected);",
    "pages={pages}",
    '<button type="button" aria-pressed={listing === "layers"} onClick={() => setListing("layers")}>',
    '<button type="button" aria-pressed={listing === "components"} onClick={() => setListing("components")}>',
    '<Activity mode={listing === "layers" ? "visible" : "hidden"}>',
    '{listing === "components" && (',
    "<ComponentList components={components} selected={selected} covered={covered || !!refused} onShow={showOriginal} onDrop={(id, at) => dropping.current?.(id, at)} />",
    "edited={edited}",
    "axes={named ? axesIn(named) : undefined}",
    "original={original}",
    "variants={variants && { ...variants, onChoose: chooseVariant }}",
    'onDetach={instances.length > 0 ? () => (leave(), act("detach", instances)) : undefined}',
  ]);
  assert.deepEqual(linesOf("LayerMenu.tsx", /"(register|detach)"/), ['{ action: "register", label: "共通部品に登録" },', '{ action: "detach", label: "連動を解除" },']);
  assert.deepEqual(linesOf("InstanceFields.tsx", /onClick=/), [
    '<button type="button" className="icon" aria-label="項目を足す" onClick={onAxis}>',
    '<button type="button" className="icon" aria-label={`${name}の選択肢を足す`} onClick={() => onAdd(at)}>',
    '<button type="button" className="button quiet" onClick={onShow}>', '<button type="button" className="button quiet" onMouseDown={(event) => event.preventDefault()} onClick={onDetach}>']);
});

const linesFrom = (start: string, count: number) => {
  const lines = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim());
  const at = lines.indexOf(start);
  assert.ok(at >= 0, start);
  return lines.slice(at + 1, at + count + 1);
};

test("登録するか、組み合わせを足すと、最新の文書から原本の位置を決めて送り、その原本を選ぶ。原本の全体が見える所まで表示を動かし、送れなければ選択を戻す", () => {
  assert.deepEqual(linesFrom("const addOriginal = (beside: string, queue: (send: Send) => Sent, add: (now: Queued<{ document: LaidOut }>, root: string, at: Point) => Promise<number>) => {", 17), [
    "const root = crypto.randomUUID();",
    "const placed: string[] = [root];",
    "flushSync(() => setSelected(placed));",
    "const send = onLaid(async (now, _rects, engine) => {",
    "const next = await add(now, root, besideGroup(now.document, pageOf(now.document, page!.id)!, beside, engine));",
    "edits.whenShown(next, () => reveal.current?.(root));",
    "return next;",
    "});",
    "return onRefused(queue(send), () => setSelected(selectionBefore(placed, selected)));",
    "};",
    "const register = (id: string, name: string) => {",
    "const component = crypto.randomUUID();",
    "return addOriginal(id, edits.edit, ({ revision }, root, { x, y }) => registerComponent(fileId, revision, id, component, root, name, x, y));",
    "};",
    "const addVariantOf = (from: string, at: number) =>",
    "addOriginal(from, change, ({ document, revision }, root, { x, y }) => addVariant(fileId, revision, from, root, newChoice(document, from, at), x, y)).catch(ignore);",
    "const nameIn = (namesOf: (document: Contents) => Names) =>",
  ]);
  assert.deepEqual(linesOf("../EditorScreen.tsx", /register\(/), ["save: (name) => register(ids[0]!, name),"]);
});

test("原本か、使っている場所へ移ると、そのページを出して選ぶ。見えていなければページの全体を出し、非表示かロック中のものがあれば、レイヤーの一覧を出す。どれも非表示かロック中なら、1 つ目のある所を出す。使っている場所は、最後に見ていたページのものを、知らせを閉じてから出す", () => {
  assert.deepEqual(linesFrom("const showIn = (id: string, ids: string[]) => {", 20), [
    "const layers = layersOf(file!.document, pageOf(file!.document, id));",
    "const fixed = ids.filter((id) => layers.get(id)?.fixed);",
    "const show = (before: string[]) => {",
    "flushSync(() => {",
    "setOpened((opened) => openPage(opened, id));",
    "setWorking((now) => placedOn({ page: id, selected: now.selected }, { page: id }, ids, before));",
    'if (fixed.length > 0) setListing("layers");',
    "});",
    "requestAnimationFrame(() => reveal.current?.(fixed.length === ids.length ? ids[0] : undefined));",
    "};",
    "turn(id, show);",
    "};",
    "const showOriginal = (root: string) => showIn(pages.find((page) => layersOf(file!.document, page).has(root))!.id, [root]);",
    "const seePlaces = (places: Places) => {",
    "flushSync(closeRefusal);",
    "const last = known.find((id) => places.some(({ page }) => page.id === id));",
    "const { page, ids } = places.find(({ page }) => page.id === last) ?? places[0]!;",
    "showIn(page.id, ids);",
    "};",
    "const changePages = (send: Send, failure = NOT_CHANGED) => change(send, failure).catch(ignore);",
  ]);
});

test("動かせなかったときと、グループにできなかったときは、個別の文字がある原本の文字かを調べる", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /notMoved\(|const notMoved/), [
    'const notMoved = (ids: string[]) => textInUse(file!.document, layers, ids) ?? NOT_CHANGED;',
    "}, notMoved(Object.keys(newParents(changes))));",
    "change(async (revision) => moveElements(fileId, revision, ids, dx, dy, into, await laidAt(revision)), notMoved(Object.keys(into)));",
    "change(send, notMoved(selected)).catch(ignore);",
    "change(onLaid(({ document, revision }, rects, engine) => changeElements(fileId, revision, positioned(document, page?.id, changes, engine), rects)), notMoved(Object.keys(changes)));",
    "change(whenUnchanged(send, giveUp), notMoved(ids)).catch(giveUp);",
    "change(async (revision) => placeElements(fileId, revision, moving, { page: page!.id, parent, before }, by, await laidAt(revision)), notMoved(moving)).catch(ignore);",
  ]);
});

test("編集画面は、要素かページを消せなかったら、使用中の原本かを調べて場所を見せる。原本の文字は、削除しても、空にして終えても、消える個別の文字を確かめ、見せた中身を付けて送る。出ている知らせを、確認で替えない", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /[nN]otDeleted|originalInUse\(|losesTexts\(|LosesTexts\) return|sendDeletion|erasing\(|seePlaces\(|closeRefusal\(\)|closeRefusal\}|remove\(ids, rows|deleteElements\(/), [
    "if (error instanceof LosesTexts) return flushSync(() => setRefused((now) => now ?? error));",
    "const sendDeletion = async (revision: QueuedRevision, ids: string[], seen?: Rows) => {",
    "return deleteElements(fileId, revision, ids, rects, losesTexts(laid, ids, seen));",
    "const notDeleted = (ids: string[]) => originalInUse(file!.document, ids) ?? NOT_DELETED;",
    "remove: sendDeletion,",
    "remove: (revision, ids) => deleteElements(fileId, revision, ids, rects, false),",
    "change((revision) => sendDeletion(revision, ids, seen), notDeleted(ids)).catch(ignore);",
    "closeRefusal();",
    "remove(ids, rows);",
    "run={() => changePages((revision) => deletePage(fileId, revision, deleting.id), notDeleted(deleting.children ?? []))}",
    'other={asked.places.length > 0 ? { name: "使っている場所を見る", run: () => (setAsked(undefined), seePlaces(asked.places)) } : undefined}',
    '<FailureDialog {...erasing(refused.rows)} next={{ name: "文字を消す", run: () => erase(refused) }} onClose={closeRefusal} />',
    'next={refused.places && { name: "使っている場所を見る", run: () => seePlaces(refused.places!) }}',
    "onClose={closeRefusal}",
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
    "if (clickOpens(event.detail, dragged.current)) onShow(component.originals[0]!.root);",
  ]);
});
