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
let decoding = 0;
const decoded: string[] = [];
const engine = createEngine(CK, new Uint8Array(font).buffer, async () => undefined, async (source, size) => {
  assert.equal(++decoding, 1, "2 枚を同時に復号した");
  await new Promise((done) => setTimeout(done, 5));
  decoding--;
  decoded.push(source);
  const color = source.includes("red") ? [255, 0, 0, 255] : [0, 0, 255, 255];
  const info = { ...size, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
  return CK.MakeImage(info, new Uint8Array(size.width * size.height * 4).map((_, i) => color[i % 4]!), size.width * 4)!;
});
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

const photo = (asset: string, x: number): Element => ({
  ...square(x, 0),
  rectangle: null,
  image: { asset, type: "png", file: "", width: 8000, height: 8000 },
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

const draw = (elements: { [id: string]: Element }, box = BOX, wanted = () => true) => drawThumbnail(engine, snapshotOf(elements), box, wanted);

test("一覧の見た目は、最初のページの全体を、枠に収まる大きさに縮めて描く", async () => {
  const { width, height, pixels } = (await draw({ left: square(1000, 255), right: square(1600, 0) }))!;
  const at = (x: number, y: number) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

  assert.deepEqual([width, height], [100, 40]);
  assert.deepEqual([at(20, 20), at(50, 20), at(80, 20)], [[255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 255, 255]]);
});

test("一覧の見た目には、置いた部品と一緒に、原本も描く", async () => {
  const { document } = snapshotOf({ placed: { ...square(0, 0), rectangle: null, instance: { component: "card", choice: null, texts: null } }, root: { ...square(600, 0), rectangle: null, group: {}, children: ["mark"] } });
  const whole = { ...document, elements: { ...document.elements, mark: square(0, 255) }, components: { card: [{ choice: null, root: "root" }] } };
  const { width, height, pixels } = (await drawThumbnail(engine, { document: whole, revision: 0 }, BOX, () => true))!;
  const at = (x: number, y: number) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
  assert.deepEqual([width, height], [100, 40]);
  assert.deepEqual([at(20, 20), at(50, 20), at(80, 20)], [[255, 0, 0, 255], [0, 0, 0, 0], [255, 0, 0, 255]]);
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
  const { width, height } = (await drawThumbnail(engine, { document: { ...document, elements: { card, top: { ...square(0, 255), height: 40 }, words } }, revision: 0 }, BOX, () => true))!;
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
  const drawIn = (font: string) => drawThumbnail(engine, snapshotOf({ label: { ...label, text: { ...text, font } } }), BOX, () => !closed);
  assert.ok(await drawIn("Sample"));
  assert.deepEqual(read, ["Sample"]);
  assert.equal(await drawIn("Closing"), undefined, "読み込む間に一覧を離れた");
  assert.equal(await drawIn("Unread"), undefined);
  assert.deepEqual(read, ["Sample", "Closing"], "一覧を離れた後は、書体を読み込まない");
});

test("一覧の見た目を何枚描いても、使うメモリが増えない", async () => {
  const whole = { width: 1000, height: 1000 };
  const large = () => draw({ one: { ...square(0, 255), ...whole }, two: { ...photo("red", 0), ...whole } }, whole);
  const memory = () => (engine.CK as unknown as { HEAPU8: Uint8Array }).HEAPU8.length;
  await large();
  const before = memory();
  for (let i = 0; i < 40; i++) await large();

  assert.equal(memory(), before);
});

test("一覧の見た目には、画像がそろってから描いた絵を使う。画像の復号は 1 枚ずつ行う", async () => {
  const colors = async (left: string, right: string) => {
    const { width, pixels } = (await draw({ left: photo(left, 1000), right: photo(right, 1600) }))!;
    return [20, 80].map((x) => [...pixels.subarray((20 * width + x) * 4, (20 * width + x) * 4 + 4)]);
  };
  const [red, blue] = [[255, 0, 0, 255], [0, 0, 255, 255]];

  assert.deepEqual(await Promise.all([colors("red", "blue"), colors("blue", "red")]), [[red, blue], [blue, red]]);
});

test("順番を待つ間に要らなくなった一覧の見た目は、画像を復号せずに飛ばす", async () => {
  decoded.length = 0;
  let wanted = true;
  const first = draw({ one: photo("red", 0) });
  const second = draw({ two: photo("blue", 0) }, BOX, () => wanted);
  wanted = false;
  assert.ok(await first);
  assert.equal(await second, undefined);
  assert.deepEqual(decoded.map((source) => new URLSearchParams(source.split("?")[1]).get("asset")), ["red"]);
});
