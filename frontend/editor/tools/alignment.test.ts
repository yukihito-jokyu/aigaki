import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents } from "../../render/document.ts";
import type { Guide } from "./alignment.ts";
import { dragTo, pressAt, release, withRects } from "./gestures.ts";
import { element, file, rectangle } from "./sample.ts";
import { boxesOf, piecesOf } from "./selection.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const boxOf = (document: Contents, id: string) => boxesOf(pieces(document)).get(id)!;
const shape = (x: number, y: number, width: number, height: number, more = {}) => element(x, y, width, height, { ...rectangle(), ...more });
const frame = (x: number, y: number, width: number, height: number, children: string[], more = {}) =>
  element(x, y, width, height, { frame: { mode: "" }, children, ...more });

function carry(document: Contents, ids: string[], dx: number, dy: number, zoom = 1) {
  const { x, y, width, height } = boxOf(document, ids[0]!);
  const from = { x: x + width / 2, y: y + height / 2 };
  const pressed = pressAt("select", from, pieces(document), ids, false);
  const dragged = dragTo(pressed, { x: from.x + dx, y: from.y + dy }, zoom);
  const released = release(dragged, zoom, document, pieces(document));
  assert.ok(dragged.kind === "move" && "move" in released);
  const { ids: moved, ...by } = released.move;
  return { by, moved, guides: dragged.snapped.guides, after: withRects(document, released.rects) };
}

const vertical = (x: number, top: number, bottom: number, center = false): Guide => ({ x, y: top, width: 0, height: bottom - top, center });
const horizontal = (y: number, left: number, right: number, center = false): Guide => ({ x: left, y, width: right - left, height: 0, center });

const AXES: { axis: "x" | "y"; far: number; matches: [string, number, Guide][] }[] = [
  {
    axis: "x",
    far: 100,
    matches: [
      ["左と左", 200, vertical(200, 100, 360)],
      ["左と右", 300, vertical(300, 100, 360)],
      ["右と左", 160, vertical(200, 100, 360)],
      ["右と右", 260, vertical(300, 100, 360)],
      ["左右の中央", 230, vertical(250, 100, 360, true)],
    ],
  },
  {
    axis: "y",
    far: 60,
    matches: [
      ["上と上", 300, horizontal(300, 60, 300)],
      ["上と下", 360, horizontal(360, 60, 300)],
      ["下と上", 280, horizontal(300, 60, 300)],
      ["下と下", 340, horizontal(360, 60, 300)],
      ["上下の中央", 320, horizontal(330, 60, 300, true)],
    ],
  },
];

test("端どうしか中心どうしが画面の上で 4 ポイント以内に近づくと、ぴったり合う位置に置き、ガイドを出す", () => {
  for (const shift of [0, -1000]) {
    const document = file({ mover: shape(shift, shift, 40, 20), target: shape(200 + shift, 300 + shift, 100, 60) }, ["target", "mover"]);
    for (const { axis, far, matches } of AXES) {
      for (const [name, exact, guide] of matches) {
        const go = (distance: number, zoom: number) => (axis === "x" ? carry(document, ["mover"], distance, far, zoom) : carry(document, ["mover"], far, distance, zoom));
        const placed = axis === "x" ? { dx: exact, dy: far } : { dx: far, dy: exact };
        const shown = { ...guide, x: guide.x + shift, y: guide.y + shift };
        for (const [zoom, within, beyond] of [[1, 4, 5], [0.5, 8, 9], [2, 2, 3]] as const) {
          for (const side of [-1, 0, 1]) {
            const near = go(exact + within * side, zoom);
            assert.deepEqual({ by: near.by, guides: near.guides }, { by: placed, guides: [shown] }, `${name}、倍率 ${zoom}、ずれ ${within * side}`);
          }
          for (const side of [-1, 1]) {
            const apart = go(exact + beyond * side, zoom);
            assert.deepEqual(apart.guides, [], `${name}、倍率 ${zoom}、ずれ ${beyond * side}`);
            assert.equal(apart.by[`d${axis}`], exact + beyond * side);
          }
        }
      }
    }
  }
});

