import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { createEngine, createPainter } from "../../render/painter.ts";
import { drawPixels } from "../../render/pixels.ts";
import { around, grown, type Point, type Rect, resolve } from "../../render/scene.ts";
import { color, element, everyValue, file, SIZES } from "./sample.ts";
import { elementAt, piecesOf } from "./selection.ts";

type View = Rect & { scale: number };

const PIXELS = 1000;
const LONGEST = 200;
const MARGIN = 3;
const [EMPTY, EDGE, FULL] = [0, 1, 2];

const CK = await CanvasKitInit();
const painter = createPainter(createEngine(CK, new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer));

const show = (document: Contents) => painter.show(resolve(document, document.pages![0]!))!;

function draw(document: Contents, view: View, opacity = 100): Uint8Array {
  show(document);
  const pixels = drawPixels(CK, view, (canvas) => painter.draw(canvas, CK.TRANSPARENT, view, view.scale, view));
  const full = Math.max(1, Math.floor((255 * opacity) / 100) - 1);
  const levels = new Uint8Array(view.width * view.height);
  for (let i = 0; i < levels.length; i++) levels[i] = pixels[i * 4 + 3]! >= full ? FULL : pixels[i * 4 + 3]! > 0 ? EDGE : EMPTY;
  return levels;
}

// 0.3 と 0.4 画素ずらすのは、画素の中心を、幅のない角や軸の真上に置かないためである。
function viewOf({ x, y, width, height }: Rect): View {
  const scale = Math.min(Math.sqrt(PIXELS / (width * height)), LONGEST / Math.max(width, height, 1));
  const pixels = (length: number) => Math.ceil(length * scale) + MARGIN * 2;
  return { x: x - (MARGIN - 0.3) / scale, y: y - (MARGIN - 0.4) / scale, scale, width: pixels(width), height: pixels(height) };
}

const combined = (values: { [item: string]: unknown[] }) =>
  Object.entries(values).reduce<{ [item: string]: any }[]>((made, [item, all]) => made.flatMap((one) => all.map((value) => ({ ...one, [item]: value }))), [{}]);

// 描いていなくても押してよい所は、塗りのない図形の輪郭の内側と、文字の枠の中だけである。どちらも、塗って描いた画素で決める。
function insideOf(kind: string, shape: { [item: string]: any }): Partial<Element> | undefined {
  const filled = { fill: { direct: color(1) }, opacity: 100 };
  if (kind === "text") return { frame: { mode: "", ...filled } };
  return "fill" in shape ? { [kind]: { ...shape, ...filled, stroke: undefined } } : undefined;
}

// 1 画素のずれは、縁の丸めとみなす。
const isEmpty = (painted: Uint8Array, i: number, width: number) =>
  [i - width, i, i + width].every((middle) => [middle - 1, middle, middle + 1].every((near) => !painted[near]));

const isBetween = (painted: Uint8Array, i: number, width: number) => {
  const start = i - (i % width);
  return painted.subarray(start, i).some(Boolean) && painted.subarray(i, start + width).some(Boolean);
};

function compare(kind: string, shape: { [item: string]: any }, box: Rect) {
  const alone = (more: Partial<Element>) => file({ a: element(box.x, box.y, box.width, box.height, more) }, ["a"]);
  const document = alone({ [kind]: shape });
  const view = viewOf(around([grown(box, shape.stroke), show(document)])!);
  const inside = insideOf(kind, shape);
  const images = [...(kind === "text" ? [] : [draw(document, view, shape.opacity)]), ...(inside ? [draw(alone(inside), view)] : [])];
  const painted = images.reduce((one, other) => one.map((level, i) => Math.max(level, other[i]!)));
  // 線が図形の幅か高さより太いと、CanvasKit は、楕円と角丸の真ん中に穴をあけて描く。この穴だけは、間違いとして数えない。
  const isHole = (i: number) => shape.stroke?.width > Math.min(box.width, box.height) && isBetween(painted, i, view.width);
  const pieces = piecesOf(document, document.pages![0]);
  const found = { pressed: 0, empty: 0, missed: [] as Point[], extra: [] as Point[] };
  painted.forEach((level, i) => {
    const empty = level === EMPTY && isEmpty(painted, i, view.width);
    if (level !== FULL && !empty) return;
    const at = { x: view.x + ((i % view.width) + 0.5) / view.scale, y: view.y + (Math.floor(i / view.width) + 0.5) / view.scale };
    // 直線は、画面の上で 4 ポイント離れていても押せる。倍率を無限大にすると、この余裕だけがなくなる。
    const pressed = elementAt(pieces, at, Infinity) !== undefined;
    if (!empty) pressed ? found.pressed++ : found.missed.push(at);
    else if (!pressed) found.empty++;
    else if (!isHole(i)) found.extra.push(at);
  });
  return found;
}

test("描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる", () => {
  const wrong: string[] = [];
  const say = (what: string, points: Point[]) => (points.length > 0 ? `${what}画素が ${points.length} 個（例: x ${points[0]!.x.toFixed(2)}、y ${points[0]!.y.toFixed(2)}）` : []);
  for (const [kind, values] of Object.entries(everyValue)) {
    const checked = { pressed: 0, empty: 0 };
    for (const width of SIZES) {
      for (const height of SIZES) {
        for (const shape of combined(values)) {
          const { pressed, empty, missed, extra } = compare(kind, shape, { x: 10, y: 20, width, height });
          checked.pressed += pressed;
          checked.empty += empty;
          const differences = [say("描いたのに押せない", missed), say("描いていないのに押せる", extra)].flat();
          if (differences.length > 0) wrong.push(`${kind}、x 10、y 20、幅 ${width}、高さ ${height}、${JSON.stringify(shape, (_, value) => value?.a ?? value)}: ${differences.join("、")}`);
        }
      }
    }
    assert.ok(checked.pressed > 0 && checked.empty > 0, `${kind} で、描いた所か、描いていない所を比べていない。直し方: frontend/editor/tools/sample.ts の everyValue に、見える値を足す`);
  }
  assert.equal(
    wrong.length,
    0,
    `描いた所と押せる所が違う見本が ${wrong.length} 個ある。` +
      "直し方: frontend/editor/tools/selection.ts の covers を、frontend/render/painter.ts が描く形に合わせる。描いた形が docs/design/canvas/drawing.md と違うなら、painter.ts を直す。見本を減らしたり、比べる所を狭めたりして通さない\n" +
      wrong.slice(0, 20).join("\n"),
  );
});
