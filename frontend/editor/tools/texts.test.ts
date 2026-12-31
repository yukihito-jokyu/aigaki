import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Page } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import { sizeOf } from "../../render/paragraph.ts";
import { lettersOf, resolve, textsIn } from "../../render/scene.ts";
import { undoTarget } from "../../sync/commands.ts";
import { editing, type QueuedRevision } from "../../sync/editing.ts";
import { type Asking, askingOf, deletingVariable } from "../panels/variables.ts";
import { pressAt, pressedAgain, release, reshaped, withRects } from "./gestures.ts";
import { asOriginal, element, everyKind, file, inGroup, layout, rectangle } from "./sample.ts";
import { elementAt, piecesOf, unitsIn } from "./selection.ts";
import {
  type Changes,
  finishing,
  fit,
  fitted,
  fitVariable,
  keeping,
  type NewText,
  NONE_KEPT,
  rewrite,
  rewritePressed,
  save,
  saveChanges,
  sizeAt,
  touchesText,
  withText,
  withWriting,
  type Writing,
  writeAt,
} from "./texts.ts";

const font = readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"));
const CK = await CanvasKitInit();
const reading = (read: Parameters<typeof createEngine>[2]) => createEngine(CK, new Uint8Array(font).buffer, read);
const engine = reading(async () => undefined);

const pageOf = (document: Contents) => document.pages![0]!;
const place = (document: Contents, x: number, y: number) => writeAt(document, pageOf(document), piecesOf(document, pageOf(document)), { x, y });
const nodeOf = (document: Contents, id: string) => textsIn(resolve(document, pageOf(document))).find((node) => node.id === id)!;
const open = (document: Contents, id: string) => rewrite(document, pageOf(document), nodeOf(document, id))!;
const at = (document: Contents, id: string) => {
  const { x, y } = nodeOf(document, id);
  return { x, y };
};

function openFile(document: Contents, using = engine) {
  let now = { document, revision: 1 };
  const sent: string[] = [];
  const set = (kind: string, document: Contents) => {
    sent.push(kind);
    now = { document, revision: now.revision + 1 };
    return now.revision;
  };
  const without = (document: Contents, id: string): Contents => {
    const { [id]: _, ...elements } = document.elements!;
    const kept = (children: string[] | null) => children?.filter((child) => child !== id) ?? null;
    return {
      ...document,
      pages: document.pages!.map((page) => ({ ...page, children: kept(page.children) })),
      elements: Object.fromEntries(Object.entries(elements).map(([id, element]) => [id, { ...element!, children: kept(element!.children) }])),
    };
  };
  const apply = (document: Contents, changes: Changes): Contents => {
    const elements = { ...document.elements };
    for (const [id, { text, font, fontSize, lineHeight, align, autoWidth, ...rect }] of Object.entries(changes)) {
      const before = elements[id]!;
      elements[id] = { ...before, ...rect, text: { ...before.text!, text: text ?? before.text!.text, autoWidth: autoWidth ?? before.text!.autoWidth } };
    }
    return { ...document, elements };
  };
  const create = (document: Contents, { id, page, parent, text, name, ...rect }: NewText): Contents => {
    const added = { ...element(rect.x, rect.y, rect.width, rect.height), name, text };
    const elements = { ...document.elements, [id]: added };
    if (parent) elements[parent] = { ...elements[parent]!, children: [...(elements[parent]!.children ?? []), id] };
    const pages = document.pages!.map((row) => (row.id === page && !parent ? { ...row, children: [...(row.children ?? []), id] } : row));
    return { ...document, elements, pages };
  };
  const load = async () => now;
  const checked = async (revision: number, ids: string[], act: () => number) => {
    if (revision !== now.revision) throw new Error("変更番号が違うので、打った文字が残らない。直し方: tools/texts.ts の sendLatest で、書体を読む間に番号が変わったら、文書を読み直す");
    if (ids.some((id) => now.document.elements![id]!.locked)) throw new Error("ロック中");
    return act();
  };
  const change = (revision: number, changes: Changes) => checked(revision, Object.keys(changes), () => set("変える", apply(now.document, changes)));
  return {
    sent,
    now: () => now.document,
    revision: () => now.revision,
    change: (changes: Changes) => saveChanges(using, load, () => changes, change),
    elsewhere: (change: (document: Contents) => Contents) => set("ほか", change(now.document)),
    without,
    write: (writing: Writing) =>
      save(using, load, writing, {
        create: (revision, text) => checked(revision, [], () => set("作る", create(now.document, text))),
        change,
        remove: (revision, [id]) => checked(revision, [id!], () => set("消す", without(now.document, id!))),
      }),
  };
}

