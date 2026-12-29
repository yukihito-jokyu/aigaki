import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { createEngine } from "../../render/painter.ts";
import { checkingOnce, choosable, fontsIn, placesOf, replaced, saveReplaced } from "./missing.ts";
import { color, element, file } from "./sample.ts";
import { type Changes, Unfit } from "./texts.ts";

const bundled = new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer;
const engine = createEngine(await CanvasKitInit(), bundled, async () => bundled);

const letters = (font: string, more: Partial<Element> = {}) =>
  element(0, 0, 40, 24, { text: { text: "文字", role: "", color: { direct: color(1) }, fontSize: { direct: 16 }, font, align: "", autoWidth: true }, ...more });

const everyPlace = (): Contents =>
  file(
    {
      screen: element(0, 0, 200, 200, { frame: { mode: "" }, children: ["shown", "bold", "plain", "group", "placed", "again"] }),
      shown: letters("Gone-Regular"),
      bold: letters("Gone-Bold", { locked: true }),
      plain: letters(""),
      group: element(0, 0, 0, 0, { group: {}, hidden: true, children: ["hidden"] }),
      hidden: letters("Gone-Regular"),
      placed: element(0, 0, 1, 1, { instance: { component: "button", choice: ["通常"], texts: null } }),
      again: element(0, 0, 1, 1, { instance: { component: "button", choice: ["通常"], texts: null } }),
      normal: element(0, 0, 0, 0, { group: {}, children: ["caption"] }),
      caption: letters("Gone-Regular"),
      disabled: element(0, 0, 0, 0, { group: {}, children: ["unplaced"] }),
      unplaced: letters("Unplaced"),
      locked: element(0, 0, 0, 0, { group: {}, locked: true, children: ["inside"] }),
      inside: letters("Gone-Regular"),
    },
    ["screen"],
    {
      pages: [
        { id: "page", name: "", mode: "", children: ["screen"] },
        { id: "other", name: "", mode: "", children: ["locked"] },
        { id: "normal", name: "ボタン", mode: "", children: ["caption"], component: "button" },
        { id: "disabled", name: "ボタン", mode: "", children: ["unplaced"], component: "button" },
      ],
      components: {
        button: [
          { choice: ["通常"], root: "normal" },
          { choice: ["無効"], root: "disabled" },
        ],
      },
    },
  );

test("文書が使う書体は、ほかのページ、非表示の要素、置いていない共通部品の原本からも集める。同梱の書体は入れない", () => {
  assert.deepEqual(fontsIn(everyPlace()), ["Gone-Regular", "Gone-Bold", "Unplaced"]);
});

test("使っている場所は、書体の指定を持つ文字を 1 つずつ数える。太さが違えば別に数え、共通部品は、置いた数によらず原本の文字だけを数える", () => {
  assert.deepEqual(placesOf(everyPlace(), ["Gone-Regular", "Gone-Bold", "Unplaced"]), [
    { font: "Gone-Regular", places: 4, locked: 1 },
    { font: "Gone-Bold", places: 1, locked: 1 },
    { font: "Unplaced", places: 1, locked: 0 },
  ]);
});

test("使っている場所がなくなった書体は、知らせに並べない。すべてなくなったら、知らせを閉じる", () => {
  const told: string[][] = [];
  const check = checkingOnce(async () => [], (fonts) => told.push(fonts));
  const missing = ["Gone", "Left"];
  const left = file({ only: letters("Left") }, ["only"]);
  check(left, missing);
  assert.deepEqual([placesOf(left, missing), told], [[{ font: "Left", places: 1, locked: 0 }], []]);
  check(file({}, []), missing);
  assert.deepEqual(told, [[]]);
});

test("使っている場所がすべてロック中の書体は、選び直せない", () => {
  const all = placesOf(everyPlace(), ["Gone-Regular", "Gone-Bold", "Unplaced"]);
  assert.deepEqual(all.filter(choosable).map(({ font }) => font), ["Gone-Regular", "Unplaced"]);
});

test("選び直した書体は、ほかのページ、非表示の要素、共通部品の原本でも変える。選び直していない書体と、自分か祖先がロック中の文字は変えない", () => {
  const document = everyPlace();
  document.pages![1]!.children!.push("elsewhere");
  document.elements!.elsewhere = letters("Gone-Regular");
  assert.deepEqual(replaced(document, { "Gone-Regular": "HiraginoSans-W3", "Gone-Bold": "HiraginoSans-W6" }), {
    shown: { font: "HiraginoSans-W3" },
    hidden: { font: "HiraginoSans-W3" },
    elsewhere: { font: "HiraginoSans-W3" },
    caption: { font: "HiraginoSans-W3" },
  });
  assert.deepEqual(replaced(document, { Unplaced: "" }), { unplaced: { font: "" } }, "同梱の書体も選べる");
});

test("選び直した書体が 2 つあっても、1 件の変更にまとめて送る", async () => {
  const sent: Changes[] = [];
  const change = async (_: number, changes: Changes) => sent.push(changes);
  await saveReplaced(engine, async () => ({ document: everyPlace(), revision: 1 }), { "Gone-Regular": "HiraginoSans-W3", Unplaced: "" }, change);
  assert.deepEqual(sent.map((changes) => Object.entries(changes).map(([id, { font }]) => [id, font])), [
    [["shown", "HiraginoSans-W3"], ["hidden", "HiraginoSans-W3"], ["caption", "HiraginoSans-W3"], ["unplaced", ""]],
  ]);
});

test("変えられる文字が残っていなければ、何も送らず、理由を返す", async () => {
  const sent: Changes[] = [];
  const change = async (_: number, changes: Changes) => sent.push(changes);
  for (const [gone, document] of Object.entries({ 消えた: file({}, []), ロック中: file({ only: letters("Gone", { locked: true }) }, ["only"]) })) {
    await assert.rejects(saveReplaced(engine, async () => ({ document, revision: 1 }), { Gone: "" }, change), Unfit, gone);
  }
  assert.deepEqual(sent, []);
});

test("ない書体は、最初の文書が届いたときに 1 回だけ調べる。後の文書で増えた書体は調べない", async () => {
  const asked: string[][] = [];
  const told: string[][] = [];
  const check = checkingOnce(async (fonts) => (asked.push(fonts), fonts.slice(0, 1)), (fonts) => told.push(fonts));
  check(undefined, []);
  check(file({ first: letters("First"), second: letters("Second") }, ["first", "second"]), []);
  check(file({ later: letters("Later") }, ["later"]), []);
  await new Promise((done) => setImmediate(done));
  assert.deepEqual([asked, told], [[["First", "Second"]], [["First"]]]);
});

test("ない書体が 1 つもないか、調べられなければ、知らせない", async () => {
  const told: string[][] = [];
  for (const find of [async () => [], () => Promise.reject(new Error("読み込めない"))]) checkingOnce(find, (fonts) => told.push(fonts))(everyPlace(), []);
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(told, []);
});
