import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { tidy } from "../../render/path.ts";
import { center, nextZoom, pan, toDocument, type View, wheelZoom, zoomTo } from "../canvas/view.ts";
import { type Arrangement, type Axis, type Guide, labelOf, stopsOf } from "./alignment.ts";
import { arranged, draggedRects, dragInView, dragTo, landingOf, newParents, positioned, type Press, pressAt, release, snapped, withRects } from "./gestures.ts";
import { element, everyKind, file, kinds, layout, picture, rectangle, stroke } from "./sample.ts";
import { boxesOf, chosenOf, elementAt, piecesOf, type Point, unitsIn } from "./selection.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const boxOf = (document: Contents, id: string) => boxesOf(pieces(document)).get(id)!;
const shape = (x: number, y: number, width: number, height: number, more = {}) => element(x, y, width, height, { ...rectangle(), ...more });
const frame = (x: number, y: number, width: number, height: number, children: string[], more = {}) =>
  element(x, y, width, height, { frame: { mode: "" }, children, ...more });

const HOLDERS = Object.entries({ フレーム: { frame: { mode: "" } }, ...kinds });

const travel = (press: Press, document: LaidOut, zoom = 1) => {
  const { ids, into } = landingOf(press, document, pieces(document))!;
  return snapped(press, stopsOf(pieces(document), ids, into), zoom, document);
};

function carry(document: Contents, ids: string[], dx: number, dy: number, zoom = 1, grabbed = 0.5) {
  const { x, y, width, height } = boxOf(document, ids[0]!);
  const from = { x: x + width * grabbed, y: y + height / 2 };
  const pressed = pressAt("select", from, pieces(document), ids, false, undefined, zoom);
  const dragged = dragTo(pressed, { x: from.x + dx, y: from.y + dy }, zoom);
  const released = release(dragged, zoom, document, pieces(document));
  assert.ok("move" in released);
  const { ids: moved, ...by } = released.move;
  const { guides, ...held } = travel(dragged, document, zoom);
  assert.deepEqual(draggedRects(dragged, document, pieces(document), held), released.rects, "ドラッグの途中と、離したときの位置");
  return { by, moved, guides, into: newParents(released.rects), after: withRects(document, released.rects) };
}

const vertical = (x: number, top: number, bottom: number, center = false): Guide => ({ x, y: top, width: 0, height: bottom - top, center });
const horizontal = (y: number, left: number, right: number, center = false): Guide => ({ x: left, y, width: right - left, height: 0, center });