const wordsIn = (document: Contents) => document.pages!.flatMap((page) => textsIn(resolve(document, page))).map(({ text }) => text);

test("文字のツールで押すと、押した高さを行の中央にして、その場所から文字を書き始める", () => {
  const document = everyKind();
  const pressed = pressAt("text", { x: 350, y: 50 }, piecesOf(document, pageOf(document)), [], false, undefined, 1);
  assert.deepEqual(release(pressed, 1, document, piecesOf(document, pageOf(document))), { write: { x: 350, y: 50 } });
  const { page, parent, text, element } = place(document, 350, 50);
  assert.deepEqual([page, parent, text, element.x, element.y], ["page", undefined, "", 350, 38]);
  assert.deepEqual([element.text.autoWidth, element.text.lineHeight, element.text.fontSize, element.text.align, element.text.font], [true, { direct: 24 }, { direct: 16 }, "", ""]);
});

test("新しい文字は、押した場所のフレームの中に置き、中で重ならない名前を付ける", () => {
  const document = everyKind();
  const inside = place(document, 280, 280);
  assert.deepEqual([inside.parent, inside.element.x, inside.element.y, inside.element.name], ["screen", 180, 168, "文字1"]);
  document.elements!.photo!.name = "文字1";
  assert.equal(place(document, 280, 280).element.name, "文字2");
  assert.equal(place(document, 350, 50).element.name, "文字1", "別の親");
});

test("新しい文字は、いちばん手前のフレームに置く。長方形には置かず、ロック中の要素の裏に隠れるフレームにも置かない", () => {
  const document = file(
    {
      back: element(0, 0, 100, 100, { frame: { mode: "" }, children: ["lockedInside"] }),
      lockedInside: element(0, 0, 100, 100, { ...rectangle(), locked: true }),
      front: element(50, 0, 100, 100, { frame: { mode: "" } }),
      lockedAbove: element(0, 60, 40, 40, { ...rectangle(), locked: true }),
      shape: element(0, 0, 40, 20, rectangle()),
    },
    ["back", "front", "lockedAbove", "shape"],
  );
  assert.deepEqual([place(document, 20, 40).parent, place(document, 80, 40).parent, place(document, 20, 10).parent, place(document, 20, 80).parent], ["back", "front", "back", undefined]);
});

test("書いている途中の文字は、置く場所に、打った文字の大きさで見せる", () => {
  const document = everyKind();
  const writing = { ...place(document, 280, 280), text: "あいう\nえ" };
  const { x, y, width, height, text } = nodeOf(withWriting(engine, document, writing), writing.id);
  assert.deepEqual({ x, y, width, height, text }, { x: 280, y: 268, width: 48, height: 48, text: "あいう\nえ" });
  assert.equal(document.elements![writing.id], undefined, "文書は変えない");
  const again = withWriting(engine, document, { ...open(document, "label"), text: "あいうえおかきく" });
  assert.deepEqual([nodeOf(again, "label").width, nodeOf(again, "label").height > 40], [60, true], "固定幅は、幅を変えずに高さだけを変える");
});

