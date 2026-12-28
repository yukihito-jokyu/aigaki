import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Point, Vertex } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { nearestOn, type PathShape, sidesOf, split } from "../../render/path.ts";
import type { View } from "../canvas/view.ts";
import { commanded, isStarting, leaving, type Pen, pressedWith, startOrder, type Step, stepped, targetOf } from "./pen.ts";
import { begun, drawnTo, type Stroke, strokeOf, simplified, throughAll, traced, whileDrawing } from "./pencil.ts";
import { element, everyKind, file, layout, rectangle } from "./sample.ts";
import { piecesOf } from "./selection.ts";
import { NEW_STROKE } from "./shapes.ts";

type Way = (t: number) => [number, number];

const TURN = Math.PI * 2;
const between = ([x, y]: number[], [toX, toY]: number[], t: number): [number, number] => [x! + (toX! - x!) * t, y! + (toY! - y!) * t];
const through = (...corners: [number, number][]): Way => (t) => {
  const at = Math.min(t * (corners.length - 1), corners.length - 1 - 1e-9);
  return between(corners[Math.floor(at)]!, corners[Math.floor(at) + 1]!, at % 1);
};

const WAYS: { [name: string]: { way: Way; step?: number; most: number } } = {
  短い線: { way: through([0, 0], [7, 3]), most: 2 },
  まっすぐな横線: { way: through([0, 0], [400, 0]), most: 2 },
  まっすぐな斜めの線: { way: through([0, 0], [400, 173]), most: 2 },
  角のある線: { way: through([0, 0], [50, 80], [100, 0], [150, 80], [200, 0], [250, 80]), most: 10 },
  四角: { way: through([0, 0], [150, 0], [150, 150], [0, 150], [0, 0]), most: 5 },
  同じ所を戻る線: { way: through([0, 0], [150, 0], [0, 0]), most: 4 },
  円: { way: (t) => [100 * Math.cos(t * TURN), 100 * Math.sin(t * TURN)], most: 8 },
  小さい円: { way: (t) => [8 * Math.cos(t * TURN), 8 * Math.sin(t * TURN)], most: 5 },
  うずまき: { way: (t) => [(5 + t * 120) * Math.cos(t * 5 * TURN), (5 + t * 120) * Math.sin(t * 5 * TURN)], most: 23 },
  自分と交わる線: { way: (t) => [150 * Math.sin(t * TURN), 80 * Math.sin(t * 2 * TURN)], most: 12 },
  文字のような小さい線: { way: (t) => [t * 60 + 14 * Math.sin(t * 31), 9 * Math.sin(t * 38) + 4 * Math.sin(t * 71)], most: 20 },
  とても長い線: { way: (t) => [600 * Math.sin(t * 31) + t * 200, 400 * Math.sin(t * 20 + 1)], most: 110 },
  速く動かして点がまばらな円: { way: (t) => [100 * Math.cos(t * TURN), 100 * Math.sin(t * TURN)], step: 40, most: 8 },
  速く動かして点がまばらな波: { way: (t) => [t * 600, 50 * Math.sin(t * 25)], step: 60, most: 18 },
  速く動かして点がまばらなうずまき: { way: (t) => [(5 + t * 120) * Math.cos(t * 5 * TURN), (5 + t * 120) * Math.sin(t * 5 * TURN)], step: 40, most: 24 },
};

function cursorsOn(way: Way, step = 3): Point[] {
  const cursors: Point[] = [];
  let [last, gone] = [way(0), Infinity];
  for (let i = 0; i <= 40000; i++) {
    const at = way(i / 40000);
    gone += Math.hypot(at[0] - last[0], at[1] - last[1]);
    last = at;
    if (gone < step - 1e-6 && i < 40000) continue;
    gone = 0;
    cursors.push({ x: Math.round(at[0] + 300), y: Math.round(at[1] + 300) });
  }
  return cursors;
}

const SEEN: View = { x: 17.123, y: -3.77, zoom: 1 };

