import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element, Vertex } from "../../render/document.ts";
import { createPictures } from "../../render/images.ts";
import { laidOut } from "../../render/layout.ts";
import { createEngine, createPainter } from "../../render/painter.ts";
import { drawPixels } from "../../render/pixels.ts";
import { around, grown, type Point, type Rect, resolve } from "../../render/scene.ts";
import { color, element, everyValue, file, layout, SIZES } from "./sample.ts";
import { elementAt, piecesOf } from "./selection.ts";

type View = Rect & { scale: number };

const PIXELS = 16000;
// 細かく描き、16 画素に 1 つだけを、行ごとに横へずらして調べる。
const SPARSE = 16;
const LONGEST = 200;
const MARGIN = 3;

const CK = await CanvasKitInit();
const engine = createEngine(CK, new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer, async () => undefined);
const painter = createPainter(engine, createPictures(engine.decode));

const show = (document: Contents) => painter.show(resolve(document, document.pages![0]!))!;

function draw(painted: Uint8Array, document: Contents, view: View) {
  show(document);
  const pixels = drawPixels(CK, view, (canvas) => painter.draw(canvas, CK.TRANSPARENT, view, view.scale, view));
  for (let i = 0; i < painted.length; i++) painted[i] = Math.max(painted[i]!, pixels[i * 4 + 3]!);
}

// 0.3 と 0.4 画素ずらすのは、画素の中心を、幅のない角や軸の真上に置かないためである。
function viewOf({ x, y, width, height }: Rect): View {
  const scale = Math.min(Math.sqrt(PIXELS / (width * height)), LONGEST / Math.max(width, height, 1));
  const pixels = (length: number) => Math.ceil(length * scale) + MARGIN * 2;
  return { x: x - (MARGIN - 0.3) / scale, y: y - (MARGIN - 0.4) / scale, scale, width: pixels(width), height: pixels(height) };
}

const combined = (values: { [item: string]: unknown[] }) =>
  Object.entries(values).reduce<{ [item: string]: any }[]>((made, [item, all]) => made.flatMap((one) => all.map((value) => ({ ...one, [item]: value }))), [{}]);

// 描いていなくても押してよい所は、塗りのない図形と閉じたパスの輪郭の内側と、文字の枠の中だけである。どちらも、塗って描いた画素で決める。
function insideOf(kind: string, shape: { [item: string]: any }): Partial<Element> | undefined {
  const filled = { fill: { direct: color(1) }, opacity: 100 };
  if (kind === "text") return { frame: { mode: "", ...filled } };
  if (kind === "path" && !shape.closed && !shape.fill) return undefined;
  return "fill" in shape ? { [kind]: { ...shape, ...filled, stroke: undefined } } : undefined;
}

// 1 画素のずれは、縁の丸めとみなす。
const isLikeNeighbors = (painted: Uint8Array, i: number, width: number) =>
  [i - width, i, i + width].every((middle) => [middle - 1, middle, middle + 1].every((near) => painted[near] === painted[i]));

const isBetween = (painted: Uint8Array, i: number, width: number) => {
  const start = i - (i % width);
  return painted.subarray(start, i).some(Boolean) && painted.subarray(i, start + width).some(Boolean);
};

// 幅が線の太さより狭い、開いた曲線では、CanvasKit が、急な曲がりの内側を、線の太さのとおりに描かない（docs/design/canvas/editing.md の「選ぶ」）。
const bendsSharply = (kind: string, shape: { [item: string]: any }, width: number) =>
  kind === "path" && !shape.closed && shape.points.some((at: Vertex) => at.before || at.after) && shape.stroke?.width > width;

const alone = (box: Rect, more: Partial<Element>) => file({ a: element(box.x, box.y, box.width, box.height, more) }, ["a"]);

function listed({ x, y, width, height }: Rect, more: Partial<Element>) {
  const set = { mode: "", layout: layout("vertical", [y, 0, 0, x], 0) };
  const [oldAt, oldSize] = [900, 1];
  const a = more.text ? element(oldAt, oldAt, width, height, more) : element(oldAt, oldAt, oldSize, oldSize, { ...more, widthBy: "fill", heightBy: "fill" });
  return laidOut(file({ list: element(0, 0, x + width, y + height, { frame: set, children: ["a"] }), a }, ["list"]));
}