test("自動配置の中の文字を書くと、打った文字に合わせて、下の要素とフレームの高さが変わる", async () => {
  const document = everyKind();
  const { screen, label } = document.elements!;
  document.elements!.screen = { ...screen!, heightBy: "hug", frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 8) }, children: ["label", "shape"] };
  document.elements!.label = { ...label!, widthBy: "fill" };
  document.elements!.group!.children = [];
  const laid = laidOut(document, engine);
  const placed = (document: Contents, id: string) => {
    const { x, y, width, height } = document.elements![id]!;
    return [x, y, width, height];
  };
  const line = placed(laid, "label")[3]!;
  assert.deepEqual([placed(laid, "label"), placed(laid, "shape"), placed(laid, "screen")], [[10, 10, 180, line], [10, 18 + line, 50, 50], [100, 100, 200, 78 + line]]);

  const typed = withWriting(engine, laid, { ...open(laid, "label"), text: "1\n2\n3" });
  assert.deepEqual([placed(typed, "label"), placed(typed, "shape"), placed(typed, "screen")], [[10, 10, 180, line * 3], [10, 18 + line * 3, 50, 50], [100, 100, 200, 78 + line * 3]]);

  const fixed = laidOut({ ...document, elements: { ...document.elements, label: { ...label!, height: line } } }, engine);
  const taller = withWriting(engine, fixed, { ...open(fixed, "label"), text: "1\n2\n3" });
  assert.deepEqual([placed(taller, "shape"), placed(taller, "screen")], [[10, 18 + line * 3, 50, 50], [100, 100, 200, 78 + line * 3]], "固定の幅の文字");

  const added = withWriting(engine, laid, { ...place(laid, 120, 110), id: "new", text: "あ" });
  assert.deepEqual([added.elements!.screen!.children, placed(added, "new")], [["label", "shape", "new"], [10, 76 + line, 16, 24]], "書いている新しい文字は、最後に並べる");

  const { label: sent } = await fit(engine, laid, { label: { fontSize: { direct: 32 } } });
  assert.deepEqual([sent!.width, sent!.autoWidth, sent!.widthBy], [180, false, undefined], "親に合わせたまま、いまの幅で測る");
});

test("描く一覧を作れない文書でも、止まらずに文字を書ける", () => {
  const document = everyKind();
  document.elements!.group!.children = ["group"];
  assert.equal(withWriting(engine, document, { ...place(document, 350, 50), id: "new", text: "打った文字" }).elements!.new!.text!.text, "打った文字");
});

test("空か、空白と改行だけの文字は、新しければ作らず、あった文字なら削除する", async () => {
  for (const text of ["", " ", "　\n\n"]) {
    const document = openFile(everyKind());
    await document.write({ ...place(everyKind(), 350, 50), text });
    assert.deepEqual(document.sent, [], `新しい ${JSON.stringify(text)}`);
    await document.write({ ...open(everyKind(), "label"), text });
    assert.deepEqual([document.sent, document.now().elements!.label], [["消す"], undefined], `あった ${JSON.stringify(text)}`);
  }
});

test("文字が変わっていなければ、何も送らない", () => {
  const sent: string[] = [];
  const document = everyKind();
  const finish = (text: string) => finishing({ from: open(document, "label") }, () => text, ({ text }) => sent.push(text))(false);
  finish("注文");
  finish("注文する");
  assert.deepEqual(sent, ["注文する"]);
  document.elements!.label!.text!.text = "あ\r\nい\rう";
  finish("あ\nい\nう");
  assert.deepEqual(sent, ["注文する"], "textarea は、CRLF と CR を LF に直す");
});

function openKeeping(opened: ReturnType<typeof openFile>) {
  const edits = editing(async () => {});
  let kept = NONE_KEPT;
  const { keep, discard } = keeping(edits, (now) => {
    kept = now;
  });
  const shown = () => kept.arriving.reduce((document, writing) => withText(document, writing), opened.now());
  return {
    edits,
    discard,
    keep: (writing: Writing) => keep(writing, () => edits.edit(() => opened.write(writing))),
    texts: () => [kept.arriving, kept.refused].map((writings) => writings.map(({ text }) => text)),
    type: (id: string, more: string) => {
      const writing = open(shown(), id);
      return { ...writing, text: writing.text + more };
    },
  };
}

test("届く前の文字を書き直すと、先に打った文字の続きになる。届いて表示されるまで、打った文字を見せる", async () => {
  const opened = openFile(everyKind());
  const { edits, keep, texts, type } = openKeeping(opened);
  keep(type("label", "あ"));
  const added = { ...place(opened.now(), 350, 50), text: "新" };
  keep(added);
  keep(type("label", "い"));
  keep(type(added.id, "う"));
  assert.deepEqual(texts()[0], ["注文あ", "新", "注文あい", "新う"]);
  await edits.confirm();
  assert.deepEqual([opened.now().elements!.label!.text!.text, opened.now().elements![added.id]!.text!.text], ["注文あい", "新う"]);
  assert.equal(texts()[0]!.length, 4, "まだ表示されていない");
  edits.shown(3);
  assert.deepEqual(texts()[0], ["注文あい", "新う"], "表示された変更の分だけ外す");
  edits.shown(opened.revision());
  assert.deepEqual(texts(), [[], []]);
});

