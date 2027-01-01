import assert from "node:assert/strict";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import paper from "paper/dist/paper-core.js";
import { combined, type Combining, contoursOf } from "./combine.ts";
import type { Vertex } from "./document.ts";
import { encircles, extentOf, nearestOn, type PathShape } from "./path.ts";
import { cornersOf, type Node, type Rect } from "./scene.ts";

const CK = await CanvasKitInit();

type Handle = [number, number];

const HOWS: { [how in Combining]: (back: boolean, front: boolean) => boolean } = {
  unite: (back, front) => back || front,
  subtract: (back, front) => back && !front,
  intersect: (back, front) => back && front,
  exclude: (back, front) => back !== front,
};
const hows = Object.entries(HOWS) as [Combining, (typeof HOWS)[Combining]][];

const box = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const base = (at: Rect) => ({ ...at, id: "a", locked: false, opacity: 100 });
const rectangle = (x: number, y: number, width: number, height: number, radius = 0): Node => ({ ...base(box(x, y, width, height)), type: "rectangle", radius });
const ellipse = (x: number, y: number, width: number, height: number): Node => ({ ...base(box(x, y, width, height)), type: "ellipse" });
const polygon = (x: number, y: number, width: number, height: number, sides: number): Node => ({ ...base(box(x, y, width, height)), type: "polygon", corners: cornersOf(box(x, y, width, height), sides) });
const vertex = ([x, y, before, after]: [number, number, Handle?, Handle?]): Vertex => ({
  x, y, ...(before && { before: { x: before[0], y: before[1] } }), ...(after && { after: { x: after[0], y: after[1] } }), smooth: false,
});
const path = (...points: [number, number, Handle?, Handle?][]): Node => {
  const shape = { points: points.map(vertex), closed: true };
  return { ...base(extentOf(shape)), type: "path", ...shape };
};
const joined = (...nodes: Node[]): Node => ({ ...base(extentOf(nodes.flatMap(contoursOf))), type: "combined", contours: nodes.flatMap(contoursOf) });
const turned = (node: Node, degrees: number): Node => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return path(...contoursOf(node)[0]!.points.map(({ x, y }): [number, number] => [50 + (x - 50) * c - (y - 30) * s, 30 + (x - 50) * s + (y - 30) * c]));
};

const result = (how: Combining, back: Node, front: Node): PathShape[] => {
  const made = combined(how, back, front);
  if (!made) return [];
  const { x, y } = made.box;
  const moved = (at: { x: number; y: number }) => ({ x: at.x + x, y: at.y + y });
  return made.outline.map((points) => ({
    points: points.map((at) => ({ ...moved(at), ...(at.before && { before: moved(at.before) }), ...(at.after && { after: moved(at.after) }), smooth: at.smooth })),
    closed: true,
  }));
};

const square = rectangle(0, 0, 100, 100);
const drop = path([50, 0, undefined, [90, 40]], [80, 75, [92, 55], [68, 100]], [20, 75, [32, 100], [8, 55]]);
const backwards = path([25, 25], [25, 75], [75, 75], [75, 25]);
const ring = joined(square, backwards);
const star = path(...[0, 2, 4, 1, 3].map((i): [number, number] => [50 + 50 * Math.sin((i * 2 * Math.PI) / 5), 50 - 50 * Math.cos((i * 2 * Math.PI) / 5)]));
const eight = path([0, 0], [100, 100], [100, 0], [0, 100]);
const drawnByHand = path(...Array.from({ length: 500 }, (_, i): [number, number] => {
  const [angle, r] = [(2 * Math.PI * i) / 500, 40 + 6 * Math.sin((18 * Math.PI * i) / 500) + 2 * Math.sin((82 * Math.PI * i) / 500)];
  return [50 + r * Math.cos(angle), 50 + r * Math.sin(angle)];
}));
const loop = path([0, 0, undefined, [180, 100]], [100, 0, [-80, 100]]);

