import assert from "node:assert/strict";
import { test } from "node:test";
import CanvasKitInit, { type Path } from "canvaskit-wasm";
import type { Vertex } from "./document.ts";
import { boxed, crosses, encircles, extentOf, fitted, fittedAll, inkedAt, isDeepIn, nearestOn, type PathShape, sidesOf, split } from "./path.ts";

const CK = await CanvasKitInit();
const LIMIT = 4;

const corner = (x: number, y: number): Vertex => ({ x, y, smooth: false });
const line: PathShape = { points: [corner(0, 0), corner(60, 0), corner(60, 40)], closed: false };
const arch: PathShape = { points: [{ ...corner(0, 40), after: { x: 0, y: 0 } }, { ...corner(60, 40), before: { x: 60, y: 0 } }], closed: false };
const drop: PathShape = {
  points: [{ ...corner(120, 200), before: { x: 120, y: 295 } }, { ...corner(360, 200), after: { x: 360, y: 295 } }, { x: 240, y: 350, before: { x: 312, y: 350 }, after: { x: 168, y: 350 }, smooth: true }],
  closed: true,
};

function shapes(count: number) {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const within = (range: number) => Math.round(random() * range);
  return Array.from({ length: count }, (_, n): PathShape => {
    const bent = [0, 0.5, 1][n % 3]!;
    const points = Array.from({ length: 2 + (n % 4) }, (): Vertex => {
      const at = { x: within(100), y: within(100) };
      const handle = () => (random() < bent ? { x: at.x + within(60) - 30, y: at.y + within(60) - 30 } : undefined);
      const [after, smooth] = [handle(), random() < 0.5];
      return { ...at, before: smooth && after ? { x: 2 * at.x - after.x, y: 2 * at.y - after.y } : handle(), after, smooth };
    });
    return { points, closed: n % 2 === 0 };
  });
}

const saved = <T>(shape: T): T => JSON.parse(JSON.stringify(shape));

function traced(shape: PathShape): Path {
  const builder = new CK.PathBuilder();
  builder.moveTo(shape.points[0]!.x, shape.points[0]!.y);
  for (const [, a, b, c] of sidesOf(shape)) {
    if (b && c) builder.cubicTo(a.x, a.y, b.x, b.y, c.x, c.y);
    else builder.lineTo(a.x, a.y);
  }
  if (shape.closed) builder.close();
  return builder.detachAndDelete();
}

function compared(path: Path, holds: (at: { x: number; y: number }) => boolean): number {
  const steps = [-0.06, 0, 0.06];
  let different = 0;
  for (let i = 0; i < 400; i++) {
    const at = { x: ((i * 37) % 160) + 0.31 - 30, y: ((i * 61) % 160) + 0.17 - 30 };
    const around = steps.flatMap((x) => steps.map((y) => path.contains(at.x + x, at.y + y)));
    if (around.every((inside) => inside === around[0]) && around[0] !== holds(at)) different++;
  }
  return different;
}

test("点の間は、制御点がなければまっすぐにし、片側だけでもあれば曲げる。閉じていれば、最後の点から最初の点へ戻る", () => {
  assert.deepEqual(sidesOf(line).map((side) => side.length), [2, 2]);
  assert.deepEqual(sidesOf({ ...line, closed: true }).map(([from, ...rest]) => [from.x, from.y, rest.at(-1)!.x, rest.at(-1)!.y]), [[0, 0, 60, 0], [60, 0, 60, 40], [60, 40, 0, 0]]);
  assert.deepEqual(sidesOf(drop).map((side) => side.length), [2, 4, 4]);
  const [from, to] = [{ ...corner(0, 0), after: { x: 1, y: 2 } }, corner(9, 0)];
  assert.deepEqual(sidesOf({ points: [from, to], closed: false }), [[from, { x: 1, y: 2 }, to, to]]);
});

test("範囲は、曲がった所まで含め、制御点は含めない。小数第 2 位に丸める", () => {
  assert.deepEqual(extentOf(line), { x: 0, y: 0, width: 60, height: 40 });
  assert.deepEqual(extentOf(arch), { x: 0, y: 10, width: 60, height: 30 });
  assert.deepEqual(extentOf(drop), { x: 120, y: 200, width: 240, height: 150 });
  assert.deepEqual(extentOf({ points: [corner(1.234, 5), corner(9.876, 5)], closed: false }), { x: 1.23, y: 5, width: 8.65, height: 0 });
  for (const shape of shapes(200)) {
    const { x, y, width, height } = extentOf(shape);
    const path = traced(shape);
    const [left, top, right, bottom] = path.computeTightBounds();
    path.delete();
    assert.ok([x - left!, y - top!, x + width - right!, y + height - bottom!].every((gap) => Math.abs(gap) < 0.011), JSON.stringify(shape));
  }
});