test("断られた文字は、人が捨てるまで持ち続ける。同じ文字は、最後に打った内容だけを持つ", async () => {
  const opened = openFile(everyKind());
  const { edits, keep, discard, texts, type } = openKeeping(opened);
  const lock = (ids: string[]) =>
    opened.elsewhere((document) => ({ ...document, elements: { ...document.elements, ...Object.fromEntries(ids.map((id) => [id, { ...document.elements![id]!, locked: true }])) } }));
  const added = { ...place(opened.now(), 350, 50), text: "二つ目" };
  await opened.write(added);
  await opened.write({ ...place(opened.now(), 400, 90), id: "emptied", text: "消す" });
  keep({ ...open(opened.now(), "emptied"), text: "" });
  keep(type("label", "あ"));
  keep(type(added.id, "の続き"));
  keep(type("label", "い"));
  lock(["label", added.id, "emptied"]);
  await edits.confirm().catch(() => {});
  await new Promise(setImmediate);
  assert.deepEqual(texts(), [[], ["二つ目の続き", "注文あい"]]);
  await assert.rejects(Promise.resolve(keep(type("label", "い"))), "右の欄が、断られたことを知れず、打った文字を欄に残す");
  assert.deepEqual([opened.now().elements!.label!.text!.text, opened.now().elements![added.id]!.text!.text], ["注文", "二つ目"]);
  discard();
  assert.deepEqual(texts(), [[], []]);
});

test("書体を読む間にほかから変わっても、いまの文書を読み直して送る", async () => {
  const slow = (font: string, does: (opened: ReturnType<typeof openFile>) => Promise<unknown>) => {
    const opened = openFile(
      everyKind(),
      reading(async (name) => {
        if (name === font) opened.elsewhere((document) => ({ ...document, name: "ほかの名前" }));
        return new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer;
      }),
    );
    return does(opened).then(() => opened);
  };
  const changed = await slow("AppleColorEmoji", (opened) => opened.write({ ...open(opened.now(), "label"), text: "打った🎉" }));
  assert.deepEqual([changed.sent, changed.now().elements!.label!.text!.text, changed.now().name], [["ほか", "変える"], "打った🎉", "ほかの名前"]);
  const added = await slow("AppleColorEmoji", (opened) => opened.write({ ...place(opened.now(), 350, 50), id: "new", text: "新🎉" }));
  assert.deepEqual([added.sent, added.now().elements!.new!.text!.text], [["ほか", "作る"], "新🎉"]);
  const styled = await slow("Sample", (opened) => opened.change({ label: { font: "Sample" } }));
  assert.deepEqual(styled.sent, ["ほか", "変える"]);
});

test("非表示の文字と、共通部品の原本の文字も、書体を変えたら大きさを計算する", async () => {
  const document = everyKind();
  document.elements!.group!.hidden = true;
  const { label, caption } = await fit(engine, document, { label: { font: "" }, caption: { font: "" } });
  assert.deepEqual([label!.width, caption!.width], [60, 40]);
  assert.equal(label!.height, caption!.height);
  assert.notEqual(label!.height, 20, "書体の高さになる");
});

test("読み込めない書体と、描けない大きさには変えない。もとの書体がなくても、打った文字は入れる", async () => {
  const opened = openFile(everyKind());
  await assert.rejects(opened.change({ label: { font: "Missing" } }), /「Missing」の書体を読み込めませんでした/);
  for (const change of [{ fontSize: { direct: 9999999999 } }, { fontSize: { direct: 1e39 } }, { lineHeight: 1e39 }]) await assert.rejects(opened.change({ label: { lineHeight: 24, ...change } }), /表示できません/, JSON.stringify(change));
  assert.deepEqual(opened.sent, []);
  opened.elsewhere((document) => ({ ...document, elements: { ...document.elements, label: { ...document.elements!.label!, text: { ...document.elements!.label!.text!, font: "Missing" } } } }));
  assert.equal((await fit(engine, opened.now(), { label: { text: "打った文字" } })).label!.font, undefined, "書体の指定には触れない");
  await opened.write({ ...open(opened.now(), "label"), text: "打った文字" });
  assert.equal(opened.now().elements!.label!.text!.text, "打った文字");
});

