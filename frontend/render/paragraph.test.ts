import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import { createEngine } from "./painter.ts";
import { layOut, type Letters, linesOf, sizeOf } from "./paragraph.ts";

const font = readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"));
const engine = createEngine(await CanvasKitInit(), new Uint8Array(font).buffer, async () => undefined);

const letters = (text: string, more: Partial<Letters> = {}): Letters => ({ text, font: "", fontSize: 20, lineHeight: 30, align: "", autoWidth: false, ...more });
const lay = (text: string, width: number, more: Partial<Letters> = {}) => {
  const paragraph = layOut(engine, letters(text, more), width);
  const lines = paragraph.getLineMetrics().map(({ startIndex, endIndex, left, width }) => ({ text: text.slice(startIndex, endIndex), left: Math.round(left), width: Math.round(width) }));
  paragraph.delete();
  return lines;
};
const size = (text: string, width: number, more: Partial<Letters> = {}) => sizeOf(engine, letters(text, more), width);
const at = (text: string, width: number, more: Partial<Letters> = {}) => linesOf(engine, layOut(engine, letters(text, more), width), text);
const place = (at: number, upstream = false) => ({ at, upstream });
const spot = (lines: ReturnType<typeof at>, at: number, upstream = false) => {
  const { x, y, line } = lines.caret(place(at, upstream));
  return [Math.round(x), Math.round(y), line];
};

test("固定幅では幅で折り返し、改行した所でも行を分ける", () => {
  assert.deepEqual(lay("あいうえお", 60).map(({ text }) => text), ["あいう", "えお"]);
  assert.deepEqual(lay("あい\nう", 60).map(({ text }) => text), ["あい", "う"]);
  assert.deepEqual(size("あいうえお", 60), { width: 60, height: 60 });
});

test("自動幅では、改行した所だけで行を分け、いちばん長い行の幅になる", () => {
  assert.deepEqual(lay("あいうえお\nか", 60, { autoWidth: true }).map(({ text }) => text), ["あいうえお", "か"]);
  assert.deepEqual(size("あいうえお\nか", 60, { autoWidth: true }), { width: 100, height: 60 });
});

test("高さは、行の数と行間の積になる。行間がなければ書体の高さで並べる", () => {
  for (const [text, lines] of [["", 1], ["あ", 1], ["あ\n", 2], ["\n\n", 3], ["あgÅ\nい", 2]] as const)
    assert.equal(size(text, 200, { lineHeight: 37 }).height, lines * 37, JSON.stringify(text));
  assert.equal(size("あ", 200, { lineHeight: undefined }).height, 29);
});

test("左、中央、右にそろえる", () => {
  const left = (align: Letters["align"]) => lay("あい", 100, { align })[0]!.left;
  assert.deepEqual([left(""), left("center"), left("right")], [0, 30, 60]);
  assert.deepEqual(lay("あいう\nえ", 0, { align: "right", autoWidth: true }).map(({ left }) => left), [0, 40]);
});

test("行の始まりの小さい仮名と長音は、前の行に送らない", () => {
  assert.deepEqual(lay("あいうー", 60).map(({ text }) => text), ["あいう", "ー"]);
  assert.deepEqual(lay("あいうっ", 60).map(({ text }) => text), ["あいう", "っ"]);
});

test("大きさか行間が 0 でも、止まらずに並べる", () => {
  assert.equal(size("あ", 60, { fontSize: 0 }).width, 60);
  assert.equal(size("あ", 60, { lineHeight: 0 }).height, 0);
  assert.equal(size("あ", 60, { fontSize: 0, lineHeight: 0 }).width, 60);
});

test("カーソルは、文字の間、折り返した所の両側、改行の後ろ、空の文字に置ける", () => {
  const wrapped = at("あいうえお", 60);
  assert.deepEqual([spot(wrapped, 0), spot(wrapped, 2), spot(wrapped, 5)], [[0, 0, 0], [40, 0, 0], [40, 30, 1]]);
  assert.deepEqual([spot(wrapped, 3), spot(wrapped, 3, true)], [[0, 30, 1], [60, 0, 0]], "折り返した所");
  const broken = at("あ\n\n", 60);
  assert.deepEqual([spot(broken, 1), spot(broken, 2), spot(broken, 3)], [[20, 0, 0], [0, 30, 1], [0, 60, 2]], "改行の後ろ");
  assert.deepEqual(spot(at("", 60), 0), [0, 0, 0], "空");
  assert.deepEqual(spot(at("あ\n", 100, { align: "center" }), 2), [50, 30, 1], "中央にそろえた空の行");
});

test("行の両端は、折り返した行では折り返す前の側になる", () => {
  const lines = at("あいうえ\nお", 60);
  assert.deepEqual(lines.edges(0), { start: place(0), end: place(3, true) });
  assert.deepEqual(lines.edges(1), { start: place(3), end: place(4) });
  assert.deepEqual(lines.edges(2), { start: place(5), end: place(6) });
  assert.equal(lines.last, 2);
  const ended = at("あ\nいう\n", 60);
  assert.deepEqual([0, 1, 2].map((line) => ended.edges(line).end), [place(1), place(4), place(5)], "最後が改行の文字");
});

test("押した位置にいちばん近い文字の間を返す", () => {
  const lines = at("あいうえお", 60);
  assert.equal(lines.placeAt({ x: 22, y: 10 }).at, 1);
  assert.equal(lines.placeAt({ x: 22, y: 45 }).at, 4);
  assert.deepEqual(lines.placeAt({ x: 200, y: 10 }), place(3, true));
  assert.equal(lines.placeAt({ x: 200, y: 500 }).at, 5);
});

test("選んだ範囲は、行ごとの四角になる", () => {
  const rounded = at("あいうえお", 60).boxes(1, 4).map(({ x, y, width, height }) => [x, y, width, height].map(Math.round));
  assert.deepEqual(rounded, [[20, 0, 40, 30], [0, 30, 20, 30]]);
});
