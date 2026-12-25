import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Page } from "../../render/document.ts";
import { createEngine } from "../../render/painter.ts";
import { resolve, textsIn } from "../../render/scene.ts";
import { undoTarget } from "../../sync/commands.ts";
import { editing } from "../../sync/editing.ts";
import { pressAt, release } from "./gestures.ts";
import { element, everyKind, file } from "./sample.ts";
import { piecesAt, piecesOf } from "./selection.ts";
import { type Changes, finishing, fit, type NewText, rewrite, save, touchesText, withWriting, type Writing, writeAt } from "./texts.ts";

const font = readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"));
const engine = createEngine(await CanvasKitInit(), new Uint8Array(font).buffer, async () => undefined);

const pageOf = (document: Contents) => document.pages![0]!;
const under = (document: Contents, x: number, y: number) => piecesAt(piecesOf(document, pageOf(document)), { x, y });
const place = (document: Contents, x: number, y: number) => writeAt(document, pageOf(document), under(document, x, y), { x, y });
const nodeOf = (document: Contents, id: string) => textsIn(resolve(document, pageOf(document))).find((node) => node.id === id)!;
const open = (document: Contents, id: string) => rewrite(document, pageOf(document), nodeOf(document, id))!;
const at = (document: Contents, id: string) => {
  const { x, y } = nodeOf(document, id);
  return { x, y };
};

function openFile(document: Contents) {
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
  return {
    sent,
    now: () => now.document,
    elsewhere: (change: (document: Contents) => Contents) => set("ほか", change(now.document)),
    without,
    write: (writing: Writing) =>
      save(engine, now, writing, {
        create: async (_, text) => set("作る", create(now.document, text)),
        change: async (_, changes) => set("変える", apply(now.document, changes)),
        remove: async (_, [id]) => set("消す", without(now.document, id!)),
      }),
  };
}

const wordsIn = (document: Contents) => document.pages!.flatMap((page) => textsIn(resolve(document, page))).map(({ text }) => text);

test("文字のツールで押すと、押した高さを行の中央にして、その場所から文字を書き始める", () => {
  const document = everyKind();
  const pressed = pressAt("text", { x: 350, y: 50 }, piecesOf(document, pageOf(document)), [], false);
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

test("書いている途中の文字は、置く場所に、打った文字の大きさで見せる", () => {
  const document = everyKind();
  const writing = { ...place(document, 280, 280), text: "あいう\nえ" };
  const { x, y, width, height, text } = nodeOf(withWriting(engine, document, writing), writing.id);
  assert.deepEqual({ x, y, width, height, text }, { x: 280, y: 268, width: 48, height: 48, text: "あいう\nえ" });
  assert.equal(document.elements![writing.id], undefined, "文書は変えない");
  const again = withWriting(engine, document, { ...open(document, "label"), text: "あいうえおかきく" });
  assert.deepEqual([nodeOf(again, "label").width, nodeOf(again, "label").height > 40], [60, true], "固定幅は、幅を変えずに高さだけを変える");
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
  const finish = (text: string) => finishing(open(everyKind(), "label"), () => text, async ({ text }) => void sent.push(text))();
  assert.equal(finish("注文"), undefined);
  finish("注文する");
  assert.deepEqual(sent, ["注文する"]);
});

const textarea = { matches: (selector: string) => selector.includes("textarea") };

test("書いている途中に何が起きても、打った文字が文書に残る", async () => {
  type Opened = ReturnType<typeof openFile>;
  const events: { [event: string]: { does: (now: { edits: ReturnType<typeof editing>; leave: () => void; opened: Opened }) => unknown; sent: string[] } } = {
    "⌘S": { does: ({ edits }) => edits.save(async () => {}), sent: ["変える"] },
    "⌘Z": { does: () => assert.equal(undoTarget("undo", textarea), "text"), sent: ["変える"] },
    "⇧⌘Z": { does: () => assert.equal(undoTarget("redo", textarea), "text"), sent: ["変える"] },
    "別名で保存": { does: ({ edits }) => edits.confirm(), sent: ["変える"] },
    "終了": { does: ({ edits }) => edits.confirm(), sent: ["変える"] },
    "ファイル一覧へ戻る": { does: ({ leave }) => leave(), sent: ["変える"] },
    "別のファイルを開く": { does: ({ leave }) => leave(), sent: ["変える"] },
    "要素が消える": { does: ({ opened }) => opened.elsewhere((document) => opened.without(document, "label")), sent: ["ほか", "作る"] },
    "要素が親ごと消える": {
      does: ({ opened }) => opened.elsewhere((document) => opened.without(opened.without(opened.without(document, "label"), "group"), "screen")),
      sent: ["ほか", "作る"],
    },
    "ページが替わる": {
      does: ({ opened }) => opened.elsewhere((document) => ({ ...document, pages: [{ id: "other", mode: "", children: null }, ...document.pages!] })),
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
    const edits = editing(async () => {});
    const { hold, confirm: leave } = edits.draft();
    const writing = open(opened.now(), "label");
    hold(finishing(writing, () => "打った文字", (writing) => edits.edit(() => opened.write(writing))), () => {});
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
  assert.deepEqual(await change(true, { fontSize: 32 }), [96, 24, true]);
  assert.deepEqual(await change(true, { lineHeight: 30 }), [48, 30, true]);
  assert.deepEqual(await change(true, { width: 32 }), [32, 48, false]);
  assert.deepEqual(await change(true, { width: 48 }), [48, 24, true], "幅が変わらない");
  assert.deepEqual(await change(false, { height: 200 }), [48, 24, false], "高さは中身で決まる");
  assert.deepEqual(await change(false, { autoWidth: true }), [48, 24, true]);
  assert.deepEqual(await change(true, { align: "right", font: "Sample" }), [48, 24, true]);
});

test("文字の上の辺は動かさない。位置だけを変えるなら、大きさを計算しない", async () => {
  const document = everyKind();
  const changes = await fit(engine, document, { label: { y: 0, height: 30, x: 5, width: 40 }, shape: { width: 9 } });
  assert.deepEqual([changes.label!.y, changes.label!.x, changes.label!.width, changes.shape], [undefined, 5, 40, { width: 9 }]);
  assert.deepEqual(await fit(engine, document, { label: { x: 1, y: 2 } }), { label: { x: 1, y: 2 } });
  assert.equal(touchesText(document, { label: { x: 1 }, shape: { width: 1 } }), false);
  assert.equal(touchesText(document, { label: { fontSize: 1 } }), true);
});