test("変数の値を変える前に、大きさか行間に使っている文字が、ファイルのどこにあっても、表示できるかを確かめる", async () => {
  const label = everyKind().elements!.label!;
  const sized = (more: object) => ({ ...label, text: { ...label.text!, lineHeight: { direct: 24 }, ...more } });
  const on = (texts: { [id: string]: ReturnType<typeof sized> }, page: string[], other: string[], root: string[] = [], mode = ""): Contents => ({
    ...file({ ...texts, root: element(0, 0, 0, 0, { group: {}, children: root }) }, page, { numbers: { size: { name: "", light: 16, dark: 16 }, spare: { name: "", light: 16, dark: 16 } } }),
    pages: [{ id: "page", name: "", mode, children: page }, { id: "other", name: "", mode, children: [...other, "root"] }],
    components: { card: [{ choice: null, root: "root" }] },
  });
  const [size, spacing] = [sized({ fontSize: { variable: "size" } }), sized({ lineHeight: { variable: "size" } })];
  const using = {
    "出しているページ": on({ note: size }, ["note"], []),
    "ほかのページ": on({ note: size }, [], ["note"]),
    "行間": on({ note: spacing }, ["note"], []),
    "行間のない文字": on({ note: sized({ fontSize: { variable: "size" }, lineHeight: null }) }, ["note"], []),
    "非表示": on({ note: { ...size, hidden: true } }, ["note"], []),
    "共通部品の原本": on({ note: size }, [], [], ["note"]),
    "ダークのページ": on({ note: size }, ["note"], [], [], "dark"),
  };
  for (const [where, document] of Object.entries(using)) {
    for (const value of [0, 1e39]) await assert.rejects(fitVariable(engine, document, "size", value), /表示できません/, `${where} ${value}`);
    await fitVariable(engine, document, "size", 40);
    await fitVariable(engine, document, "spare", 0);
  }
  await fitVariable(engine, on({ spacing }, ["spacing"], []), "size", 9999999999);
  await assert.rejects(fitVariable(engine, on({ spacing, size }, ["spacing", "size"], []), "size", 9999999999), /表示できません/, "使える文字の後");
});

test("文字の大きさか行間に使う変数を消すとき、残す値で測った幅と高さを一緒に送り、消した後も、消す前と同じ大きさで描く。色だけに使う文字と、表示できない値の文字では送らない", async () => {
  const label = everyKind().elements!.label!;
  const sized = (more: object) => ({ ...label, width: 60.1234567, height: 5, text: { ...label.text!, text: "お知らせの見出し", lineHeight: null, ...more } });
  const use = { variable: "size" };
  const texts = { letters: sized({ fontSize: use }), spacing: sized({ lineHeight: use }), folded: sized({ fontSize: use, autoWidth: false }), both: { ...sized({ fontSize: use, lineHeight: use }), hidden: true, locked: true } };
  for (const mode of ["light", "dark"]) {
    const numbers = { size: { name: "", light: 20.5, dark: 41 } };
    const document = laidOut({ ...file(texts, Object.keys(texts), { numbers }), pages: [{ id: "page", name: "", mode, children: Object.keys(texts) }] }, engine);
    let sent: { [id: string]: { mode: string; size?: { width: number; height: number } } } = {};
    const send = (seen?: Asking) => deletingVariable("size", seen, () => {}, async (revision, uses) => ((sent = uses), revision))({ document, revision: 1 as QueuedRevision }, {}, engine);
    await send(askingOf(document, "size"));
    const value = { direct: numbers.size[mode as "light" | "dark"] };
    for (const [id, before] of Object.entries(texts)) {
      const text = { ...before.text, fontSize: before.text.fontSize === use ? value : before.text.fontSize, lineHeight: before.text.lineHeight === use ? value : before.text.lineHeight };
      const after = laidOut({ ...document, elements: { ...document.elements, [id]: { ...before, text, ...sent[id]!.size } }, numbers: {} }, engine).elements![id]!;
      const drawn = document.elements![id]!;
      assert.deepEqual([after.width, after.height], [drawn.width, drawn.height], `${id} ${mode}`);
      const { width, height } = sizeOf(engine, lettersOf(document, text, mode), 60.123457);
      assert.deepEqual([after.width, after.height], [width, height], `${id} ${mode} を直接の値で測った大きさ`);
    }
  }
  const colored = laidOut(file({ word: sized({ color: use }), shape: element(0, 0, 1, 1, rectangle()) }, ["word", "shape"], { numbers: { none: { name: "", light: 0, dark: 0 } } }), engine);
  assert.equal(sizeAt(engine, colored, "word", "size", "light"), undefined);
  assert.equal(sizeAt(engine, colored, "shape", "size", "light"), undefined);
  const unseen = laidOut(file({ word: sized({ fontSize: { variable: "none" } }) }, ["word"], { numbers: { none: { name: "", light: 0, dark: 0 } } }), engine);
  assert.equal(sizeAt(engine, unseen, "word", "none", "light"), undefined);
});