const AXES: { axis: Axis; far: number; matches: [string, number, Guide][] }[] = [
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
    { detail: frame(500, 50, 390, 844, ["part"]), part: element(10, 20, 0, 0, { group: {}, children: ["photo"] }), photo: shape(0, 0, 220, 221) },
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

test("中心が合ったら、大きさの代わりに、中央に揃ったと出す", () => {
  const box = { x: 0, y: 0, width: 220, height: 45.3 };
  assert.deepEqual(
    [[], [vertical(0, 0, 9), horizontal(0, 0, 9)], [vertical(0, 0, 9), horizontal(0, 0, 9, true)]].map((guides) => labelOf(box, guides)),
    ["220 × 45.3", "220 × 45.3", "中央に揃いました"],
  );
});

test("ドラッグの途中で表示を動かすと、カーソルが止まっていても、ガイドと「中央に揃いました」を、見えている位置に合わせて出し、離れたら消す", () => {
  const document = file({ screen: frame(0, 0, 400, 400, ["mover"]), mover: shape(60, 60, 100, 60) }, ["screen"]);
  const view = { x: 0, y: 0, zoom: 2 };
  const middle = center({ width: 1000, height: 600 });
  const changes: [string, number, (cursor: Point) => View][] = [
    ["ホイールで移動", 350, () => pan(view, 47, 0)],
    ["⌘ とホイール", 400, (cursor) => zoomTo(view, view.zoom * wheelZoom(-20), cursor)],
    ["⌘+", 350, () => zoomTo(view, nextZoom(view.zoom, "zoomIn"), middle)],
    ["⌘-", 425, () => zoomTo(view, nextZoom(view.zoom, "zoomOut"), middle)],
  ];
  const pressed = pressAt("select", { x: 110, y: 90 }, pieces(document), [], false, undefined, view.zoom);
  for (const [name, x, change] of changes) {
    const cursor = { x, y: 360 };
    const held = dragTo(pressed, toDocument(view, cursor), view.zoom);
    const seen = (now: View) => {
      const press = dragInView({ press: held, cursor }, now);
      const { guides, ...by } = travel(press, document, now.zoom);
      const box = boxOf(withRects(document, draggedRects(press, document, pieces(document), by)), "mover");
      return { x: box.x, guides, label: labelOf(box, guides) };
    };
    const after = change(cursor);
    if (name !== "⌘ とホイール") assert.deepEqual(seen(view).guides, [], `${name}の前`);
    assert.deepEqual(seen(after), { x: 150, guides: [vertical(200, 0, 400, true)], label: "中央に揃いました" }, name);
    assert.deepEqual(seen(pan(after, 12 * after.zoom, 0)).guides, [], `${name}の後に離れる`);
  }
});

test("いちばん近い線に合わせる", () => {
  const document = file({ mover: shape(0, 0, 40, 20), near: shape(203, 300, 11, 11), far: shape(200, 400, 11, 11) }, ["near", "far", "mover"]);
  assert.deepEqual([201, 202].map((dx) => carry(document, ["mover"], dx, 100).by.dx), [200, 203]);
});

test("合わせる相手は、同じフレームの中で見えている要素だけにする", () => {
  const others = {
    hidden: shape(100, 100, 13, 13, { hidden: true }),
    locked: shape(100, 100, 13, 13, { locked: true }),
    right: shape(400, 100, 13, 13),
    below: shape(100, 400, 13, 13),
    card: frame(200, 200, 100, 100, ["deep"]),
    deep: shape(10, 10, 13, 13),
  };
  const document = file(
    { screen: frame(0, 0, 300, 300, ["mover", ...Object.keys(others).filter((id) => id !== "deep")]), mover: shape(0, 0, 40, 20), ...others, next: shape(150, 500, 13, 13) },
    ["screen", "next"],
  );
  const guides = (dx: number, dy: number) => carry(document, ["mover"], dx, dy).guides;
  assert.deepEqual(guides(100, 60), [], "非表示とロック中");
  assert.deepEqual([guides(400, 60), guides(60, 400)], [[], []], "フレームの右と下に切り取られた要素");
  assert.deepEqual(guides(210, 60), [], "別のフレームの中の要素");
  assert.deepEqual(guides(150, 60), [], "フレームの外の要素");
  assert.deepEqual(guides(200, 60), [vertical(200, 60, 300)], "同じフレームの中のフレーム");
});

test("相手のグループは、枠で 1 つの要素として比べる。開いているグループの中の要素は、1 つずつ比べる", () => {
  const pair = file(
    {
      mover: shape(0, 0, 40, 20),
      pack: element(200, 300, 0, 0, { group: {}, children: ["left", "right"] }),
      left: shape(0, 0, 11, 11),
      right: shape(60, 0, 13, 13),
    },
    ["pack", "mover"],
  );
  const guides = (id: string, dx: number) => carry(pair, [id], dx, 100).guides;
  assert.deepEqual([guides("mover", 200), guides("mover", 217)], [[vertical(200, 100, 313)], [vertical(236.5, 100, 313, true)]], "グループの枠の端と中央");
  assert.deepEqual([guides("mover", 211), guides("mover", 260)], [[], []], "閉じたグループの中の、要素の端");
  assert.deepEqual([guides("left", 60), guides("left", 31)], [[vertical(260, 300, 411)], []], "開いたグループの中の要素の端と、グループの枠の中央");

  const around = file(
    {
      board: element(0, 0, 0, 0, { group: {}, children: ["screen", "aside"] }),
      screen: frame(0, 0, 300, 300, ["chip"]),
      chip: shape(100, 200, 30, 30),
      aside: shape(500, 0, 20, 20),
      loose: shape(600, 40, 40, 40),
    },
    ["board", "loose"],
  );
  assert.deepEqual(carry(around, ["loose"], -500, 50).guides, [vertical(100, 90, 230)], "グループの中にあるフレームの、中の要素");
  assert.deepEqual(carry(around, ["loose"], -340, 50).guides, [vertical(300, 0, 300)], "グループの中にあるフレームの端");
});

const leaving = () =>
  file(
    {
      board: frame(0, 0, 700, 400, ["screen", "beside"]),
      screen: frame(20, 20, 300, 300, ["group", "sibling"]),
      group: element(10.25, 0, 0, 0, { group: {}, children: ["mover"] }),
      mover: shape(0, 10, 40, 40),
      sibling: shape(200, 200, 50, 50),
      beside: shape(500.5, 200, 33, 33),
      loose: shape(800.125, 170, 77, 77),
    },
    ["board", "loose"],
  );

const cards = () =>
  file(
    {
      card: shape(0, 0, 300, 300, { children: ["pack"] }),
      pack: element(60.5, 0, 0, 0, { group: {}, children: ["chip"] }),
      chip: shape(0, 200, 30, 30),
      side: shape(400, 100.25, 50, 50),
      loose: shape(600, 40, 40, 40),
    },
    ["card", "side", "loose"],
  );

test("水平と垂直の直線にも合わせる。フレームの端に接しただけの直線には合わせない", () => {
  const line = (x: number, y: number, width: number, height: number) => element(x, y, width, height, { line: { stroke, opacity: 100, rising: false } });
  const ruled = (level: Element, upright: Element) =>
    file({ screen: frame(0, 0, 300, 300, ["level", "upright", "mover"]), level, upright, mover: shape(0, 0, 40, 20) }, ["screen"]);
  const guides = (document: Contents, dx: number, dy: number) => carry(document, ["mover"], dx, dy).guides;
  const inside = ruled(line(10, 250, 13, 0), line(250, 10, 0, 13));
  assert.deepEqual(guides(inside, 63, 249), [{ x: 10, y: 250, width: 93, height: 0, center: false }]);
  assert.deepEqual(guides(inside, 249, 63), [vertical(250, 10, 83)]);
  const clipped = ruled(line(-30, 250, 30, 0), line(250, -30, 0, 30));
  assert.deepEqual([guides(clipped, 63, 249), guides(clipped, 249, 63)], [[], []]);
});

test("ガイドは、離すと入る先の中の要素に合わせる。合わせて置いた要素は、見えて押せる", () => {
  const cases: [string, [number, number], number, Guide[], string | undefined][] = [
    ["フレームの中", [188, 100], 220, [vertical(220, 130, 270)], undefined],
    ["フレームの中で、外の要素の位置", [265, 142], 295.25, [], undefined],
    ["外側のフレームの中", [472, 100], 500.5, [vertical(500.5, 130, 233)], "board"],
    ["外側のフレームの中で、出たフレームの要素の位置", [188, 281], 218.25, [], "board"],
    ["ページの直下", [772, 60], 800.125, [vertical(800.125, 90, 247)], ""],
    ["ページの直下で、出たフレームの端", [672, 90], 700, [vertical(700, 0, 400)], ""],
  ];
  const check = (name: string, document: Contents, id: string, [dx, dy]: [number, number], x: number, guides: Guide[], into: string | undefined) => {
    const dragged = carry(document, [id], dx, dy);
    const box = boxOf(dragged.after, id);
    assert.deepEqual([box.x, dragged.guides, dragged.into[id]], [x, guides, into], name);
    assert.equal(elementAt(pieces(dragged.after), { x: box.x + 10, y: box.y + 10 }, 1), id, name);
  };
  for (const [name, by, x, guides, into] of cases) check(name, leaving(), "mover", by, x, guides, into);
  check("外からフレームの中へ", leaving(), "loose", [-582, 60], 220, [vertical(220, 220, 307)], "screen");
  check("外から長方形の中へ、グループの中の要素の位置", cards(), "loose", [-541, 80], 60.5, [vertical(60.5, 120, 230)], "card");
  check("外から長方形の中へ、外の要素の位置", cards(), "loose", [-400, 61], 200, [horizontal(100.25, 200, 450)], "card");
  check("長方形の中から外へ", cards(), "chip", [341, -30], 400, [vertical(400, 100.25, 200)], "");
  check("長方形の中から外へ、出た長方形の端", cards(), "chip", [241, -70], 300, [vertical(300, 0, 300)], "");

  assert.deepEqual([-9, -29].map((dx) => carry(leaving(), ["mover", "loose"], dx, 0).by.dx), [-10.25, -30.25], "入る先が分かれるときは、どちらの要素にも合わせる");
});

test("長方形に入っても出ても、同じフレームの中の要素に合わせ続ける", () => {
  const document = file(
    {
      screen: frame(0, 0, 390, 700, ["card", "icon", "title", "note", "button"]),
      card: shape(20, 40, 350, 260),
      icon: shape(40, 60, 24, 24),
      title: element(80, 60, 160, 24, { image: picture(160, 24) }),
      note: element(80, 130, 240, 20, { image: picture(240, 20) }),
      button: element(80, 230, 200, 44, { image: picture(200, 44) }),
    },
    ["screen"],
  );
  const steps = Array.from({ length: 169 }, (_, dy) => carry(document, ["icon"], 38, dy));
  assert.deepEqual(new Set(steps.map(({ into }) => into.icon)), new Set([undefined, "card"]), "途中で、長方形に入ったり出たりする");
  for (const [dy, { by, guides }] of steps.entries()) {
    assert.deepEqual([by.dx, guides.some(({ x, width }) => x === 80 && width === 0)], [40, true], `下へ ${dy}`);
  }
});

test("合わせて置いた結果、フレームの中に見える部分がなくなったら、フレームの外へ移す", () => {
  const document = leaving();
  const { after, guides, into } = carry(document, ["mover"], 287, 100, 1, 0.025);
  assert.deepEqual([boxOf(after, "mover"), guides, into], [{ x: 320, y: 130, width: 40, height: 40 }, [vertical(320, 20, 320)], { mover: "board" }]);
  assert.equal(elementAt(pieces(after), { x: 340, y: 150 }, 1), "mover");
});

test("複数を動かすと、全体を囲む枠で合わせ、動かしている要素どうしと、その中の要素には合わせない", () => {
  const document = file(
    {
      first: frame(0, 0, 50, 50, ["inner", "resting"]),
      resting: shape(30, 30, 9, 9),
      inner: shape(45, 10, 70, 7),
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
  assert.deepEqual(carry(document, ["first", "second", "inner"], 28, 10, 1, 0.1).by, { dx: 28, dy: 10 }, "一緒に動く要素の、動かす前の位置");
  const holder = file({ card: shape(0, 0, 200, 200, { children: ["chip"] }), chip: shape(50, 60, 30, 30) }, ["card"]);
  assert.deepEqual(carry(holder, ["card"], 48, 57).guides, [], "動かす長方形の中の要素の、動かす前の位置");
});

test("動かし始めるまでは、ガイドを出さない", () => {
  const document = file({ mover: shape(0, 0, 40, 20), target: shape(2, 100, 40, 20) }, ["target", "mover"]);
  const pressed = pressAt("select", { x: 10, y: 10 }, pieces(document), ["mover"], false, undefined, 1);
  const still = dragTo(pressed, { x: 13, y: 10 }, 1);
  assert.deepEqual(travel(still, document).guides, []);
});

test("動かしている途中に文書が変わったら、変わった後の位置に合わせる。動かす要素が消えても止まらない", () => {
  const before = file({ mover: shape(0, 0, 40, 20), target: shape(200, 300, 11, 11) }, ["target", "mover"]);
  const held = dragTo(pressAt("select", { x: 10, y: 10 }, pieces(before), ["mover"], false, undefined, 1), { x: 63, y: 110 }, 1);
  const after = withRects(before, { mover: { x: 50 }, target: { x: 100 } });
  assert.deepEqual(travel(held, before), { dx: 53, dy: 100, guides: [] });
  assert.deepEqual(travel(held, after), { dx: 50, dy: 100, guides: [vertical(100, 100, 311)] });
  assert.deepEqual(release(held, 1, after, pieces(after)), { move: { ids: ["mover"], dx: 50, dy: 100 }, rects: { mover: { x: 100, y: 100 } } });

  const gone = file({ target: shape(200, 300, 11, 11) }, ["target"]);
  assert.doesNotThrow(() => travel(held, gone));
  assert.deepEqual(travel(held, gone), { dx: 53, dy: 100, guides: [] });
});

test("ガイドに合って元の位置に戻ったら、選んだままにして、何も変えない", () => {
  const document = file({ card: shape(0, 0, 300, 300), mover: shape(130, 130, 40, 40) }, ["card", "mover"]);
  const at = (x: number, y: number) => dragTo(dragTo(pressAt("select", { x: 140, y: 140 }, pieces(document), [], false, undefined, 1), { x: 200, y: 200 }, 1), { x, y }, 1);
  assert.deepEqual(release(at(143, 137), 1, document, pieces(document)), { select: ["mover"] });
  const held = travel(at(143, 137), document);
  assert.deepEqual([held.dx, held.dy, draggedRects(at(143, 137), document, pieces(document), held)], [0, 0, {}], "離す前の表示");
  assert.ok("move" in release(at(145, 137), 1, document, pieces(document)));

  const thirds = { width: 33.333333, height: 33.333333 };
  const rounded = file({ card: shape(0, 0, 300, 300), mover: { ...shape(133.333332, 133.333332, 0, 0), ...thirds } }, ["card", "mover"]);
  assert.deepEqual(release(at(143, 137), 1, rounded, pieces(rounded)), { select: ["mover"] }, "計算の誤差だけずれている");
});

const scattered = () =>
  file(
    {
      screen: frame(100, 50, 500, 500, ["group", "small"]),
      group: element(20, 30, 0, 0, { group: {}, children: ["wide"] }),
      wide: shape(-30, 10, 120, 40),
      small: shape(60, 200, 25, 15),
      front: shape(-40, -20, 60, 80),
    },
    ["screen", "front"],
  );
const ALL = ["front", "small", "wide"];

test("左、左右の中央、右、上、上下の中央、下に揃える。親が違っても、画面の上で揃う", () => {
  const document = scattered();
  const cases: [Arrangement["axis"], Arrangement["to"], [number, number, number]][] = [
    ["x", "start", [-40, -40, -40]],
    ["x", "center", [55, 72.5, 25]],
    ["x", "end", [150, 185, 90]],
    ["y", "start", [-20, -20, -20]],
    ["y", "center", [82.5, 115, 102.5]],
    ["y", "end", [185, 250, 225]],
  ];
  for (const [axis, to, places] of cases) {
    const after = withRects(document, arranged(document, pieces(document), ALL, { axis, to }));
    assert.deepEqual(ALL.map((id) => boxOf(after, id)), ALL.map((id, i) => ({ ...boxOf(document, id), [axis]: places[i] })), `${axis} ${to}`);
    const length = axis === "x" ? "width" : "height";
    const share = { start: 0, center: 0.5, end: 1, even: Number.NaN }[to];
    const lines = ALL.map((id) => boxOf(after, id)[axis] + boxOf(after, id)[length] * share);
    assert.deepEqual(lines, [lines[0], lines[0], lines[0]], `${axis} ${to}`);
  }
});

function gapsAfter(document: Contents, ids: string[], axis: Axis) {
  const length = axis === "x" ? "width" : "height";
  const changes = arranged(document, pieces(document), ids, { axis, to: "even" });
  const after = withRects(document, changes);
  const boxes = ids.map((id) => boxOf(after, id));
  return { changed: Object.keys(changes).sort(), gaps: boxes.slice(1).map((box, i) => box[axis] - (boxes[i]![axis] + boxes[i]![length])) };
}

const spaced = (places: [at: number, length: number][], axis: Axis) => {
  const entries = places.map(([at, length], i) => [`e${i}`, axis === "x" ? shape(at, 7 * i, length, 5) : shape(7 * i, at, 5, length)] as const);
  return file(Object.fromEntries(entries), entries.map(([id]) => id).reverse());
};

test("等間隔にすると、両端の要素を動かさず、間の要素だけを動かして、間隔を等しくする", () => {
  const cases: [string, [number, number][], number[], number][] = [
    ["大きさが違う", [[-50, 20], [0, 60], [70, 10], [190, 40]], [1, 2], 50],
    ["割り切れない", [[0, 10], [15, 10], [40, 10], [100, 10]], [1, 2], 70 / 3],
    ["右端の要素が、左端の順では最後でない", [[0, 10], [60, 10], [50, 100]], [1], 15],
    ["ぴったり並ぶ", [[0, 10], [12, 10], [20, 10]], [1], 0],
    ["小数の位置でぴったり並ぶ", [[0, 0.2], [0.1, 0.4], [0.6, 0.1]], [1], 0],
    ["もう等しい", [[0, 10], [20, 10], [40, 10]], [], 10],
    ["右の要素が、長い要素の右端の少し内側にある", [[0, 10], [40, 60], [85, 10]], [1], 7.5],
    ["左の要素が、長い要素の左端の少し内側にある", [[48, 16], [40, 400], [600, 80]], [1], 68],
    ["間の要素が、長い要素の左寄りに収まる", [[0, 10], [50, 10], [40, 60], [300, 10]], [1, 2], 220 / 3],
    ["長い要素の右端だけが、0.000001 ずれている", [[0, 10], [40, 60.000001], [90, 10]], [1], 10],
  ];
  for (const axis of ["x", "y"] as const) {
    for (const [name, places, moved, gap] of cases) {
      const { changed, gaps } = gapsAfter(spaced(places, axis), places.map((_, i) => `e${i}`), axis);
      assert.deepEqual(changed, moved.map((i) => `e${i}`), `${axis} ${name}`);
      for (const each of gaps) assert.ok(Math.abs(each - gap) < 1e-5, `${axis} ${name}: 間隔 ${gaps}`);
    }
  }
});

test("等間隔にしても、左右と上下の順番が入れ替わらず、もう一度押しても動かない", () => {
  const places = [0, 1, 2, 3].flatMap((at) => [0, 1, 3].map((length): [number, number] => [at, length]));
  const rows = (count: number): [number, number][][] =>
    count === 0 ? [[]] : rows(count - 1).flatMap((row) => places.slice(row.length && places.indexOf(row.at(-1)!)).map((place) => [...row, place]));
  const ids = ["e0", "e1", "e2", "e3"];
  for (const axis of ["x", "y"] as const) {
    const even = (document: Contents) => withRects(document, arranged(document, pieces(document), ids, { axis, to: "even" }));
    const middles = (document: Contents) => {
      const boxes = boxesOf(pieces(document));
      return ids.map((id) => boxes.get(id)!).map((box) => box[axis] + box[axis === "x" ? "width" : "height"] / 2);
    };
    for (const row of rows(ids.length)) {
      const document = spaced(row, axis);
      const after = even(document);
      const [was, now] = [middles(document), middles(after)];
      const swapped = was.some((a, i) => was.some((b, j) => a < b && now[i]! > now[j]! + 1e-5));
      const moved = `${axis} の向きに、[始まり, 長さ] が ${JSON.stringify(row)} の要素を等間隔にすると、まん中が ${JSON.stringify(was)} から ${JSON.stringify(now)} へ動く`;
      assert.ok(!swapped, `${moved}。順番が入れ替わっている。直し方: frontend/editor/tools/alignment.ts の spread で、要素のまん中の順に並べる。間隔が負になるなら、どれも動かさない`);
      assert.deepEqual(even(after), after, `${moved}。もう一度押すと、また動く`);
    }
  }
});

test("重なりが避けられなければ、等間隔にしても動かさない", () => {
  const cases: [string, [number, number][]][] = [
    ["背景と、その上の 3 個", [[0, 390], [20, 100], [140, 100], [260, 100]]],
    ["長い要素どうしが重なっている", [[0, 24], [10, 200], [20, 200]]],
    ["少しだけ足りない", [[0, 100], [90, 100], [199, 100]]],
  ];
  for (const axis of ["x", "y"] as const) {
    for (const [name, places] of cases) {
      const document = spaced(places, axis);
      assert.deepEqual(arranged(document, pieces(document), places.map((_, i) => `e${i}`), { axis, to: "even" }), {}, `${axis} ${name}`);
    }
  }
});

const apart = () =>
  file(
    {
      base: shape(10, 10, 20, 20),
      outer: frame(300.25, 300.5, 400, 400, ["holder"]),
      holder: element(10.5, 20.25, 0, 0, { group: {}, children: ["inner", "beside", "edge"] }),
      inner: frame(30.125, 10, 100, 100, ["icon", "list", "lost"]),
      icon: shape(5, 5, 20, 20),
      list: element(0.5, 0.25, 0, 0, { group: {}, children: ["item"] }),
      item: shape(50, 50, 30, 30),
      lost: shape(-330.875, 60, 20, 20),
      beside: shape(0, 200, 10, 10),
      edge: shape(20, 250, 10, 10),
      front: shape(900, 900, 20, 20),
      over: shape(400, 100, 20, 20),
    },
    ["base", "outer", "front", "over"],
  );

const checkInSight = (document: Contents, cases: [string, string[], Arrangement, { [id: string]: number }, { [id: string]: string }][]) => {
  for (const [name, selected, arrangement, places, into] of cases) {
    const changes = arranged(document, pieces(document), selected, arrangement);
    assert.deepEqual(newParents(changes), into, name);
    const after = withRects(document, changes);
    for (const [id, at] of Object.entries(places)) {
      const box = boxOf(after, id);
      assert.deepEqual(box, { ...boxOf(document, id), [arrangement.axis]: at }, `${name} ${id}`);
      if (id in into) assert.equal(elementAt(pieces(after), { x: box.x + 5, y: box.y + 5 }, 1, unitsIn(pieces(after), [])), id, `${name} ${id}`);
    }
    assert.deepEqual(withRects(after, arranged(after, pieces(after), selected, arrangement)), after, `${name}: もう一度押す`);
    const shown = chosenOf(document, document.pages![0], pieces(document), Object.keys(changes));
    const { axis } = arrangement;
    const values = shown.map((element) => [element.id, { [axis]: tidy(element[axis] + boxOf(after, element.id)[axis] - boxOf(document, element.id)[axis]) }]);
    assert.deepEqual(withRects(document, positioned(document, "page", Object.fromEntries(values))), after, `${name}: 同じ位置を、右の欄に入れる`);
  }
};

test("揃えるか等間隔にした結果、フレームの中に見える部分がなくなる要素は、外へ移す。画面の上では、揃えた所に見える", () => {
  checkInSight(apart(), [
    ["左を揃える", ["item", "base", "icon"], { axis: "x", to: "start" }, { icon: 10, item: 10 }, { icon: "", item: "" }],
    ["上を揃える", ["item", "base", "icon"], { axis: "y", to: "start" }, { icon: 10, item: 10 }, { icon: "", item: "" }],
    ["外側のフレームの中に見える", ["beside", "item", "icon"], { axis: "x", to: "start" }, { icon: 310.75, item: 310.75 }, { icon: "outer", item: "outer" }],
    ["別のフレームの上に揃う", ["over", "beside"], { axis: "y", to: "end" }, { over: 510.75 }, {}],
    ["横に等間隔", ["base", "icon", "front"], { axis: "x", to: "even" }, { icon: 455 }, { icon: "outer" }],
    ["縦に等間隔", ["base", "item", "front"], { axis: "y", to: "even" }, { item: 450 }, { item: "outer" }],
    ["等間隔の端が、初めから見えない", ["lost", "icon", "front"], { axis: "x", to: "even" }, { lost: 10, icon: 455 }, { icon: "outer" }],
    ["初めから見えない要素が、もう揃っている", ["base", "lost", "icon"], { axis: "x", to: "start" }, { lost: 10, icon: 10 }, { icon: "" }],
  ]);
});

test("揃えるか等間隔にした結果、角丸の縁が、フレームの角に細く残るか、1 点で接するだけの要素も、外へ移す", () => {
  const document = file(
    {
      screen: frame(0, 0, 200, 200, ["thin", "thick", "touching"]),
      thin: shape(100, 189.54, 70, 70, rectangle(35)),
      thick: shape(100, 189.32, 70, 70, rectangle(35)),
      touching: shape(100, 196, 20, 30, rectangle(10)),
      base: shape(0, 400, 20, 20),
      ...Object.fromEntries([239.54, 239.32, 198, 429.08, 428.64].map((at) => [`at${at}`, shape(at, 400, 20, 20)])),
    },
    ["screen", "base", "at239.54", "at239.32", "at198", "at429.08", "at428.64"],
  );
  const cases: [string, string[], Arrangement["to"], number, boolean][] = [
    ["thin", ["base", "at239.54"], "end", 189.54, true],
    ["thick", ["base", "at239.32"], "end", 189.32, false],
    ["thin", ["base", "at429.08"], "even", 189.54, true],
    ["thick", ["base", "at428.64"], "even", 189.32, false],
    ["touching", ["base", "at198"], "end", 198, true],
  ];
  for (const [id, others, to, x, out] of cases) {
    const changes = arranged(document, pieces(document), [id, ...others], { axis: "x", to });
    const after = withRects(document, changes);
    const box = boxOf(after, id);
    assert.deepEqual([newParents(changes)[id], box.x], [out ? "" : undefined, x], `${id} ${to}`);
    if (out) assert.equal(elementAt(pieces(after), { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 1), id, `${id} ${to}`);
  }
});

test("揃えるか等間隔にした結果、中心が、入っているフレームか図形の外へ出る要素も、外へ移す。中心がちょうど端にあるか、初めから外にあれば、見える部分がある限り残す", () => {
  for (const [kind, look] of HOLDERS) {
    for (const axis of ["x", "y"] as const) {
      const box = (at: number, length: number, side: number, more = {}) => (axis === "x" ? shape(at, side, length, 10, more) : shape(side, at, 10, length, more));
      const document = file(
        {
          holder: element(100, 100, 200, 200, { ...look, children: ["card", "item", "wide", "line", "peek"] }),
          card: box(50, 40, 95, { children: ["chip"] }),
          chip: box(10, 20, 0),
          item: box(50, 40, 95),
          wide: box(-150, 500, 95),
          line: box(50, 0, 95, { rectangle: undefined, line: { stroke, opacity: 100, rising: false } }),
          peek: box(185, 40, 95),
          ...Object.fromEntries([80, 79, 281, 280, 260, 430, -600].map((at) => [`at${at}`, box(at, 40, 400)])),
        },
        ["holder", "at80", "at79", "at281", "at280", "at260", "at430", "at-600"],
      );
      const [start, center, end] = (["start", "center", "end"] as const).map((to) => ({ axis, to }));
      const cases: Parameters<typeof checkInSight>[1] = [
        ["始まりの側で、半分が中にある", ["item", "at80"], start!, { item: 80 }, {}],
        ["始まりの側で、半分より少しだけ外にある", ["item", "at79"], start!, { item: 79 }, { item: "" }],
        ["終わりの側で、半分が中にある", ["item", "at280"], end!, { item: 280 }, {}],
        ["終わりの側で、半分より少しだけ外にある", ["item", "at281"], end!, { item: 281 }, { item: "" }],
        ["中の長方形の中の要素", ["chip", "at281"], end!, { chip: 301 }, { chip: "" }],
        ["中の長方形ごと", ["card", "at281"], end!, { card: 281, chip: 291 }, { card: "" }],
        ["入れ物より大きく、中心は中にある", ["wide", "at430"], end!, { wide: -30 }, {}],
        ["入れ物より大きく、中心が外へ出る", ["wide", "at-600"], center!, { wide: -325 }, { wide: "" }],
        ["直線が、終わりの端に揃う", ["line", "at260"], end!, { line: 300 }, {}],
        ["初めから中心が外にある", ["peek", "at281"], start!, { peek: 281 }, {}],
        ["初めから中心が外にあり、離れる", ["peek", "at430"], end!, { peek: 430 }, { peek: "" }],
      ];
      checkInSight(document, cases.map(([name, ...rest]) => [`${kind} ${axis} ${name}`, ...rest]));
    }
  }
});

test("揃えた要素の中心が図形の中にあるかは、囲む枠ではなく、描かれる形で決める", () => {
  for (const [kind, look, into] of [["長方形", kinds.長方形, {}], ["角丸の長方形", rectangle(80), { item: "" }], ["楕円", kinds.楕円, { item: "" }], ["多角形", kinds.多角形, { item: "" }]] as const) {
    const document = file({ holder: element(100, 100, 200, 200, { ...look, children: ["item"] }), item: shape(90, -5, 40, 40), mark: shape(95, 400, 40, 10) }, ["holder", "mark"]);
    checkInSight(document, [[kind, ["item", "mark"], { axis: "x", to: "start" }, { item: 95 }, into]]);
  }
});

test("重なった入れ物の中の要素を揃えると、中心が中に残る、いちばん内側のフレームか図形に入れる。外側のフレームから出たら、その中の図形からも出す", () => {
  for (const [outerKind, outer] of HOLDERS) {
    for (const [innerKind, inner] of HOLDERS) {
      const document = file(
        {
          outer: element(0, 0, 300, 300, { ...outer, children: ["inner", "mark"] }),
          inner: element(200, 100, 200, 100, { ...inner, children: ["wide", "group"] }),
          wide: shape(-60, 40, 100, 20),
          group: element(10, 40, 0, 0, { group: {}, children: ["dot"] }),
          dot: shape(30, 0, 20, 20),
          mark: shape(250, 200, 20, 20),
          ...Object.fromEntries([100, 230, 350, 370, 500].map((at) => [`at${at}`, shape(at, 400, 20, 20)])),
        },
        ["outer", "at100", "at230", "at350", "at370", "at500"],
      );
      const [start, end] = (["start", "end"] as const).map((to) => ({ axis: "x" as const, to }));
      const cases: Parameters<typeof checkInSight>[1] = [
        ["どちらの中にも残る", ["dot", "at230"], start!, { dot: 230 }, {}],
        ["内側だけから出る", ["dot", "at100"], start!, { dot: 100 }, { dot: "outer" }],
        ["外側だけから出る", ["dot", "at370"], end!, { dot: 370 }, outer === HOLDERS[0]![1] ? { dot: "" } : {}],
        ["内側には初めから端だけが掛かり、外側から出る", ["wide", "at350"], end!, { wide: 270 }, outer === HOLDERS[0]![1] ? { wide: "" } : {}],
        ["どちらからも出る", ["dot", "at500"], end!, { dot: 500 }, { dot: "" }],
        ["親が違う 2 つが出る", ["mark", "dot", "at500"], end!, { dot: 500, mark: 500 }, { dot: "", mark: "" }],
      ];
      checkInSight(document, cases.map(([name, ...rest]) => [`${outerKind}の中の${innerKind} ${name}`, ...rest]));
      const both = withRects(document, arranged(document, pieces(document), ["mark", "dot", "at500"], end!));
      assert.deepEqual(both.pages![0]!.children, ["outer", "at100", "at230", "at350", "at370", "at500", "dot", "mark"], "重なり順");
    }
  }
});

test("自動配置に並んだ図形の中の要素を揃えると、並びの中では図形に残して揃えた所に置き、並びの外へ出たら外へ移す。並んだフレームからは、並びの中へ移す。図形の中のフレームからは、図形の中へ移す", () => {
  for (const [kind, look] of HOLDERS) {
    const document = laidOut(
      file(
        {
          list: frame(0, 0, 300, 300, ["card"], { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) } }),
          card: element(0, 0, 100, 100, { ...look, children: ["dot", "photo"] }),
          photo: frame(30, 30, 40, 40, ["tag"]),
          tag: shape(10, 10, 20, 20),
          dot: shape(40, 40, 20, 20),
          at200: shape(200, 400, 20, 20),
          at400: shape(400, 400, 20, 20),
        },
        ["list", "at200", "at400"],
      ),
    );
    const end = { axis: "x", to: "end" } as const;
    const changes = arranged(document, pieces(document), ["dot", "at200"], end);
    const nested = arranged(document, pieces(document), ["tag", "at200"], end);
    const holder = look === HOLDERS[0]![1] ? "list" : "card";
    assert.deepEqual(newParents(nested), { tag: holder }, kind);
    if (holder === "list") assert.deepEqual(newParents(changes), { dot: "list" });
    else assert.deepEqual([newParents(changes), boxOf(laidOut(withRects(document, changes)), "dot").x], [{}, 200], kind);
    checkInSight(document, [[kind, ["dot", "at400"], end, { dot: 400 }, { dot: "" }]]);
  }
});

test("揃えるか等間隔にしても、揃えた所にある別のフレームや図形の中へは入れない", () => {
  for (const [kind, look] of HOLDERS) {
    const document = file(
      {
        base: shape(0, 700, 20, 20),
        card: element(100, 0, 200, 200, { ...look, children: ["chip"] }),
        plate: element(360, 0, 200, 200, { ...look, children: [] }),
        chip: shape(90, 90, 20, 20),
        near: shape(110, 300, 20, 20),
        far: shape(900, 900, 20, 20),
      },
      ["base", "card", "plate", "near", "far"],
    );
    checkInSight(document, [
      [`${kind}の上に揃う`, ["near", "chip"], { axis: "y", to: "start" }, { near: 90 }, {}],
      [`${kind}から出て、別の${kind}の上に、等間隔に並ぶ`, ["base", "chip", "far"], { axis: "x", to: "even" }, { chip: 450 }, { chip: "" }],
    ]);
  }
});

test("選んだグループは、枠で 1 つの要素として揃える。枠の中心がフレームか図形の外へ出るか、中の要素がどれも重ならなくなると、グループごと外へ移す", () => {
  const group = (x: number, y: number, children: string[]) => element(x, y, 0, 0, { group: {}, children });
  for (const [kind, look] of HOLDERS) {
    const document = file(
      {
        outer: frame(0, 0, 900, 900, ["holder"]),
        holder: group(10, 10, ["screen"]),
        screen: element(190, 190, 200, 200, { ...look, children: ["pair", "wide", "fixed"] }),
        pair: group(20, 90, ["a", "b"]),
        a: shape(0, 0, 20, 20),
        b: shape(40, 0, 20, 20),
        wide: group(0, 60, ["c", "d"]),
        c: shape(0, 0, 20, 20),
        d: shape(400, 0, 20, 20),
        fixed: group(20, 120, ["e"]),
        e: shape(0, 0, 60, 20, { locked: true }),
        ...Object.fromEntries([0, 50, 90, 169, 170, 210, 1000].map((at) => [`at${at}`, shape(at, 1000, 20, 20)])),
      },
      ["outer", "at0", "at50", "at90", "at169", "at170", "at210", "at1000"],
    );
    const start = { axis: "x", to: "start" } as const;
    checkInSight(document, [
      [`${kind} 中の要素がどれも見えない`, ["pair", "at50"], start, { pair: 50, a: 50, b: 90 }, { pair: "outer" }],
      [`${kind} 中心がちょうど端にある`, ["pair", "at170"], start, { pair: 170 }, {}],
      [`${kind} 中の 1 つは見えるが、中心が外へ出る`, ["pair", "at169"], start, { pair: 169 }, { pair: "outer" }],
      [`${kind} 中心は中にあるが、中の要素がどれも見えない`, ["wide", "at90"], start, { wide: 90 }, { wide: "outer" }],
      [`${kind} 横に等間隔`, ["at0", "pair", "at1000"], { axis: "x", to: "even" }, { pair: 480, a: 480 }, { pair: "outer" }],
      [`${kind} 中がロック中の要素だけのグループ`, ["fixed", "at210"], start, { fixed: 210 }, {}],
    ]);
    assert.deepEqual(newParents(arranged(document, pieces(document), ["fixed", "at90"], start)), { fixed: "outer" }, `${kind} 中がロック中の要素だけのグループの、中心が外へ出る`);
  }
});

test("どの種類の要素も、揃えて見えなくなるなら外へ移す", () => {
  for (const [kind, look] of HOLDERS) {
    const document = everyKind();
    document.elements!.screen = { ...document.elements!.screen!, frame: undefined, ...look };
    const changes = arranged(document, pieces(document), ["front", "button", "photo", "label", "shape", "circle", "falling", "star", "straight", "drop"], { axis: "x", to: "end" });
    assert.deepEqual(newParents(changes), { shape: "", label: "", photo: "", button: "", circle: "", falling: "", star: "", straight: "", drop: "" }, kind);
    const after = withRects(document, changes);
    assert.deepEqual(["shape", "label", "photo", "button", "circle", "falling", "star", "straight", "drop"].map((id) => boxOf(after, id).x), [400, 390, 350, 370, 430, 410, 410, 410, 420], kind);
  }
});

test("揃えるか等間隔にした結果、外へ移す要素の上に、前から重なっていた要素は、手前に残す。前は離れていた要素は、手前に出さない", () => {
  const document = () =>
    file(
      {
        outer: frame(0, 0, 1000, 1000, ["inner", "title", "label", "mark", "aside", "wide"]),
        inner: frame(0, 0, 100, 100, ["base", "chip"]),
        base: shape(10, 10, 80, 20),
        chip: shape(20, 60, 60, 20),
        title: shape(40, 12, 40, 16),
        label: shape(300, 10, 60, 20),
        mark: shape(420, 15, 20, 10),
        aside: shape(300, 500, 60, 20),
        wide: shape(80, 12, 220, 16),
      },
      ["outer"],
    );
  const inFront = (ids: string[], arrangement: Arrangement) => {
    const changes = arranged(document(), pieces(document()), ids, arrangement);
    return [newParents(changes), withRects(document(), changes).elements!.outer!.children];
  };
  assert.deepEqual(inFront(["base", "label", "mark"], { axis: "x", to: "end" }), [{ base: "outer" }, ["inner", "title", "label", "mark", "aside", "wide", "base"]], "前は離れていた");
  assert.deepEqual(inFront(["base", "title"], { axis: "x", to: "end" }), [{}, ["inner", "title", "label", "mark", "aside", "wide"]], "外へ移す要素がない");
  assert.deepEqual(inFront(["base", "wide"], { axis: "x", to: "end" }), [{ base: "outer", wide: "outer" }, ["inner", "title", "label", "mark", "aside", "base", "wide"]], "前から重なり、もう揃っている");
  assert.deepEqual(inFront(["base", "title", "mark"], { axis: "x", to: "end" }), [{ base: "outer", title: "outer" }, ["inner", "label", "mark", "aside", "wide", "base", "title"]], "手前に残した要素に、前は離れていた要素が重なる");
  const cut = file(
    { screen: frame(0, 0, 100, 100, ["card"]), card: shape(60, 10, 80, 20), photo: shape(110, 0, 100, 60) },
    ["screen", "photo"],
  );
  const toEnd = () => withRects(cut, arranged(cut, pieces(cut), ["card", "photo"], { axis: "x", to: "end" })).pages![0]!.children;
  assert.deepEqual(toEnd(), ["screen", "photo", "card"], "切れて見えない所でだけ重なっていた");
  assert.deepEqual(carry(cut, ["card", "photo"], 0, 200, 1, 0.25).after.pages![0]!.children, ["screen", "photo", "card"], "切れて見えない所でだけ重なっていた要素を、一緒に動かす");
  Object.assign(cut.elements!.photo!, { x: 90 });
  assert.deepEqual(toEnd(), ["screen", "card", "photo"], "見えている所で重なっていた");
  const beside = file(
    { chip: shape(120, 10, 20, 20), screen: frame(0, 0, 100, 100, ["photo"]), photo: shape(60, 0, 100, 60) },
    ["chip", "screen"],
  );
  assert.deepEqual(carry(beside, ["chip", "photo"], -40, 0).after.elements!.screen!.children, ["photo", "chip"], "手前の要素の、切れて見えない所でだけ重なっていた");

  const row = file(
    {
      screen: frame(0, 0, 600, 400, ["card", "plate", "over", "first", "last"]),
      card: shape(0, 0, 100, 100, { children: ["base"] }),
      base: shape(60, 10, 30, 20),
      plate: shape(200, 10, 40, 20, { children: ["tag"] }),
      tag: shape(-200, 0, 100, 20),
      over: shape(500, 300, 20, 20),
      first: shape(0, 200, 20, 20),
      last: shape(580, 200, 20, 20),
    },
    ["screen"],
  );
  const inRow = withRects(row, arranged(row, pieces(row), ["first", "base", "plate", "last"], { axis: "x", to: "even" }));
  assert.deepEqual(inRow.elements!.screen!.children, ["card", "over", "first", "last", "base", "plate"], "等間隔にしても、はみ出した子が重なる");

  const spread = document();
  spread.elements!.first = shape(0, 0, 20, 20);
  spread.pages![0]!.children!.push("first");
  const evenly = (ids: string[]) => {
    const changes = arranged(spread, pieces(spread), ids, { axis: "x", to: "even" });
    return [newParents(changes), withRects(spread, changes).elements!.outer!.children];
  };
  assert.deepEqual(evenly(["first", "base", "title", "mark"]), [{ base: "outer" }, ["inner", "title", "label", "mark", "aside", "wide", "base"]], "前は重なり、等間隔にすると離れる");
  Object.assign(spread.elements!.base!, { x: 45, width: 20 });
  Object.assign(spread.elements!.chip!, { x: 40, width: 20 });
  assert.deepEqual(evenly(["base", "chip", "mark", "first"]), [{ base: "outer", chip: "outer" }, ["inner", "title", "label", "mark", "aside", "wide", "base", "chip"]], "位置の順と重なり順が逆でも、重なり順で置く");
});

test("部品がいくつかの形に分かれる共通部品は、揃えて、どの形も見えなくなるときだけ外へ移す", () => {
  for (const [kind, look] of HOLDERS) {
    const document = file(
      {
        screen: frame(100, 0, 200, 200, ["pair"]),
        pair: element(100, 50, 1, 1, { instance: { component: "pair", choice: null, texts: null } }),
        slot: element(400, 0, 20, 200, { ...look, children: ["twin"] }),
        twin: element(-10, 50, 1, 1, { instance: { component: "pair", choice: null, texts: null } }),
        side: shape(365, 300, 20, 20),
        root: element(0, 0, 0, 0, { group: {}, children: ["left", "right"] }),
        left: shape(0, 0, 30, 20),
        right: shape(60, 0, 30, 20),
        near: shape(60, 300, 20, 20),
        far: shape(0, 300, 20, 20),
      },
      ["screen", "slot", "side", "near", "far"],
      { components: { pair: [{ choice: null, root: "root" }] } },
    );
    checkInSight(document, [
      ["右の形だけが見える", ["pair", "near"], { axis: "x", to: "start" }, { pair: 60 }, {}],
      ["どちらの形も見えない", ["pair", "far"], { axis: "x", to: "start" }, { pair: 0 }, { pair: "" }],
      [`すき間だけが${kind}に重なる`, ["twin", "side"], { axis: "x", to: "start" }, { twin: 365 }, { twin: "" }],
    ]);
  }
});

test("2 個では等間隔にせず、1 個では揃えない。祖先も選んでいる要素、非表示とロック中の要素は、数に入れない", () => {
  const document = scattered();
  const count = (ids: string[], to: Arrangement["to"]) => Object.keys(arranged(document, pieces(document), ids, { axis: "x", to })).length;
  assert.deepEqual([count(["front", "small"], "even"), count(["front", "screen", "small"], "even"), count(ALL, "even")], [0, 0, 1]);
  assert.deepEqual([count(["front"], "start"), count(["front"], "even"), count(["screen", "wide"], "start"), count(["front", "small"], "start")], [0, 0, 0, 1]);
  for (const state of [{ hidden: true }, { locked: true }]) {
    Object.assign(document.elements!.small!, { hidden: false, locked: false }, state);
    assert.deepEqual([count(ALL, "even"), count(["front", "small"], "start"), count(["small"], "even")], [0, 0, 0], JSON.stringify(state));
  }
});

test("揃えた位置と動かした位置に、計算の誤差を残さない", () => {
  const fractions = file({ mover: shape(10.1, 0.0625, 10, 10), target: shape(45.3, 100, 30, 30) }, ["target", "mover"]);
  const { by, after } = carry(fractions, ["mover"], 34, 40);
  assert.deepEqual([by, after.elements!.mover!.x, after.elements!.mover!.y], [{ dx: 35.2, dy: 40 }, 45.3, 40.0625]);
  const upright = file({ mover: shape(0.0625, 10.1, 10, 10), target: shape(100, 45.3, 30, 30) }, ["target", "mover"]);
  assert.equal(carry(upright, ["mover"], 40, 34).after.elements!.mover!.y, 45.3);
  const framed = file({ screen: frame(20.1, 20.1, 100, 100, ["mover"]), mover: shape(10.1, 10.1, 10, 10) }, ["screen"]);
  const { x, y } = carry(framed, ["mover"], 300, 300).after.elements!.mover!;
  assert.deepEqual([x, y], [330.2, 330.2], "フレームの外へ移した位置");
  const document = file({ base: shape(0.1, 0, 10, 10), other: frame(0.2, 0, 50, 50, ["child"]), child: shape(0.7, 0, 10, 10) }, ["base", "other"]);
  assert.deepEqual(arranged(document, pieces(document), ["base", "child"], { axis: "x", to: "start" }), { child: { x: -0.1, y: 0 } });
});

test("動かしていない向きの値と、もう揃っている位置は変えない", () => {
  const fine = file({ mover: shape(0.1234567, 0.7654321, 10, 10) }, ["mover"]);
  const moved = (dx: number, dy: number) => {
    const { x, y } = carry(fine, ["mover"], dx, dy).after.elements!.mover!;
    return [x, y];
  };
  assert.deepEqual([moved(20, 0), moved(0, 20)], [[20.123457, 0.7654321], [0.1234567, 20.765432]]);

  const center = (document: Contents) => withRects(document, arranged(document, pieces(document), ["first", "second"], { axis: "x", to: "center" }));
  const once = center(file({ first: shape(33.333333, 0, 10, 10), second: shape(100, 0, 31, 10) }, ["first", "second"]));
  assert.notEqual(once.elements!.first!.x, 33.333333);
  assert.deepEqual(center(once), once);
});