function compare(kind: string, shape: { [item: string]: any }, box: Rect, placed: typeof alone) {
  const document = placed(box, { [kind]: shape });
  const view = viewOf(around([grown(box, shape.stroke), show(document)])!);
  const inside = insideOf(kind, shape);
  const painted = new Uint8Array(view.width * view.height);
  // 枠からはみ出した文字は数えない（#26）。文字の値は、比べる所を変えない。
  if (kind !== "text") draw(painted, document, view);
  if (inside) draw(painted, placed(box, inside), view);
  // 線が図形の幅か高さより太いと、CanvasKit は、楕円と角丸の真ん中に穴をあけて描く。この穴だけは、間違いとして数えない。
  const isHole = (i: number) => shape.stroke?.width > Math.min(box.width, box.height) && isBetween(painted, i, view.width);
  const pieces = piecesOf(document, document.pages![0]);
  const found = { painted: 0, empty: 0, missed: [] as Point[], extra: [] as Point[] };
  const check = (column: number, row: number) => {
    const i = row * view.width + column;
    if (!isLikeNeighbors(painted, i, view.width)) return;
    const at = { x: view.x + (column + 0.5) / view.scale, y: view.y + (row + 0.5) / view.scale };
    // 直線は、画面の上で 4 ポイント離れていても押せる。倍率を無限大にすると、この余裕だけがなくなる。
    const pressed = elementAt(pieces, at, Infinity) === "a";
    painted[i] ? found.painted++ : found.empty++;
    if (painted[i] && !pressed) found.missed.push(at);
    if (!painted[i] && pressed && !isHole(i)) found.extra.push(at);
  };
  for (let row = 0; row < view.height; row++) {
    for (let column = (row * 3) % SPARSE; column < view.width; column += SPARSE) check(column, row);
  }
  return found;
}

test("描いた所と輪郭の内側だけを押せる。どの種類も、大きさが 0 のものから細長いものまで比べる", () => {
  const wrong: string[] = [];
  const say = (what: string, points: Point[]) => (points.length > 0 ? `${what}画素が ${points.length} 個（例: x ${points[0]!.x.toFixed(2)}、y ${points[0]!.y.toFixed(2)}）` : []);
  for (const [kind, values] of Object.entries(everyValue)) {
    const checked = { painted: 0, empty: 0 };
    for (const width of SIZES) {
      for (const height of SIZES) {
        for (const shape of combined(values)) {
          if (bendsSharply(kind, shape, width)) continue;
          const inList = width === 40 && height === 15;
          for (const [where, placed] of [["", alone], ...(inList ? [["自動配置の中の", listed] as const] : [])] as const) {
            const { painted, empty, missed, extra } = compare(kind, shape, { x: 10, y: 20, width, height }, placed);
            checked.painted += painted;
            checked.empty += empty;
            const differences = [say("描いたのに押せない", missed), say("描いていないのに押せる", extra)].flat();
            if (differences.length > 0) wrong.push(`${where}${kind}、x 10、y 20、幅 ${width}、高さ ${height}、${JSON.stringify(shape, (_, value) => value?.a ?? value)}: ${differences.join("、")}`);
          }
        }
      }
    }
    assert.ok(checked.painted > 0 && checked.empty > 0, `${kind} で、描いた所か、描いていない所を比べていない。直し方: frontend/editor/tools/sample.ts の everyValue に、見える値を足す`);
  }
  assert.equal(
    wrong.length,
    0,
    `描いた所と押せる所が違う見本が ${wrong.length} 個ある。` +
      "直し方: frontend/editor/tools/selection.ts の covers を、frontend/render/painter.ts が描く形に合わせる。描いた形が docs/design/canvas/drawing.md と違うなら、painter.ts を直す。見本を減らしたり、比べる所を狭めたりして通さない\n" +
      wrong.slice(0, 20).join("\n"),
  );
});