test("ライトかダークの片方でも、文字を表示できない値になる変数は、文字の大きさに割り当てない", async () => {
  const numbers = Object.fromEntries([0, 16, 1e39].flatMap((light) => [0, 16, 1e39].map((dark) => [`${light} ${dark}`, { name: "", light, dark }])));
  for (const mode of ["light", "dark"]) {
    for (const variable of Object.keys(numbers)) {
      const sized = fit(engine, { ...everyKind(), numbers, mode }, { label: { fontSize: { variable } } });
      if (variable === "16 16") assert.deepEqual((await sized).label!.fontSize, { variable });
      else await assert.rejects(sized, /表示できません/, `${mode} の所で、ライトとダークが ${variable}`);
    }
  }
});

const textarea = { matches: (selector: string) => selector.includes("textarea") };

test("書いている途中に何が起きても、打った文字が文書に残る", async () => {
  type Opened = ReturnType<typeof openFile>;
  const events: { [event: string]: { does: (now: { edits: ReturnType<typeof editing>; leave: () => void; opened: Opened }) => unknown; sent: string[] } } = {
    "⌘S": { does: ({ edits }) => edits.save(async () => {}), sent: ["変える"] },
    "⌘Z": { does: () => assert.equal(undoTarget("undo", textarea), "text"), sent: ["変える"] },
    "⇧⌘Z": { does: () => assert.equal(undoTarget("redo", textarea), "text"), sent: ["変える"] },
    "別名で保存": { does: ({ edits }) => edits.confirm(), sent: ["変える"] },
    "終了": { does: ({ edits }) => edits.settle(), sent: ["変える"] },
    "ファイル一覧へ戻る": { does: ({ leave }) => leave(), sent: ["変える"] },
    "別のファイルを開く": { does: ({ leave }) => leave(), sent: ["変える"] },
    "要素が消える": { does: ({ opened }) => opened.elsewhere((document) => opened.without(document, "label")), sent: ["ほか", "作る"] },
    "要素が親ごと消える": {
      does: ({ opened }) => opened.elsewhere((document) => opened.without(opened.without(opened.without(document, "label"), "group"), "screen")),
      sent: ["ほか", "作る"],
    },
    "ページが替わる": {
      does: ({ opened }) => opened.elsewhere((document) => ({ ...document, pages: [{ id: "other", name: "", mode: "", children: null }, ...document.pages!] })),
      sent: ["ほか", "変える"],
    },
    "外から文字が変わる": {
      does: ({ opened }) =>
        opened.elsewhere((document) => ({ ...document, elements: { ...document.elements, label: { ...document.elements!.label!, x: 20, text: { ...document.elements!.label!.text!, text: "外から" } } } })),
      sent: ["ほか", "変える"],
    },
  };
  for (const [event, { does, sent }] of Object.entries(events)) {
    const opened = openFile(everyKind());
    const { edits, keep } = openKeeping(opened);
    const { hold, confirm: leave } = edits.draft();
    hold(finishing({ from: open(opened.now(), "label") }, () => "打った文字", keep), () => {});
    await does({ edits, leave, opened });
    await edits.confirm();
    assert.deepEqual([wordsIn(opened.now()).includes("打った文字"), opened.sent], [true, sent], event);
  }
});