test("枠と点に分けて、枠に合わせて戻すと、何度繰り返しても、点が少しも動かない", () => {
  const halves = [[0.01, 0.155], [0.02, 1.005], [0.025, 1.045], [-7.375, 0.115]].map(([from, to]): PathShape => ({ points: [corner(from!, to!), corner(to!, from!)], closed: false }));
  for (const shape of [line, arch, drop, ...halves, ...shapes(300)]) {
    let now: PathShape = shape;
    for (let i = 0; i < 5; i++) {
      const { path, ...box } = boxed(now);
      now = fitted(saved(path), box);
    }
    assert.deepEqual(saved(now), saved(shape), JSON.stringify(shape));
  }
});

test("枠の大きさを変えると、点と制御点も同じ割合で動く。形の長さが 0 の向きには伸ばさない", () => {
  const { path } = boxed(drop);
  const wide = fitted(path, { x: 10, y: 20, width: 480, height: 75 });
  assert.deepEqual(extentOf(wide), { x: 10, y: 20, width: 480, height: 75 });
  assert.deepEqual(wide.points[2], { x: 250, y: 95, before: { x: 394, y: 95 }, after: { x: 106, y: 95 }, smooth: true });
  const flat = fitted({ points: [corner(0, 0), corner(40, 0)], closed: false }, { x: 5, y: 6, width: 20, height: 30 });
  assert.deepEqual(flat.points, [corner(5, 6), corner(25, 6)]);
});

test("同じパスを同じ枠に合わせるときは、計算し直さず、前の形を返す。枠が変われば、新しい枠に合わせる", () => {
  const { path, ...box } = boxed(drop);
  const before = fitted(path, box);
  assert.equal(fitted(path, { ...box }), before);
  for (const side of ["x", "y", "width", "height"] as const) {
    assert.equal(extentOf(fitted(path, { ...box, [side]: 300 }))[side], 300, side);
    assert.deepEqual(fitted(path, box), before, side);
  }
});

test("辺を途中で分けても、線の形は変わらない", () => {
  for (const shape of [line, arch, drop, ...shapes(60)]) {
    for (const side of sidesOf(shape)) {
      const [before, after] = split(side, 0.3);
      assert.deepEqual([before[0], before.at(-1), after.at(-1)], [side[0], after[0], side.at(-1)]);
      for (const t of [0.1, 0.5, 0.9]) {
        for (const [part, whole] of [[split(before, t), 0.3 * t], [split(after, t), 0.3 + 0.7 * t]] as const) {
          const [at, want] = [part[1][0], split(side, whole)[1][0]];
          assert.ok(Math.hypot(at.x - want.x, at.y - want.y) < 1e-9);
        }
      }
    }
  }
});

test("塗った内側と、線の太さの中の判定は、描く形と同じになる。直線と曲線、開いた線と閉じた図形、角となめらかのどれも同じにする", () => {
  for (const [n, shape] of [line, { ...line, closed: true }, arch, { ...arch, closed: true }, drop, { ...drop, closed: false }, ...shapes(96)].entries()) {
    const path = traced(shape);
    assert.equal(compared(path, (at) => encircles(shape, at)), 0, `塗り ${n} ${JSON.stringify(shape)}`);
    const straight = shape.points.every(({ before, after }) => !before && !after);
    for (const width of straight ? [1, 6, 20, 40] : [1, 6]) {
      const stroked = path.makeStroked({ width, miter_limit: LIMIT, precision: 20, join: CK.StrokeJoin.Miter, cap: CK.StrokeCap.Butt })!;
      assert.equal(compared(stroked, (at) => inkedAt(shape, at, width / 2, LIMIT)), 0, `太さ ${width} の線 ${n} ${JSON.stringify(shape)}`);
      stroked.delete();
    }
    path.delete();
  }
});