const strokeAlong = (cursors: Point[], view = SEEN, pen: Pen = {}): Stroke =>
  cursors.reduce((stroke: Stroke, cursor) => traced(stroke, cursor, view), { points: [], cursor: cursors[0]!, page: "page", pen });

const spotsOn = (shape: PathShape, most = 200): Point[] => {
  const sides = sidesOf(shape);
  const parts = Math.max(1, Math.round(most / sides.length));
  const skipped = Math.max(1, Math.floor((sides.length * parts) / most));
  return sides.flatMap((side) => Array.from({ length: parts + 1 }, (_, i) => split(side, i / parts)[1][0])).filter((_, i) => i % skipped === 0);
};

const farthest = (from: PathShape, to: PathShape) => Math.max(...spotsOn(from).map((at) => nearestOn(to, at).distance));

const drawnOn = (document: Contents, along: Point[], { view = SEEN, id = "new" } = {}) => {
  const page = document.pages![0]!;
  const pieces = piecesOf(laidOut(document), page);
  const start = begun(pieces, { x: view.x + along[0]!.x / view.zoom, y: view.y + along[0]!.y / view.zoom }, id);
  const pen = start.pen!;
  const stroke = strokeAlong(along, view, pen);
  const target = (now: Contents = document) => targetOf(now, piecesOf(laidOut(now), now.pages![0]), [], pen);
  return { page, pieces, start, pen, stroke, target };
};

const empty = () => file({}, []);

for (const zoom of [1, 8, 0.1]) {
  test(`離した線は、見えていた線から 1.1 ポイントより離れず、点は少ない（${zoom} 倍）`, () => {
    for (const [name, { way, step, most }] of Object.entries(WAYS)) {
      const { points } = strokeAlong(cursorsOn(way, step), { ...SEEN, zoom });
      const seen = { points: throughAll(points, zoom), closed: false };
      const left = { points: simplified(points, zoom), closed: false };
      const away = Math.max(farthest(seen, left), farthest(left, seen)) * zoom;
      assert.ok(away <= 1.1, `${name}: ${away} ポイント離れた`);
      assert.ok(left.points.length <= most, `${name}: ${points.length} か所を通った線が、${left.points.length} 点になった`);
      const [first, last] = [left.points[0]!, left.points.at(-1)!];
      assert.deepEqual([first.x, first.y, last.x, last.y], [points[0]!.x, points[0]!.y, points.at(-1)!.x, points.at(-1)!.y], `${name}: 端が動いた`);
    }
  });
}

test("角は丸めずに点を置き、まっすぐな所には制御点を付けない", () => {
  const corners: [number, number][] = [[0, 0], [60, 80], [120, 0], [180, 80]];
  const left = simplified(strokeAlong(cursorsOn(through(...corners), 4), { x: 0, y: 0, zoom: 1 }).points, 1);
  assert.equal(left.length, corners.length);
  for (const [i, at] of left.entries()) {
    assert.ok(Math.hypot(at.x - 300 - corners[i]![0], at.y - 300 - corners[i]![1]) < 3, `${i} 番目の角が、${at.x - 300},${at.y - 300} へずれた`);
    assert.deepEqual([at.before, at.after, at.smooth], [undefined, undefined, false]);
  }
});

test("小さい丸は、離しても、とがらない", () => {
  for (const [size, most] of [[10, 20], [12, 17], [16, 14], [20, 15]] as const) {
    const turns = [0, 1, 2, 3, 4, 5].flatMap((start) =>
      [1.5, 2, 3].map((step) => {
        const circle: Way = (t) => [(size / 2) * Math.cos(t * TURN * 0.98 + start), (size / 2) * Math.sin(t * TURN * 0.98 + start)];
        const left = simplified(strokeAlong(cursorsOn(circle, step), { x: 0, y: 0, zoom: 1 }).points, 1);
        const spots = spotsOn({ points: left, closed: false });
        const away = spots.slice(1).map((to, i) => {
          const from = spots[i]!;
          const way = { x: to.x - from.x, y: to.y - from.y };
          const out = { x: (from.x + to.x) / 2 - 300, y: (from.y + to.y) / 2 - 300 };
          return Math.hypot(way.x, way.y) < 1e-6 ? 0 : Math.abs(Math.atan2(way.x * out.x + way.y * out.y, way.y * out.x - way.x * out.y));
        });
        return (Math.max(...away) * 360) / TURN;
      }),
    );
    const turn = turns.reduce((sum, one) => sum + one, 0) / turns.length;
    assert.ok(turn <= most, `直径 ${size}: 線の向きが、丸から ${turn} 度ずれる`);
  }
});

