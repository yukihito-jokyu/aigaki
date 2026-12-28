import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element, Snapshot } from "./document.ts";
import { createEngine } from "./painter.ts";
import { drawThumbnail } from "./thumbnail.ts";

const font = readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"));
const CK = await CanvasKitInit();
const engine = createEngine(CK, new Uint8Array(font).buffer, async () => undefined);
const BOX = { width: 100, height: 50 };

const square = (x: number, r: number): Element => ({
  x,
  y: -500,
  width: 400,
  height: 400,
  hidden: false,
  children: null,
  rectangle: { fill: { direct: { r, g: 0, b: 255 - r, a: 255 } }, cornerRadius: { direct: 0 } },
});

const snapshotOf = (elements: { [id: string]: Element }): Snapshot => {
  const document: Contents = {
    id: "file",
    name: "見本",
    mode: "light",
    pages: [
      { id: "first", name: "", mode: "", children: Object.keys(elements) },
      { id: "second", name: "", mode: "", children: null },
    ],
    elements,
    components: null,
    colors: null,
    numbers: null,
  };
  return { document, revision: 0 };
};

const draw = (elements: { [id: string]: Element }, box = BOX) => drawThumbnail(engine, snapshotOf(elements), box, () => false);

test("一覧の見た目は、最初のページの全体を、枠に収まる大きさに縮めて描く", async () => {
  const { width, height, pixels } = (await draw({ left: square(1000, 255), right: square(1600, 0) }))!;
  const at = (x: number, y: number) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

  assert.deepEqual([width, height], [100, 40]);
  assert.deepEqual([at(20, 20), at(50, 20), at(80, 20)], [[255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 255, 255]]);
});

test("縦長のデザインも、一覧の見た目の枠に収まる大きさに縮めて描く", async () => {
  const { width, height } = (await draw({ tall: { ...square(0, 255), height: 800 } }))!;

  assert.deepEqual([width, height], [25, 50]);
});

test("一覧の見た目は、自動配置で並べた後の大きさで描く", async () => {
  const none = { direct: 0 };
  const card: Element = { ...square(0, 0), rectangle: null, heightBy: "hug", children: ["top", "words"], frame: { mode: "", layout: { direction: "vertical", padding: { top: none, right: none, bottom: none, left: none }, gap: { direct: 100 }, rowGap: none } } };
  const text = { text: "あ", role: "", color: { direct: { r: 0, g: 0, b: 0, a: 255 } }, fontSize: { direct: 50 }, font: "", lineHeight: { direct: 60 }, align: "", autoWidth: false };
  const words: Element = { ...square(0, 0), rectangle: null, widthBy: "fill", text };
  const { document } = snapshotOf({ card });
  const { width, height } = (await drawThumbnail(engine, { document: { ...document, elements: { card, top: { ...square(0, 255), height: 40 }, words } }, revision: 0 }, BOX, () => false))!;
  assert.deepEqual([width, height], [100, 50]);
});

test("小さいデザインは、一覧の見た目で引き伸ばさない", async () => {
  const small = (await draw({ one: { ...square(0, 255), width: 20, height: 10 } }))!;

  assert.deepEqual([small.width, small.height], [20, 10]);
});

test("何も置いていないファイルの見た目は、空にする", async () => {
  assert.equal(await draw({}), undefined);
});

test("一覧の見た目は、文字の書体を読み込んでから描く。一覧を離れたら、書体の読み込みも描画も始めない", async () => {
  const read: string[] = [];
  let closed = false;
  const engine = createEngine(CK, new Uint8Array(font).buffer, async (name) => {
    read.push(name);
    closed = name === "Closing";
    return undefined;
  });
  const text = { text: "文字", role: "", font: "Sample", color: { direct: { r: 0, g: 0, b: 0, a: 255 } }, fontSize: { direct: 16 }, align: "", autoWidth: false };
  const { rectangle: _, ...label } = square(0, 0);
  const drawIn = (font: string) => drawThumbnail(engine, snapshotOf({ label: { ...label, text: { ...text, font } } }), BOX, () => closed);
  const drawn = drawIn("Sample");
  assert.deepEqual(read, ["Sample"]);
  assert.ok(await drawn);
  assert.equal(await drawIn("Closing"), undefined, "読み込む間に一覧を離れた");
  assert.equal(await drawIn("Unread"), undefined);
  assert.deepEqual(read, ["Sample", "Closing"], "一覧を離れた後は、書体を読み込まない");
});

test("一覧の見た目を何枚描いても、使うメモリが増えない", async () => {
  const large = () => draw({ one: { ...square(0, 255), width: 1000, height: 1000 } }, { width: 1000, height: 1000 });
  const memory = () => (engine.CK as unknown as { HEAPU8: Uint8Array }).HEAPU8.length;
  await large();
  const before = memory();
  for (let i = 0; i < 40; i++) await large();

  assert.equal(memory(), before);
});