test("書いている途中に消えた文字は、見えていた場所に置き直す", async () => {
  const opened = openFile(everyKind());
  const writing = { ...open(opened.now(), "label"), text: "打った文字" };
  const before = at(opened.now(), "label");
  assert.deepEqual(before, { x: 210, y: 110 });
  opened.elsewhere((document) => opened.without(document, "label"));
  assert.deepEqual(at(withWriting(engine, opened.now(), writing), "label"), before, "書いている途中");
  await opened.write(writing);
  assert.deepEqual([at(opened.now(), "label"), opened.now().elements!.group!.children], [before, ["label"]], "親は残っている");

  const alone = openFile(everyKind());
  alone.elsewhere((document) => alone.without(alone.without(alone.without(document, "label"), "group"), "screen"));
  await alone.write(writing);
  assert.deepEqual([at(alone.now(), "label"), alone.now().pages![0]!.children!.at(-1)], [before, "label"], "親も消えた");
});

test("文字の大きさは、中身に合わせて文書に書く。幅を変えると固定幅になる", async () => {
  const row = (autoWidth: boolean): Contents =>
    file({ note: element(0, 0, 48, 24, { text: { text: "あいう", role: "", font: "", align: "", autoWidth, color: { direct: { r: 0, g: 0, b: 0, a: 255 } }, fontSize: { direct: 16 }, lineHeight: { direct: 24 } } }) }, ["note"]);
  const change = async (autoWidth: boolean, note: Changes[string]) => {
    const { width, height, autoWidth: auto } = (await fit(engine, row(autoWidth), { note })).note!;
    return [width, height, auto];
  };
  assert.deepEqual(await change(true, { text: "あいうえお" }), [80, 24, true]);
  assert.deepEqual(await change(false, { text: "あいうえお" }), [48, 48, false]);
  assert.deepEqual(await change(true, { fontSize: { direct: 32 } }), [96, 24, true]);
  assert.deepEqual(await change(true, { lineHeight: 30 }), [48, 30, true]);
  assert.deepEqual(await change(true, { width: 32 }), [32, 48, false]);
  assert.deepEqual(await change(true, { width: 48 }), [48, 24, true], "幅が変わらない");
  assert.deepEqual(await change(false, { height: 200 }), [48, 24, false], "高さは中身で決まる");
  assert.deepEqual(await change(false, { autoWidth: true }), [48, 24, true]);
  assert.deepEqual(await change(true, { align: "right" }), [48, 24, true]);
});

test("文字の大きさに変数を割り当てると、文字を置いた所のモードの値で測る", async () => {
  const document: Contents = {
    ...file(
      {
        night: element(0, 0, 300, 100, { frame: { mode: "dark" }, children: ["note"] }),
        note: element(0, 0, 48, 24, { text: { ...everyKind().elements!.label!.text!, text: "あいう", lineHeight: { direct: 24 }, autoWidth: true } }),
      },
      ["night"],
    ),
    numbers: { size: { name: "", light: 16, dark: 32 } },
  };
  const { width, fontSize } = (await fit(engine, document, { note: { fontSize: { variable: "size" } } })).note!;
  assert.deepEqual([width, fontSize], [96, { variable: "size" }]);
});

test("文字の上の辺は動かさない。位置だけを変えるなら、大きさを計算しない", async () => {
  const document = everyKind();
  const changes = await fit(engine, document, { label: { y: 0, height: 30, x: 5, width: 40 }, shape: { width: 9 } });
  assert.deepEqual([changes.label!.y, changes.label!.x, changes.label!.width, changes.shape], [undefined, 5, 40, { width: 9 }]);
  assert.deepEqual(await fit(engine, document, { label: { x: 1, y: 2 } }), { label: { x: 1, y: 2 } });
  assert.equal(touchesText(document, { label: { x: 1 }, shape: { width: 1 } }), false);
  assert.equal(touchesText(document, { label: { fontSize: { direct: 1 } } }), true);
});

test("文字の角を引いて、フレームの中に見える行がなくなったら、文字をフレームの外へ移す", async () => {
  const document = file(
    {
      screen: element(100, 100, 200, 200, { frame: { mode: "" }, children: ["note"] }),
      note: element(10, -30, 32, 48, { text: { ...everyKind().elements!.label!.text!, text: "確認する", lineHeight: { direct: 24 }, autoWidth: false } }),
    },
    ["screen"],
  );
  const shown = piecesOf(document, pageOf(document));
  const from = { x: 142, y: 118 };
  const pulled = (dx: number) =>
    release({ kind: "resize", id: "note", corner: "se", moved: true, from, to: { x: from.x + dx, y: from.y + 50 } }, 1, document, shown, (rects) => laidOut(withRects(document, fitted(engine, document, rects) as typeof rects), engine));
  assert.deepEqual(pulled(20), { resize: { note: { width: 52, widthBy: "" } } }, "2 行のままなら、下の行が見える");
  const released = pulled(100);
  assert.ok("resize" in released);
  assert.deepEqual(await fit(engine, document, released.resize), { note: { x: 110, y: 70, width: 132, height: 24, autoWidth: false, widthBy: "", into: "" } }, "1 行になると、フレームの上に出る");
});