test("直径 20〜60 の丸は、離しても、ゆがまない", () => {
  for (const size of [20, 28, 36, 48, 60]) {
    const more = [0, 1, 2, 3, 4, 5].flatMap((start) =>
      [2, 4, 6].map((step) => {
        const circle: Way = (t) => [(size / 2) * Math.cos(t * TURN * 0.98 + start), (size / 2) * Math.sin(t * TURN * 0.98 + start)];
        const { points } = strokeAlong(cursorsOn(circle, step), { x: 0, y: 0, zoom: 1 });
        const uneven = (shape: Vertex[]) => {
          const away = spotsOn({ points: shape, closed: false }).map(({ x, y }) => Math.hypot(x - 300, y - 300));
          return Math.max(...away) - Math.min(...away);
        };
        return uneven(simplified(points, 1)) - uneven(throughAll(points, 1));
      }),
    );
    const most = Math.max(...more);
    assert.ok(most <= 0.8, `直径 ${size}: 中心からの距離の差が、${most} ポイント増えた`);
  }
});

test("小さい範囲で細かく動かした線は、離しても、飛び出さない", () => {
  const lines: [number, number][][] = [[[1, 0], [6, 1], [1, 0], [4, 1]], [[3, 1], [1, 2], [4, 0], [1, 3]], [[1, 2], [3, 2], [1, 4], [3, 3]]];
  for (const line of lines) {
    const points = line.map(([x, y]) => ({ x, y }));
    const away = farthest({ points: simplified(points, 1), closed: false }, { points: throughAll(points, 1), closed: false });
    assert.ok(away <= 1.1, `${JSON.stringify(line)}: ${away} ポイント飛び出した`);
  }
});

test("曲がった線の途中の点は、制御点が一直線に並ぶ、なめらかな点にする。端は角にする", () => {
  const left = simplified(strokeAlong(cursorsOn(WAYS.うずまき!.way)).points, 1);
  assert.ok(left.length > 3);
  for (const [i, at] of left.entries()) {
    assert.equal(at.smooth, i > 0 && i < left.length - 1);
    if (!at.smooth) continue;
    const [before, after] = [{ x: at.x - at.before!.x, y: at.y - at.before!.y }, { x: at.after!.x - at.x, y: at.after!.y - at.y }];
    const [across, along] = [before.x * after.y - before.y * after.x, before.x * after.x + before.y * after.y];
    assert.ok(along > 0 && Math.abs(across) < 1e-6 * along, `${i} 番目の点で、線が折れる`);
  }
});

test("描いている間の線は、通った所から 0.71 ポイントより離れず、速く動かしても折れ線にならない", () => {
  const { points } = strokeAlong(cursorsOn(WAYS.速く動かして点がまばらな円!.way, 40));
  const seen = throughAll(points, 1);
  for (const [i, at] of points.entries()) assert.ok(Math.hypot(seen[i]!.x - at.x, seen[i]!.y - at.y) < 0.71, `${i} 番目の所から離れた`);
  const [centre, spots] = [{ x: 317.123, y: 296.23 }, spotsOn({ points: seen.slice(1, -1), closed: false })];
  for (const { x, y } of spots) assert.ok(Math.abs(Math.hypot(x - centre.x, y - centre.y) - 100) < 1.5, "点の間が、まっすぐになった");
});