test("親のフレームの端と中央にも合う。合った線は、相手と動かした要素の両方にかかる長さで、すべて出す", () => {
  const document = file(
    { detail: frame(500, 50, 390, 844, ["part"]), part: element(10, 20, 0, 0, { children: ["photo"] }), photo: shape(0, 0, 220, 221) },
    ["detail"],
  );
  const middle = carry(document, ["photo"], 73, 293);
  assert.deepEqual(boxOf(middle.after, "photo"), { x: 585, y: 361.5, width: 220, height: 221 });
  assert.deepEqual(middle.guides, [vertical(695, 50, 894, true), horizontal(472, 500, 890, true)]);
  const corner = carry(document, ["photo"], -8, -22);
  assert.deepEqual(boxOf(corner.after, "photo"), { x: 500, y: 50, width: 220, height: 221 });
  assert.deepEqual(corner.guides, [vertical(500, 50, 894), horizontal(50, 500, 890)]);

  const row = file({ first: shape(0, 0, 50, 30), second: shape(100, 0, 50, 30), third: shape(200, 100, 50, 30) }, ["first", "second", "third"]);
  assert.deepEqual(carry(row, ["third"], 30, -98).guides, [horizontal(0, 0, 280), horizontal(30, 0, 280), horizontal(15, 0, 280, true)]);
});

test("いちばん近い線に合わせる", () => {
  const document = file({ mover: shape(0, 0, 40, 20), near: shape(203, 300, 11, 11), far: shape(200, 400, 11, 11) }, ["near", "far", "mover"]);
  assert.deepEqual([201, 202].map((dx) => carry(document, ["mover"], dx, 100).by.dx), [200, 203]);
});

test("合わせる相手は、同じフレームの中で見えている要素だけにする", () => {
  const others = {
    hidden: shape(100, 100, 13, 13, { hidden: true }),
    locked: shape(100, 100, 13, 13, { locked: true }),
    outside: shape(400, 100, 13, 13),
    card: frame(200, 200, 100, 100, ["deep"]),
    deep: shape(10, 10, 13, 13),
  };
  const document = file(
    { screen: frame(0, 0, 300, 300, ["mover", ...Object.keys(others).filter((id) => id !== "deep")]), mover: shape(0, 0, 40, 20), ...others, next: shape(700, 500, 13, 13) },
    ["screen", "next"],
  );
  const guides = (dx: number, dy: number) => carry(document, ["mover"], dx, dy).guides;
  assert.deepEqual(guides(100, 60), [], "非表示とロック中");
  assert.deepEqual(guides(400, 60), [], "フレームの外に切り取られた要素");
  assert.deepEqual(guides(210, 60), [], "別のフレームの中の要素");
  assert.deepEqual(guides(700, 60), [], "フレームの外の要素");
  assert.deepEqual(guides(200, 60), [vertical(200, 60, 300)], "同じフレームの中のフレーム");
});

test("複数を動かすと、全体を囲む枠で合わせ、動かしている要素どうしと、その中の要素には合わせない", () => {
  const document = file(
    {
      first: frame(0, 0, 50, 50, ["inner", "resting"]),
      resting: shape(30, 30, 9, 9),
      inner: shape(10, 10, 7, 7),
      second: shape(80, 60, 20, 20),
      target: shape(300, 300, 60, 60),
    },
    ["first", "second", "target"],
  );
  const together = carry(document, ["first", "second", "inner"], 198, 90);
  assert.deepEqual([together.by, together.moved, together.guides], [{ dx: 200, dy: 90 }, ["first", "second"], [vertical(300, 90, 360)]]);
  assert.deepEqual(carry(document, ["first", "second"], 220, 90).guides, [], "中の 1 つだけが合う位置");
  const near = carry(document, ["first", "second"], 3, 90);
  assert.deepEqual([near.by, near.guides], [{ dx: 3, dy: 90 }, []], "動かす前の自分の位置");
  assert.deepEqual(carry(document, ["first", "second", "inner"], 28, 90).by, { dx: 28, dy: 90 }, "一緒に動く要素の、動かす前の位置");
});

test("動かし始めるまでは、ガイドを出さない", () => {
  const document = file({ mover: shape(0, 0, 40, 20), target: shape(2, 100, 40, 20) }, ["target", "mover"]);
  const pressed = pressAt("select", { x: 10, y: 10 }, pieces(document), ["mover"], false);
  const still = dragTo(pressed, { x: 13, y: 10 }, 1);
  assert.deepEqual(still.kind === "move" && still.snapped.guides, []);
});

test("動かした位置に、計算の誤差を残さない", () => {
  const fractions = file({ mover: shape(10.1, 0.0625, 10, 10), target: shape(45.3, 100, 30, 30) }, ["target", "mover"]);
  const { by, after } = carry(fractions, ["mover"], 34, 40);
  assert.deepEqual([by, after.elements!.mover!.x, after.elements!.mover!.y], [{ dx: 35.2, dy: 40 }, 45.3, 40.0625]);
});