test("折り返す線の先と、点が重なった線も、描いた所だけを数える", () => {
  const back: PathShape = { points: [corner(0, 0), corner(60, 0), corner(20, 0)], closed: false };
  assert.deepEqual([inkedAt(back, { x: 59, y: 9 }, 10, LIMIT), inkedAt(back, { x: 61, y: 0 }, 10, LIMIT)], [true, false]);
  for (const [x, y] of [[5, 3], [-5, 4], [-3, -7], [7, -2]] as const) {
    const slanted: PathShape = { points: [corner(0, 0), corner(x * 12, y * 12), corner(x * 4, y * 4)], closed: false };
    const beyond = [[x, y], [x - y, y + x], [x + y, y - x]].map(([dx, dy]) => ({ x: x * 12 + dx! * 5, y: y * 12 + dy! * 5 }));
    assert.deepEqual(beyond.map((at) => inkedAt(slanted, at, 10, LIMIT)), [false, false, false], `斜めに折り返す ${x}, ${y}`);
  }
  const doubled: PathShape = { points: [corner(0, 0), corner(60, 0), corner(60, 0), corner(60, 40)], closed: false };
  assert.deepEqual([inkedAt(doubled, { x: 69, y: -9 }, 10, LIMIT), inkedAt(doubled, { x: 71, y: 0 }, 10, LIMIT)], [true, false]);
  assert.equal(inkedAt({ points: [corner(5, 5), corner(5, 5)], closed: true }, { x: 5, y: 6 }, 10, LIMIT), false);
});

const square = (from: number, to: number, reversed = false): PathShape => {
  const points = [corner(from, from), corner(to, from), corner(to, to), corner(from, to)];
  return { points: reversed ? points.reverse() : points, closed: true };
};
const ring = [square(0, 100), square(30, 70, true)];

test("いくつかの輪郭を 1 つの形として、逆回りの内側だけを、穴とみなす", () => {
  const at = (shape: PathShape[], x: number) => encircles(shape, { x, y: 50 });
  assert.deepEqual([at(ring, 10), at(ring, 50), at(ring, 90), at(ring, 110)], [true, false, true, false]);
  assert.equal(at([square(0, 100), square(30, 70)], 50), true, "同じ回りの内側");
  assert.deepEqual([at([square(0, 40), square(60, 100)], 90), encircles([square(0, 40), square(60, 100)], { x: 50, y: 50 })], [false, false]);
  const range = (x: number, size: number) => ({ x, y: 48, width: size, height: 4 });
  assert.deepEqual([crosses(ring, range(48, 4)), crosses(ring, range(28, 4)), crosses(ring, range(98, 4))], [false, true, true]);
  assert.deepEqual([isDeepIn(ring, range(12, 4), 10), isDeepIn(ring, range(2, 4), 10), isDeepIn(ring, range(48, 4), 10), isDeepIn(ring, range(24, 4), 10)], [true, false, false, false]);
});

test("合わせた形は、計算したときの大きさから枠の大きさへ、すべての輪郭を同じ割合で伸ばす。同じ枠なら、計算し直さない", () => {
  const combined = { outline: ring.map(({ points }) => points), drawn: { width: 200, height: 100 } };
  const box = { x: 10, y: 20, width: 100, height: 200 };
  const shown = fittedAll(combined, box);
  assert.deepEqual(saved(shown), [
    { points: [corner(10, 20), corner(60, 20), corner(60, 220), corner(10, 220)], closed: true },
    { points: [corner(25, 160), corner(45, 160), corner(45, 80), corner(25, 80)], closed: true },
  ]);
  assert.equal(fittedAll(combined, { ...box }), shown);
  assert.equal(fittedAll(combined, { ...box, x: 11 })[0]!.points[0]!.x, 11);
});

test("一番近い線の上の場所を、辺の番号と、辺の中の割合で返す", () => {
  assert.deepEqual(nearestOn(line, { x: 15, y: -3 }), { side: 0, t: 0.25, distance: 3 });
  assert.deepEqual(nearestOn(line, { x: 64, y: 43 }), { side: 1, t: 1, distance: 5 });
  assert.equal(nearestOn({ ...line, closed: true }, { x: 30, y: 21 }).side, 2);
  const top = nearestOn(arch, { x: 30, y: 8 });
  assert.deepEqual([top.side, Math.abs(top.t - 0.5) < 0.001, Math.abs(top.distance - 2) < 0.01], [0, true, true]);
});

test("線が範囲の中を通るかを調べる。端に触れただけなら通らない", () => {
  const range = { x: 10, y: 10, width: 20, height: 20 };
  const passes = (...points: [number, number][]) => crosses({ points: points.map(([x, y]) => corner(x, y)), closed: false }, range);
  assert.deepEqual([passes([0, 20], [50, 20]), passes([15, 15], [16, 16]), passes([0, 0], [50, 45])], [true, true, true]);
  assert.deepEqual([passes([0, 10], [50, 10]), passes([0, 20], [10, 20]), passes([0, 20], [20, 0]), passes([0, 40], [50, 40])], [false, false, false, false]);
  assert.equal(crosses(arch, { x: 20, y: 5, width: 20, height: 10 }), true, "曲がった所だけが入る");
});