test("カーソルの位置の丸めで、描いている間の線がガタつかない", () => {
  const turned = (points: Point[]) => {
    const ways = points.slice(1).map((at, i) => Math.atan2(at.y - points[i]!.y, at.x - points[i]!.x));
    return ways.slice(1).reduce((sum, way, i) => sum + Math.abs(Math.atan2(Math.sin(way - ways[i]!), Math.cos(way - ways[i]!))), 0) / TURN;
  };
  for (const zoom of [1, 8]) {
    const { points } = strokeAlong(cursorsOn(WAYS.円!.way), { ...SEEN, zoom });
    const seen = spotsOn({ points: throughAll(points, zoom), closed: false }, 600).filter((at, i, all) => i === 0 || Math.hypot(at.x - all[i - 1]!.x, at.y - all[i - 1]!.y) > 1e-9);
    assert.ok(turned(seen) < 2.5, `1 周の円なのに、向きが ${turned(seen)} 周分変わる`);
  }
});

test("点がまばらでも、鋭く曲がった所はふくらませず、角のままにする", () => {
  const turned = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 80, y: 20 }, { x: 70, y: 60 }];
  assert.deepEqual(throughAll(turned, 1).map(({ smooth }) => smooth), [false, true, false, false]);
  assert.deepEqual(simplified([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }], 1).map(({ x, y }) => [x, y]), [[0, 0], [40, 0], [40, 40]]);
});

test("通った所を文書の座標で残し、止まっている間は足さない。途中で表示を動かすと、カーソルの下まで描き、前の所は動かさない", () => {
  const held = strokeAlong([{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 20 }], { x: 100, y: 0, zoom: 2 });
  assert.deepEqual(held.points, [{ x: 105, y: 10 }, { x: 115, y: 10 }]);
  const scrolled = traced(held, held.cursor, { x: 100, y: 50, zoom: 2 });
  assert.deepEqual(scrolled.points, [{ x: 105, y: 10 }, { x: 115, y: 10 }, { x: 115, y: 60 }]);
  const zoomed = traced(scrolled, scrolled.cursor, { x: 107.5, y: 55, zoom: 4 });
  assert.deepEqual(zoomed.points, scrolled.points);
  assert.deepEqual(traced(zoomed, { x: 50, y: 20 }, { x: 107.5, y: 55, zoom: 4 }).points.at(-1), { x: 120, y: 60 });
});

test("描いている途中で、ボタンを押していない動きが届いたら、描くのをやめる", () => {
  const { stroke } = drawnOn(empty(), [{ x: 50, y: 50 }, { x: 90, y: 90 }]);
  assert.equal(drawnTo(stroke, { x: 120, y: 90 }, SEEN, false), undefined);
  assert.deepEqual(drawnTo(stroke, { x: 120, y: 90 }, SEEN, true), traced(stroke, { x: 120, y: 90 }, SEEN));
});

test("自動配置のフレームの中に描いている間は、線を並べ直さず、離したときに並ぶ所へ移す", () => {
  const document = laidOut(file({ list: element(100, 100, 300, 300, { frame: { mode: "", layout: layout("vertical", [5, 5, 5, 5], 5) }, children: ["card"] }), card: element(0, 0, 60, 30, rectangle()) }, ["list"]));
  const { page, stroke, target } = drawnOn(document, [{ x: 300, y: 300 }, { x: 340, y: 320 }], { view: { x: 0, y: 0, zoom: 1 } });
  const at = (now: Contents) => [now.elements!.new!.x, now.elements!.new!.y];
  const press = strokeOf(target(), stroke, 1, throughAll);
  assert.deepEqual(at(whileDrawing(document, page, press)), [200, 200]);
  const left = strokeOf(target(), stroke, 1, simplified);
  assert.notDeepEqual(at(laidOut(stepped(document, page, undefined, left))), [200, 200]);
});