const PAIRS: { [name: string]: [Node, Node] } = {
  "ずれた長方形": [square, rectangle(50, 0, 100, 100)],
  "楕円どうし": [ellipse(60, 130, 220, 220), ellipse(200, 130, 220, 220)],
  "角丸の長方形と楕円": [rectangle(16, 16, 52, 52, 6), ellipse(44, 42, 52, 52)],
  "角丸の長方形どうし": [rectangle(0, 0, 100, 60, 20), rectangle(40, 20, 100, 60, 30)],
  "同じ枠の角丸と長方形": [rectangle(0, 0, 100, 100, 20), square],
  "同じ枠の楕円と長方形": [ellipse(0, 0, 100, 100), square],
  "回した長方形": [turned(rectangle(0, 0, 100, 60), 30), rectangle(40, 10, 80, 50)],
  "曲線のパスと楕円": [drop, ellipse(40, 40, 70, 40)],
  "穴のある形と長方形": [ring, rectangle(50, 10, 100, 80)],
  "穴のある形と、穴と同じ長方形": [ring, rectangle(25, 25, 50, 50)],
  "辺の一部が接する": [square, rectangle(100, 30, 50, 40)],
  "角だけが接する": [square, rectangle(100, 100, 50, 50)],
  "重ならない": [rectangle(0, 0, 50, 50), ellipse(200, 0, 50, 50)],
  "前面が背面の中": [square, ellipse(25, 25, 50, 50)],
  "背面が前面の中": [ellipse(25, 25, 50, 50), square],
  "中にあり、1 辺が重なる": [square, rectangle(0, 25, 50, 50)],
  "内側で接する楕円": [ellipse(0, 0, 100, 100), ellipse(0, 25, 50, 50)],
  "外側で接する楕円": [ellipse(0, 0, 100, 100), ellipse(100, 0, 100, 100)],
  "大きい図形に小さい図形": [rectangle(0, 0, 2000, 2000), ellipse(1990, 1000, 20, 20)],
  "原点から遠い": [rectangle(100016, 100016, 52, 52, 6), ellipse(100044, 100042, 52, 52)],
  "0.01 だけずれた楕円": [ellipse(0, 0, 100, 100), ellipse(0.01, 0, 100, 100)],
  "幅 0 の長方形": [square, rectangle(50, 0, 0, 100)],
  "自分と交わる星": [star, ellipse(30, 30, 60, 60)],
  "自分と交わる 8 の字": [eight, ellipse(25, 25, 50, 50)],
  "自分と交わる曲線": [loop, rectangle(-50, 30, 300, 100)],
  "60 角形と、同じ枠の楕円": [polygon(0, 0, 100, 100, 60), ellipse(0, 0, 100, 100)],
  "三角形と六角形": [polygon(0, 0, 100, 90, 3), polygon(30, 20, 100, 90, 6)],
  "鉛筆の形と楕円": [drawnByHand, ellipse(30, 0, 60, 100)],
};

test("横 0〜100 と横 50〜150 の図形は、結合で 0〜150、型抜きで 0〜50、交差で 50〜100、除外で 0〜50 と 100〜150 が残る", () => {
  const front = rectangle(50, 0, 100, 100);
  const left = (how: Combining) => result(how, square, front).map((contour) => extentOf(contour)).map(({ x, width }) => [x, x + width]).sort(([a], [b]) => a! - b!);
  assert.deepEqual([left("unite"), left("subtract"), left("intersect"), left("exclude")], [[[0, 150]], [[0, 50]], [[50, 100]], [[0, 50], [100, 150]]]);
  assert.deepEqual([combined("subtract", front, square)!.box, combined("exclude", square, front)!.box], [box(100, 0, 50, 100), box(0, 0, 150, 100)], "前後を入れ替えた型抜きと、2 つに分かれた除外の枠");
});

test("どの組も、残る所は、元の 2 つの内側と外側から決まる所と同じになる", () => {
  for (const [name, [back, front]] of Object.entries(PAIRS)) {
    const [first, second] = [contoursOf(back), contoursOf(front)];
    const around = extentOf([...first, ...second]);
    const every = [around, front.width * front.height > 0 && front.width < back.width ? front : back];
    const places = every.flatMap(({ x, y, width, height }) =>
      Array.from({ length: 16 * 16 }, (_, i) => ({ x: x - width * 0.05 + (((i % 16) + 0.41) / 16) * width * 1.1, y: y - height * 0.05 + ((Math.floor(i / 16) + 0.73) / 16) * height * 1.1 })),
    ).filter((at) => [...first, ...second].every((contour) => nearestOn(contour, at).distance > 0.05));
    assert.ok(places.length > 350, `${name} で比べる点が ${places.length} 個しかない`);
    for (const [how, holds] of hows) {
      const made = result(how, back, front);
      const wrong = places.filter((at) => encircles(made, at) !== holds(encircles(first, at), encircles(second, at)));
      assert.deepEqual(wrong.slice(0, 3), [], `${name}、${how}、違う点 ${wrong.length} 個`);
    }
  }
});