test("グループの大きさを変えると、中の文字は、非表示でも、位置と幅だけが同じ割合で変わる。高さは中身に合わせ、文字の大きさは変えない", () => {
  const text = element(20, 60, 80, 24, { text: { ...everyKind().elements!.label!.text!, text: "確認する", lineHeight: { direct: 24 }, autoWidth: true } });
  const document = file(
    {
      group: element(100, 200, 0, 0, { group: {}, children: ["shape", "text", "unseen"] }),
      shape: element(0, 0, 200, 40, rectangle()),
      text,
      unseen: { ...text, hidden: true },
    },
    ["group"],
  );
  const pieces = piecesOf(document, pageOf(document));
  const scaled = (change: { width?: number; height?: number }) => {
    const after = withRects(document, fitted(engine, document, reshaped(document, pieces, { group: change })) as ReturnType<typeof reshaped>);
    const { text: shown, unseen } = after.elements!;
    assert.deepEqual({ ...unseen, hidden: false }, shown, "表示に戻したときも、同じになる");
    const { x, y, width, height, text } = shown!;
    return { x, y, width, height, fontSize: text!.fontSize.direct, autoWidth: text!.autoWidth };
  };
  assert.deepEqual(scaled({ width: 400, height: 168 }), { x: 40, y: 120, width: 160, height: 24, fontSize: 16, autoWidth: false });
  assert.deepEqual(scaled({ width: 100 }), { x: 10, y: 60, width: 40, height: 48, fontSize: 16, autoWidth: false });
  assert.deepEqual(scaled({ height: 168 }), { x: 20, y: 120, width: 80, height: 24, fontSize: 16, autoWidth: true });
});

test("閉じたグループの中の文字は、初めのダブルクリックでは選ぶだけにし、選んだ文字をダブルクリックすると書き直す", () => {
  const label = everyKind().elements!.label!;
  const document = file({ group: element(100, 200, 0, 0, { group: {}, children: ["shape", "label"] }), shape: element(0, 0, 200, 40, rectangle()), label, alone: { ...label, x: 400 } }, ["group", "alone"]);
  const pieces = piecesOf(document, pageOf(document));
  let selected: string[] = [];
  const doubleClick = (x: number, y: number) => {
    let unit: string | undefined;
    for (const detail of [1, 2]) {
      unit = elementAt(pieces, { x, y }, 1, unitsIn(pieces, selected));
      const press = pressedAgain(pressAt("select", { x, y }, pieces, selected, false, undefined, 1), pieces, { detail, shiftKey: false }, 1)!;
      const released = release(press, 1, document, pieces);
      assert.ok("select" in released);
      selected = released.select;
    }
    return { selected, writing: rewritePressed(document, pageOf(document), pieces, { x, y }, 1, unit)?.id };
  };
  assert.deepEqual(doubleClick(115, 215), { selected: ["label"], writing: undefined });
  assert.deepEqual(doubleClick(115, 215), { selected: ["label"], writing: "label" });
  assert.deepEqual(doubleClick(415, 15), { selected: ["alone"], writing: "alone" }, "グループの外の文字は、1 回で書き直す");
  assert.deepEqual(doubleClick(105, 235), { selected: ["shape"], writing: undefined }, "文字でない要素");
});

test("原本の文字も、ほかのグループの中の文字と同じ親と位置で書き直す", () => {
  const document = everyKind();
  const { label, front } = document.elements!;
  document.elements!.front = { ...front!, rectangle: null, text: label!.text };
  for (const [id, parent] of [["label", "group"], ["front", "edited"]] as const) {
    const writing = open(asOriginal(document), id);
    assert.deepEqual([writing.parent, writing], [parent, open(inGroup(document), id)], id);
  }
});