test("押して離しただけか、画面の上で 4 ポイント動かなければ、線を作らない。戻ってきた線は作る", () => {
  const made = (along: Point[], zoom = 1) => {
    const { stroke, target } = drawnOn(empty(), along, { view: { ...SEEN, zoom } });
    return strokeOf(target(), stroke, zoom, simplified);
  };
  const nothing: Step = { pen: {}, selected: [] };
  assert.deepEqual(made([{ x: 50, y: 50 }]), nothing);
  assert.deepEqual(made([{ x: 50, y: 50 }, { x: 53, y: 50 }]), nothing);
  assert.deepEqual(made([{ x: 50, y: 50 }, { x: 53, y: 50 }], 0.1), nothing);
  assert.ok(made([{ x: 50, y: 50 }, { x: 54, y: 50 }]).create);
  assert.ok(made([{ x: 50, y: 50 }, { x: 54, y: 50 }], 8).create);
  assert.ok(made([{ x: 50, y: 50 }, { x: 60, y: 50 }, { x: 50, y: 50 }]).create);
});

test("描いた線は、ペンのパスと同じ種類と見た目で、押した所のフレームに入れて選ぶ。点を編集するときも、描いた所にある", () => {
  const along = [{ x: 110, y: 170 }, { x: 160, y: 190 }, { x: 420, y: 330 }];
  for (const [parent, origin, document] of [["screen", 100, everyKind()], [undefined, 0, empty()]] as const) {
    const { page, start, stroke, target } = drawnOn(document, along, { view: { x: 0, y: 0, zoom: 1 } });
    assert.deepEqual(start.selected, ["new"]);
    const step = strokeOf(target(), stroke, 1, simplified);
    const { id, parent: into, path } = step.create!;
    assert.deepEqual([id, into, step.pen, step.selected], ["new", parent, {}, undefined]);
    assert.deepEqual([path!.stroke, path!.opacity, path!.fill, path!.closed], [NEW_STROKE, 100, undefined, false]);
    const after = laidOut(stepped(document, page, undefined, step));
    const { shape, origin: at } = targetOf(after, piecesOf(after, after.pages![0]), ["new"], {})!;
    const [first, last] = [shape.points[0]!, shape.points.at(-1)!];
    assert.deepEqual([at.x, at.y], [origin, origin]);
    for (const [spot, cursor] of [[first, along[0]!], [last, along.at(-1)!]] as const)
      assert.ok(Math.hypot(spot.x + origin - cursor.x, spot.y + origin - cursor.y) < 0.02, `${spot.x + origin},${spot.y + origin}`);
  }
});

test("長方形の上で描いても、その中には入れない。描いている途中でフレームが消えたら、何も作らない", () => {
  const document = file({ screen: element(0, 0, 300, 300, { frame: { mode: "" }, children: ["box"] }), box: element(10, 10, 200, 200, rectangle()) }, ["screen"]);
  const { pen, stroke, target } = drawnOn(document, [{ x: 50, y: 50 }, { x: 90, y: 90 }], { view: { x: 0, y: 0, zoom: 1 } });
  assert.equal(pen.drawing!.parent, "screen");
  assert.deepEqual(strokeOf(target(empty()), stroke, 1, simplified), { pen: {}, selected: [] });
});

test("描いている途中の Escape、Enter、delete、⌘Z、ほかのツール、ページの切り替えは、描きかけの線だけを捨てる", () => {
  const { pen, stroke, target } = drawnOn(everyKind(), [{ x: 110, y: 110 }, { x: 160, y: 160 }]);
  assert.equal(isStarting(target()), true);
  assert.equal(pressedWith(stroke, pen, "page"), stroke);
  for (const step of [leaving(target())!, commanded("delete", target(), pen)!]) {
    assert.deepEqual(step, { pen: {}, selected: [] });
    assert.equal(pressedWith(stroke, step.pen, "page"), undefined);
  }
  assert.equal(commanded("duplicate", target(), pen)!.pen, pen);
  assert.equal(pressedWith(stroke, undefined, "page"), undefined);
  assert.equal(pressedWith(stroke, pen, "other"), undefined);
  const starts = startOrder();
  starts.placed(7);
  assert.equal(starts.isLast(pen, 7), true);
});