test("合わせる図形の輪郭は、描く形と同じになる", () => {
  const at = box(10, 20, 80, 40);
  const drawn = {
    "長方形": [rectangle(10, 20, 80, 40), new CK.PathBuilder().addRect(CK.XYWHRect(10, 20, 80, 40))],
    "角丸": [rectangle(10, 20, 80, 40, 12), new CK.PathBuilder().addRRect(CK.RRectXY(CK.XYWHRect(10, 20, 80, 40), 12, 12))],
    "高さより大きい角丸": [rectangle(10, 20, 80, 40, 90), new CK.PathBuilder().addRRect(CK.RRectXY(CK.XYWHRect(10, 20, 80, 40), 90, 90))],
    "楕円": [ellipse(10, 20, 80, 40), new CK.PathBuilder().addOval(CK.XYWHRect(10, 20, 80, 40))],
    "多角形": [polygon(10, 20, 80, 40, 5), new CK.PathBuilder().addPolygon(cornersOf(at, 5).flatMap(({ x, y }) => [x, y]), true)],
    "穴のある形": [joined(rectangle(10, 20, 80, 40), path([30, 30], [30, 50], [70, 50], [70, 30])), new CK.PathBuilder().addRect(CK.XYWHRect(10, 20, 80, 40)).addPolygon([30, 30, 30, 50, 70, 50, 70, 30], true)],
  } as const;
  for (const [name, [node, builder]] of Object.entries(drawn)) {
    const shown = builder.detachAndDelete();
    const contours = contoursOf(node);
    assert.deepEqual(extentOf(contours), at, name);
    for (let i = 0; i < 2500; i++) {
      const point = { x: 8 + ((i % 50) + 0.37) * 1.68, y: 18 + (Math.floor(i / 50) + 0.61) * 0.88 };
      if (contours.some((contour) => nearestOn(contour, point).distance < 0.05)) continue;
      assert.equal(encircles(contours, point), shown.contains(point.x, point.y), `${name} ${JSON.stringify(point)}`);
    }
    shown.delete();
  }
});

test("曲線は曲線のまま残り、点は増やさず、枠の左上からの位置で返す。小数第 6 位に丸める", () => {
  const { box: at, outline } = combined("intersect", ellipse(60, 130, 220, 220), ellipse(200, 130, 220, 220))!;
  assert.deepEqual([at, outline.map((points) => points.length)], [{ x: 200, y: 155.14, width: 80, height: 169.72 }, [4]]);
  const values = outline[0]!.flatMap(({ x, y, before, after }) => [x, y, before!.x, before!.y, after!.x, after!.y]);
  assert.ok(values.every((value) => value === Math.round(value * 1e6) / 1e6 && value > -1 && value < 172), JSON.stringify(outline));
});

test("曲線が 1 本で一周する輪郭も、2 つ以上の点で返す", () => {
  const { outline } = combined("unite", loop, rectangle(300, 300, 10, 10))!;
  assert.deepEqual(outline.map((points) => points.length), [3, 2, 4]);
});

test("残る形がなければ、何も返さない。計算の誤差だけの細い形も、ないとみなす", () => {
  const nothing: [string, Combining, Node, Node][] = [
    ["離れた 2 つの交差", "intersect", square, rectangle(200, 0, 100, 100)],
    ["辺だけが接する 2 つの交差", "intersect", square, rectangle(100, 0, 100, 100)],
    ["0.001 だけ重なる 2 つの交差", "intersect", square, rectangle(99.999, 0, 100, 100)],
    ["縦に 0.001 だけ重なる 2 つの交差", "intersect", square, rectangle(0, 99.999, 100, 100)],
    ["誤差だけ重なる 2 つの交差", "intersect", square, rectangle(99.999999, 0, 100, 100)],
    ["覆われた型抜き", "subtract", ellipse(25, 25, 50, 50), square],
    ["同じ形の除外", "exclude", rectangle(0, 0, 100, 60, 13), rectangle(0, 0, 100, 60, 13)],
    ["大きさのない 2 つの結合", "unite", rectangle(0, 0, 0, 100), rectangle(0, 0, 0, 100)],
  ];
  for (const [name, how, back, front] of nothing) assert.equal(combined(how, back, front), undefined, name);
});

test("計算には、スクリプトを実行する機能を含まない paper-core を使う。Project は 1 つだけ作り、図形も画面も残さない", () => {
  for (const [how] of hows) combined(how, square, ellipse(50, 0, 100, 100));
  const { projects, view } = paper as unknown as { projects: { isEmpty: () => boolean }[]; view: object | null };
  assert.deepEqual(projects.map((project) => project.isEmpty()), [true]);
  assert.equal(view, null, "画面が残ると、隠れたキャンバスが、マウスとキーの操作を受け取る");
});
