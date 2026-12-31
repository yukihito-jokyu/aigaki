import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { center, nextZoom, pan, toDocument, type View, wheelZoom, zoomTo } from "../canvas/view.ts";
import { createEngine } from "../../render/painter.ts";
import { type Node, resolve } from "../../render/scene.ts";
import { drawnFrame } from "./frames.ts";
import { areaOf, arranged, cornerShown, cursorTo, draggedRects, dragInView, dragTo, handleAt, type Held, holdersOf, isOutOfView, landingOf, layered, newParents, positioned, type Press, pressAt, pressedAgain, type Rects, release, type Released, reshaped, snapped, withRects } from "./gestures.ts";
import { asOriginal, color, combined, corner, drop, element, everyKind, file, inGroup, kinds, layout, picture, rectangle, registered, stroke } from "./sample.ts";
import { chosenOf, contains, type Corner, elementAt, movable, outlinesOf, piecesOf, type Point, unitsIn } from "./selection.ts";

const engine = createEngine(await CanvasKitInit(), new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer, async () => undefined);

type Start = { selected?: string[]; shift?: boolean; zoom?: number; resizable?: string[] };

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const point = ([x, y]: [number, number]): Point => ({ x, y });
const boxOf = (document: Contents, id: string) => {
  const [{ x, y, width, height }] = outlinesOf(document, pieces(document), [id], true);
  return { x, y, width, height };
};
const paintedAt = (document: Contents, at: Point) => {
  const drawn = (nodes: Node[]): Node[] =>
    nodes.filter((node) => node.type !== "frame" || contains(node, at)).flatMap((node) => [node, ...(node.type === "frame" ? drawn(node.children) : [])]);
  const painted = drawn(resolve(document, document.pages![0]!)).filter((node) => contains(node, at) && (!("fill" in node) || node.fill?.a) && !("opacity" in node && node.opacity === 0));
  return painted.at(-1)?.id;
};
const handle = (document: Contents, resizable: string[], at: Point, zoom = 1) =>
  handleAt(pieces(document), outlinesOf(document, pieces(document), resizable, true), at, zoom);

function press(document: Contents, from: [number, number], { selected = [], shift = false, zoom = 1, resizable = [] }: Start = {}) {
  const shown = pieces(document);
  return pressAt("select", point(from), shown, selected, shift, handle(document, resizable, point(from), zoom), zoom);
}

function drag(document: Contents, from: [number, number], path: [number, number][], start: Start = {}) {
  const { zoom = 1 } = start;
  const pressed = path.reduce<Press>((now, to) => dragTo(now, point(to), zoom), press(document, from, start));
  return release(pressed, zoom, document, pieces(document));
}

const FIXED = { widthBy: "", heightBy: "" };

test("押して離すと、押した要素だけを選ぶ。何もない所では、選択を外す", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [120, 120], [[120, 120]], { selected: ["front", "shape"] }), { select: ["shape"] });
  assert.deepEqual(drag(document, [120, 120], [[122, 123]], { selected: ["front"] }), { select: ["shape"] });
  assert.deepEqual(drag(document, [350, 50], [[350, 50]], { selected: ["front"] }), { select: [] });
});

test("Shift を押しながら押すか囲むと、いまの選択に足す", () => {
  const document = everyKind();
  const start = { selected: ["front"], shift: true };
  assert.deepEqual(drag(document, [120, 120], [[120, 120]], start), { select: ["front", "shape"] });
  assert.deepEqual(drag(document, [90, 90], [[190, 190]], start), { select: ["front", "shape"] });
  assert.deepEqual(drag(document, [90, 90], [[90, 90]], start), { select: ["front"] });
  const moved = drag(document, [120, 120], [[130, 120]], start);
  assert.ok("move" in moved);
  assert.deepEqual(moved.move.ids, ["shape", "front"], "選んでいない要素から動かす");
});

test("選んである要素を、Shift を押しながら押して離すと、その要素だけを選択から外す", () => {
  const document = everyKind();
  const start = { selected: ["shape", "front", "label"], shift: true };
  assert.deepEqual(drag(document, [420, 120], [[420, 120]], start), { select: ["shape", "label"] });
  assert.deepEqual(drag(document, [420, 120], [[422, 123]], start), { select: ["shape", "label"] }, "カーソルが少し動いた");
  assert.deepEqual(drag(document, [420, 120], [], { selected: ["front"], shift: true }), { select: [] }, "最後の 1 個");
  assert.deepEqual(drag(document, [90, 90], [[190, 190]], start), { select: ["shape", "front", "label"] }, "範囲で囲む");
});

test("選んである要素を、Shift を押しながらドラッグすると、外さずに、選んだすべてを動かす", () => {
  const released = drag(everyKind(), [420, 120], [[450, 120], [430, 120]], { selected: ["front", "label"], shift: true });
  assert.ok("move" in released);
  assert.deepEqual(released.move, { ids: ["label", "front"], dx: 10, dy: 0 });
});

test("範囲は、どの向きに囲んでも同じになる", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [90, 90], [[190, 190]]), { select: ["shape"] });
  assert.deepEqual(drag(document, [90, 310], [[500, 90]]), { select: ["screen", "front"] });
  assert.deepEqual(areaOf({ kind: "area", kept: [], moved: true, from: { x: 5, y: 9 }, to: { x: 1, y: 2 } }), { x: 1, y: 2, width: 4, height: 7 });
});

test("選んでいない要素を押したら、押したときに選んで、そのまま動かす", () => {
  const document = everyKind();
  const pressed = press(document, [120, 120], { selected: ["front"] });
  assert.deepEqual(pressed.kind === "move" && pressed.ids, ["shape"]);
  assert.deepEqual(drag(document, [120, 150], [[140, 115]], { selected: ["front"] }), {
    move: { ids: ["shape"], dx: 20, dy: -35 },
    rects: { shape: { x: 30, y: -25 } },
  });
});

test("フレームを出たとみなすのは、カーソルが端を越えたときだけにする", () => {
  const document = everyKind();
  const { x, y, width, height } = boxOf(document, "screen");
  const into = (to: [number, number]) => landingOf(dragTo(press(document, [120, 120]), point(to), 1), document, pieces(document))?.into;
  for (const inside of [[x, 150], [x + width - 1, 150], [150, y], [150, y + height - 1]] as [number, number][]) assert.deepEqual(into(inside), ["screen"], `${inside}`);
  for (const outside of [[x - 1, 150], [x + width, 150], [150, y - 1], [150, y + height]] as [number, number][]) assert.deepEqual(into(outside), [""], `${outside}`);
});

test("選んだ要素のどれかを動かすと、親が違う要素も、画面の上で同じだけ動く", () => {
  const document = everyKind();
  const selected = ["shape", "label", "photo", "button", "front"];
  const released = drag(document, [420, 120], [[450, 110]], { selected });
  assert.ok("move" in released);
  assert.deepEqual(released.move, { ids: selected, dx: 30, dy: -10 });

  for (const id of selected) {
    const [from, to] = [boxOf(document, id), boxOf(withRects(document, released.rects), id)];
    assert.deepEqual([to.x - from.x, to.y - from.y], [30, -10], id);
  }
});

test("親と子を一緒に選んでも、子が二重に動かない", () => {
  const document = everyKind();
  const released = drag(document, [105, 105], [[115, 115]], { selected: ["shape", "screen", "label"] });
  assert.ok("move" in released);
  assert.deepEqual(released.rects, { screen: { x: 110, y: 110 } });
  assert.deepEqual(boxOf(withRects(document, released.rects), "shape"), { x: 120, y: 120, width: 50, height: 50 });
});

const grouped = () =>
  file(
    {
      screen: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["outer", "beside"] }),
      outer: element(10, 10, 0, 0, { group: {}, children: ["back", "inner", "holder"] }),
      back: element(0, 0, 200, 40, rectangle()),
      inner: element(0, 50, 0, 0, { group: {}, children: ["first", "second"] }),
      first: element(0, 0, 40, 40, rectangle()),
      second: element(60, 0, 40, 40, rectangle()),
      holder: element(0, 100, 100, 100, { frame: { mode: "" }, children: ["icon", "deep"] }),
      icon: element(10, 10, 30, 30, rectangle()),
      deep: element(60, 60, 0, 0, { group: {}, children: ["dot"] }),
      dot: element(0, 0, 30, 30, rectangle()),
      beside: element(300, 10, 40, 40, rectangle()),
      pair: element(500, 0, 0, 0, { group: {}, children: ["left", "right"] }),
      left: element(0, 0, 40, 40, rectangle()),
      right: element(60, 0, 40, 40, rectangle()),
    },
    ["screen", "pair"],
  );

const spots = { back: [150, 20], first: [20, 70], second: [80, 70], holder: [100, 200], icon: [30, 130], dot: [80, 180], beside: [310, 20], left: [510, 10], right: [570, 10] } satisfies { [id: string]: [number, number] };

const select = (id: keyof typeof spots, start: Start = {}) => {
  const released = drag(grouped(), spots[id], [], start);
  assert.ok("select" in released);
  return released.select;
};

const selectTwice = (id: keyof typeof spots, selected: string[], detail = 2) => {
  const shown = pieces(grouped());
  const again = pressedAgain(press(grouped(), spots[id], { selected }), shown, { detail, shiftKey: false }, 1)!;
  const released = release(again, 1, grouped(), shown);
  assert.ok("select" in released);
  return released.select;
};

test("グループの中の要素を押すと、いちばん外側のグループを選び、そのまま動かす。グループでない親は飛ばす", () => {
  for (const id of ["back", "first", "second", "holder", "icon", "dot"] as const) assert.deepEqual(select(id), ["outer"], id);
  assert.deepEqual([select("beside"), select("left")], [["beside"], ["pair"]]);
  assert.deepEqual(select("first", { selected: ["screen"] }), ["outer"], "外のフレームを選んでいる");

  const start = { selected: ["outer", "pair"] };
  assert.deepEqual(select("first", start), ["outer"]);
  assert.deepEqual(drag(grouped(), spots.first, [[30, 75]], start), {
    move: { ids: ["outer", "pair"], dx: 10, dy: 5 },
    rects: { outer: { x: 20, y: 15 }, pair: { x: 510, y: 5 } },
  });
  assert.deepEqual(drag(grouped(), spots.first, [[30, 75]]), { move: { ids: ["outer"], dx: 10, dy: 5 }, rects: { outer: { x: 20, y: 15 } } });
});

test("Shift を押しながらの足し引きは、グループを単位にする", () => {
  assert.deepEqual(select("left", { selected: ["beside"], shift: true }), ["beside", "pair"]);
  assert.deepEqual(select("right", { selected: ["beside", "pair"], shift: true }), ["beside"]);
  assert.deepEqual(select("back", { selected: ["first"], shift: true }), ["first", "back"], "中を選んでいるグループの中");
});

test("グループの中を選んでいる間は、同じグループの中を 1 回押すと選べる。外を押すと、元に戻る", () => {
  assert.deepEqual([select("back", { selected: ["inner"] }), select("first", { selected: ["back"] }), select("second", { selected: ["first"] })], [["back"], ["inner"], ["second"]]);
  assert.deepEqual([select("dot", { selected: ["icon"] }), select("right", { selected: ["first"] })], [["deep"], ["pair"]]);
  assert.deepEqual(select("back", { selected: ["beside"] }), ["outer"], "外の要素を選んだ後");
  assert.deepEqual(select("back", { selected: ["outer", "first"] }), ["outer"], "一覧で、グループと中の要素を一緒に選んでいる");
});

test("ダブルクリックすると、押した所にある、1 段内側のグループか要素を選ぶ", () => {
  assert.deepEqual([selectTwice("first", ["outer"]), selectTwice("first", ["inner"]), selectTwice("first", ["first"])], [["inner"], ["first"], ["first"]]);
  assert.deepEqual([selectTwice("back", ["outer"]), selectTwice("icon", ["outer"]), selectTwice("holder", ["outer"]), selectTwice("dot", ["outer"])], [["back"], ["icon"], ["holder"], ["deep"]]);
  assert.deepEqual(selectTwice("beside", ["beside"]), ["beside"]);
  assert.deepEqual([selectTwice("first", ["outer"], 1), selectTwice("first", ["inner"], 3), selectTwice("first", ["inner"], 4)], [["outer"], ["inner"], ["first"]], "続けて押した回数");
});

test("ダブルクリックの 2 回目でドラッグすると、グループを動かす。Shift を押しているときと、要素を押していないときは、何もしない", () => {
  const shown = pieces(grouped());
  const twice = { detail: 2, shiftKey: false };
  const again = pressedAgain(press(grouped(), spots.first, { selected: ["outer"] }), shown, twice, 1)!;
  const released = release(dragTo(again, { x: 40, y: 70 }, 1), 1, grouped(), shown);
  assert.deepEqual("move" in released && released.move, { ids: ["outer"], dx: 20, dy: 0 });

  const others = [press(grouped(), spots.first, { selected: ["outer"], shift: true }), press(grouped(), [450, 300]), pressAt("frame", point(spots.first), shown, [], false, undefined, 1)];
  for (const other of others) assert.deepEqual(pressedAgain(other, shown, { detail: 2, shiftKey: true }, 1), other);
  assert.deepEqual(others.slice(1).map((other) => pressedAgain(other, shown, twice, 1)), others.slice(1));
  assert.equal(pressedAgain(undefined, shown, twice, 1), undefined);
});

test("範囲で囲むと、グループを 1 つの要素として選ぶ。Shift を押しながらなら、中を選んでいるグループでは、中の要素を足す", () => {
  const around = (from: [number, number], to: [number, number], start: Start = {}) => {
    const released = drag(grouped(), from, [to], start);
    assert.ok("select" in released);
    return released.select;
  };
  assert.deepEqual(around([490, -10], [610, 50]), ["pair"]);
  assert.deepEqual(around([490, -10], [550, 50]), [], "一部だけ");
  assert.deepEqual(around([-20, -20], [700, 500]), ["screen", "pair"]);
  assert.deepEqual(around([590, 60], [555, -10], { selected: ["left"] }), [], "Shift を押さなければ、中を選んでいても、グループを単位にする");
  assert.deepEqual(around([610, 60], [555, -10], { selected: ["left"], shift: true }), ["left", "right"]);
});

test("グループをドラッグすると、中の要素が、どの種類でも、同じだけ動く", () => {
  const document = { ...everyMember(memberPhoto()), components: everyKind().components };
  document.elements = { ...everyKind().elements, ...document.elements, button: element(150, 10, 1, 1, everyKind().elements!.button!) };
  document.elements.inner!.children!.push("button");
  const members = pieces(document).map(({ node }) => node.id);
  assert.deepEqual(new Set(members.map((id) => Object.keys(document.elements![id]!).find((key) => ["group", "rectangle", "text", "image", "frame", "instance", "ellipse", "line", "polygon", "path"].includes(key)))).size, 10);
  const released = drag(document, [110, 110], [[131, 98]]);
  assert.ok("move" in released);
  assert.deepEqual(released, { move: { ids: ["pack"], dx: 21, dy: -12 }, rects: { pack: { x: 121, y: 98 } } });
  for (const id of members) {
    const [was, now] = [boxOf(document, id), boxOf(withRects(document, released.rects), id)];
    assert.deepEqual([now.x - was.x, now.y - was.y, now.width - was.width, now.height - was.height], [21, -12, 0, 0], id);
  }
});

const everyMember = (more: { [id: string]: Element } = {}) =>
  file(
    {
      pack: element(100, 110, 7, 7, { group: {}, children: ["shape", "card", "label", "frame", "circle", "falling", "rising", "flat", "star", "inner", "curve", "unseen", ...Object.keys(more)] }),
      shape: element(-20, -10, 60, 40, rectangle(4)),
      card: element(60, -10, 80, 60, { ...rectangle(), children: ["spilling"] }),
      spilling: element(70, 10, 30, 20, rectangle()),
      label: element(-20, 40, 60, 20, { text: { text: "注文", color: { direct: color(1) }, fontSize: { direct: 16 }, role: "", font: "", align: "", autoWidth: true } }),
      frame: element(60, 70, 60, 60, { frame: { mode: "" }, children: ["clipped"] }),
      clipped: element(20, 20, 90, 90, rectangle()),
      circle: element(42, 0, 16, 20, kinds.楕円),
      falling: element(5, 65, 40, 20, { line: { stroke, opacity: 100, rising: false } }),
      rising: element(5, 90, 40, 20, { line: { stroke, opacity: 100, rising: true } }),
      flat: element(5, 120, 40, 0, { line: { stroke, opacity: 100, rising: false } }),
      star: element(125, 55, 30, 20, kinds.多角形),
      inner: element(130, 80, 0, 0, { group: {}, children: ["dot"] }),
      dot: element(5, 10, 25, 20, rectangle()),
      curve: element(20, 45, 30, 20, { path: { stroke, opacity: 100, ...drop, closed: false } }),
      unseen: element(30, 30, 50, 60, { ...rectangle(), hidden: true }),
      ...more,
    },
    ["pack"],
  );

const memberPhoto = () => ({ photo: element(0, 70, 40, 30, { image: picture(400, 300) }) });

type Pulled = [Corner, [number, number], [number, number], { x: number; y: number; width: number; height: number }];

function scalesTogether(document: Contents, corners: Pulled[]) {
  const size = { x: 80, y: 100, width: 180, height: 140 };
  assert.deepEqual(boxOf(document, "pack"), size);
  document.elements!.unseen!.hidden = false;
  const ids = Object.keys(document.elements!);
  const nodesOf = (document: Contents) => new Map(pieces(document).map(({ node }) => [node.id, node]));
  const before = nodesOf(document);
  document.elements!.unseen!.hidden = true;

  for (const [corner, from, to, want] of corners) {
    const released = drag(document, from, [to], { selected: ["pack"], resizable: ["pack"] });
    assert.ok("resize" in released, corner);
    const after = withRects(document, released.resize);
    assert.deepEqual(boxOf(after, "pack"), want, corner);
    after.elements!.unseen!.hidden = false;
    const [across, down] = [want.width / size.width, want.height / size.height];
    for (const id of ids) {
      const [was, now] = [before.get(id)!, nodesOf(after).get(id)!];
      const expected = [want.x + (was.x - size.x) * across, want.y + (was.y - size.y) * down, was.width * across, was.height * (id === "label" ? 1 : down)];
      const off = [now.x, now.y, now.width, now.height].map((value, index) => Math.abs(value - expected[index]!));
      assert.ok(Math.max(...off) < 1e-5, `${corner} ${id}: ${JSON.stringify(now)}, want ${expected}`);
    }
    const kept = ({ x, y, width, height, ...rest }: Element) => rest;
    for (const id of ids) assert.deepEqual(kept(after.elements![id]!), { ...kept(document.elements![id]!), hidden: false }, `${corner} ${id}: 文字の大きさと角の丸みは変えない`);
  }
}

test("グループの角を引くと、中の要素の位置と大きさが、どの種類でも、同じ割合で変わる。文字の高さは、中身に合わせるので変えない。向かい側の角は動かない", () => {
  scalesTogether(everyMember(), [
    ["se", [260, 240], [350, 275], { x: 80, y: 100, width: 270, height: 175 }],
    ["nw", [80, 100], [170, 30], { x: 170, y: 30, width: 90, height: 210 }],
    ["ne", [260, 100], [320, 135], { x: 80, y: 135, width: 240, height: 105 }],
    ["sw", [80, 240], [20, 247], { x: 20, y: 100, width: 240, height: 147 }],
  ]);
});

test("画像が入ったグループは、角を引いても、右の欄で変えても、縦横比を保つ。中のグループやフレームの、見えない画像も数える", () => {
  const inside = (parent: string, hidden = false) => {
    const document = everyMember();
    document.elements!.photo = { ...memberPhoto().photo, x: 5, y: 5, width: 20, height: 15, hidden };
    document.elements![parent]!.children!.push("photo");
    return document;
  };
  scalesTogether(everyMember(memberPhoto()), [
    ["se", [260, 240], [350, 275], { x: 80, y: 100, width: 270, height: 210 }],
    ["se", [260, 240], [260, 275], { x: 80, y: 100, width: 225, height: 175 }],
    ["nw", [80, 100], [170, 30], { x: -10, y: 30, width: 270, height: 210 }],
    ["ne", [260, 100], [350, 135], { x: 80, y: 30, width: 270, height: 210 }],
    ["sw", [80, 240], [170, 170], { x: 170, y: 100, width: 90, height: 70 }],
  ]);
  for (const document of [everyMember(memberPhoto()), inside("inner"), inside("frame"), inside("pack", true)]) {
    const change = (rect: { x?: number; width?: number; height?: number }) => boxOf(withRects(document, reshaped(document, pieces(document), { pack: rect })), "pack");
    const size = { x: 80, y: 100 };
    assert.deepEqual(change({ width: 360 }), { ...size, width: 360, height: 280 });
    assert.deepEqual(change({ height: 280 }), { ...size, width: 360, height: 280 });
    assert.deepEqual(change({ x: 30 }), { ...size, x: 30, width: 180, height: 140 });
  }

  const document = everyMember(memberPhoto());
  const thirds = drag(document, [260, 240], [[320, 240]], { selected: ["pack"], resizable: ["pack"] });
  assert.ok("resize" in thirds);
  assert.deepEqual(boxOf(withRects(document, thirds.resize), "pack"), { x: 80, y: 100, width: 240, height: 186.667 }, "割り切れない高さに、幅を合わせ直さない");

  const wide = file({ pack: element(0, 0, 0, 0, { group: {}, children: ["photo"] }), photo: element(0, 0, 400, 100, { image: picture(800, 200) }) }, ["pack"]);
  const smallest = withRects(wide, reshaped(wide, pieces(wide), { pack: { width: 0 } }));
  assert.deepEqual(boxOf(smallest, "pack"), { x: 0, y: 0, width: 4, height: 1 }, "短い辺を 1 で止める");
  const back = withRects(smallest, reshaped(smallest, pieces(smallest), { pack: { height: 100 } }));
  assert.deepEqual(boxOf(back, "photo"), { x: 0, y: 0, width: 400, height: 100 }, "縮めた後も、画像の比に戻る");
});

test("高さか幅がないグループでも、右の欄で変えるか、つかんだまま動かすと、中の見えない画像の比を保つ", () => {
  const flat = (width: number, height: number) =>
    file({ pack: element(10, 10, 0, 0, { group: {}, children: ["rule", "photo"] }), rule: element(0, 0, width, height, { line: { stroke, opacity: 100, rising: false } }), photo: element(0, 0, 40, 30, { hidden: true, image: picture(400, 300) }) }, ["pack"]);
  const photoIn = (document: Contents, rects: Rects) => {
    const { width, height } = withRects(document, rects).elements!.photo!;
    return { width, height };
  };
  const held = (document: Contents, from: Point, by: number) =>
    draggedRects(dragTo(pressAt("select", from, pieces(document), ["pack"], false, { id: "pack", corner: "se" }, 1), { x: from.x + by, y: from.y + by }, 1), document, pieces(document));
  for (const [width, height, side] of [[100, 0, "width"], [0, 100, "height"]] as const) {
    const document = flat(width, height);
    assert.deepEqual(photoIn(document, held(document, { x: 10 + width, y: 10 + height }, 50)), { width: 60, height: 45 });
    const typed = (change: Partial<Rect>) => photoIn(document, reshaped(document, pieces(document), { pack: change }));
    assert.deepEqual(typed({ [side]: 50 }), { width: 20, height: 15 });
    assert.deepEqual(typed({ [side === "width" ? "height" : "width"]: 50 }), { width: 40, height: 30 });
  }
  const dot = file({ pack: element(10, 10, 0, 0, { group: {}, children: ["photo"] }), photo: element(0, 0, 0, 0, { image: picture(400, 300) }) }, ["pack"]);
  assert.deepEqual(held(dot, { x: 10, y: 10 }, -50), { pack: { x: -40, y: -40 } }, "幅も高さもない");
});

test("グループの大きさは 1 で止まり、裏返らない。もう一度引くと、割合を保って戻る", () => {
  const start = { selected: ["pair"], resizable: ["pair"] };
  const shrunk = drag(grouped(), [600, 40], [[300, -300]], start);
  assert.ok("resize" in shrunk);
  const small = withRects(grouped(), shrunk.resize);
  assert.deepEqual(boxOf(small, "pair"), { x: 500, y: 0, width: 1, height: 1 });
  const back = drag(small, [501, 1], [[600, 40]], start);
  assert.ok("resize" in back);
  assert.deepEqual([boxOf(withRects(small, back.resize), "left"), boxOf(withRects(small, back.resize), "right")], [boxOf(grouped(), "left"), boxOf(grouped(), "right")]);

  const thin = grouped();
  thin.elements!.left!.width = 0.5;
  thin.elements!.right = element(0, 60, 0.5, 40, rectangle());
  const thinner = drag(thin, [500.5, 100], [[400, 50]], start);
  assert.ok("resize" in thinner);
  assert.deepEqual(boxOf(withRects(thin, thinner.resize), "pair"), { x: 500, y: 0, width: 0.5, height: 50 }, "もとから 1 より小さい");

  const west = drag(grouped(), [500, 0], [[900, 900]], start);
  assert.ok("resize" in west);
  assert.deepEqual(boxOf(withRects(grouped(), west.resize), "pair"), { x: 599, y: 39, width: 1, height: 1 });
});

test("右の欄の値は、グループでは、枠の位置と大きさとして当てる。名前か位置だけなら、中の要素を変えない", () => {
  const document = everyMember();
  const change = (changes: Parameters<typeof reshaped>[2]) => withRects(document, reshaped(document, pieces(document), changes));
  const size = boxOf(document, "pack");
  assert.deepEqual(boxOf(change({ pack: { x: 30 } }), "pack"), { ...size, x: 30 });
  assert.deepEqual(boxOf(change({ pack: { y: -5 } }), "pack"), { ...size, y: -5 });
  assert.deepEqual(boxOf(change({ pack: { width: 360 } }), "pack"), { ...size, width: 360 });
  assert.deepEqual(boxOf(change({ pack: { height: 0 } }), "pack"), { ...size, height: 20.357 }, "高さ 20 の文字が残る");
  assert.deepEqual(boxOf(change({ shape: { width: 0, height: 0 } }), "shape"), { ...boxOf(document, "shape"), width: 0, height: 0 }, "グループでない要素は、0 にできる");
  const both = change({ pack: { width: 90 }, shape: { width: 200 } });
  assert.deepEqual([both.elements!.shape!.x, both.elements!.shape!.width], [-20, 200], "グループと、中の要素を一緒に変える");
  assert.deepEqual(change({ shape: { width: 200 }, pack: { width: 90 } }), both, "選んだ順が逆");
  assert.deepEqual(reshaped(document, pieces(document), { pack: { x: 30, y: 40 } }), { pack: { x: 50, y: 50 } }, "中にロック中の要素があっても断られない");
  const name = { pack: { name: "新しい名前" } };
  assert.deepEqual(reshaped(document, pieces(document), name), name);
});

test("右の欄の値を、画面に届く前に続けて入れても、どちらも残る", () => {
  const document = everyMember();
  const values = { x: 30, y: -5, width: 90, height: 280 };
  const items = ["x", "y", "width", "height"] as const;
  const send = (item: (typeof items)[number]) => reshaped(document, pieces(document), { pack: { [item]: values[item] } });
  for (const first of items) {
    for (const second of items.filter((item) => item !== first)) {
      const got = boxOf(withRects(withRects(document, send(first)), send(second)), "pack");
      assert.deepEqual(got, { ...boxOf(document, "pack"), [first]: values[first], [second]: values[second] }, `${first} の後に ${second}`);
    }
  }
});

const holders = Object.entries({ フレーム: { frame: { mode: "" } }, ...kinds });
const typed = (document: Contents, ids: string[], place: Partial<Point>) => positioned(document, "page", Object.fromEntries(ids.map((id) => [id, place])));
const placeShown = (document: Contents, id: string) => {
  const [{ x, y }] = chosenOf(document, document.pages![0], pieces(document), [id]);
  return { x, y };
};

test("置いた部品の X と Y は、グループと同じく、中身を囲む枠の左上にする。欄に入れた所へ、枠の左上が動く", () => {
  const document = everyKind();
  Object.assign(document.elements!.panel!, { x: 20, y: -5 });
  assert.deepEqual(placeShown(document, "button"), { x: 30, y: 95 });
  const after = withRects(document, typed(document, ["button"], { x: 50, y: 95 }));
  assert.deepEqual([placeShown(after, "button"), after.elements!.button!.x, after.elements!.button!.y], [{ x: 50, y: 95 }, 30, 100]);
  assert.deepEqual(typed(document, ["button"], { x: 30 }), {}, "出ている値を入れ直しても、動かない");
});

test("右の欄の X か Y で、中心がフレームか図形の外へ出た要素は、どの種類でも、その外へ移る。入れた値の所に見えて押せ、入れ物を動かしても付いてこない", () => {
  for (const [kind, look] of holders) {
    const document = everyKind();
    document.elements!.screen = { ...document.elements!.screen!, frame: undefined, ...look };
    for (const id of document.elements!.screen.children!) {
      for (const item of ["x", "y"] as const) {
        const name = `${kind}の中の ${id} の ${item}`;
        const box = { ...boxOf(document, id), [item]: 350 };
        const changes = typed(document, [id], { [item]: 250 });
        const after = withRects(document, changes);
        assert.deepEqual([newParents(changes), boxOf(after, id), after.pages![0]!.children], [{ [id]: "" }, box, ["screen", "front", id]], name);
        assert.deepEqual(placeShown(after, id), { x: box.x, y: box.y }, `${name}: 欄に出る値`);
        const spot = document.elements![id]!.path?.points?.[0] ?? { x: box.width / 2, y: box.height / 2 };
        assert.equal(elementAt(pieces(after), { x: box.x + spot.x, y: box.y + spot.y }, 1, unitsIn(pieces(after), [])), id, `${name}: 押す`);
        assert.deepEqual(boxOf(withRects(after, { screen: { x: 0, y: 0 } }), id), box, `${name}: 入れ物を動かす`);
      }
    }
  }
});

test("右の欄の X か Y を変えても、中心が、中かちょうど端にあるか、初めから外にあって重なっている要素は、親を変えない。欄に出ている数をそのまま入れた要素は、見えなくても、何も変えない", () => {
  for (const [kind, look] of holders) {
    for (const [item, length, other] of [["x", "width", "y"], ["y", "height", "x"]] as const) {
      const box = (at: number) => element(95, 95, 10, 10, { ...rectangle(), [item]: at, [length]: 40 });
      const document = file({ holder: element(100, 100, 200, 200, { ...look, children: ["inside", "peeking", "apart", "uneven"] }), inside: box(50), peeking: box(185), apart: box(500), uneven: box(500.333333) }, ["holder"]);
      const cases: [string, number, boolean?][] = [
        ["inside", 180, false],
        ["inside", 181, true],
        ["inside", -20, false],
        ["inside", -21, true],
        ["peeking", 190, false],
        ["peeking", 200, true],
        ["apart", 500],
        ["apart", 501, true],
        ["uneven", 500.333],
        ["uneven", 502, true],
      ];
      for (const [id, value, leaves] of cases) {
        assert.deepEqual(typed(document, [id], { [item]: value }), leaves === undefined ? {} : { [id]: leaves ? { [item]: value + 100, [other]: 195, into: "" } : { [item]: value, [other]: 95 } }, `${kind}の中の ${id} の ${item} に ${value}`);
      }
    }
  }
});

test("複数を選んで右の欄の X を変えると、要素ごとに外へ移すかを決め、重なり順を保つ", () => {
  for (const [kind, look] of holders) {
    const document = file(
      {
        small: element(0, 0, 300, 300, { ...look, children: ["back", "front"] }),
        large: element(400, 0, 600, 300, { ...look, children: ["middle"] }),
        back: element(100, 130, 40, 40, rectangle()),
        front: element(110, 140, 40, 40, rectangle()),
        middle: element(200, 130, 40, 40, rectangle()),
      },
      ["small", "large"],
    );
    const changes = typed(document, ["front", "middle", "back"], { x: 290 });
    assert.deepEqual(changes, { back: { x: 290, y: 130, into: "" }, front: { x: 290, y: 140, into: "" }, middle: { x: 290, y: 130 } }, kind);
    assert.deepEqual(withRects(document, changes).pages![0]!.children, ["small", "large", "back", "front"], kind);
  }
});

test("右の欄でグループの X を変えると、枠の中心で決め、グループごと外へ移す。グループの中の要素が、グループを入れているフレームか図形の外へ出たら、グループからも出す", () => {
  for (const [kind, look] of holders) {
    const document = file(
      {
        holder: element(100, 100, 200, 200, { ...look, children: ["pair"] }),
        pair: element(30, 90, 0, 0, { group: {}, children: ["left", "right"] }),
        left: element(-10, 0, 20, 20, rectangle()),
        right: element(50, 0, 20, 20, rectangle()),
      },
      ["holder"],
    );
    assert.deepEqual(typed(document, ["pair"], { x: 160 }), { pair: { x: 170, y: 90 } }, `${kind} 枠の中心がちょうど端にある`);
    const leaving = typed(document, ["pair"], { x: 161 });
    assert.deepEqual(leaving, { pair: { x: 271, y: 190, into: "" } }, `${kind} 枠の中心が外へ出る`);
    assert.deepEqual(placeShown(withRects(document, leaving), "pair"), { x: 261, y: 190 }, `${kind} 欄に出る値`);
    assert.deepEqual(typed(document, ["left"], { x: 160 }), { left: { x: 160, y: 0 } }, `${kind} グループの中の要素が、入れ物の中に残る`);
    assert.deepEqual(typed(document, ["left"], { x: 161 }), { left: { x: 291, y: 190, into: "" } }, `${kind} グループの中の要素が、入れ物の外へ出る`);
  }
});

test("右の欄の X で内側の入れ物だけから出た要素は、外側の入れ物に入り、欄には外側の左上からの値が出る。続けて入れた Y は、その値として読む", () => {
  for (const [outerKind, outer] of holders) {
    for (const [innerKind, inner] of holders) {
      const name = `${outerKind}の中の${innerKind}`;
      const document = file(
        {
          outer: element(100, 100, 400, 400, { ...outer, children: ["inner"] }),
          inner: element(150, 150, 100, 100, { ...inner, children: ["item"] }),
          item: element(40, 40, 20, 20, rectangle()),
        },
        ["outer"],
      );
      const across = typed(document, ["item"], { x: 120 });
      assert.deepEqual(across, { item: { x: 270, y: 190, into: "outer" } }, name);
      const left = withRects(document, across);
      assert.deepEqual(placeShown(left, "item"), { x: 270, y: 190 }, `${name}: 欄に出る値`);
      assert.deepEqual(typed(left, ["item"], { y: 200 }), { item: { x: 270, y: 200 } }, `${name}: 続けて Y を入れる`);
      assert.deepEqual(typed(document, ["item"], { x: 500 }), { item: { x: 750, y: 290, into: "" } }, `${name}: 両方から出る`);
    }
  }
});

test("入れ物と、その中の要素を一緒に選んで右の欄の X を変えると、選んだ順によらず、外側から順に決める", () => {
  for (const [kind, look] of holders) {
    const document = file(
      {
        screen: element(100, 100, 300, 300, { frame: { mode: "" }, children: ["card"] }),
        card: element(20, 20, 100, 100, { ...look, children: ["icon"] }),
        icon: element(10, 40, 20, 20, rectangle()),
      },
      ["screen"],
    );
    for (const ids of [["card", "icon"], ["icon", "card"]]) {
      assert.deepEqual(typed(document, ids, { x: 90 }), { card: { x: 90, y: 20 }, icon: { x: 90, y: 40 } }, `${kind} どちらも残る`);
      assert.deepEqual(typed(document, ids, { x: 95 }), { card: { x: 95, y: 20 }, icon: { x: 190, y: 60, into: "screen" } }, `${kind} 中の要素だけが出る`);
      assert.deepEqual(typed(document, ids, { x: 400 }), { card: { x: 500, y: 120, into: "" }, icon: { x: 900, y: 160, into: "" } }, `${kind} どちらも出る`);
    }
  }
});

test("自動配置に並んだ要素は、右の欄に値が届いても動かさない。並んだ図形の中の要素は、並びの中では図形に残し、並びの外へ出たら外へ移す。並んだフレームからは、並びの中へ移す", () => {
  for (const [kind, look] of holders) {
    const document = laidOut(
      file(
        {
          list: element(0, 0, 300, 300, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["card"] }),
          card: element(0, 0, 100, 100, { ...look, children: ["dot"] }),
          dot: element(40, 40, 20, 20, { frame: { mode: "" }, children: ["mark"] }),
          mark: element(5, 5, 10, 10, rectangle()),
        },
        ["list"],
      ),
    );
    const inList = look === holders[0]![1];
    assert.deepEqual(typed(document, ["card"], { x: 400 }), {}, `${kind} 並んだ要素`);
    assert.deepEqual(typed(document, ["card", "dot"], { x: 400 }), { dot: { x: 410, y: 50, into: "" } }, `${kind} 並んだ要素と、その中の要素`);
    assert.deepEqual(typed(document, ["dot"], { x: 150 }), { dot: inList ? { x: 160, y: 50, into: "list" } : { x: 150, y: 40 } }, `${kind} 並びの中`);
    assert.deepEqual(typed(document, ["dot"], { x: 400 }), { dot: { x: 410, y: 50, into: "" } }, `${kind} 並びの外`);
    if (inList) assert.deepEqual(newParents(typed(document, ["dot", "mark"], { x: 150 })), { dot: "list", mark: "list" }, "並んだ後の位置から、中の要素の移す先を決める");
  }
  const grouped = laidOut(
    file(
      {
        list: element(0, 0, 300, 300, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["pair"] }),
        pair: element(0, 0, 0, 0, { children: ["left", "right"] }),
        left: element(0, 0, 20, 20, rectangle()),
        right: element(40, 0, 20, 20, rectangle()),
      },
      ["list"],
    ),
  );
  assert.deepEqual(typed(grouped, ["pair"], { x: 400 }), {}, "並んだグループ");
  assert.deepEqual(typed(grouped, ["right"], { x: 150 }), { right: { x: 150, y: 0 } }, "並んだグループの中の要素を、並びの中へ");
  assert.deepEqual(typed(grouped, ["right"], { x: 400 }), { right: { x: 410, y: 10, into: "" } }, "並んだグループの中の要素を、並びの外へ");
});

test("自動配置のフレームを、右の欄の X で外へ移しても、大きさと、中の並びは変わらない", () => {
  for (const sizing of ["", "hug"]) {
    const document = laidOut(
      file(
        {
          screen: element(100, 50, 300, 300, { frame: { mode: "" }, children: ["list"] }),
          list: element(20, 30, 200, 150, { frame: { mode: "", layout: layout("horizontal", [5, 5, 5, 5], 5) }, widthBy: sizing, heightBy: sizing, children: ["first", "second"] }),
          first: element(0, 0, 40, 30, rectangle()),
          second: element(0, 0, 40, 30, rectangle()),
        },
        ["screen"],
      ),
    );
    const changes = typed(document, ["list"], { x: 400 });
    assert.deepEqual(changes, { list: { x: 500, y: 80, into: "" } }, sizing);
    const after = laidOut(withRects(document, changes));
    for (const id of ["list", "first", "second"]) assert.deepEqual(boxOf(after, id), { ...boxOf(document, id), x: boxOf(document, id).x + 380 }, `${sizing} ${id}`);
  }
});

test("右の欄に値を入れた要素が、届く前にロックされるか、隠されるか、消えていたら、親を変えず、入れた値をそのまま送る", () => {
  const document = everyKind();
  document.elements!.shape!.locked = true;
  document.elements!.photo!.hidden = true;
  assert.deepEqual(typed(document, ["shape", "photo", "gone"], { x: 250 }), { shape: { x: 250 }, photo: { x: 250 }, gone: { x: 250 } });
});

test("右の欄の Y で一緒に外へ出した要素は、同じ値が入って動かない要素とも、重なり順を保つ。見えない要素に同じ値を入れても、何も変えない", () => {
  const document = laidOut(file(
    {
      screen: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["card", "words", "unseen"] }),
      card: element(0, 0, 200, 100, { ...rectangle(), children: ["button"] }),
      button: element(20, 60, 100, 40, rectangle()),
      words: element(50, 85, 60, 20, rectangle()),
      unseen: element(900, 10, 20, 20, rectangle()),
    },
    ["screen"],
  ));
  const after = withRects(document, typed(document, ["button", "words"], { y: 85 }));
  assert.deepEqual([after.elements!.screen!.children, boxOf(after, "button").y, boxOf(after, "words").y], [["card", "unseen", "button", "words"], 85, 85]);
  assert.deepEqual(typed(document, ["unseen"], { x: 900 }), {});
});

test("右の欄の X と Y は、送る順番が来てから読んだ文書で計算して送る", () => {
  const linesOf = (path: string, wanted: RegExp) =>
    readFileSync(join(import.meta.dirname, path), "utf8")
      .split("\n")
      .filter((line) => wanted.test(line))
      .map((line) => line.trim());
  assert.deepEqual(
    [...linesOf("../EditorScreen.tsx", /positioned\(|onPosition/), ...linesOf("../panels/DesignPanel.tsx", /\? onPosition/)],
    [
      "change(onLaid(({ document, revision }, rects, engine) => changeElements(fileId, revision, positioned(document, page?.id, changes, engine), rects)), notMoved(Object.keys(changes)));",
      "onPosition={position}",
      'if (item !== "width" && item !== "height") return <Field key={item} {...field} binding={item === "cornerRadius" ? bindNumber(item) : undefined} value={value} onSave={(value) => (item === "x" || item === "y" ? onPosition : onChange)(lengthAll(chosen, item, value))} />;',
    ],
    "X と Y の両方を onPosition へ渡し、onLaid の中で読み、並べた文書で計算する。画面の文書で計算すると、X のすぐ後に入れた Y が、先の X を元に戻す",
  );
});

test("貼り付けた要素が 1 つも見えていなければ、見えていないとする。少しでも見えているか、描いていなければ、見えていないとしない", () => {
  const rect = (x: number, y: number, width = 10, height = 10) => ({ x, y, width, height });
  const isOut = (...rects: ReturnType<typeof rect>[]) => isOutOfView(rects, { x: 100, y: 200, zoom: 2 }, { clientWidth: 80, clientHeight: 40 });
  for (const far of [rect(89, 205), rect(141, 205), rect(110, 189), rect(110, 221)]) {
    assert.equal(isOut(far), true, JSON.stringify(far));
    assert.equal(isOut(far, rect(110, 205)), false, JSON.stringify(far));
  }
  for (const near of [rect(91, 205), rect(139, 205), rect(110, 191), rect(110, 219), rect(110, 205, 10, 0), rect(0, 0, 1000, 1000)]) assert.equal(isOut(near), false, JSON.stringify(near));
  assert.equal(isOut(), false, "非表示の要素だけを貼り付けたときに、表示する所を動かさない");
});

test("グループの幅がなくなっていたら、つかんだまま動かしても、中の要素を変えない", () => {
  const held = dragTo(press(grouped(), [600, 40], { selected: ["pair"], resizable: ["pair"] }), { x: 640, y: 80 }, 1);
  const hidden = grouped();
  for (const id of ["left", "right"]) hidden.elements![id]!.hidden = true;
  assert.deepEqual(draggedRects(held, hidden, pieces(hidden)), { pair: {} });
});

test("選んだグループの枠の中の、すき間を押すと、グループを押したことにする。見えている別の要素は選べる", () => {
  const gap: [number, number] = [180, 90];
  const chosen = { selected: ["outer"] };
  const selectAt = (at: [number, number], start: Start) => drag(grouped(), at, [], start);
  assert.deepEqual([selectAt(gap, {}), selectAt([550, 20], {})], [{ select: ["screen"] }, { select: [] }], "選ぶ前");
  assert.deepEqual([selectAt(gap, chosen), selectAt([550, 20], { selected: ["pair"] })], [{ select: ["outer"] }, { select: ["pair"] }]);
  const held = grouped();
  held.elements!.screen = element(0, 0, 400, 400, { ...rectangle(), children: ["outer", "beside"] });
  assert.deepEqual(drag(held, gap, [], chosen), { select: ["outer"] }, "長方形の中のグループ");
  assert.deepEqual(selectAt(gap, { selected: ["outer", "beside"], shift: true }), { select: ["beside"] }, "Shift で外す");
  assert.deepEqual(selectAt([60, 90], { selected: ["inner"] }), { select: ["inner"] }, "中を選んでいるグループ");
  assert.deepEqual(selectAt([180, 90], { selected: ["inner"] }), { select: ["screen"] }, "選んだグループの枠の外");

  for (const at of [gap, [550, 20] as [number, number]]) {
    const selected = at === gap ? ["outer"] : ["pair"];
    const again = pressedAgain(press(grouped(), at, { selected }), pieces(grouped()), { detail: 2, shiftKey: false }, 1)!;
    assert.deepEqual(release(again, 1, grouped(), pieces(grouped())), { select: selected }, "ダブルクリック");
  }

  const behind = grouped();
  behind.elements!.behind = element(150, 60, 60, 60, rectangle());
  behind.elements!.screen!.children = ["behind", "outer", "beside"];
  assert.deepEqual(drag(behind, gap, [], chosen), { select: ["behind"] }, "すき間に見えている別の要素");

  const overlapping = file(
    {
      back: element(200, 0, 300, 200, { frame: { mode: "" }, children: [] }),
      home: element(0, 100, 300, 200, { frame: { mode: "" }, children: ["pair"] }),
      pair: element(150, 20, 0, 0, { group: {}, children: ["left", "right"] }),
      left: element(0, 0, 30, 30, rectangle()),
      right: element(100, 0, 30, 30, rectangle()),
    },
    ["back", "home"],
  );
  for (const x of [260, 220]) {
    const moved = drag(overlapping, [x, 130], [[x + 130, 60]], { selected: ["pair"] });
    assert.ok("move" in moved);
    assert.deepEqual(newParents(moved.rects), { pair: "back" }, "後ろに重なるフレームへ入れる");
  }
});

test("選んだグループの内側を押すと、中の要素が小さくても、グループを動かすか、グループの角で大きさを変える", () => {
  const document = (size: number, gap: number) =>
    file({ group: element(0, 0, 0, 0, { group: {}, children: ["a", "b"] }), a: element(0, 0, size, size, rectangle()), b: element(gap, gap, size, size, rectangle()) }, ["group"]);
  assert.deepEqual(handle(document(10, 40), ["group"], { x: 3, y: 3 }), { id: "group", corner: "nw" }, "小さい要素が、大きいグループの角にある");
  assert.equal(handle(document(8, 4), ["group"], { x: 2, y: 2 }), undefined, "グループが 12 ポイント");
  assert.equal(handle(document(2, 10), ["group"], { x: 9, y: 2 }), undefined, "すき間");
  assert.equal(handle(document(10, 40), ["a"], { x: 3, y: 3 }), undefined, "中で選んだ、小さい要素");
  const card = (x: number) => {
    const holding = document(8, 4);
    holding.elements!.card = element(x, x, 98, 98, rectangle());
    return holding;
  };
  const beside = { ...card(-96), pages: [{ id: "page", mode: "", children: ["card", "group"] }] };
  assert.equal(handle(beside, ["card"], { x: 4, y: 4 }), undefined, "選んでいない小さいグループが、選んだ要素の角に重なる");
  const covered = { ...card(-50), pages: [{ id: "page", mode: "", children: ["group", "card"] }] };
  assert.equal(handle(covered, ["group"], { x: 2, y: 2 }), undefined, "選んだ小さいグループが、大きい要素の裏にある");
});

test("画面の上で 4 ポイント動くまでは動かさない。動き始めたら、4 ポイント以内に戻しても動かす", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [420, 120], [[423, 120]]), { select: ["front"] });
  assert.ok("move" in drag(document, [420, 120], [[424, 120]]));
  assert.deepEqual(drag(document, [420, 120], [[426, 120]], { zoom: 0.5 }), { select: ["front"] }, "倍率 50% では、文書の 6 は画面の 3");
  assert.ok("move" in drag(document, [420, 120], [[422, 120]], { zoom: 2 }));
  assert.deepEqual(drag(document, [420, 120], [[450, 120], [421, 120]]), { move: { ids: ["front"], dx: 1, dy: 0 }, rects: { front: { x: 401, y: 100 } } });
});

test("拡大した画面で、動かした量が丸めて 0 になったら、選んだままにして、何も変えない", () => {
  const document = card({ resting: element(82, 50, 40, 20, rectangle()) });
  assert.deepEqual(drag(document, [90, 60], [[90.3, 60]], { zoom: 16 }), { select: ["resting"] });
  assert.deepEqual(drag(document, [90, 60], [[90.3, 60]], { zoom: 16, selected: ["icon", "resting"] }), { select: ["icon", "resting"] });
  assert.ok("move" in drag(document, [90, 60], [[90, 60.6]], { zoom: 16 }));
  const held = dragTo(press(document, [90, 60], { zoom: 16 }), { x: 90.3, y: 60 }, 16);
  assert.deepEqual(draggedRects(held, document, pieces(document)), {}, "離す前の表示");
});

test("フレームの外で離した要素は、離した所に見え、もう一度動かせる", () => {
  const document = everyKind();
  const released = drag(document, [120, 120], [[350, 60]]);
  assert.ok("move" in released);
  const after = withRects(document, released.rects);
  assert.equal(elementAt(pieces(after), { x: 350, y: 60 }, 1), "shape");
  assert.deepEqual(boxOf(after, "shape"), { x: 340, y: 50, width: 50, height: 50 });

  const again = drag(after, [350, 60], [[360, 70]]);
  assert.ok("move" in again);
  assert.deepEqual(boxOf(withRects(after, again.rects), "shape"), { x: 350, y: 60, width: 50, height: 50 });
});

const childrenOf = (document: Contents, parent: string) => (parent === "page" ? document.pages![0]! : document.elements![parent]!).children;

const nested = () =>
  file(
    {
      holder: element(5.5, 6.25, 0, 0, { group: {}, children: ["outer"] }),
      outer: element(100.25, 50.5, 400, 300, { frame: { mode: "" }, children: ["section"] }),
      section: element(10.5, 20.25, 0, 0, { group: {}, children: ["inner", "side"] }),
      inner: element(30.125, 40, 1000, 100, { frame: { mode: "" }, children: ["icon", "list"] }),
      icon: element(0.5, 0.25, 40, 40, rectangle()),
      list: element(60, 0, 0, 0, { group: {}, children: ["item"] }),
      item: element(10.7, 10, 30, 30, rectangle()),
      side: element(0, 0, 10, 10, rectangle()),
      front: element(900, 0, 10, 10, rectangle()),
    },
    ["holder", "front"],
  );

test("フレームの外で離すと、カーソルの位置を含む一番近いフレームかページの、いちばん手前に移す。画面の上の位置は変えない", () => {
  const cases: [string, string, [number, number], [number, number], string, string[]][] = [
    ["中で離す", "icon", [160, 130], [200, 150], "inner", ["icon", "list"]],
    ["外側のフレームの中で離す", "icon", [160, 130], [200, 300], "outer", ["section", "icon"]],
    ["グループの中の要素を、外側のフレームの中で離す", "item", [220, 130], [230, 300], "outer", ["section", "item"]],
    ["すべてのフレームの外で離す", "icon", [160, 130], [50, 5], "page", ["holder", "front", "icon"]],
    ["内側のフレームが切り取られた所で離す", "icon", [160, 130], [600, 130], "page", ["holder", "front", "icon"]],
    ["出たフレームのグループより手前の要素の上で離す", "icon", [160, 130], [905, 5], "page", ["holder", "front", "icon"]],
    ["フレームに入っていないグループの中の要素を離す", "outer", [110, 340], [2000, 2000], "holder", ["outer"]],
  ];
  for (const [name, id, from, to, parent, children] of cases) {
    const document = nested();
    const released = drag(document, from, [to], { selected: [id] });
    assert.ok("move" in released, name);
    assert.deepEqual(released.move, { ids: [id], dx: to[0] - from[0], dy: to[1] - from[1] }, name);
    const after = withRects(document, released.rects);
    assert.deepEqual(childrenOf(after, parent), children, name);
    assert.equal(elementAt(pieces(after), point(to), 1), id, name);
    const [was, now] = [boxOf(document, id), boxOf(after, id)];
    assert.ok(Math.hypot(now.x - was.x - released.move.dx, now.y - was.y - released.move.dy) < 1e-9, `${name}: ${JSON.stringify(now)}`);
  }
  assert.deepEqual(childrenOf(withRects(nested(), { item: { x: 0, y: 0, into: "outer" } }), "list"), [], "空になったグループは残る");
});

test("どの種類の要素も、フレームの外で離すと、離した所に見えて押せる", () => {
  const starts = { shape: [120, 120], label: [220, 115], photo: [260, 260], button: [115, 205], circle: [220, 150], falling: [260, 150], rising: [230, 180], star: [130, 270], straight: [180, 270], drop: [225, 265] } as const;
  for (const [id, [x, y]] of Object.entries(starts)) {
    const released = drag(everyKind(), [x, y], [[600, 500]], { selected: [id] });
    assert.ok("move" in released, id);
    const after = withRects(everyKind(), released.rects);
    assert.equal(elementAt(pieces(after), { x: 600, y: 500 }, 1), id);
    assert.deepEqual(childrenOf(after, "page"), ["screen", "front", id]);
  }
});

const twoFrames = (more: { [id: string]: ReturnType<typeof element> }) =>
  file(
    {
      left: element(0, 0, 100, 100, { frame: { mode: "" }, children: Object.keys(more) }),
      right: element(200, 0, 100, 100, { frame: { mode: "" }, children: ["far"] }),
      far: element(80, 40, 30, 30, rectangle()),
      ...more,
    },
    ["left", "right"],
  );

function changedParents(document: Contents, from: [number, number], to: [number, number], selected: string[]) {
  const released = drag(document, from, [to], { selected });
  assert.ok("move" in released);
  return newParents(released.rects);
}

test("複数を動かすと、カーソルが出たフレームの要素はすべて外へ移り、重なり順を保つ", () => {
  const document = twoFrames({ back: element(0, 0, 90, 90, rectangle()), middle: element(10, 10, 20, 20, rectangle()), top: element(40, 40, 20, 20, rectangle()) });
  const selected = ["top", "far", "back"];
  const released = drag(document, [50, 50], [[50, 101]], { selected });
  assert.ok("move" in released);
  assert.deepEqual(newParents(released.rects), { back: "", top: "" });
  const after = withRects(document, released.rects);
  assert.deepEqual([childrenOf(after, "page"), childrenOf(after, "left"), childrenOf(after, "right")], [["left", "right", "back", "top"], ["middle"], ["far"]]);

  const clipped = file(
    {
      outer: element(0, 0, 100, 100, { frame: { mode: "" }, children: ["inner"] }),
      inner: element(0, 0, 300, 100, { frame: { mode: "" }, children: ["wide", "small"] }),
      wide: element(50, 0, 100, 20, rectangle()),
      small: element(70, 30, 20, 20, rectangle()),
    },
    ["outer"],
  );
  assert.deepEqual(changedParents(clipped, [90, 10], [120, 10], ["wide"]), { wide: "" }, "カーソルが、切り取られた所へ出る");
  assert.deepEqual(changedParents(clipped, [55, 10], [85, 10], ["wide", "small"]), { small: "" }, "一緒に動かした要素が、切り取られた所へ出る");
});

test("カーソルがフレームの中にあっても、フレームの中に見える部分がなくなる要素は外へ移す", () => {
  const grabbed = element(40, 0, 20, 20, rectangle());
  const line = (rising: boolean) => ({ line: { stroke, opacity: 100, rising } });
  const triangle = { polygon: { opacity: 100, sides: 3 } };
  const cup = { points: [corner(0, 0), { ...corner(0, 40), after: { x: 0, y: 60 } }, { ...corner(60, 40), before: { x: 60, y: 60 } }, corner(60, 0)] };
  const ellipse = { ellipse: { opacity: 100 } };
  const [filled, near, far] = [{ fill: { direct: color(1) }, opacity: 100 }, 35 * (1 - 0.5523), 35 * (1 + 0.5523)];
  const disc = {
    closed: true,
    points: [
      { x: 35, y: 0, before: { x: near, y: 0 }, after: { x: far, y: 0 }, smooth: true },
      { x: 70, y: 35, before: { x: 70, y: near }, after: { x: 70, y: far }, smooth: true },
      { x: 35, y: 70, before: { x: far, y: 70 }, after: { x: near, y: 70 }, smooth: true },
      { x: 0, y: 35, before: { x: 0, y: far }, after: { x: 0, y: near }, smooth: true },
    ],
  };
  const backward = { closed: true, points: disc.points.toReversed().map(({ before, after, ...at }) => ({ ...at, before: after, after: before })) };
  const half = { closed: false, points: [corner(60, 0), corner(60, 60), corner(0, 60)] };
  const tip = { closed: true, points: [corner(2, 0), corner(4, 100), corner(0, 100)] };
  const splinter = { closed: true, points: [corner(0, 0), corner(60, 60), corner(60, 59)] };
  const lined = (kind: typeof triangle | typeof ellipse | Pick<Element, "path">, width: number, a = 255): Partial<Element> =>
    Object.fromEntries(Object.entries(kind).map(([type, look]) => [type, { ...look, stroke: { color: { direct: { ...color(4), a } }, width } }]));
  const outlined = (width: number, height: number, ...parts: [number, number, number, number][]) => ({
    ...combined, drawn: { width, height }, outline: parts.map(([x, y, w, h]) => [corner(x, y), corner(x + w, y), corner(x + w, y + h), corner(x, y + h)]),
  });
  const cases: [string, ReturnType<typeof element>, boolean][] = [
    ["一部が見える", element(60, 40, 30, 30, rectangle()), false],
    ["端に接する", element(70, 40, 30, 30, rectangle()), true],
    ["計算の誤差だけ重なる", element(69.99999999999999, 40, 30, 30, rectangle()), true],
    ["下へ出る", element(0, 90, 30, 30, rectangle()), true],
    ["角丸で切り取られた角だけが重なる", element(65, 85, 40, 40, rectangle(20)), true],
    ["円の一部が見える", element(50, 70, 40, 40, rectangle(20)), false],
    ["幅が 0 の要素が中にある", element(10, 10, 0, 30, rectangle()), false],
    ["幅がほぼ 0 の要素が中にある", element(10, 10, 1e-7, 30, rectangle()), false],
    ["幅が 0 の要素が、フレームの右の端にある", element(70, 10, 0, 30, rectangle()), false],
    ["水平の直線が、フレームの下の端にある", element(10, 90, 50, 0, line(false)), false],
    ["斜めの直線の途中までが見える", element(40, 60, 60, 60, line(false)), false],
    ["斜めの直線の枠だけが重なる", element(50, 70, 60, 60, line(true)), true],
    ["斜めの直線が、フレームの角に触れるだけ", element(40, 60, 60, 60, line(true)), true],
    ["三角形の下の角だけが見える", element(60, 50, 60, 30, triangle), false],
    ["三角形の枠だけが重なる", element(50, 80, 60, 60, triangle), true],
    ["楕円の枠だけが重なる", element(65, 85, 40, 40, { ellipse: { opacity: 100 } }), true],
    ["1 より小さい要素が中にある", element(10.1, 10.2, 0.3, 0.3, rectangle()), false],
    ["U の字のパスの、線だけが見える", element(50, 50, 40, 40, { path: { stroke, opacity: 100, ...cup, closed: false } }), false],
    ["U の字のパスの、枠の中の空いた所だけが重なる", element(65, 50, 60, 60, { path: { stroke, opacity: 100, points: [corner(60, 0), corner(60, 60), corner(0, 60)], closed: false } }), true],
    ["閉じたパスの内側だけが重なる", element(-200, -200, 600, 600, { path: { opacity: 100, ...cup, closed: true } }), false],
    ["開いたパスの内側だけが重なる", element(-200, -200, 600, 600, { path: { stroke, opacity: 100, points: [corner(0, 60), corner(0, 0), corner(60, 0), corner(60, 60)], closed: false } }), true],
    ["塗りのある開いたパスの内側だけが重なる", element(-200, -200, 600, 600, { path: { fill: { direct: color(1) }, opacity: 100, points: [corner(0, 60), corner(0, 0), corner(60, 0), corner(60, 60)], closed: false } }), false],
    ["角丸の縁が、フレームの角に 1 点で接する", element(68, 86, 20, 30, rectangle(10)), true],
    ["角丸が、フレームの角に 0.3 だけ残る", element(59.54, 79.54, 70, 70, rectangle(35)), true],
    ["角丸が、フレームの角に 0.6 残る", element(59.32, 79.32, 70, 70, rectangle(35)), false],
    ["楕円が、フレームの角に 0.3 だけ残る", element(59.54, 79.54, 70, 70, ellipse), true],
    ["楕円が、フレームの角に 0.6 残る", element(59.32, 79.32, 70, 70, ellipse), false],
    ["三角形の先が、幅も高さも 1 だけ残る", element(20, 89, 40, 40, triangle), true],
    ["三角形の先が、幅も高さも 1.4 残る", element(20, 88.6, 40, 40, triangle), false],
    ["細長い三角形の先が、高さ 5、幅 0.2 残る", element(20, 85, 4, 100, triangle), true],
    ["楕円の塗りは角に 0.3 だけ残り、線は見える", element(59.54, 79.54, 70, 70, lined(ellipse, 2)), false],
    ["楕円の塗りが角に 0.3 だけ残り、線は透明", element(59.54, 79.54, 70, 70, lined(ellipse, 2, 0)), true],
    ["三角形の塗りの先は幅 0.2 だけ残り、線は見える", element(20, 85, 4, 100, lined(triangle, 2)), false],
    ["三角形の塗りの先が幅 0.2 だけ残り、線は透明", element(20, 85, 4, 100, lined(triangle, 2, 0)), true],
    ["三角形の塗りは残らず、太い線だけが見える", element(50, 80, 60, 60, lined(triangle, 40)), true],
    ["丸いパスが、フレームの角に 0.3 だけ残る", element(59.54, 79.54, 70, 70, { path: { ...filled, ...disc } }), true],
    ["丸いパスが、フレームの角に 0.6 残る", element(59.32, 79.32, 70, 70, { path: { ...filled, ...disc } }), false],
    ["逆の順に点を置いた丸いパスが、フレームの角に 0.6 残る", element(59.32, 79.32, 70, 70, { path: { ...filled, ...backward } }), false],
    ["丸いパスの塗りは角に 0.3 だけ残り、線は見える", element(59.54, 79.54, 70, 70, lined({ path: { ...filled, ...disc } }, 2)), false],
    ["丸いパスの塗りが角に 0.3 だけ残り、線は透明", element(59.54, 79.54, 70, 70, lined({ path: { ...filled, ...disc } }, 2, 0)), true],
    ["丸いパスの塗りは角から 5 離れ、太い線の外側だけが見える", element(63.28, 83.28, 70, 70, lined({ path: { ...filled, ...disc } }, 20)), true],
    ["細長いパスの先が、高さ 5、幅 0.2 残る", element(20, 85, 4, 100, { path: { ...filled, ...tip } }), true],
    ["どこも細いパスの、途中までが見える", element(40, 60, 60, 60, { path: { ...filled, ...splinter } }), false],
    ["塗りのある開いたパスの、両端を結んだ縁が、角に 0.2 だけ残る", element(39.85, 59.86, 60, 60, { path: { ...filled, ...half } }), true],
    ["塗りのある開いたパスの、両端を結んだ縁が、角に 5 残る", element(36, 57, 60, 60, { path: { ...filled, ...half } }), false],
    ["離れた 2 つの輪郭の、2 つ目だけが見える", element(-150, 10, 200, 30, { combined: outlined(200, 30, [0, 0, 30, 30], [170, 0, 30, 30]) }), false],
    ["離れた 2 つの輪郭の、間だけが重なる", element(-100, 10, 300, 30, { combined: outlined(300, 30, [0, 0, 30, 30], [270, 0, 30, 30]) }), true],
    ["輪の、穴の中だけが重なる", element(-140, -130, 300, 300, { combined: outlined(300, 300, [0, 0, 300, 300], [90, 280, 190, -190]) }), true],
    ["角丸の小さい長方形が中にある", element(10, 10, 30, 30, rectangle(0.3)), false],
    ["幅が 1.2 の楕円が中にある", element(10, 10, 1.2, 30, ellipse), false],
    ["幅と高さが 1.2 の三角形が中にある", element(10, 10, 1.2, 1.2, triangle), false],
  ];
  for (const [name, other, out] of cases) {
    const document = twoFrames({ grabbed, other });
    assert.deepEqual(changedParents(document, [50, 10], [80, 20], ["grabbed", "other"]), out ? { other: "" } : {}, name);
  }
  assert.deepEqual(changedParents(nested(), [160, 130], [460, 130], ["icon", "item"]), { item: "" }, "外側のフレームに切り取られた所へ出る");

  const round = file(
    { screen: element(0, 0, 200, 200, { frame: { mode: "" }, children: ["circle"] }), circle: element(30, 30, 140, 140, rectangle(70)), note: element(-260, 230, 90, 60, rectangle()) },
    ["screen", "note"],
  );
  const released = drag(round, [-215, 260], [[-60, 117]], { selected: ["circle", "note"] });
  assert.ok("move" in released);
  const after = withRects(round, released.rects);
  assert.deepEqual([newParents(released.rects), elementAt(pieces(after), { x: 255, y: -43 }, 1)], [{ circle: "" }, "circle"], "フレームの角に 0.19 だけ残る丸");
});

const stacked = (over: Partial<Element> = {}, more: { [id: string]: Element } = {}) =>
  file(
    {
      low: element(0.5, 0.25, 200, 200, { frame: { mode: "" }, children: ["mark"] }),
      mark: element(10, 10, 20, 20, rectangle()),
      high: element(100, 0, 200, 200, { frame: { mode: "" }, children: ["dot"], ...over }),
      dot: element(150, 150, 20, 20, rectangle()),
      pack: element(500.5, 0.75, 0, 0, { children: ["loose"] }),
      loose: element(0, 0, 20, 20, rectangle()),
      above: element(420, 20, 20, 20, rectangle()),
      resting: element(120, 20, 20, 20, rectangle()),
      far: element(480, 300, 250, 250, { frame: { mode: "" }, children: null }),
      ...more,
    },
    ["low", "high", "pack", "above", "resting", "far", ...Object.keys(more)],
  );

const holder = () =>
  file(
    {
      outer: element(0, 0, 300, 300, { frame: { mode: "" }, children: ["inner", "grabbed", "beside", "resting"] }),
      inner: element(100, 0, 100, 100, { frame: { mode: "" }, children: null }),
      grabbed: element(40, 10, 20, 20, rectangle()),
      beside: element(40, 40, 20, 20, rectangle()),
      resting: element(130, 40, 40, 40, rectangle()),
    },
    ["outer"],
  );

const cornered = () => {
  const document = stacked({ children: ["dot", "corner"] });
  return { ...document, elements: { ...document.elements, corner: element(0, 100, 20, 20, rectangle()) } };
};

type Entering = [string, Contents, string, [number, number], [number, number], string, string[]];

function checkEntered(cases: Entering[]) {
  for (const [name, document, id, from, to, parent, children] of cases) {
    const released = drag(document, from, [to], { selected: [id] });
    assert.ok("move" in released, name);
    assert.deepEqual(newParents(released.rects), { [id]: parent }, name);
    const after = withRects(document, released.rects);
    assert.deepEqual(childrenOf(after, parent), children, name);
    assert.deepEqual([elementAt(pieces(after), point(to), 1), paintedAt(after, point(to))], [id, id], name);
    const [was, now] = [boxOf(document, id), boxOf(after, id)];
    assert.ok(Math.hypot(now.x - was.x - released.move.dx, now.y - was.y - released.move.dy) < 1e-9, `${name}: ${JSON.stringify(now)}`);
    assert.deepEqual(withRects(after, released.rects), after, `${name}: 確定した文書に当て直す`);

    const again = drag(after, to, [[to[0] + 5, to[1]]], { selected: [id] });
    assert.ok("move" in again && !again.rects[id]!.into, `${name}: 入った先の中で、もう一度動かす`);
  }
}

test("フレームの上で離すと、カーソルの下のいちばん手前のフレームの、いちばん手前に入る。画面の上の位置は変えない", () => {
  const cases: Entering[] = [
    ["ページから、重なっていない所へ", stacked(), "above", [430, 30], [50, 100], "low", ["mark", "above"]],
    ["ページから、2 つのフレームが重なった所へ", stacked(), "above", [430, 30], [150, 100], "high", ["dot", "above"]],
    ["重ねて置いてあるフレームとは別のフレームへ", stacked(), "resting", [130, 30], [510, 310], "far", ["resting"]],
    ["入っているフレームの後ろに重なるフレームへ、重なった所から", cornered(), "corner", [110, 110], [50, 100], "low", ["mark", "corner"]],
    ["グループの中から", stacked(), "loose", [510, 10], [250, 50], "high", ["dot", "loose"]],
    ["別のフレームから", stacked(), "dot", [260, 160], [50, 100], "low", ["mark", "dot"]],
    ["入っているフレームに、別のフレームが重なった所へ", stacked(), "mark", [20, 20], [150, 100], "high", ["dot", "mark"]],
    ["フレームを、別のフレームへ", stacked({ frame: { mode: "", fill: { direct: color(9) } } }), "high", [290, 50], [50, 50], "low", ["mark", "high"]],
    ["塗りのない、ロック中のフレームの後ろのフレームへ", stacked({ locked: true, children: null }), "loose", [510, 10], [150, 100], "low", ["mark", "loose"]],
    ["非表示のフレームの後ろのフレームへ", stacked({ hidden: true }), "loose", [510, 10], [150, 100], "low", ["mark", "loose"]],
    ["入れ子の外側のフレームへ", nested(), "front", [905, 5], [120, 340], "outer", ["section", "front"]],
    ["入れ子の内側のフレームへ", nested(), "front", [905, 5], [300, 200], "inner", ["icon", "list", "front"]],
    ["外側のフレームの中から、内側のフレームへ", nested(), "side", [120, 80], [300, 200], "inner", ["icon", "list", "side"]],
    ["共通部品のフレームの上へ", everyKind(), "front", [420, 120], [120, 210], "screen", ["shape", "group", "photo", "button", "circle", "straight", "curved", "drop", "ring", "falling", "rising", "star", "front"]],
  ];
  checkEntered(cases);
});

test("入れると、ロック中の要素の裏に隠れるフレームへは入れず、離した所のいちばん手前に描く", () => {
  const lock = (more: Partial<Element>) => element(50, 50, 200, 200, { locked: true, ...more });
  const fill = { direct: color(9) };
  const onPage = (cover: Element, more: { [id: string]: Element } = {}) =>
    file(
      {
        low: element(0, 0, 300, 300, { frame: { mode: "", fill }, children: null }),
        cover,
        ...more,
        grabbed: element(400, 0, 40, 40, rectangle()),
      },
      ["low", "cover", "grabbed"],
      { components: { part: [{ choice: null, root: "root" }] } },
    );
  const inFrame = (children: string[]) =>
    file(
      {
        outer: element(0, 0, 300, 300, { frame: { mode: "", fill }, children }),
        inner: element(0, 0, 250, 250, { frame: { mode: "", fill }, children: null }),
        cover: lock(rectangle()),
        grabbed: element(400, 0, 40, 40, rectangle()),
      },
      ["outer", "grabbed"],
    );
  const clear = { direct: { ...color(9), a: 0 } };
  const text = { text: "注文", color: { direct: color(1) }, fontSize: { direct: 16 }, role: "" };
  const inside = element(0, 0, 200, 200, rectangle());
  const part = lock({ instance: { component: "part", choice: null, texts: null } });
  const cases: [string, Contents, { [id: string]: string }][] = [
    ["長方形", onPage(lock(rectangle())), {}],
    ["塗りのあるフレーム", onPage(lock({ frame: { mode: "", fill } })), {}],
    ["塗りのないフレームの中の要素", onPage(lock({ frame: { mode: "" }, children: ["inside"] }), { inside }), {}],
    ["画像", onPage(lock({ image: picture(100, 100) })), {}],
    ["文字", onPage(lock({ text })), {}],
    ["直線", onPage(lock({ line: { stroke, opacity: 100, rising: false } })), {}],
    ["透明な直線", onPage(lock({ line: { stroke, opacity: 0, rising: false } })), { grabbed: "low" }],
    ["線の色が透明な直線", onPage(lock({ line: { stroke: { ...stroke, color: clear }, opacity: 100, rising: false } })), { grabbed: "low" }],
    ...Object.entries(kinds).flatMap(([kind, look]): [string, Contents, { [id: string]: string }][] =>
      [null, clear].map((fill) => [`塗りが${fill ? "透明な" : "ない"}${kind}`, onPage(lock(Object.fromEntries(Object.entries(look).map(([type, of]) => [type, { ...of, fill }])))), { grabbed: "low" }]),
    ),
    ["不透明度が 0 の長方形", onPage(lock({ rectangle: { ...rectangle().rectangle, opacity: 0 } })), { grabbed: "low" }],
    ["塗りのない共通部品の中の要素", onPage(part, { root: element(0, 0, 0, 0, { group: {}, children: ["panel"] }), panel: element(0, 0, 200, 200, { frame: { mode: "" }, children: ["inside"] }), inside }), {}],
    ["塗りのあるパス", onPage(lock({ path: { fill, opacity: 100, ...drop } })), {}],
    ["塗りのない閉じたパス", onPage(lock({ path: { stroke, opacity: 100, ...drop } })), { grabbed: "low" }],
    ["塗りのない開いたパスの線の上", onPage(lock({ path: { stroke, opacity: 100, points: [corner(0, 0), corner(60, 60)], closed: false } })), {}],
    ["塗りのない開いたパスの内側", onPage(lock({ path: { stroke, opacity: 100, points: [corner(0, 0), corner(60, 0), corner(60, 60)], closed: false } })), { grabbed: "low" }],
    ["カーソルにかからない要素", onPage(element(50, 50, 50, 50, { ...rectangle(), locked: true })), { grabbed: "low" }],
    ["透明な塗り", onPage(lock({ frame: { mode: "", fill: clear } })), { grabbed: "low" }],
    ["入る先の中の要素", inFrame(["cover"]), { grabbed: "outer" }],
    ["手前のフレームには隠れるが、外側のフレームでは手前になる", inFrame(["inner", "cover"]), { grabbed: "outer" }],
    ["入る先の後ろの要素", inFrame(["cover", "inner"]), { grabbed: "inner" }],
  ];
  for (const [name, document, into] of cases) {
    const released = drag(document, [420, 20], [[150, 150]]);
    assert.ok("move" in released, name);
    assert.deepEqual(newParents(released.rects), into, name);
    assert.equal(paintedAt(withRects(document, released.rects), { x: 150, y: 150 }), "grabbed", name);
  }

  const carrying = file(
    {
      low: element(0, 0, 300, 300, { frame: { mode: "", fill }, children: null }),
      carried: element(200, 0, 200, 200, { frame: { mode: "", fill }, children: ["cover"] }),
      cover: element(0, 0, 200, 200, { ...rectangle(), locked: true }),
      handle: element(400, 0, 20, 20, rectangle()),
    },
    ["low", "carried", "handle"],
  );
  assert.deepEqual(changedParents(carrying, [410, 10], [250, 10], ["carried", "handle"]), { carried: "low", handle: "low" }, "一緒に動かすフレームの中の要素");
});

test("どの種類の要素も、フレームの上で離すと中に入り、離した所に見えて押せる", () => {
  const starts = {
    shape: [120, 120],
    label: [220, 115],
    photo: [260, 260],
    button: [115, 205],
    circle: [220, 150],
    falling: [260, 150],
    rising: [230, 180],
    star: [130, 270],
    straight: [180, 270],
    drop: [225, 265],
  } as const;
  for (const [id, [x, y]] of Object.entries(starts)) {
    const left = drag(everyKind(), [x, y], [[600, 500]], { selected: [id] });
    assert.ok("move" in left, id);
    const document = withRects(everyKind(), left.rects);
    const entered = drag(document, [600, 500], [[200, 190]]);
    assert.ok("move" in entered, id);
    const after = withRects(document, entered.rects);
    assert.equal(childrenOf(after, "screen")!.at(-1), id);
    assert.equal(elementAt(pieces(after), { x: 200, y: 190 }, 1), id);
  }
});

test("入る先が変わらなければ、親と重なり順を変えない", () => {
  const cases: [string, Contents, string[], [number, number], [number, number]][] = [
    ["同じフレームの中", twoFrames({ back: element(0, 0, 50, 50, rectangle()), top: element(60, 0, 20, 20, rectangle()) }), ["back"], [10, 10], [20, 20]],
    ["フレームの中のグループの中", nested(), ["item"], [220, 130], [260, 140]],
    ["フレームに入っていないグループの要素を、フレームのない所へ", stacked(), ["loose"], [510, 10], [450, 300]],
    ["重ねて置いてあるフレームの上で、少し動かす", stacked(), ["resting"], [130, 30], [136, 36]],
    ["重ねて置いてあるフレームの、重なっていない所へ", stacked(), ["resting"], [130, 30], [50, 100]],
    ["フレームを、重ねて置いてあるフレームの上で少し動かす", stacked(), ["high"], [110, 100], [115, 100]],
    ["フレームの中で、手前に重なるフレームの上から少し動かす", holder(), ["resting"], [150, 60], [155, 60]],
    ["後ろに別のフレームが重なった所", stacked(), ["dot"], [260, 160], [150, 160]],
    ["フレーム自身の上", stacked(), ["high"], [290, 50], [280, 60]],
    ["フレームの中のフレームの上", nested(), ["outer"], [110, 340], [300, 200]],
    ["一緒に動かすフレームの上", stacked(), ["low", "high"], [290, 50], [50, 50]],
    ["カーソルだけがフレームの端にかかる", stacked(), ["above"], [430, 20.1], [250, 199.8]],
  ];
  for (const [name, document, selected, from, to] of cases) assert.deepEqual(changedParents(document, from, to, selected), {}, name);
});

test("複数をフレームの上で離すと、カーソルと一緒に動いた要素のうち、そのフレームの中に見えるものが入る", () => {
  const right = twoFrames({ back: element(0, 0, 90, 40, rectangle()), middle: element(5, 5, 5, 5, rectangle()), top: element(60, 45, 20, 20, rectangle()), apart: element(0, 60, 20, 20, rectangle()) });
  const released = drag(right, [65, 50], [[205, 50]], { selected: ["top", "back", "apart"] });
  assert.ok("move" in released);
  assert.deepEqual(newParents(released.rects), { back: "right", top: "right", apart: "" });
  assert.deepEqual(childrenOf(withRects(right, released.rects), "right"), ["far", "back", "top"], "重なり順を保つ");

  const between = file(
    {
      third: element(100, 0, 80, 100, { frame: { mode: "" }, children: ["near", "wide", "edge"] }),
      near: element(10, 10, 20, 20, rectangle()),
      wide: element(10, 40, 100, 20, rectangle()),
      edge: element(65, 70, 20, 20, rectangle()),
      right: element(200, 0, 100, 100, { frame: { mode: "" }, children: null }),
      grabbed: element(185, 10, 20, 20, rectangle()),
      beside: element(185, 40, 20, 20, rectangle()),
    },
    ["third", "right", "grabbed", "beside"],
  );
  const selected = ["near", "wide", "edge", "grabbed", "beside"];
  assert.deepEqual(changedParents(between, [190, 15], [210, 15], selected), { edge: "right", grabbed: "right", beside: "right" }, "カーソルが初めから入っていないフレームの要素");

  const overlapped = stacked({}, { aside: element(320, 100, 20, 20, rectangle()) });
  assert.deepEqual(changedParents(overlapped, [430, 30], [150, 100], ["above", "aside"]), { above: "high", aside: "low" }, "手前のフレームでは見えない要素");

  assert.deepEqual(changedParents(holder(), [50, 20], [150, 20], ["grabbed", "beside"]), { grabbed: "inner", beside: "inner" }, "外側のフレームから、中のフレームへ");

  const covered = stacked({}, { aside: element(560, 150, 20, 20, rectangle()) });
  const entered = drag(covered, [430, 30], [[50, 30]], { selected: ["above", "aside"] });
  assert.ok("move" in entered);
  assert.deepEqual(newParents(entered.rects), { above: "low", aside: "low" }, "手前のフレームの裏に入る要素");
  assert.equal(elementAt(pieces(withRects(covered, entered.rects)), { x: 190, y: 160 }, 1), "high");

  assert.deepEqual(changedParents(stacked(), [260, 160], [265, 165], ["dot", "resting"]), {}, "つかんだ要素が、初めから入っているフレームの上");
});

const card = (more: { [id: string]: Element } = {}, over: Partial<Element> = {}) =>
  file(
    {
      card: element(0.5, 0.25, 200, 100, { ...rectangle(40), children: ["title"], ...over }),
      title: element(20, 20, 40, 20, rectangle()),
      chip: element(300, 0, 60, 40, rectangle()),
      screen: element(400, 0, 300, 300, { frame: { mode: "", fill: { direct: color(9) } }, children: ["panel", "icon"] }),
      panel: element(10, 100.5, 200, 100, { ...rectangle(), children: ["tag"] }),
      tag: element(100, 10, 80, 80, rectangle()),
      icon: element(250, 10, 20, 20, rectangle()),
      ...more,
    },
    ["card", "chip", "screen", ...Object.keys(more)],
  );

const shaped = (look: Partial<Element>) => card({}, { rectangle: undefined, ...look });

test("長方形の上で離すと、その長方形の、いちばん手前に入る。画面の上の位置は変えない", () => {
  const large = element(0, 400, 400, 400, rectangle());
  const clear = { frame: { mode: "", fill: { direct: { ...color(1), a: 0 } } } };
  const framed = card({ large });
  framed.elements!.screen!.children = ["panel", "icon", "inner"];
  const clipping = card({ window: element(180, 0, 20, 20, { frame: { mode: "" }, children: ["photo"] }) });
  clipping.elements!.photo = element(-100, 0, 120, 100, { image: picture(120, 100) });
  const clippedLine = card({ window: element(172, 40, 20, 20, { frame: { mode: "" }, children: ["thick"] }) });
  clippedLine.elements!.thick = element(-5, 10, 30, 0, { line: { stroke: { ...stroke, width: 20 }, opacity: 100, rising: false } });
  checkEntered([
    ["ページから", card(), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["はみ出す所へ", card(), "chip", [310, 10], [190, 50], "card", ["title", "chip"]],
    ["中の要素に重なる所へ", card(), "chip", [310, 10], [35, 35], "card", ["title", "chip"]],
    ["重ねて置いてある要素を、少し動かす", card({ resting: element(80, 50, 40, 20, rectangle()) }), "resting", [90, 60], [96, 66], "card", ["title", "resting"]],
    ["フレームの中の要素を、フレームの外の長方形へ", card(), "icon", [660, 20], [120, 50], "card", ["title", "icon"]],
    ["フレームの中の要素を、同じフレームの中の長方形へ", card(), "icon", [660, 20], [430, 120], "panel", ["tag", "icon"]],
    ["フレームの外から、フレームの中の長方形へ", card(), "chip", [310, 10], [430, 120], "panel", ["tag", "chip"]],
    ["重ねて置いてあるフレームの中の、まだ重なっていない長方形へ", card({ resting: element(650, 250, 20, 20, rectangle()) }), "resting", [655, 255], [430, 120], "panel", ["tag", "resting"]],
    ["長方形の中の長方形へ", card(), "icon", [660, 20], [550, 150], "tag", ["icon"]],
    ["長方形の中の要素を、別の長方形へ", card(), "title", [30, 30], [430, 120], "panel", ["tag", "title"]],
    ["中に要素がある長方形を、別の長方形へ", card({ large }), "card", [150, 50], [200, 600], "large", ["card"]],
    ["画面の中のフレームを、長方形へ", { ...framed, elements: { ...framed.elements, inner: element(210, 200, 50, 50, { frame: { mode: "", fill: { direct: color(9) } }, children: null }) } }, "inner", [620, 210], [30, 450], "large", ["inner"]],
    ["長方形より後ろの要素を、手前の要素に重なる所へ", card({ front: element(-100, 250, 200, 150, rectangle()), photo: element(-20, 270, 40, 40, { image: picture(40, 40) }) }), "chip", [310, 10], [10, 310], "front", ["chip"]],
    ["入れないと、長方形の後ろのフレームへ入る", card({ front: element(500, 150, 150, 150, rectangle()), photo: element(575, 215, 30, 30, { image: picture(30, 30) }), last: element(300, 100, 20, 20, rectangle()) }), "last", [310, 110], [610, 250], "front", ["last"]],
    ["楕円へ", shaped(kinds.楕円), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["多角形へ", shaped(kinds.多角形), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["塗りのない長方形へ", card({}, { rectangle: { cornerRadius: { direct: 0 } } }), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前に重なる要素が透明である", card({ clear: element(80, 40, 80, 40, clear) }), "chip", [310, 10], [120, 30], "card", ["title", "chip"]],
    ["手前に重なる要素に塗りがない", card({ clear: element(80, 40, 80, 40, { rectangle: { cornerRadius: { direct: 0 } } }) }), "chip", [310, 10], [120, 30], "card", ["title", "chip"]],
    ["手前の直線の枠だけに重なる", card({ line: element(100, 40, 100, 160, { line: { stroke, opacity: 100, rising: true } }) }), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前のパスの枠だけに重なる", card({ path: element(100, 40, 100, 160, { path: { stroke, opacity: 100, points: [corner(0, 160), corner(100, 0)], closed: false } }) }), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前の楕円の枠の角だけに重なる", card({ ellipse: element(160, 70, 100, 100, kinds.楕円) }), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前の多角形の枠の角だけに重なる", card({ polygon: element(160, 70, 100, 100, { polygon: { ...kinds.多角形.polygon, sides: 3 } }) }), "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前の要素の、切り取られて見えない所に重なる", clipping, "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前の太い直線の、切り取られて見えない所に重なる", clippedLine, "chip", [310, 10], [120, 50], "card", ["title", "chip"]],
    ["手前の要素に、端が接する", card({ photo: element(150, 0, 50, 100, { image: picture(50, 100) }) }), "chip", [310, 10], [100, 50], "card", ["title", "chip"]],
  ]);
});

test("どの種類の要素も、長方形、楕円、多角形の中に入る。文字、画像、置いた部品、直線、パスの中には入らない", () => {
  const starts = { shape: [120, 120], label: [220, 115], photo: [260, 260], button: [115, 205], circle: [220, 150], falling: [260, 150], rising: [230, 180], star: [130, 270], straight: [180, 270], drop: [225, 265], ring: [235, 225] } as const;
  const { elements, components } = everyKind();
  const document = (more: { [id: string]: Element }) => file({ ...elements, ...more } as { [id: string]: Element }, ["screen", "front", ...Object.keys(more)], { components });
  for (const [id, [x, y]] of Object.entries(starts)) {
    for (const [kind, look] of Object.entries(kinds)) assert.deepEqual(changedParents(document({ large: element(500, 0, 300, 300, look) }), [x, y], [650, 150], [id]), { [id]: "large" }, `${id} を ${kind} へ`);
    assert.deepEqual(changedParents(document({ dot: element(900, 0, 5, 5, rectangle()) }), [901, 1], [x, y], ["dot"]), { dot: ["shape", "circle", "star"].includes(id) ? id : "screen" }, `${id} の上`);
  }
});

test("入れると見た目が変わる長方形と、動かす要素より大きくない長方形へは入れない", () => {
  const twin = element(0, 200, 200, 100, rectangle());
  const photo = element(120, 0, 80, 100, { image: picture(80, 100) });
  const band = element(120, 40, 80, 20, { image: picture(80, 20) });
  const large = element(0, 400, 400, 400, rectangle());
  const withSpill = (kind: Partial<Element>) => {
    const document = card({ pack: element(300, 200, 0, 0, { children: ["base"] }), cover: element(120, 40, 60, 60, { image: picture(60, 60) }) });
    const base = element(0, 0, 60, 30, { ...kind, children: ["spill"] });
    return { ...document, elements: { ...document.elements, base, spill: element(100, 0, 30, 20, rectangle()) } };
  };
  const veiled = card();
  veiled.elements!.icon = element(20, 110, 40, 40, rectangle());
  const leaving = card({ photo: element(95, 50, 10, 40, { image: picture(10, 40) }), label: element(45, 40, 12, 10, rectangle()) });
  leaving.elements!.title!.children = ["badge"];
  leaving.elements!.badge = element(30, 15, 20, 20, rectangle());
  const bedded = card({ bed: element(-20, -20, 400, 300, { ...rectangle(), children: ["card"] }), label: element(30, 25, 20, 10, rectangle()) });
  bedded.pages[0]!.children = ["bed", "label"];
  const holding = card({ label: element(80, 40, 10, 10, rectangle()) }, { children: ["view"] });
  holding.elements!.view = element(20, 20, 120, 60, { frame: { mode: "" }, children: ["words"] });
  holding.elements!.words = element(10, 10, 60, 30, rectangle());
  const beforeFront = { front: element(-100, 250, 200, 150, rectangle()), photo: element(-20, 270, 40, 40, { image: picture(40, 40) }) };
  const label = { label: element(22, 25, 12, 10, rectangle()), held: element(95, 65, 10, 10, rectangle()) };
  const outer = { box: element(20, 200, 40, 20, rectangle()), label: element(22, 205, 12, 10, rectangle()) };
  const inward = card(label, { children: ["title", "inner"] });
  inward.elements!.inner = element(75, 10, 100, 80, rectangle());
  const tabled = card({ view: element(75, 0, 200, 150, { frame: { mode: "", fill: { direct: color(9) } }, children: ["tray"] }), ...label });
  tabled.elements!.tray = element(0, 0, 200, 150, rectangle());
  const stacked = card({ front: element(10, 10, 180, 80, { ...rectangle(), children: ["badge"] }), ...label });
  stacked.elements!.badge = element(10, 10, 40, 20, rectangle());
  const cases: [string, Contents, string[], [number, number], [number, number], { [id: string]: string }][] = [
    ["同じ大きさ", card({ twin }), ["twin"], [100, 250], [110, 60], {}],
    ["動かす要素のほうが大きい", card({ twin: { ...twin, width: 201 } }), ["twin"], [100, 250], [110, 60], {}],
    ["一緒に動かす要素の 1 つが大きい", card({ twin }), ["chip", "twin"], [310, 10], [110, 60], {}],
    ["手前の要素に、一部が隠れる", card({ photo }), ["chip"], [310, 10], [100, 50], {}],
    ["手前の直線に重なる", card({ line: element(100, 30, 100, 60, { line: { stroke, opacity: 100, rising: false } }) }), ["chip"], [310, 10], [120, 50], {}],
    ["手前のパスに重なる", card({ path: element(100, 30, 100, 60, { path: { stroke, opacity: 100, points: [corner(0, 0), corner(100, 60)], closed: false } }) }), ["chip"], [310, 10], [120, 50], {}],
    ["手前の水平の直線に重なる", card({ line: element(-10, 50, 220, 0, { line: { stroke, opacity: 100, rising: false } }) }), ["chip"], [310, 10], [120, 50], {}],
    ["手前の垂直の直線に重なる", card({ line: element(120, -10, 0, 120, { line: { stroke, opacity: 100, rising: false } }) }), ["chip"], [310, 10], [120, 50], {}],
    ["手前の要素の、枠からはみ出した線に重なる", card({ thick: element(100, 85, 60, 60, { rectangle: { ...rectangle().rectangle, stroke: { ...stroke, width: 20 } } }) }), ["chip"], [310, 10], [120, 50], {}],
    ["手前の太い斜めの直線の、太さの分だけに重なる", card({ thick: element(100, 80, 100, 50, { line: { stroke: { ...stroke, width: 20 }, opacity: 100, rising: false } }) }), ["chip"], [310, 10], [120, 50], {}],
    ["水平の直線の一部が、手前の要素に隠れる", card({ photo, rule: element(300, -50, 60, 0, { line: { stroke, opacity: 100, rising: false } }) }), ["rule"], [310, -50], [100, 50], {}],
    ["垂直の直線の一部が、手前の要素に隠れる", card({ photo: element(0, 60, 200, 20, { image: picture(200, 20) }), rule: element(300, -90, 0, 60, { line: { stroke, opacity: 100, rising: false } }) }), ["rule"], [300, -80], [100, 20], {}],
    ["水平の直線が、手前の要素の上の端に接する", card({ band, rule: element(300, -50, 60, 0, { line: { stroke, opacity: 100, rising: false } }) }), ["rule"], [310, -50], [120, 40], {}],
    ["水平の直線が、手前の要素の下の端に接する", card({ band, rule: element(300, -50, 60, 0, { line: { stroke, opacity: 100, rising: false } }) }), ["rule"], [310, -50], [120, 60], {}],
    ["垂直の直線が、手前の要素の左の端に接する", card({ band, rule: element(300, -90, 0, 60, { line: { stroke, opacity: 100, rising: false } }) }), ["rule"], [300, -80], [120, 50], {}],
    ["垂直の直線が、手前の要素の右の端に接する", card({ band, rule: element(300, -90, 0, 60, { line: { stroke, opacity: 100, rising: false } }) }), ["rule"], [300, -80], [200, 50], {}],
    ["手前の楕円に、一部が隠れる", card({ ellipse: element(150, 60, 100, 100, kinds.楕円) }), ["chip"], [310, 10], [120, 50], {}],
    ["手前のロック中の要素に、一部が隠れる", card({ photo: { ...photo, locked: true } }), ["chip"], [310, 10], [100, 50], {}],
    ["手前の長方形には大きく、後ろの長方形では手前の長方形に隠れる", card({ dot: element(100, 50, 10, 10, rectangle()) }), ["chip"], [310, 10], [105, 55], {}],
    ["長方形より後ろの要素でも、長方形を含むフレームに入れば、長方形より手前になる", veiled, ["chip"], [310, 10], [465, 130], { chip: "screen" }],
    ["つかんでいない要素が、長方形より後ろにあり、手前の要素に隠れる", card({ ...beforeFront, last: element(340, 60, 20, 20, rectangle()) }), ["chip", "last"], [350, 70], [50, 370], { chip: "front", last: "front" }],
    ["長方形より後ろの要素と、手前の要素が、どちらも手前の要素に隠れる", card({ ...beforeFront, last: element(300, -20, 20, 20, rectangle()) }), ["chip", "last"], [310, -10], [10, 290], { chip: "front" }],
    ["一緒に動かす要素だけが、長方形の外で、手前の要素に重なる", card({ photo: element(250, 0, 40, 40, { image: picture(40, 40) }), aside: element(440, -40, 20, 20, rectangle()) }), ["chip", "aside"], [310, 10], [120, 50], { chip: "card" }],
    ["入れない要素に重なる要素", card({ photo, aside: element(370, -30, 40, 20, rectangle()), over: element(365, -20, 20, 20, rectangle()) }), ["chip", "aside", "over"], [310, 10], [40, 60], { chip: "card" }],
    ["長方形の外へ一緒に動かす要素に重なる要素", card({ aside: element(480, -10, 20, 20, rectangle()), over: element(460, -5, 25, 15, rectangle()) }), ["chip", "aside", "over"], [310, 10], [40, 60], { chip: "card" }],
    ["長方形の外へ一緒に動かす、水平の直線に重なる要素", card({ aside: element(475, 0, 40, 0, { line: { stroke, opacity: 100, rising: false } }), over: element(460, -5, 25, 15, rectangle()) }), ["chip", "aside", "over"], [310, 10], [40, 60], { chip: "card" }],
    ["長方形の外へ一緒に動かす、塗りのない要素に重なる要素", card({ aside: element(480, -10, 20, 20, { rectangle: { cornerRadius: { direct: 0 } } }), over: element(460, -5, 25, 15, rectangle()) }), ["chip", "aside", "over"], [310, 10], [40, 60], { chip: "card", over: "card" }],
    ["一緒に動かす要素だけが、手前の要素に隠れる", card({ button: element(20, 60, 120, 30, rectangle()), label: element(60, 65, 40, 20, rectangle()), resting: element(150, 20, 30, 30, rectangle()) }), ["label", "resting"], [160, 30], [164, 30], { resting: "card" }],
    ["長方形より後ろの要素のうち、右の端だけが長方形に掛かる四角と、掛からない字", card({ label: element(305, 10, 20, 20, rectangle()), ...beforeFront }), ["chip", "label"], [355, 20], [-95, 300], { chip: "front" }],
    ["初めから長方形の中にある要素に重なる要素", card({ label: element(30, 25, 20, 10, rectangle()) }), ["title", "label"], [35, 30], [95, 60], { label: "card" }],
    ["つかんだ要素が初めから入っている長方形へ、重なる要素を一緒に動かす", card({ label: element(30, 25, 20, 10, rectangle()) }), ["title", "label"], [25, 30], [85, 60], {}],
    ["中の長方形から外側の長方形へ出る要素に重なる要素", leaving, ["badge", "label"], [50, 45], [80, 65], { badge: "card", label: "card" }],
    ["長方形の中から、長方形を含むフレームへ出る要素に重なる要素", card({ label: element(380, 95, 150, 25, rectangle()) }), ["tag", "label"], [385, 100], [475, 195], { tag: "screen", label: "screen" }],
    ["長方形の中から、手前の長方形へ移る要素に重なる要素", card({ front: element(75, 0, 200, 150, rectangle()), ...label }), ["title", "label", "held"], [100, 70], [130, 70], { title: "front", held: "front" }],
    ["長方形の中に残り、手前の小さな長方形にも掛かる要素に重なる要素", card({ front: element(80, 35, 55, 40, rectangle()), ...label, held: element(95, 55, 60, 40, rectangle()) }), ["title", "label", "held"], [100, 70], [130, 70], { label: "card" }],
    ["長方形の外から入り、手前の塗りのない小さな長方形にも掛かる要素に重なる要素", card({ front: element(85, 40, 25, 25, { rectangle: { cornerRadius: { direct: 0 } } }), ...outer }), ["box", "label"], [55, 210], [95, 50], { box: "card", label: "card" }],
    ["長方形の中に残り、初めから重なっていたフレームの中の長方形にも掛かる要素に重なる要素", tabled, ["title", "label", "held"], [100, 70], [130, 70], { label: "card" }],
    ["長方形の中から、手前のフレームへ移る要素に重なる要素", card({ front: element(110, 0, 200, 150, { frame: { mode: "", fill: { direct: color(9) } } }), ...label }), ["title", "label", "held"], [100, 70], [160, 70], { title: "front", label: "card", held: "front" }],
    ["長方形の外から、手前の塗りのない長方形へ移る要素に重なる要素", card({ front: element(75, 0, 200, 150, { rectangle: { cornerRadius: { direct: 0 } } }), ...outer }), ["box", "label"], [55, 210], [95, 50], { box: "front" }],
    ["別の長方形に入っている長方形の中の要素に重なる要素", bedded, ["title", "label"], [35, 30], [39, 34], { label: "card" }],
    ["長方形に入っているフレームの中の要素に重なる要素", holding, ["words", "label"], [85, 45], [91, 45], { label: "card" }],
    ["長方形の中から、その中の長方形へ移る要素に重なる要素", inward, ["title", "label", "held"], [100, 70], [130, 70], { title: "inner", label: "card", held: "inner" }],
    ["後ろの長方形にも重なる、手前の長方形の中の要素に重なる要素", stacked, ["badge", "label", "held"], [100, 70], [130, 70], { label: "front", held: "front" }],
    ["動かす長方形からはみ出した子が、手前の要素に隠れる", withSpill(rectangle()), ["base"], [310, 210], [30, 50], {}],
    ["動かすフレームの中で切り取られた所だけが、手前の要素に重なる", withSpill({ frame: { mode: "" } }), ["base"], [310, 210], [30, 50], { base: "card" }],
    ["ページの直下のフレーム", card({ large, sheet: element(500, 500, 50, 50, { frame: { mode: "" }, children: null }) }), ["sheet"], [510, 510], [200, 600], {}],
    ["ページの直下のフレームを、一緒に動かす", card({ large, sheet: element(500, 500, 50, 50, { frame: { mode: "" }, children: null }) }), ["chip", "sheet"], [310, 10], [200, 500], {}],
    ["手前の要素も、一緒に動く", card({ base: element(80, 50, 40, 20, rectangle()), above: element(90, 55, 10, 10, rectangle()) }), ["base", "above"], [85, 52], [90, 55], { base: "card", above: "card" }],
    ["親と一緒に選んだ子をつかんで動かすと、親の一部が、手前の要素に隠れる", card({ large: element(0, 400, 400, 400, rectangle()), photo: element(60, 460, 30, 30, { image: picture(30, 30) }) }), ["panel", "tag"], [560, 150], [200, 500], { panel: "" }],
    ["角丸の外", card(), ["chip"], [310, 10], [3, 3], {}],
    ["楕円の枠の角", shaped(kinds.楕円), ["chip"], [310, 10], [20, 10], {}],
    ["多角形の枠の角", shaped(kinds.多角形), ["chip"], [310, 10], [20, 10], {}],
    ["ロック中の長方形", card({}, { locked: true }), ["chip"], [310, 10], [120, 50], {}],
    ["非表示の長方形", card({}, { hidden: true }), ["chip"], [310, 10], [120, 50], {}],
    ["自分の中の長方形", card(), ["screen", "panel"], [420, 120], [550, 150], {}],
    ["重ねて置いてあるフレームの中の長方形", card({ resting: element(420, 110, 20, 20, rectangle()) }), ["resting"], [430, 120], [440, 130], {}],
  ];
  for (const [name, document, selected, from, to, into] of cases) assert.deepEqual(changedParents(document, from, to, selected), into, name);
});

test("長方形へ入れるとき、動かす要素から離れた要素とは、重なるかを調べない", () => {
  const readsWith = (count: number) => {
    const marks = Array.from({ length: count }, (_, i) => [`mark${i}`, element(i, 200, 1, 1, rectangle())] as const);
    const document = card({ ...Object.fromEntries(marks), far: element(150, 80, 50, 20, rectangle()) });
    const shown = pieces(document);
    let reads = 0;
    Object.defineProperty(shown.find(({ node }) => node.id === "far")!.node, "height", { get: () => (reads++, 20) });
    const press: Press = { kind: "move", ids: marks.map(([id]) => id), grabbed: "mark0", clicked: [], from: point([0, 200]), to: point([80, 50]), moved: true };
    assert.equal(Object.keys(newParents(draggedRects(press, document, shown))).length, count);
    return reads;
  };
  assert.equal(readsWith(20), readsWith(1));
});

test("長方形の中の要素は、カーソルが長方形の外へ出ると外へ移り、離した所に見えて押せる", () => {
  const spilling = (look: Partial<Element> = {}) => {
    const near = element(210, 30, 100, 60, rectangle());
    const sheet = element(210, 100, 100, 60, { frame: { mode: "" }, children: null });
    const document = card({ near, sheet }, { children: ["title", "badge"], ...look });
    return { ...document, elements: { ...document.elements, badge: element(180, 40, 60, 20, rectangle()) } };
  };
  const cases: [string, string, [number, number], [number, number], { [id: string]: string }, Partial<Element>?][] = [
    ["中で動かす", "title", [30, 30], [120, 60], {}],
    ["外へ出す", "title", [30, 30], [30, 150], { title: "" }],
    ["角丸の外へ出す", "title", [30, 30], [3, 3], { title: "" }],
    ["楕円の枠の角へ出す", "title", [30, 30], [20, 10], { title: "" }, { rectangle: undefined, ...kinds.楕円 }],
    ["多角形の枠の角へ出す", "title", [30, 30], [20, 10], { title: "" }, { rectangle: undefined, ...kinds.多角形 }],
    ["一部が重なったまま、カーソルが外へ出る", "title", [30, 21], [30, 101], { title: "" }],
    ["はみ出した所をつかみ、重なったまま動かす", "badge", [205, 50], [207, 60], {}],
    ["はみ出した所をつかみ、重ならない所へ動かす", "badge", [205, 50], [205, 250], { badge: "" }],
    ["はみ出した所をつかみ、重なったまま、別の長方形の上へ動かす", "badge", [205, 50], [212, 55], { badge: "near" }],
    ["はみ出した所をつかみ、重なったまま、フレームの上へ動かす", "badge", [205, 50], [212, 102], { badge: "sheet" }],
    ["はみ出した所をつかみ、角丸の外へ動かす", "badge", [205, 50], [-27, -2], { badge: "" }],
    ["はみ出した所をつかみ、楕円の枠の角へ動かす", "badge", [205, 50], [-27, -2], { badge: "" }, { rectangle: undefined, ...kinds.楕円 }],
    ["はみ出した所をつかみ、多角形の枠の角へ動かす", "badge", [205, 50], [-27, -2], { badge: "" }, { rectangle: undefined, ...kinds.多角形 }],
    ["フレームの中の長方形から、フレームの中へ", "tag", [560, 150], [660, 250], { tag: "screen" }],
  ];
  for (const [name, id, from, to, into, look] of cases) {
    const document = spilling(look);
    const released = drag(document, from, [to]);
    assert.ok("move" in released, name);
    assert.deepEqual(newParents(released.rects), into, name);
    const after = withRects(document, released.rects);
    assert.equal(elementAt(pieces(after), point(to), 1), id, name);
    const [was, now] = [boxOf(document, id), boxOf(after, id)];
    assert.ok(Math.hypot(now.x - was.x - released.move.dx, now.y - was.y - released.move.dy) < 1e-9, `${name}: ${JSON.stringify(now)}`);
  }

  for (const look of [rectangle(), { polygon: { ...kinds.多角形.polygon, sides: 5 } }]) {
    const edged = card({}, { rectangle: undefined, ...look, children: ["title", "rule"] });
    edged.elements!.rule = element(150, 100, 80, 0, { line: { stroke, opacity: 100, rising: false } });
    assert.deepEqual(changedParents(edged, [220, 100.25], [215, 100.25], ["rule"]), {}, "下の端に引いた水平の直線の、はみ出した所をつかみ、端に沿って動かす");
    edged.elements!.rule = { ...edged.elements!.rule, y: 60 };
    assert.deepEqual(changedParents(edged, [220, 60.25], [215, 100.25], ["rule"]), {}, "水平の直線の、はみ出した所をつかみ、下の端へ動かす");
  }

  const nestedSpill = spilling();
  nestedSpill.elements!.badge!.children = ["speck"];
  nestedSpill.elements!.speck = element(22, 5, 6, 10, rectangle());
  assert.deepEqual(changedParents(nestedSpill, [205, 50], [212, 55], ["badge", "speck"]), { badge: "near" }, "親と一緒に選んだ子の、はみ出した所をつかむ");
});

test("動かす前から長方形と離れている子は、少し動かしても外へ出ない。フレームの外へ出すか、別のフレームか長方形の上で離すと移る", () => {
  const document = card({ sheet: element(0, 400, 100, 60, { frame: { mode: "" }, children: null }) }, { children: ["title", "apart"] });
  document.elements!.apart = element(20, 200, 40, 20, rectangle());
  document.elements!.panel!.children = ["tag", "stray"];
  document.elements!.stray = element(20, -80, 40, 20, rectangle());
  assert.deepEqual(changedParents(document, [30, 210], [36, 210], ["apart"]), {}, "ページの直下の長方形");
  assert.deepEqual(changedParents(document, [440, 30], [446, 30], ["stray"]), {}, "フレームの中の長方形");
  assert.deepEqual(changedParents(document, [440, 30], [440, 350], ["stray"]), { stray: "" }, "フレームの外へ");
  assert.deepEqual(changedParents(document, [30, 210], [30, 410], ["apart"]), { apart: "sheet" }, "フレームの上へ");
  assert.deepEqual(changedParents(document, [30, 210], [430, 120], ["apart"]), { apart: "panel" }, "別の長方形の上へ");
  document.elements!.sheet!.children = ["lost"];
  document.elements!.lost = element(200, 0, 20, 20, rectangle());
  assert.deepEqual(changedParents(document, [30, 30], [36, 30], ["title", "lost"]), { lost: "" }, "フレームでは、初めから見えていない子も外へ移す");
  document.elements!.card!.width = 15;
  assert.deepEqual(changedParents(document, [30, 30], [36, 30], ["title"]), {}, "長方形の幅を縮めて離れた子");
});

test("長方形を動かすと、中の要素も一緒に、同じだけ動く", () => {
  for (const [document, selected] of Object.values(kinds).flatMap((look) => [["card"], ["card", "title"]].map((selected) => [shaped(look), selected] as const))) {
    const released = drag(document, [150, 50], [[170, 450]], { selected });
    assert.ok("move" in released);
    assert.deepEqual(released.move, { ids: ["card"], dx: 20, dy: 400 });
    const after = withRects(document, released.rects);
    assert.deepEqual([boxOf(after, "card"), boxOf(after, "title")], [{ x: 20.5, y: 400.25, width: 200, height: 100 }, { x: 40.5, y: 420.25, width: 40, height: 20 }]);
  }
});

test("フレームか長方形の大きさを変えても、中の要素の大きさと、左上からの位置は変えない", () => {
  const cases = [["screen", "icon", [400, 0], card()] as const, ...Object.values(kinds).map((look) => ["card", "title", [0.5, 0.25], shaped(look)] as const)];
  for (const [parent, child, corner, document] of cases) {
    const released = drag(document, [...corner], [[corner[0] + 20, corner[1] - 10]], { selected: [parent], resizable: [parent] });
    assert.ok("resize" in released);
    const after = withRects(document, released.resize);
    const [was, now] = [boxOf(document, child), boxOf(after, child)];
    assert.deepEqual(now, { ...was, x: was.x + 20, y: was.y - 10 }, parent);
    assert.equal(boxOf(after, parent).width, boxOf(document, parent).width - 20, parent);
  }
});

test("角を引いて、フレームの中に見える部分がなくなった要素は、どの種類でも、フレームの外へ移り、見えて押せる", () => {
  const { root, panel, caption, button, ...all } = everyKind().elements!;
  const { straight } = all;
  const flat = { ...straight!, path: { ...straight!.path!, points: [corner(0, 0), corner(40, 0)] } };
  for (const [id, look] of Object.entries({ ...all, flat })) {
    const height = look === flat ? 0 : 40;
    const size = look!.group ? [0, 0] : [100, height];
    const document = file(
      {
        screen: element(10, 20, 100, 100, { frame: { mode: "" }, children: ["pulled"] }),
        pulled: { ...look!, x: 60, y: 40, width: size[0]!, height: size[1]!, children: look!.group ? ["member"] : [] },
        member: element(0, 0, 100, 40, rectangle()),
      },
      ["screen"],
    );
    const released = drag(document, [70, look!.line?.rising ? 100 : 60], [[130, look!.line?.rising ? 100 : 60]], { selected: ["pulled"], resizable: ["pulled"] });
    assert.ok("resize" in released, id);
    const after = withRects(document, released.resize);
    assert.deepEqual([after.pages![0]!.children, boxOf(after, "pulled")], [["screen", "pulled"], { x: 130, y: 60, width: 40, height }], id);
    assert.ok([60, 80, 98].some((y) => elementAt(pieces(after), { x: 150, y }, 1) === (look!.group ? "member" : "pulled")), id);
  }
});

test("角を引いて図形と重ならなくなった要素とグループは、まだ重なる外側の図形へ移り、引いた所に残る", () => {
  const document = file(
    {
      card: element(20, 20, 400, 400, { ...rectangle(), children: ["photo"] }),
      photo: element(30, 30, 100, 100, { ...rectangle(), children: ["chip", "pack"] }),
      chip: element(80, 20, 60, 20, rectangle()),
      pack: element(80, 50, 0, 0, { group: {}, children: ["left", "right"] }),
      left: element(0, 0, 10, 20, rectangle()),
      right: element(40, 0, 10, 20, rectangle()),
    },
    ["card"],
  );
  const pulled = (id: string, y: number, to: number) => {
    const released = drag(document, [130, y], [[to, y]], { selected: [id], resizable: [id] });
    assert.ok("resize" in released);
    return [newParents(released.resize), boxOf(withRects(document, released.resize), id)];
  };
  assert.deepEqual(pulled("chip", 70, 160), [{ chip: "card" }, { x: 160, y: 70, width: 30, height: 20 }]);
  assert.deepEqual(pulled("pack", 100, 155), [{ pack: "card" }, { x: 155, y: 100, width: 25, height: 20 }]);
  assert.deepEqual(pulled("pack", 100, 140), [{}, { x: 140, y: 100, width: 40, height: 20 }], "中の 1 つが、まだ重なる");
});

const carrying = (changes: { [id: string]: Element } = {}) =>
  laidOut(
    file(
      {
        screen: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["card", "mark"] }),
        card: element(100, 100, 200, 100, { ...rectangle(), children: ["title", "button"] }),
        title: element(10, 10, 40, 20, rectangle()),
        button: element(150, 30, 40, 40, rectangle()),
        mark: element(340, 300, 20, 20, rectangle()),
        near: element(0, 500, 20, 20, rectangle()),
        edge: element(440, 500, 20, 20, rectangle()),
        far: element(680, 500, 20, 20, rectangle()),
        ...changes,
      },
      ["screen", "near", "edge", "far"],
    ),
  );

test("動かした親の中の要素が、フレームに切り取られて見えなくなったら、離した所に見えるまま、親の外へ移す。ドラッグ、揃える、等間隔、X と Y の欄のどれでも同じ", () => {
  const document = carrying();
  const dragged = (to: number) => {
    const released = drag(document, [110, 190], [[110 + to, 190]]);
    assert.ok("move" in released);
    assert.deepEqual(released.move.ids, ["card"]);
    return released.rects;
  };
  const cases: [string, Rects, number, object][] = [
    ["ドラッグ", dragged(150), 150, { button: "" }],
    ["ドラッグで、少し見える", dragged(140), 140, {}],
    ["X の欄", typed(document, ["card"], { x: 260 }), 160, { button: "" }],
    ["X の欄で、少し見える", typed(document, ["card"], { x: 230 }), 130, {}],
    ["揃える", arranged(document, pieces(document), ["card", "edge"], { axis: "x", to: "end" }), 160, { button: "" }],
    ["等間隔", arranged(document, pieces(document), ["near", "card", "far"], { axis: "x", to: "even" }), 150, { button: "" }],
  ];
  for (const [name, rects, by, into] of cases) {
    assert.deepEqual(newParents(rects), into, name);
    const after = withRects(document, rects);
    assert.deepEqual(boxOf(after, "button"), { x: 250 + by, y: 130, width: 40, height: 40 }, name);
  }
  assert.deepEqual(typed(laidOut(asOriginal(document)), ["card"], { x: 260 }), typed(document, ["card"], { x: 260 }), "共通部品の原本の中");
});

test("原本と違うモードの所に置いた部品の中の、大きさに変数を使う文字も、X と Y の欄、揃える、等間隔で、置いた所の大きさで見えるかを決める", () => {
  const words = { text: "あいうえお", role: "", color: { direct: color(1) }, fontSize: { variable: "size" }, font: "", lineHeight: null, align: "", autoWidth: true };
  const cases: [string, number, number, object][] = [
    ["原本より大きく出て、まだ見える", 10, 40, {}],
    ["原本より小さく出て、見えなくなる", 40, 10, { button: "" }],
  ];
  for (const [name, light, dark, into] of cases) {
    const document = laidOut(
      file(
        {
          screen: element(0, 0, 400, 400, { frame: { mode: "dark" }, children: ["card", "mark"] }),
          card: element(0, 100, 400, 200, { ...rectangle(), children: ["button"] }),
          button: element(0, 0, 0, 0, { instance: { component: "button", choice: null, texts: null } }),
          mark: element(-60, 350, 100, 20, rectangle()),
          left: element(-260, 500, 20, 20, rectangle()),
          right: element(520, 500, 20, 20, rectangle()),
          root: element(0, 600, 0, 0, { group: {}, children: ["words"] }),
          words: element(0, 0, 50, 20, { text: words }),
        },
        ["screen", "left", "right", "root"],
        { components: { button: [{ choice: null, root: "root" }] }, numbers: { size: { name: "", light, dark } } },
      ),
      engine,
    );
    const moves: [string, Rects][] = [
      ["X の欄", positioned(document, "page", { card: { x: -60 } }, engine)],
      ["X の欄で、部品も一緒に", positioned(document, "page", { card: { x: -60 }, button: { x: -20 } }, engine)],
      ["揃える", arranged(document, pieces(document), ["card", "mark"], { axis: "x", to: "start" }, engine)],
      ["等間隔", arranged(document, pieces(document), ["left", "card", "right"], { axis: "x", to: "even" }, engine)],
    ];
    for (const [how, rects] of moves) assert.deepEqual([rects.card!.x, newParents(rects)], [-60, into], `${name}: ${how}`);
  }
});

test("編集画面は、要素を移すか、部品を置くか、原本の置き場所を決めるどの操作でも、文字を測る道具を渡して計算する", () => {
  const calls = {
    "../EditorScreen.tsx": [
      "positioned(document, page?.id, changes, engine)",
      "arranged(document, now, selected, arrangement, engine)",
      "shiftsInto(file!.document, page!, pieces, moving, { parent, before }, engine)",
      "besideGroup(now.document, pageOf(now.document, page!.id)!, beside, engine)",
    ],
    "../canvas/Canvas.tsx": ["stopsAt(press, landing, written, pieces, changedTo)", "droppedInstance(written, page, component, pointed(at, view), pieces, engine)"],
  };
  for (const [path, sent] of Object.entries(calls)) {
    const source = readFileSync(join(import.meta.dirname, path), "utf8");
    for (const call of sent) assert.ok(source.includes(call), call);
  }
});

test("動かした親の中で残すのは、少しでも見える要素、前から見えなかった要素、ロック中の要素、グループの中の要素、自動配置に並んだ要素にする", () => {
  const group = (children: string[]) => element(0, 0, 0, 0, { group: {}, children });
  const card = (children: string[], look: Partial<Element> = rectangle()) => element(100, 100, 200, 100, { ...look, children });
  const row = (width: number) => element(0, 0, width, 40, { ...rectangle(), children: ["button"] });
  const list = { frame: { mode: "", layout: layout("horizontal", [0, 0, 0, 0], 0) } };
  const button = (x: number) => element(x, 0, 40, 40, rectangle());
  const cases: [string, { [id: string]: Element }, object][] = [
    ["孫だけが見えない", { card: card(["panel"]), panel: row(200), button: button(150) }, { button: "" }],
    ["子ごと見えない。孫は付いてくる", { card: card(["panel"]), panel: element(150, 0, 50, 50, { ...rectangle(), children: ["button"] }), button: button(5) }, { panel: "" }],
    ["前から見えない", { button: element(320, 0, 40, 40, rectangle()) }, {}],
    ["親と重ならないが、見える", { button: element(-60, 0, 40, 40, rectangle()) }, {}],
    ["ロック中", { button: element(150, 30, 40, 40, { ...rectangle(), locked: true }) }, {}],
    ["グループの一部が見えない", { card: card(["pair"]), pair: group(["title", "button"]) }, {}],
    ["グループがどこも見えない", { card: card(["pair"]), pair: group(["button"]) }, { pair: "" }],
    ["グループの中のカードの子", { card: card(["pair"]), pair: group(["panel"]), panel: row(200), button: button(150) }, { button: "" }],
    ["親がフレーム", { card: card(["title", "button"], { frame: { mode: "" } }) }, { button: "" }],
    ["並んだ要素", { card: card(["title", "panel"], list), title: element(0, 0, 150, 40, rectangle()), panel: row(50), button: button(5) }, {}],
    ["並んだ要素の中の要素", { card: card(["panel"], list), panel: row(200), button: button(150) }, { button: "" }],
    ["図形の中の一覧に並んだ行の中の要素", { card: card(["rows"]), rows: element(0, 0, 200, 40, { ...list, children: ["panel"] }), panel: row(200), button: button(150) }, { button: "" }],
  ];
  for (const [name, changes, into] of cases) {
    const document = carrying(changes);
    assert.deepEqual(newParents(typed(document, ["card"], { x: 260 })), into, name);
  }
});

test("動かした親の中で見えなくなった共通部品は、置いた部品だけを外へ出し、原本の中は変えない。少しでも見えれば残す", () => {
  const grouped = carrying({ button: element(150, 30, 0, 0, { group: {}, children: ["dot"] }), dot: element(0, 0, 40, 40, rectangle()) });
  const document = laidOut(registered(grouped, "button"));
  const rects = typed(document, ["card"], { x: 260 });
  assert.deepEqual([Object.keys(rects), newParents(rects)], [["card", "button"], { button: "" }]);
  assert.deepEqual(boxOf(withRects(document, rects), "button"), { x: 410, y: 130, width: 40, height: 40 });
  assert.deepEqual(newParents(typed(document, ["card"], { x: 230 })), {});
});

test("動かした親の外へ出す要素は、まだ重なる外側の図形へ、文書の順で手前に置く。親ごと外へ出るときと、親が自動配置に並んだときは、親の中に残す", () => {
  const plate = { plate: element(0, 0, 900, 900, { ...rectangle(), children: ["screen"] }) };
  const nested = file({ ...carrying({ title: element(150, 5, 40, 20, rectangle()) }).elements, ...plate } as { [id: string]: Element }, ["plate"]);
  const after = withRects(nested, typed(nested, ["card"], { x: 260 }));
  assert.deepEqual([after.elements!.plate!.children, after.elements!.card!.children], [["screen", "title", "button"], []]);

  const curved = carrying({
    screen: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["panel"] }),
    panel: element(0, 0, 100, 400, { frame: { mode: "" }, children: ["card"] }),
    card: element(95, 250, 200, 140, { ellipse: rectangle().rectangle!, children: ["button"] }),
    button: element(0, 60, 20, 20, rectangle()),
  });
  assert.deepEqual(newParents(typed(curved, ["panel"], { y: 110 })), { card: "screen", button: "" }, "移した先のフレームでも見えない中身");
  assert.deepEqual(newParents(typed(carrying(), ["card"], { x: 500 })), { card: "" }, "親ごと外へ出る");
  const together = carrying({ button: element(260, 30, 40, 40, rectangle()) });
  assert.deepEqual(newParents(typed(together, ["card", "button"], { x: 260 })), { button: "" }, "一緒に選んだが、値が変わらない子");

  const other = element(600, 0, 300, 300, { frame: { mode: "" } });
  const beside = carrying({ screen: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["card", "mark"] }), far: other });
  const entering = drag(beside, [110, 190], [[110 + 700, 190]]);
  assert.ok("move" in entering);
  assert.deepEqual(newParents(entering.rects), { card: "far", button: "" }, "入った先のフレームで切り取られる");

  const short = { ...other, height: 25, frame: { mode: "", layout: layout("vertical", [0, 0, 0, 0], 0) } };
  const full = drag(carrying({ far: short }), [110, 190], [[110 + 590, 10]]);
  assert.ok("move" in full);
  assert.deepEqual(newParents(full.rects), { card: "far" }, "入った自動配置で切り取られる");
});

test("動かした親の中のグループが、中身が出て空になっても、外へ出す所を探す計算が終わる", () => {
  const document = carrying({ card: element(100, 180, 120, 60, { ...rectangle(), children: ["group"] }), group: element(0, 0, 0, 0, { group: {}, children: ["button"] }) });
  let reads = 0;
  const counted = {
    ...document,
    get pages() {
      reads++;
      return document.pages;
    },
  };
  const rects = positioned(counted, "page", { card: { x: 260 }, button: { x: 900 } });
  assert.deepEqual([newParents(rects), reads < 1000], [{ button: "" }, true], `${reads} 回読んだ`);
});

test("ページの直下の画面を動かしたときは、中の要素が見えなくなっても、画面の中に残す。離したときに別の画面の中へ入っても同じ", () => {
  const document = carrying({
    screen: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["card", "mark"] }),
    far: element(600, 0, 300, 300, { frame: { mode: "" } }),
  });
  const entering = drag(document, [20, 20], [[620, 20]], { selected: ["screen"] });
  assert.ok("move" in entering);
  assert.deepEqual(newParents(entering.rects), { screen: "far" });
  assert.equal(boxOf(withRects(document, entering.rects), "mark").x, 940, "far の右の端 900 より外");
});

test("動かした親の外へ、中の要素と、その隣の要素の中の要素が一緒に出るときも、文書の順で重ねる", () => {
  const document = carrying({
    screen: element(0, 0, 500, 400, { frame: { mode: "" }, children: ["inner"] }),
    inner: element(0, 0, 400, 400, { frame: { mode: "" }, children: ["card"] }),
    card: element(50, 50, 50, 50, { ...rectangle(), children: ["title", "panel"] }),
    title: element(200, 0, 40, 40, rectangle()),
    panel: element(150, 0, 20, 20, { ...rectangle(), children: ["button"] }),
    button: element(60, 0, 40, 40, rectangle()),
  });
  const { rects } = drag(document, [52, 98], [[302, 98]]) as { rects: Rects };
  assert.deepEqual(newParents(rects), { title: "", panel: "screen", button: "" });
  assert.deepEqual(withRects(document, rects).pages![0]!.children!.slice(-2), ["title", "button"]);
});

test("自動配置に並んだフレームの中から、動かした親の外へ出す要素は、並びの最後へ、文書の順で入れる。並びが一杯なら、切れて見えない", () => {
  const into = (height: number) => {
    const document = carrying({
      screen: element(0, 0, 400, height, { frame: { mode: "", layout: layout("vertical", [0, 0, 0, 0], 0) }, children: ["inner"] }),
      inner: element(0, 0, 200, 100, { frame: { mode: "" }, children: ["card"] }),
      card: element(20, 10, 100, 80, { ...rectangle(), children: ["title", "panel"] }),
      title: element(60, 10, 40, 40, rectangle()),
      panel: element(60, 20, 40, 40, { ...rectangle(), children: ["button"] }),
      button: element(0, 20, 10, 10, rectangle()),
    });
    const rects = typed(document, ["card"], { x: 145 });
    assert.deepEqual(newParents(rects), { title: "screen", panel: "screen" }, `高さ ${height}`);
    const after = laidOut(withRects(document, rects));
    assert.deepEqual(after.elements!.screen!.children, ["inner", "title", "panel"]);
    assert.deepEqual([boxOf(after, "title"), boxOf(after, "panel")], [{ x: 0, y: 100, width: 40, height: 40 }, { x: 0, y: 140, width: 40, height: 40 }]);
  };
  for (const height of [400, 150, 100]) into(height);
});

test("角を引いてから、つかんだ所へ戻して離したら、図形と離れていた要素でも、何も変えない", () => {
  const document = file({ card: element(0, 0, 100, 100, { ...rectangle(), children: ["away"] }), away: element(200, 0, 60, 60, rectangle()) }, ["card"]);
  assert.deepEqual(drag(document, [260, 60], [[300, 100], [260, 60]], { selected: ["away"], resizable: ["away"] }), { resize: {} });
});

test("一覧に並んだ図形の中の要素は、角を引いて図形と重ならなくなっても、一覧に入れず、引いた所に残す。図形の中のフレームから出たときも、図形の中に置く", () => {
  const document = laidOut(
    file(
      {
        list: element(0, 0, 300, 200, { frame: { mode: "", layout: layout("vertical", [0, 0, 0, 0], 0) }, children: ["row", "last"] }),
        row: element(0, 0, 100, 60, { ...rectangle(), children: ["square", "photo"] }),
        square: element(60, 10, 100, 30, rectangle()),
        photo: element(40, 0, 60, 60, { frame: { mode: "" }, children: ["tag"] }),
        tag: element(20, 10, 100, 30, rectangle()),
        last: element(0, 0, 100, 40, rectangle()),
      },
      ["list"],
    ),
  );
  for (const [id, into] of [
    ["square", {}],
    ["tag", { tag: "row" }],
  ] as const) {
    const released = drag(document, [60, 10], [[120, 10]], { selected: [id], resizable: [id] });
    assert.ok("resize" in released);
    const after = laidOut(withRects(document, released.resize));
    assert.deepEqual([newParents(released.resize), boxOf(after, id)], [into, { x: 120, y: 10, width: 40, height: 30 }]);
  }
});

test("並んだフレームの中の要素は、角を引いて見えなくなったら、一覧の最後へ入る。一覧が一杯なら、切れて見えない", () => {
  for (const [height, seen] of [[200, "square"], [100, undefined]] as const) {
    const document = laidOut(
      file(
        {
          list: element(0, 0, 200, height, { frame: { mode: "", layout: layout("vertical", [0, 0, 0, 0], 0) }, children: ["row", "last"] }),
          row: element(0, 0, 100, 60, { frame: { mode: "" }, children: ["square"] }),
          square: element(60, 10, 100, 30, rectangle()),
          last: element(0, 0, 100, 40, rectangle()),
        },
        ["list"],
      ),
    );
    const released = drag(document, [60, 10], [[120, 10]], { selected: ["square"], resizable: ["square"] });
    assert.ok("resize" in released);
    const after = laidOut(withRects(document, released.resize));
    assert.deepEqual([after.elements!.list!.children, boxOf(after, "square")], [["row", "last", "square"], { x: 0, y: 100, width: 40, height: 30 }]);
    assert.equal(elementAt(pieces(after), { x: 20, y: 115 }, 1), seen, `一覧の高さ ${height}`);
  }
});

test("角を引いた要素は、見えなくなるフレームのうち、いちばん外側が入っていた所へ移す。図形と重ならなくなったら、図形の外へ移す。少しでも残れば、移さない", () => {
  const document = file(
    {
      card: element(0, 0, 400, 400, { ...rectangle(), children: ["screen", "tab", "loose"] }),
      tab: element(380, 300, 100, 40, rectangle()),
      loose: element(420, 350, 60, 20, rectangle()),
      screen: element(0, 0, 200, 200, { frame: { mode: "" }, children: ["group", "row", "pair"] }),
      group: element(0, 0, 0, 0, { group: {}, children: ["icon"] }),
      icon: element(150, 0, 100, 20, rectangle()),
      row: element(100, 100, 200, 100, { frame: { mode: "" }, children: ["wide", "deep"] }),
      wide: element(-50, 0, 150, 40, rectangle()),
      deep: element(50, 50, 100, 40, rectangle()),
      pair: element(150, 60, 0, 0, { group: {}, children: ["near", "far"] }),
      near: element(0, 0, 10, 10, rectangle()),
      far: element(90, 20, 10, 10, rectangle()),
      alone: element(500, 0, 50, 50, rectangle()),
    },
    ["card", "alone"],
  );
  const cases: [string, [number, number], [number, number], string, object][] = [
    ["外側のフレームに隠れる", [150, 0], [210, 0], "icon", { icon: "card" }],
    ["内側と外側のフレームに隠れる", [150, 150], [210, 150], "deep", { deep: "card" }],
    ["内側のフレームだけに隠れる", [200, 140], [90, 140], "wide", { wide: "screen" }],
    ["一部が見える", [150, 0], [190, 0], "icon", {}],
    ["グループの一部が見える", [150, 60], [180, 60], "pair", {}],
    ["グループのどこも見えない", [150, 60], [205, 60], "pair", { pair: "card" }],
    ["1 で止まった所が見える", [250, 20], [100, -50], "icon", {}],
    ["1 で止まった所が、内側のフレームに隠れる", [200, 140], [0, 0], "wide", { wide: "screen" }],
    ["フレームに入っていない", [500, 0], [540, 0], "alone", {}],
    ["入っている図形に重ならなくなる", [380, 300], [440, 300], "tab", { tab: "" }],
    ["入っている図形に少し重なる", [380, 300], [398, 300], "tab", {}],
    ["入っている図形に、引く前から重ならない", [420, 350], [440, 350], "loose", { loose: "" }],
    ["図形に重なる", [500, 0], [350, 0], "alone", {}],
    ["図形とフレームに重なる", [500, 0], [150, 0], "alone", {}],
  ];
  for (const [name, from, to, id, into] of cases) {
    const released = drag(document, from, [to], { selected: [id], resizable: [id] });
    assert.ok("resize" in released, name);
    assert.deepEqual(newParents(released.resize), into, name);
  }
});

test("選んだグループも、中の要素が見えるかどうかで、フレームの外へ移す", () => {
  const document = twoFrames({
    pair: element(0, 0, 0, 0, { group: {}, children: ["dot", "deep"] }),
    deep: element(0, 0, 0, 0, { group: {}, children: ["wide"] }),
    dot: element(10, 10, 20, 20, rectangle()),
    wide: element(50, 10, 40, 20, rectangle()),
    alone: element(10, 60, 20, 20, rectangle()),
    empty: element(5, 5, 0, 0, { group: {} }),
  });
  document.elements!.left!.children = ["alone", "pair", "empty"];
  assert.deepEqual(changedParents(document, [20, 20], [30, 20], ["pair"]), {}, "中で動かす");
  assert.deepEqual(changedParents(document, [20, 20], [30, 20], []), {}, "グループの中の要素を、中で動かす");
  assert.deepEqual(changedParents(document, [20, 20], [150, 20], ["pair"]), { pair: "" }, "カーソルが出た");
  assert.deepEqual(changedParents(document, [70, 20], [10, 20], ["pair"]), {}, "一部の要素が見えている");
  assert.deepEqual(changedParents(document, [20, 65], [20, 5], ["pair", "alone", "empty"]), { pair: "" }, "見える要素がなくなった");
  assert.deepEqual(Object.keys(changedParents(document, [20, 65], [200, 65], ["pair", "alone"])), ["alone", "pair"], "重なり順を保つ");
});

test("選んだグループも、フレームか長方形の上で離すと中に入る。グループの枠ではなく、中の要素で決める", () => {
  const grouped = (two: Element, more: { [id: string]: Element } = {}) => {
    const document = card({ pair: element(300, 400, 0, 0, { group: {}, children: ["one", "two"] }), empty: element(300, 400, 0, 0, { group: {} }), ...more });
    return { ...document, elements: { ...document.elements, one: element(0, 0, 20, 20, rectangle()), two } };
  };
  const two = element(60, 20, 20, 20, rectangle());
  const photo = (x: number, y: number) => ({ photo: element(x, y, 20, 20, { image: picture(20, 20) }) });
  const cases: [string, Contents, [number, number], { [id: string]: string }][] = [
    ["長方形へ", grouped(two), [60, 30], { pair: "card" }],
    ["フレームへ", grouped(two), [690, 50], { pair: "screen" }],
    ["まとめると、長方形より大きい", grouped(element(60, 400, 20, 20, rectangle())), [60, 30], {}],
    ["中の要素が、手前の要素に隠れる", grouped(two, photo(115, 45)), [60, 30], {}],
    ["手前の要素に、中の要素の間だけが重なる", grouped(two, photo(80, 30)), [60, 30], { pair: "card" }],
  ];
  for (const [name, document, to, into] of cases) assert.deepEqual(changedParents(document, [310, 410], to, ["pair", "empty"]), into, name);
});

test("外へ移した仮の状態は、確定した文書に当てても変わらない。続けて動かすと、後から出したほうが手前になる", () => {
  const document = everyKind();
  const first = drag(document, [120, 120], [[350, 60]]);
  assert.ok("move" in first);
  const before = withRects(document, first.rects);
  assert.deepEqual(withRects(before, first.rects), before);
  assert.deepEqual(document, everyKind(), "元の文書は変わらない");

  const second = drag(before, [260, 260], [[350, 400]]);
  assert.ok("move" in second);
  const both = withRects(document, layered(first.rects, second.rects));
  assert.deepEqual(both, withRects(before, second.rects));
  assert.deepEqual(childrenOf(both, "page"), ["screen", "front", "shape", "photo"]);

  const later = file({ ...before.elements!, added: element(0, 0, 10, 10, rectangle()) } as Parameters<typeof file>[0], [...childrenOf(before, "page")!, "added"], { components: before.components });
  assert.deepEqual(childrenOf(withRects(later, first.rects), "page"), ["screen", "front", "shape", "added"], "確定した後に、手前に足された要素");

  const { nested: _, ...rest } = both.elements!;
  assert.deepEqual(childrenOf(withRects({ ...both, elements: rest }, { shape: { into: "nested" } }), "page"), ["screen", "front", "shape", "photo"], "移す先が、もうない");
});

const layers = () =>
  file(
    {
      screen: element(0, 0, 600, 600, { frame: { mode: "" }, children: ["photo", "card", "title", "badge", "apart", "note"] }),
      photo: element(200, 120, 60, 40, { image: {} }),
      card: element(20, 20, 200, 200, { ...rectangle(), children: ["button", "caption"] }),
      button: element(20, 20, 100, 40, rectangle()),
      caption: element(150, 110, 40, 20, { text: { ...everyKind().elements!.label!.text!, text: "注文" } }),
      title: element(50, 60, 40, 40, { text: { ...everyKind().elements!.label!.text!, text: "注文" } }),
      badge: element(80, 85, 10, 30, rectangle()),
      apart: element(180, 50, 20, 20, rectangle()),
      note: element(400, 400, 100, 100, rectangle()),
    },
    ["screen"],
  );

test("一緒に動かした要素どうしの重なり順を、片方だけが別の入れ物へ移っても保つ", () => {
  const cases: [string, [number, number], [number, number], string[], { [id: string]: string }, string, string[], [number, number]][] = [
    ["カードの中の四角と、上に重ねた字を、カードの外へ出す", [120, 70], [120, 370], ["button", "title"], { button: "screen", title: "screen" }, "screen", ["photo", "card", "badge", "apart", "note", "button", "title"], [60, 370]],
    ["四角に重なる字と、字だけに重なる印", [120, 70], [120, 370], ["button", "title", "badge"], { button: "screen", title: "screen", badge: "screen" }, "screen", ["photo", "card", "apart", "note", "button", "title", "badge"], [85, 390]],
    ["四角に重ならない要素は、置き直さない", [120, 70], [120, 370], ["button", "title", "apart"], { button: "screen", title: "screen" }, "screen", ["photo", "card", "badge", "apart", "note", "button", "title"], [60, 370]],
    ["カードに残る字と、カードの後ろからカードに入る画像", [240, 140], [180, 140], ["photo", "caption"], { photo: "card", caption: "card" }, "card", ["button", "photo", "caption"], [145, 140]],
  ];
  for (const [name, from, to, selected, into, parent, children, at] of cases) {
    const document = layers();
    const released = drag(document, from, [to], { selected });
    assert.ok("move" in released, name);
    const after = withRects(document, released.rects);
    assert.deepEqual([newParents(released.rects), childrenOf(after, parent)], [into, children], name);
    assert.equal(paintedAt(after, point(at)), children.at(-1), name);
    assert.deepEqual(withRects(after, released.rects), after, `${name}: 確定した文書に当て直す`);
    const later = { ...after, elements: { ...after.elements, [parent]: { ...after.elements![parent]!, children: [...children, "added"] }, added: element(0, 0, 10, 10, rectangle()) } };
    assert.deepEqual(childrenOf(withRects(later, released.rects), parent), [...children, "added"], `${name}: 確定した後に、手前に足された要素`);
  }
});

test("応答を待つ間に続けて外へ出しても、最後に出したほうが手前になる", () => {
  const first = { icon: { x: 0, y: 0, into: "outer" }, item: { x: 0, y: 0, into: "outer" } };
  const both = layered(first, { icon: { x: 5, y: 5, into: "" } });
  assert.deepEqual(childrenOf(withRects(nested(), layered(both, { item: { into: "" } })), "page"), ["holder", "front", "icon", "item"]);
  assert.deepEqual(childrenOf(withRects(nested(), layered(layered(first, { item: { into: "" } }), { icon: { into: "" } })), "page"), ["holder", "front", "item", "icon"]);
  assert.deepEqual(childrenOf(withRects(nested(), layered(first, { icon: { x: 9 } })), "outer"), ["section", "icon", "item"], "外で動かしただけ");
});

test("置いた部品、原本、どちらかを含むグループは、原本の中のフレームと図形をないものとして、後ろのフレームへ入れる。ほかの要素は、原本の中へも入れる", () => {
  const card = (at: number, name: string) => ({
    [`${name}の原本`]: element(at, 0, 0, 0, { group: {}, children: [`${name}の枠`] }),
    [`${name}の枠`]: element(0, 0, 200, 200, { frame: { mode: "", fill: { direct: color(1) } }, children: [`${name}の図形`] }),
    [`${name}の図形`]: element(0, 0, 100, 100, rectangle()),
  });
  const placed = (x: number, component: string) => element(x, 600, 0, 0, { instance: { component, choice: null, texts: null } });
  const document = laidOut(
    file(
      {
        ...card(50, "札"),
        ...card(400, "印"),
        screen: element(0, 0, 300, 400, { frame: { mode: "" }, children: ["札の原本"] }),
        印の枠: element(0, 0, 40, 40, { frame: { mode: "", fill: { direct: color(1) } } }),
        button: placed(0, "印"),
        pack: element(200, 600, 0, 0, { group: {}, children: ["inside", "beside"] }),
        inside: placed(0, "印"),
        beside: element(50, 0, 20, 20, rectangle()),
        plain: element(300, 600, 20, 20, rectangle()),
      },
      ["screen", "印の原本", "button", "pack", "plain"],
      { components: { 札: [{ choice: null, root: "札の原本" }], 印: [{ choice: null, root: "印の原本" }] } },
    ),
  );
  document.elements!.inside!.y = 0;
  const into = (from: [number, number], id: string, to: [number, number]) => {
    const released = drag(document, from, [to], { selected: [id] });
    assert.ok("move" in released, id);
    const held = dragTo(press(document, from, { selected: [id] }), point(to), 1);
    assert.deepEqual(landingOf(held, document, pieces(document))!.into, [newParents(released.rects)[id] ?? ""], `${id}: ドラッグ中に示す入る先`);
    assert.deepEqual(holdersOf(held, pieces(laidOut(withRects(document, released.rects)))).map(({ id }) => id), [newParents(released.rects)[id]], `${id}: ドラッグ中に囲む所`);
    return newParents(released.rects)[id];
  };
  const starts: [string, [number, number]][] = [["button", [10, 610]], ["pack", [210, 610]], ["印の原本", [410, 10]]];
  for (const [id, from] of starts) {
    assert.deepEqual([into(from, id, [100, 50]), into(from, id, [220, 150])], ["screen", "screen"], id);
  }
  assert.deepEqual([into([310, 610], "plain", [100, 50]), into([310, 610], "plain", [220, 150])], ["札の図形", "札の枠"]);
});

test("外へ移した要素は、いまのページだけに置く", () => {
  const { pages, ...rest } = everyKind();
  const document = { ...rest, pages: [{ id: "first", mode: "", children: [] }, ...pages!] };
  const after = withRects(document, { shape: { into: "" } });
  assert.deepEqual(after.pages!.map(({ children }) => children), [[], ["screen", "front", "shape"], ["root"]]);
});

test("途中の移動が届かなくても、ボタンを離した所まで動かす。量は整数にする", () => {
  const document = everyKind();
  assert.deepEqual(drag(document, [420.4, 120.4], [[590.1, 130.8]]), { move: { ids: ["front"], dx: 170, dy: 10 }, rects: { front: { x: 570, y: 110 } } });
  assert.deepEqual(drag(document, [160.4, 160.4], [[170.1, 165.8]], { selected: ["shape"], resizable: ["shape"] }), { resize: { shape: { width: 60, height: 55, ...FIXED } } });
});

test("角のハンドルは、向かい側の角を動かさずに、変わる項目だけを変える", () => {
  const document = everyKind();
  const corners: [Corner, [number, number], object][] = [
    ["nw", [110, 110], { x: 17, y: 5, width: 43, height: 55 }],
    ["ne", [160, 110], { y: 5, width: 57, height: 55 }],
    ["sw", [110, 160], { x: 17, width: 43, height: 45 }],
    ["se", [160, 160], { width: 57, height: 45 }],
  ];
  for (const [corner, [x, y], shape] of corners) {
    assert.deepEqual(handle(document, ["shape"], { x, y }), { id: "shape", corner });
    assert.deepEqual(drag(document, [x, y], [[x + 7, y - 5]], { selected: ["shape", "front"], resizable: ["shape", "front"] }), { resize: { shape: { ...shape, ...FIXED } } }, corner);
  }
});

test("画像は、どの角を何度ドラッグしても、元の画像の縦横比を保ち、向かい側の角を動かさない", () => {
  const start = { selected: ["photo"], resizable: ["photo"] };
  const pulled = (rect: { x: number; y: number; width: number; height: number }, corner: Corner, dx: number, dy: number) => {
    const { x, y, width, height } = rect;
    const from: [number, number] = [corner.includes("w") ? x : x + width, corner.includes("n") ? y : y + height];
    const document = file({ photo: element(x, y, width, height, { image: picture(400, 300) }) }, ["photo"]);
    const released = drag(document, from, [[from[0] + dx, from[1] + dy]], start);
    assert.ok("resize" in released);
    const { widthBy: _widthBy, heightBy: _heightBy, ...moved } = released.resize.photo ?? {};
    return { ...rect, ...moved };
  };
  const at = { x: 100, y: 100, width: 80, height: 60 };
  for (const [corner, dx, dy, want] of [
    ["se", 40, 0, { x: 100, y: 100, width: 120, height: 90 }],
    ["se", 0, 30, { x: 100, y: 100, width: 120, height: 90 }],
    ["se", 0, 10, { x: 100, y: 100, width: 93.33, height: 70 }],
    ["se", -40, -10, { x: 100, y: 100, width: 66.67, height: 50 }],
    ["nw", -40, 0, { x: 60, y: 70, width: 120, height: 90 }],
    ["ne", 0, -30, { x: 100, y: 70, width: 120, height: 90 }],
    ["sw", -40, 0, { x: 60, y: 100, width: 120, height: 90 }],
    ["se", -500, -500, { x: 100, y: 100, width: 1.33, height: 1 }],
    ["nw", 500, 500, { x: 178.67, y: 159, width: 1.33, height: 1 }],
  ] as const) {
    assert.deepEqual(pulled(at, corner, dx, dy), want, `${corner} を ${dx}, ${dy}`);
  }

  let rect: typeof at = at;
  for (let i = 0; i < 200; i++) rect = pulled(rect, (["nw", "ne", "sw", "se"] as const)[i % 4]!, ((i * 37) % 23) - 11, ((i * 53) % 19) - 9);
  assert.ok(rect.width > 20 && Math.abs(rect.width / 4 - rect.height / 3) < 0.01, `${rect.width} × ${rect.height}`);
  const grown = pulled(pulled(rect, "se", -900, -900), "se", 40, 1);
  assert.deepEqual([grown.width, grown.height], [41.33, 31], "止まる所まで縮めた後も、元の比に戻る");
});

test("大きさは、どの種類も 1 で止まり、裏返らない。もとから 1 より小さければ、その大きさで止まる", () => {
  const start = { selected: ["pulled"], resizable: ["pulled"] };
  const { root, panel, caption, button, ...all } = everyKind().elements!;
  for (const [id, { group, line, image, ...look }] of Object.entries(all).map(([id, element]) => [id, element!] as const)) {
    if (group || line || image) continue;
    const pulled = (width: number, height: number, from: [number, number], to: [number, number]) => {
      const document = file({ base: element(0, 0, 500, 500, { frame: { mode: "" }, children: ["pulled"] }), pulled: { ...look, x: 100, y: 100, width, height, children: [] } }, ["base"]);
      const released = drag(document, from, [to], start);
      assert.ok("resize" in released, id);
      const after = withRects(document, released.resize);
      const box = boxOf(after, "pulled");
      return [box, elementAt(pieces(after), { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 1)];
    };
    const height = (least: number, before: number) => (look.text ? before : least);
    assert.deepEqual(pulled(60, 40, [160, 140], [0, 0]), [{ x: 100, y: 100, width: 1, height: height(1, 40) }, "pulled"], `${id} の右下の角`);
    assert.deepEqual(pulled(60, 40, [100, 100], [400, 400]), [{ x: 159, y: height(139, 100), width: 1, height: height(1, 40) }, "pulled"], `${id} の左上の角`);
    assert.deepEqual(pulled(0.5, 40, [104, 144], [4, 4]), [{ x: 100, y: 100, width: 0.5, height: height(1, 40) }, "pulled"], `${id}、もとから幅が 1 より小さい`);
    assert.deepEqual(pulled(60, 0, [164, 104], [0, 104])[0], { x: 100, y: 100, width: 1, height: 0 }, `${id}、もとから高さが 0`);
  }
});

test("ハンドルを押せる範囲は、倍率によらず画面の上で同じになる。要素の外側でも押せる", () => {
  const document = everyKind();
  const near = (distance: number, zoom: number) => handle(document, ["shape"], { x: 160 + distance, y: 160 }, zoom)?.corner;
  assert.deepEqual([near(5, 1), near(7, 1), near(11, 0.5), near(13, 0.5), near(2.5, 2), near(4, 2)], ["se", undefined, "se", undefined, "se", undefined]);
  assert.equal(handle(document, [], { x: 160, y: 160 }), undefined, "ハンドルを出していない要素");
});

test("選んだ要素の内側を押すと、小さくても動く。角の外側からは、一番近い角で大きさを変える", () => {
  for (const zoom of [0.1, 0.42, 1, 4]) {
    for (const size of [4, 8, 12, 13, 24, 100]) {
      const side = size / zoom;
      const document = file({ small: element(100, 100, side, side, rectangle()) }, ["small"]);
      const cornerAt = (x: number, y: number) => handle(document, ["small"], { x: 100 + x / zoom, y: 100 + y / zoom }, zoom)?.corner;
      const name = `画面の上で ${size}、倍率 ${zoom}`;
      assert.equal(cornerAt(size / 2, size / 2), undefined, name);
      assert.deepEqual([cornerAt(-1, -1), cornerAt(size + 1, -1), cornerAt(-1, size + 1), cornerAt(size + 1, size + 1)], ["nw", "ne", "sw", "se"], name);
      const inside = [cornerAt(1, 1), cornerAt(size - 1, 1), cornerAt(1, size - 1), cornerAt(size - 1, size - 1)];
      assert.deepEqual(inside, size < 24 ? [undefined, undefined, undefined, undefined] : ["nw", "ne", "sw", "se"], name);
      if (size >= 24) assert.deepEqual([cornerAt(5, 5), cornerAt(size - 5, size - 5), cornerAt(7, 7)], ["nw", "se", undefined], name);
    }
  }
});

test("大きさが 0 の要素は、どの側から押しても、引いた向きへ広げられる", () => {
  for (const [x, y] of [[0, 0], [-3, -3], [3, -3], [-3, 3], [3, 3]] as const) {
    const start = { selected: ["shape"], resizable: ["shape"] };
    const pulled = (width: number, height: number, dx: number, dy: number) =>
      drag(file({ shape: element(100, 100, width, height, rectangle()) }, ["shape"]), [100 + x, 100 + y], [[100 + x + dx, 100 + y + dy]], start);
    const name = `${x}, ${y}`;
    assert.deepEqual(pulled(0, 0, 50, 30), { resize: { shape: { width: 50, height: 30, ...FIXED } } }, name);
    assert.deepEqual(pulled(0, 0, -50, -30), { resize: { shape: { x: 50, width: 50, y: 70, height: 30, ...FIXED } } }, name);
    assert.deepEqual(pulled(0, 80, 50, 0), { resize: { shape: { width: 50, widthBy: "" } } }, name);
  }
});

const REACH_FIX =
  "直し方: frontend/editor/tools/gestures.ts の handleAt で、押した所で一番手前の要素と、押した所にある選んだ要素の、幅と高さのまん中の 12 ポイントを、ハンドルの範囲から除く。";

test("画面の上で幅か高さが 12 以下の要素は、選んだ要素とどう重なっても、内側のどこを押しても動く", () => {
  const pairs = <A, B>(first: readonly A[], second: readonly B[]) => first.flatMap((a) => second.map((b) => [a, b] as const));
  const starts = (length: number, side: number) => [-side - 3, length / 2 - side, 0, length / 2, length + 3];
  const orders = [["other", "small"], ["small", "other"]];

  const zoom = 0.125;
  for (const [[kind, [width, height]], side] of pairs(pairs(Object.keys(kinds) as (keyof typeof kinds)[], [[12, 12], [12, 100], [100, 4]] as const), [12, 100])) {
    for (const [[x, y], order] of pairs(pairs(starts(width, side), starts(height, side)), orders)) {
      const document = file(
        {
          small: element(0, 0, width / zoom, height / zoom, kinds[kind]),
          other: element(x / zoom, y / zoom, side / zoom, side / zoom, rectangle()),
        },
        order,
      );
      const shown = pieces(document);
      const choices = [["small"], ["other"], ...orders].map((selected) => ({ selected, outlines: outlinesOf(document, shown, selected, true) }));
      for (const [[right, down], { selected, outlines }] of pairs(pairs([0, width / 2, width - 1], [0, height / 2, height - 1]), choices)) {
        const isInSmall = kind === "長方形" || (right === width / 2 && down > 0) || (down === height / 2 && right > 0);
        if (!isInSmall) continue;
        const covered = order[1] === "other" && right >= x && right < x + side && down >= y && down < y + side;
        if (covered && !selected.includes("small")) continue;
        const pressed = covered ? "other" : "small";
        const ids = selected.length > 1 ? order : [pressed];
        const [from, to] = [0, 16].map((by) => ({ x: (right + by) / zoom, y: (down + by) / zoom })) as [Point, Point];
        const started = pressAt("select", from, shown, selected, false, handleAt(shown, outlines, from, zoom), zoom);
        const released = release(dragTo(started, to, zoom), zoom, document, shown);
        if ("move" in released && isDeepStrictEqual(released.move.ids, ids)) continue;
        assert.fail(
          `(${right}, ${down}) を押して動かすと、${ids} が動かずに ${JSON.stringify(released)} になった。${REACH_FIX}\n` +
            `場面（画面の上の長さ）: 倍率 ${zoom}、small は (0, 0) に ${width}×${height} の${kind}、other は (${x}, ${y}) に ${side}×${side}、手前は ${order[1]}、選択は ${selected}`,
        );
      }
    }
  }
});

test("フレームの中や手前にある小さい要素も、まん中の近くを押すと動く", () => {
  const frame = (children: string[]) => ({ frame: { mode: "" }, children });
  const card = element(0, 0, 100, 100, rectangle());
  const scenes: [string, Contents, string | string[]][] = [
    ["中の要素に覆われたフレーム", file({ icon: element(94, 94, 12, 12, frame(["card"])), card }, ["icon"]), "icon"],
    ["選んだフレームの角にある子", file({ card: element(0, 0, 100, 100, frame(["icon"])), icon: element(90, 90, 12, 12, rectangle()) }, ["card"]), "card"],
    ["選んだ要素の角に重なる空のフレーム", file({ card, icon: element(90, 90, 12, 12, frame([])) }, ["card", "icon"]), "card"],
    ["選んだ要素の角に重なる円", file({ card, icon: element(90, 90, 12, 12, rectangle(6)) }, ["card", "icon"]), "card"],
    ["選んだグループの中で、選んだ要素の角に重なる子", file({ card, group: element(0, 0, 0, 0, { group: {}, children: ["icon"] }), icon: element(90, 90, 12, 12, rectangle()) }, ["card", "group"]), ["card", "group"]],
    ["選んだグループの角に重なる要素", file({ group: element(0, 0, 0, 0, { group: {}, children: ["card"] }), card, icon: element(90, 90, 12, 12, rectangle()) }, ["group", "icon"]), "group"],
    ["選んだ要素の角に重なる文字", file({ card, icon: element(90, 90, 12, 12, { text: everyKind().elements!.label!.text }) }, ["card", "icon"]), "card"],
    ["選んだ要素の角に重なる直線", file({ card, icon: element(90, 90, 12, 12, { line: { stroke, opacity: 100, rising: false } }) }, ["card", "icon"]), "card"],
    ...Object.entries(kinds).flatMap(([name, kind]): typeof scenes => [
      [`中の要素に覆われた${name}`, file({ icon: element(94, 94, 12, 12, { ...kind, children: ["inside"] }), inside: element(-50, -50, 100, 100, rectangle()) }, ["icon"]), "icon"],
      [`選んだ${name}の角にある子`, file({ card: element(0, 0, 100, 100, { ...kind, children: ["icon"] }), icon: element(90, 90, 12, 12, rectangle()) }, ["card"]), "card"],
    ]),
  ];
  for (const [name, document, selected] of scenes) {
    const { x, y } = document.elements!.icon!;
    assert.equal(handle(document, [selected].flat(), { x: x + 5, y: y + 5 }), undefined, `${name}: まん中の近くを押すと、動かずに大きさが変わる。${REACH_FIX}`);
  }
});

test("要素が並ぶか重なっていても、小さい要素の内側でなければ、一番近い角で大きさを変える", () => {
  const document = file(
    {
      left: element(0, 0, 8, 8, rectangle()),
      right: element(12, 0, 8, 8, rectangle()),
      card: element(100, 0, 100, 100, rectangle()),
      large: element(50, 94, 56, 56, rectangle()),
    },
    ["left", "right", "card", "large"],
  );
  assert.deepEqual([handle(document, ["left", "right"], { x: 9, y: 0 }), handle(document, ["left", "right"], { x: 11, y: 0 })], [
    { id: "left", corner: "ne" },
    { id: "right", corner: "nw" },
  ]);
  assert.deepEqual(handle(document, ["card"], { x: 101, y: 99 }), { id: "card", corner: "sw" });
});

test("動かすときも、選べなくなった要素と、祖先も選んでいる要素は送らない", () => {
  const fix = "直し方: 選んだ要素を文書に送る前に、frontend/editor/tools/selection.ts の targetsOf で、いま動かせるものだけに絞る";
  for (const state of [{ hidden: true }, { locked: true }]) {
    const document = everyKind();
    document.elements!.shape = { ...document.elements!.shape!, ...state };
    assert.deepEqual(drag(document, [420, 120], [[450, 120]], { selected: ["shape", "photo", "screen", "front"] }), {
      move: { ids: ["screen", "front"], dx: 30, dy: 0 },
      rects: { screen: { x: 130, y: 100 }, front: { x: 430, y: 100 } },
    }, `${JSON.stringify(state)}。${fix}`);
    assert.deepEqual(drag(document, [420, 120], [[450, 120]], { selected: ["shape", "front"] }), {
      move: { ids: ["front"], dx: 30, dy: 0 },
      rects: { front: { x: 430, y: 100 } },
    }, `${JSON.stringify(state)}。${fix}`);
  }
});

test("確定を待つ間に続けて操作しても、前の操作の仮の値を残す", () => {
  const document = everyKind();
  const wider = layered({ front: { x: 1 } }, { shape: { width: 150 } });
  assert.deepEqual(layered(wider, { shape: { x: 30, y: 10 } }), { front: { x: 1 }, shape: { width: 150, x: 30, y: 10 } });
  assert.deepEqual(layered(wider, { shape: { width: 80 } }), { front: { x: 1 }, shape: { width: 80 } });
  assert.equal(withRects(document, wider).elements!.shape!.width, 150);
});

test("ハンドルを押しただけなら、大きさを変えない", () => {
  assert.deepEqual(drag(everyKind(), [160, 160], [[162, 160]], { selected: ["shape"], resizable: ["shape"] }), { resize: {} });
});

test("大きさを変えるカーソルは、選択のツールで角の上にあるときと、角を引いている間だけ出す", () => {
  assert.deepEqual([cornerShown("select", undefined, "se"), cornerShown("select", undefined, undefined)], ["se", undefined]);
  assert.deepEqual([cornerShown("pen", undefined, "se"), cornerShown("rectangle", undefined, "se")], [undefined, undefined], "角の上で、ツールを替えた");
  const press: Press = { kind: "resize", id: "path", corner: "nw", from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, moved: false };
  assert.equal(cornerShown("select", press, "se"), "nw", "引いている間に、ほかの角を通った");
});

test("フレームのツールでは、要素の上から始めても、離した所までのフレームを置く", () => {
  const document = everyKind();
  const pressed = pressAt("frame", { x: 120, y: 120 }, pieces(document), ["shape"], false, undefined, 1);
  const released = (to: Point) => release(dragTo(pressed, to, 1), 1, document, pieces(document));
  assert.deepEqual(released({ x: 320, y: 220 }), {
    place: { x: 120, y: 120, width: 200, height: 100, frame: { mode: "", fill: { direct: { r: 255, g: 255, b: 255, a: 255 } } } },
  });
  assert.deepEqual(released({ x: 121, y: 121 }), { place: undefined });
});

const lined = (width: number, height: number, rising: boolean) =>
  file({ line: element(100, 100, width, height, { line: { stroke, opacity: 100, rising } }) }, ["line"]);

test("直線は、両端のハンドルだけを持ち、つかんだ端だけが動く。反対の端を越えると、向きが変わる", () => {
  const start = { selected: ["line"], resizable: ["line"] };
  const pull = (rising: boolean, from: [number, number], dx: number, dy: number) => {
    const released = drag(lined(80, 40, rising), from, [[from[0] + dx, from[1] + dy]], start);
    return "resize" in released && released.resize.line;
  };
  assert.deepEqual(
    [false, true].map((rising) => ([[100, 100], [180, 100], [100, 140], [180, 140]] as const).map(([x, y]) => handle(lined(80, 40, rising), ["line"], { x, y })?.corner)),
    [["nw", undefined, undefined, "se"], [undefined, "ne", "sw", undefined]],
  );
  assert.deepEqual(pull(false, [180, 140], 20, -10), { x: 100, y: 100, width: 100, height: 30, rising: false, ...FIXED });
  assert.deepEqual(pull(false, [100, 100], 20, -10), { x: 120, y: 90, width: 60, height: 50, rising: false, ...FIXED });
  assert.deepEqual(pull(true, [180, 100], 20, -10), { x: 100, y: 90, width: 100, height: 50, rising: true, ...FIXED });
  assert.deepEqual(pull(true, [100, 140], 20, -10), { x: 120, y: 100, width: 60, height: 30, rising: true, ...FIXED });
  assert.deepEqual(pull(false, [180, 140], 0, -100), { y: 40, height: 60, rising: true, heightBy: "" }, "右の端を、左の端より上へ");
  assert.deepEqual(pull(false, [100, 100], 100, 0), { x: 180, width: 20, rising: true, widthBy: "" }, "左の端を、右の端より右へ");
  assert.deepEqual(pull(false, [100, 100], 100, 100), { x: 180, y: 140, width: 20, height: 60, rising: false, ...FIXED }, "両方を越えると、元の向き");
});

test("水平、垂直、短い直線の端も動かせる。まん中を押すと、直線が動く", () => {
  const start = { selected: ["line"], resizable: ["line"] };
  const resized = (document: Contents, from: [number, number], to: [number, number]) => {
    const released = drag(document, from, [to], start);
    return "resize" in released ? withRects(document, released.resize).elements!.line! : undefined;
  };
  const shape = (now: ReturnType<typeof resized>) => now && [now.x, now.y, now.width, now.height, now.line!.rising];
  assert.deepEqual(shape(resized(lined(80, 0, false), [180, 100], [180, 70])), [100, 70, 80, 30, true]);
  assert.deepEqual(shape(resized(lined(80, 0, false), [100, 100], [100, 70])), [100, 70, 80, 30, false]);
  assert.deepEqual(shape(resized(lined(0, 80, false), [100, 180], [130, 180])), [100, 100, 30, 80, false]);
  for (const document of [lined(80, 0, false), lined(0, 80, false), lined(14, 0, false)]) {
    const { width, height } = document.elements!.line!;
    assert.ok("move" in drag(document, [100 + width / 2, 100 + height / 2], [[200, 200]], start), `${width} × ${height}`);
  }
});

test("パスの大きさを変えると、点も同じ割合で動く。まっすぐな横線の高さと、縦線の幅は、0 のままにする", () => {
  const start = { selected: ["path"], resizable: ["path"] };
  const pathed = (width: number, height: number) => file({ path: element(100, 100, width, height, { path: { stroke, opacity: 100, points: [corner(0, 0), corner(width, height)], closed: false } }) }, ["path"]);
  const pulled = (width: number, height: number, from: [number, number]) => {
    const document = pathed(width, height);
    const released = drag(document, from, [[from[0] + 20, from[1] + 30]], start);
    assert.ok("resize" in released);
    const shown = withRects(document, released.resize);
    const { x, y, width: across, height: down } = shown.elements!.path!;
    const [node] = resolve(shown, shown.pages![0]!);
    return [[x, y, across, down], node!.type === "path" && node!.points.map(({ x, y }) => [x, y])];
  };
  assert.deepEqual(pulled(80, 40, [180, 140]), [[100, 100, 100, 70], [[100, 100], [200, 170]]]);
  assert.deepEqual(pulled(80, 0, [180, 100]), [[100, 100, 100, 0], [[100, 100], [200, 100]]]);
  assert.deepEqual(pulled(0, 80, [100, 180]), [[100, 100, 0, 110], [[100, 100], [100, 210]]]);
});

test("ドラッグの途中で対象がなくなったら、残った要素だけを動かす", () => {
  const document = everyKind();
  const pressed = dragTo(press(document, [420, 120], { selected: ["shape", "front"] }), { x: 430, y: 120 }, 1);
  const later = file({ front: element(400, 100, 50, 50, rectangle()) }, ["front"]);
  assert.deepEqual(draggedRects(pressed, later, pieces(later)), { front: { x: 410, y: 100 } });
  const resizing: Press = { kind: "resize", id: "shape", corner: "se", moved: true, from: { x: 0, y: 0 }, to: { x: 9, y: 9 } };
  assert.deepEqual(draggedRects(resizing, later, pieces(later)), {});
  const emptied = file({ screen: element(0, 0, 200, 200, { frame: { mode: "" }, children: ["shape"] }), shape: element(10, 10, 0, 0, { group: {} }) }, ["screen"]);
  assert.deepEqual(newParents(draggedRects(resizing, emptied, pieces(emptied))), {}, "グループの中身がなくなる");
});

const VIEW: View = { x: 300, y: 0, zoom: 2 };
const CURSOR = { x: 600, y: 450 };
const middle = center({ width: 1000, height: 600 });
const VIEW_CHANGES: [string, View][] = [
  ["ホイールで移動", pan(VIEW, 90, -50)],
  ["⌘ とホイール", zoomTo(VIEW, VIEW.zoom * wheelZoom(-20), CURSOR)],
  ["⌘+", zoomTo(VIEW, nextZoom(VIEW.zoom, "zoomIn"), middle)],
  ["⌘-", zoomTo(VIEW, nextZoom(VIEW.zoom, "zoomOut"), middle)],
  ["等倍", zoomTo(VIEW, 1, middle)],
];

test("ドラッグの途中で表示を動かすと、カーソルが止まっていても、見えている所がカーソルに合い、離すとそこに置かれる", () => {
  const document = everyKind();
  const shown = pieces(document);
  const front = (now: Press) => boxOf(withRects(document, draggedRects(now, document, shown)), "front");
  const kinds: [string, Press, (now: Press, zoom: number) => Point][] = [
    ["動かす", press(document, [420, 120]), (now) => ({ x: front(now).x - 400, y: front(now).y - 100 })],
    ["大きさを変える", press(document, [450, 150], { selected: ["front"], resizable: ["front"] }), (now) => ({ x: front(now).width - 50, y: front(now).height - 50 })],
    ["囲む", press(document, [390, 90]), (now) => ({ x: areaOf(now).width, y: areaOf(now).height })],
    ["置く", pressAt("frame", { x: 420, y: 120 }, shown, [], false, undefined, 1), (now, zoom) => ({ x: drawnFrame(now, zoom)!.width, y: drawnFrame(now, zoom)!.height })],
  ];
  for (const [kind, pressed, pulled] of kinds) {
    const held = dragTo(pressed, toDocument(VIEW, CURSOR), VIEW.zoom);
    for (const [change, view] of VIEW_CHANGES) {
      const seen = dragInView({ press: held, cursor: CURSOR }, view);
      const under = { x: view.x + CURSOR.x / view.zoom, y: view.y + CURSOR.y / view.zoom };
      const by = pulled(seen, view.zoom);
      assert.ok(Math.abs(by.x - under.x + held.from.x) <= 0.5 && Math.abs(by.y - under.y + held.from.y) <= 0.5, `${kind}、${change}: ${JSON.stringify([by, under])}`);
      assert.deepEqual(release(seen, view.zoom, document, shown), release(dragTo(held, under, view.zoom), view.zoom, document, shown), `${kind}、${change}`);
    }
  }
});

test("押しただけなら、表示を動かしても、押しただけのまま。カーソルが画面の上で 4 ポイント動いたら、動かし始める", () => {
  const document = everyKind();
  const shown = pieces(document);
  const to = (held: Held, dx: number) => cursorTo(held, { x: CURSOR.x + dx, y: CURSOR.y });
  const presses: [string, Press, Released][] = [
    ["選ぶ", press(document, [420, 120]), { select: ["front"] }],
    ["Shift で外す", press(document, [420, 120], { selected: ["shape", "front"], shift: true }), { select: ["shape"] }],
    ["角", press(document, [450, 150], { selected: ["front"], resizable: ["front"] }), { resize: {} }],
    ["何もない所", press(document, [390, 90], { selected: ["front"] }), { select: [] }],
    ["フレームのツール", pressAt("frame", { x: 420, y: 120 }, shown, [], false, undefined, 1), { place: undefined }],
  ];
  for (const [change, view] of VIEW_CHANGES) {
    for (const [kind, pressed, expected] of presses) {
      const held = { press: pressed, cursor: CURSOR };
      const [still, near, begun] = [to(held, 0), to(held, 3), to(held, 4)];
      for (const now of [held, still, near]) assert.deepEqual(release(dragInView(now, view), view.zoom, document, shown), expected, `${kind}、${change}`);
      for (const [now, dx] of [[begun, 4], [to(near, 4), 4], [to(begun, 1), 1]] as const) {
        const under = toDocument(view, { x: CURSOR.x + dx, y: CURSOR.y });
        assert.deepEqual(dragInView(now, view), { ...pressed, to: under, moved: true }, `${kind}、${change}の後に ${dx} の所`);
      }
    }
  }
});

test("仮の位置と大きさは、描く文書だけに当て、元の文書を変えない", () => {
  const document = everyKind();
  const shown = withRects(document, { shape: { x: 99 }, gone: { x: 1 } });
  assert.deepEqual([shown.elements!.shape!.x, shown.elements!.shape!.width, document.elements!.shape!.x], [99, 50, 10]);
  assert.equal("gone" in shown.elements!, false);
  assert.equal(withRects(document, { gone: { x: 1 } }), document);
  const opened = withRects(document, { drop: { path: { points: [corner(0, 0), corner(9, 9)], closed: false } }, shape: { path: { points: [], closed: false } } }).elements!;
  assert.deepEqual([opened.drop!.path, opened.shape!.path], [{ ...document.elements!.drop!.path, points: [corner(0, 0), corner(9, 9)], closed: false }, undefined]);
});

const flowing = (...more: string[]) =>
  laidOut(
    file(
      {
        screen: element(100, 100, 200, 300, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["short", "wide", "tall", "group", ...more] }),
        short: element(0, 0, 50, 40, rectangle()),
        wide: element(0, 0, 1, 30, { ...rectangle(), widthBy: "fill" }),
        tall: element(0, 0, 50, 1, { ...rectangle(), heightBy: "fill" }),
        group: element(0, 0, 0, 0, { group: {}, children: ["dot"] }),
        dot: element(3, 4, 20, 20, rectangle()),
        front: element(400, 100, 50, 50, rectangle()),
        other: element(500, 100, 50, 50, rectangle()),
      },
      ["screen", "front", "other"],
    ),
  );
const settledRects = (document: Contents, ...ids: string[]) =>
  ids.map((id) => {
    const { x, y, width, height } = document.elements![id]!;
    return [id, x, y, width, height];
  });

test("一緒に動かした要素が、重なりながら自動配置に入っても、初めから並んでいた要素の順番を変えない", () => {
  const document = laidOut(
    file(
      {
        photo: element(60, 90, 80, 60, rectangle()),
        list: element(100, 100, 200, 200, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["title", "note"] }),
        title: element(0, 0, 50, 40, rectangle()),
        note: element(0, 0, 50, 40, rectangle()),
      },
      ["photo", "list"],
    ),
  );
  const released = drag(document, [70, 100], [[130, 105]], { selected: ["photo", "title"] });
  assert.ok("move" in released);
  assert.deepEqual(withRects(document, released.rects).elements!.list!.children, ["title", "note", "photo"]);
});

test("自動配置の中に留まる要素は、ドラッグしても動かさず、何も送らない", () => {
  const document = flowing();
  assert.deepEqual(settledRects(document, "short", "wide", "tall"), [["short", 10, 10, 50, 40], ["wide", 10, 60, 180, 30], ["tall", 10, 100, 50, 160]]);
  assert.deepEqual(drag(document, [120, 120], [[140, 130]]), { select: ["short"], stuck: ["short"] });
  assert.deepEqual(drag(document, [420, 120], [[425, 125]], { selected: ["short", "front"] }), { move: { ids: ["front"], dx: 5, dy: 5 }, rects: { front: { x: 405, y: 105 } }, stuck: ["short"] });
  assert.deepEqual(drag(document, [420, 120], [[411, 120]], { selected: ["short", "front"] }), { move: { ids: ["front"], dx: -9, dy: 0 }, rects: { front: { x: 391, y: 100 } }, stuck: ["short"] }, "並んだ要素を含めた枠では、画面の左端に合わない");
  assert.deepEqual(drag(document, [120, 385], [[130, 385]]), { select: ["group"], stuck: ["group"] }, "並んだグループ");
  const inGroup = drag(document, [120, 385], [[130, 385]], { selected: ["dot"] });
  assert.ok("move" in inGroup);
  assert.deepEqual(inGroup.move, { ids: ["dot"], dx: 10, dy: 0 }, "自動配置の中のグループの中");
});

test("動かそうとして動かなかった、並んだ要素を伝える。押しただけのときと、外か別のフレームへ動かしたときは、伝えない", () => {
  const document = laidOut(
    file(
      {
        outer: element(0, 0, 400, 600, { frame: { mode: "", layout: layout("vertical", [20, 20, 20, 20], 20) }, children: ["list", "beside", "card"] }),
        list: element(0, 0, 300, 300, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["one", "two", "pair", "alone", "bare"] }),
        one: element(0, 0, 100, 40, rectangle()),
        two: element(0, 0, 100, 40, rectangle()),
        pair: element(0, 0, 0, 0, { group: {}, children: ["left", "right"] }),
        left: element(0, 0, 40, 40, rectangle()),
        right: element(60, 0, 40, 40, rectangle()),
        alone: element(0, 0, 0, 0, { group: {}, children: ["dot", "unseen"] }),
        dot: element(0, 0, 40, 40, rectangle()),
        unseen: element(80, 0, 40, 40, { ...rectangle(), hidden: true }),
        bare: element(0, 0, 0, 0, { group: {} }),
        beside: element(0, 0, 100, 100, rectangle()),
        card: element(0, 0, 200, 100, { frame: { mode: "" }, children: ["chip"] }),
        chip: element(10, 10, 40, 40, rectangle()),
        free: element(500, 0, 40, 40, rectangle()),
        other: element(500, 200, 200, 200, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["third", "bunch"] }),
        third: element(0, 0, 40, 40, rectangle()),
        bunch: element(0, 0, 0, 0, { group: {}, children: ["knot", "tail"] }),
        knot: element(0, 0, 0, 0, { group: {}, children: ["head"] }),
        head: element(0, 0, 40, 40, rectangle()),
        tail: element(60, 0, 40, 40, rectangle()),
      },
      ["outer", "free", "other"],
    ),
  );
  const stuck = (from: [number, number], to: [number, number][], selected: string[] = [], zoom = 1) => {
    const released = drag(document, from, to, { selected, zoom });
    return ("stuck" in released && released.stuck) || [];
  };
  assert.deepEqual(stuck([40, 40], [[40, 40]]), [], "押しただけ");
  assert.deepEqual(stuck([40, 40], [[43, 40]]), [], "押したときの小さなずれ");
  assert.deepEqual(stuck([40, 40], [[60, 40]]), ["one"], "フレームの中");
  assert.deepEqual(stuck([40, 40], [[90, 40], [40, 40]]), ["one"], "動かないので、元の所へ戻した");
  assert.deepEqual(stuck([40, 40], [[40.2, 40]], [], 32), ["one"], "大きく拡大した表示");
  assert.deepEqual(stuck([40, 40], [[60, 40], [450, 40]]), [], "フレームの外");
  assert.deepEqual(stuck([40, 40], [[600, 380]]), [], "ほかの自動配置");
  assert.deepEqual(stuck([250, 100], [[260, 100]]), ["list"], "二重の自動配置の、内側のフレーム");
  assert.deepEqual(stuck([40, 40], [[60, 40]], ["one", "two"]), ["one", "two"], "一緒に選んだ要素");
  assert.deepEqual(stuck([40, 90], [[60, 90]], ["one", "two"]), ["two", "one"], "つかんだ要素を先に伝える");
  assert.deepEqual(stuck([520, 220], [[540, 230]], ["one", "third"]), ["third", "one"], "別々の自動配置の要素");
  assert.deepEqual(stuck([510, 10], [[520, 10]], ["one", "free"]), ["one"], "並んでいない要素をつかんだ");
  assert.deepEqual(stuck([510, 10], [[520, 10]], ["third", "one", "free"]), ["one", "third"], "並んでいない要素をつかんだら、奥の要素を先に伝える");
  assert.deepEqual(stuck([510, 10], [[520, 10]]), [], "並んでいない要素だけ");
  assert.deepEqual(stuck([40, 140], [[60, 140]]), ["pair"], "並んだグループ");
  assert.deepEqual(stuck([40, 140], [[60, 140]], ["left"]), [], "グループの中の、ほかの要素との間隔が変わる");
  assert.deepEqual(stuck([40, 140], [[60, 140]], ["left", "right"]), ["pair"], "グループの中身の全部");
  assert.deepEqual(stuck([40, 190], [[60, 190]], ["dot"]), ["alone"], "グループの中で見えている、ただ 1 つの要素");
  assert.deepEqual(stuck([520, 270], [[540, 270]], ["head", "tail"]), ["bunch"], "グループの中のグループも、中身を全部動かした");
  assert.deepEqual(stuck([520, 270], [[540, 270]], ["one", "head", "tail"]), ["bunch", "one"], "つかんだ要素のグループを先に伝える");
  assert.deepEqual(stuck([510, 10], [[520, 10]], ["left", "right", "third", "free"]), ["pair", "third"], "グループも、奥の要素を先に伝える");
  assert.deepEqual(stuck([40, 480], [[60, 480]], ["chip"]), [], "並んだフレームの中身は、全部でも動く");
  assert.deepEqual(stuck([520, 220], [[540, 230]], ["other", "third"]), [], "自動配置のフレームごと動かした");
  assert.deepEqual(stuck([40, 40], [[40, 240]], ["one"]), ["one"], "同じ並びの、ほかの要素の上");
});

test("自動配置の外で離すと、見えていた大きさのまま、離した所に固定の大きさで置く。残りは詰める", () => {
  const document = flowing();
  const wide = drag(document, [120, 170], [[320, 170]]);
  assert.deepEqual(wide, { move: { ids: ["wide"], dx: 200, dy: 0 }, rects: { wide: { x: 310, y: 160, into: "", widthBy: "" } } });
  const after = laidOut(withRects(document, "move" in wide ? wide.rects : {}));
  assert.deepEqual(after.pages![0]!.children, ["screen", "front", "other", "wide"]);
  assert.deepEqual(settledRects(after, "short", "wide", "tall"), [["short", 10, 10, 50, 40], ["wide", 310, 160, 180, 30], ["tall", 10, 60, 50, 200]]);
  const tall = drag(document, [120, 250], [[320, 250]]);
  assert.deepEqual("move" in tall && tall.rects, { tall: { x: 310, y: 200, into: "", heightBy: "" } });
});

test("自動配置のフレームの上で離すと、最後に並ぶ。入る先が自動配置なら、ガイドの相手にしない", () => {
  const document = flowing();
  const released = drag(document, [420, 120], [[220, 200]]);
  assert.ok("move" in released);
  assert.equal(released.rects.front!.into, "screen");
  const after = laidOut(withRects(document, released.rects));
  assert.deepEqual(after.elements!.screen!.children, ["short", "wide", "tall", "group", "front"]);
  assert.deepEqual(settledRects(after, "tall", "front"), [["tall", 10, 100, 50, 100], ["front", 10, 240, 50, 50]]);
  const to = (at: [number, number]) => landingOf(dragTo(press(document, [420, 120]), point(at), 1), document, pieces(document))?.into;
  assert.deepEqual([to([220, 200]), to([430, 130])], [[], [""]]);
  const inGroup = dragTo(press(document, [120, 385], { selected: ["dot"] }), point([130, 385]), 1);
  assert.deepEqual(landingOf(inGroup, document, pieces(document)), { ids: ["dot"], into: [], homes: ["screen"] }, "並んだグループの中");
});

test("並んだ要素を、同じ並びのほかのフレームの上で離しても、中へ入れず、動かさない。並びの外へは、いままでどおり入れる", () => {
  const column = (x: number, y: number, height: number, children: string[]) =>
    element(x, y, 180, height, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children });
  const document = laidOut(
    file(
      {
        list: { ...column(100, 100, 400, ["card", "beside", "group"]), width: 200 },
        card: column(0, 0, 80, ["title"]),
        title: element(0, 0, 50, 20, rectangle()),
        beside: column(0, 0, 80, ["slot"]),
        slot: element(0, 0, 60, 60, { frame: { mode: "" } }),
        group: element(0, 0, 0, 0, { group: {}, children: ["dot"] }),
        dot: element(0, 0, 40, 40, rectangle()),
        free: element(310, 220, 50, 50, rectangle()),
        panel: element(400, 100, 200, 200, { frame: { mode: "" } }),
        other: column(400, 400, 200, []),
      },
      ["list", "free", "panel", "other"],
    ),
  );
  const into = (from: [number, number], to: [number, number], ...selected: string[]) => {
    const released = drag(document, from, [to], { selected });
    return "move" in released ? { ids: released.move.ids, into: newParents(released.rects) } : released;
  };
  assert.deepEqual(settledRects(document, "card", "beside", "slot", "group"), [["card", 10, 10, 180, 80], ["beside", 10, 100, 180, 80], ["slot", 10, 10, 60, 60], ["group", 10, 190, 0, 0]]);
  assert.deepEqual(into([280, 180], [280, 230], "card"), { select: ["card"], stuck: ["card"] }, "隣のカード");
  assert.deepEqual(into([130, 180], [130, 230], "card"), { select: ["card"], stuck: ["card"] }, "隣のカードの中のフレーム");
  assert.deepEqual(into([120, 300], [120, 260], "group"), { select: ["group"], stuck: ["group"] }, "グループごと動かす");
  assert.deepEqual(into([280, 180], [500, 180], "card"), { ids: ["card"], into: { card: "panel" } }, "並びの外のフレーム");
  assert.deepEqual(into([280, 180], [500, 500], "card"), { ids: ["card"], into: { card: "other" } }, "ほかの自動配置");
  assert.deepEqual(into([130, 130], [240, 250], "title"), { ids: ["title"], into: { title: "beside" } }, "カードの中の要素");
  assert.deepEqual(into([350, 240], [280, 240], "card", "free"), { ids: ["free"], into: { free: "beside" } }, "並びの外の要素と一緒に動かす");
});

test("並んだ要素を、同じ並びの長方形、楕円、多角形の上で離しても、中へ入れず、動かさない。並びの外からは、いままでどおり入れる", () => {
  for (const [kind, look] of Object.entries(kinds)) {
    const document = laidOut(
      file(
        {
          list: element(100, 100, 200, 400, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["chip", "holder"] }),
          chip: element(0, 0, 20, 20, rectangle()),
          holder: element(0, 0, 180, 150, look),
          free: element(400, 100, 20, 20, rectangle()),
        },
        ["list", "free"],
      ),
    );
    assert.deepEqual(settledRects(document, "chip", "holder"), [["chip", 10, 10, 20, 20], ["holder", 10, 40, 180, 150]]);
    assert.deepEqual(drag(document, [115, 115], [[200, 215]]), { select: ["chip"], stuck: ["chip"] }, kind);
    const released = drag(document, [410, 110], [[200, 215]]);
    assert.deepEqual("move" in released && newParents(released.rects), { free: "holder" }, kind);
  }
});

test("グループの大きさを変えると、中の「内容に合わせる」は、変えた向きだけを固定にする。「親に合わせる」は、そのままにする", () => {
  const document = laidOut(
    file(
      {
        group: element(0, 0, 0, 0, { group: {}, children: ["card"] }),
        card: element(100, 100, 1, 1, { widthBy: "hug", heightBy: "hug", frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["title", "rule"] }),
        title: element(0, 0, 80, 30, rectangle()),
        rule: element(0, 0, 1, 10, { ...rectangle(), widthBy: "fill" }),
      },
      ["group"],
    ),
  );
  const resized = (change: { width?: number; height?: number }) => {
    const rects = reshaped(document, pieces(document), { group: change });
    const sizings = Object.fromEntries(Object.entries(rects).map(([id, { widthBy, heightBy }]) => [id, [widthBy, heightBy]]));
    return { sizings, after: settledRects(laidOut(withRects(document, rects)), "card", "title", "rule") };
  };
  const kept = [undefined, undefined];
  assert.deepEqual(settledRects(document, "card", "title", "rule"), [["card", 100, 100, 100, 70], ["title", 10, 10, 80, 30], ["rule", 10, 50, 80, 10]]);
  assert.deepEqual(resized({ width: 200 }), {
    sizings: { group: kept, card: ["", undefined], title: kept, rule: kept },
    after: [["card", 100, 100, 200, 70], ["title", 10, 10, 160, 30], ["rule", 10, 50, 180, 10]],
  });
  assert.deepEqual(resized({ height: 140 }), {
    sizings: { group: kept, card: [undefined, ""], title: kept, rule: kept },
    after: [["card", 100, 100, 100, 140], ["title", 10, 10, 80, 60], ["rule", 10, 80, 80, 20]],
  });
});

test("自動配置の外へ出した要素も、出た先のガイドに合わせる", () => {
  const released = drag(flowing(), [120, 120], [[408, 220]]);
  assert.deepEqual("move" in released && released.move, { ids: ["short"], dx: 290, dy: 100 }, "左端が、隣の要素の左端に合う");
});

test("自動配置の要素を角のハンドルで変えると、変わった向きだけを固定の大きさにする", () => {
  const document = flowing();
  const resized = (id: string, to: [number, number]) => {
    const { x, y, width, height } = boxOf(document, id);
    const released = drag(document, [x + width, y + height], [[x + width + to[0], y + height + to[1]]], { selected: [id], resizable: [id] });
    return "resize" in released && released.resize[id];
  };
  assert.deepEqual(resized("wide", [-20, 5]), { width: 160, height: 35, ...FIXED });
  assert.deepEqual(resized("wide", [0, 5]), { height: 35, heightBy: "" }, "幅は親に合わせたまま");
  assert.deepEqual(resized("tall", [5, -60]), { width: 55, height: 100, ...FIXED });
  assert.deepEqual(resized("short", [5, 5]), { width: 55, height: 45, ...FIXED }, "画面にまだ「固定」と出ていても、送っている途中の決め方を固定に変える");
  const { x, y, width, height } = boxOf(document, "short");
  const released = drag(document, [x, y], [[x + 10, y - 20]], { selected: ["short"], resizable: ["short"] });
  assert.ok("resize" in released);
  assert.deepEqual(boxOf(laidOut(withRects(document, released.resize)), "short"), { x, y, width: width - 10, height: height + 20 }, "左上の角を引いても、並んだ位置は変わらない");
});

const wrapping = () =>
  laidOut(
    file(
      {
        card: element(100, 100, 320, 40, { heightBy: "hug", frame: { mode: "", layout: { ...layout("horizontal", [0, 0, 0, 0], 10), wrap: true } }, children: ["one", "two", "three"] }),
        one: element(0, 0, 100, 40, rectangle()),
        two: element(0, 0, 100, 40, rectangle()),
        three: element(0, 0, 100, 40, rectangle()),
      },
      ["card"],
    ),
  );

test("角を横に引いて、縦に少しずれただけなら、高さは「内容に合わせる」のまま残る。縦に 4 ポイント引くと「固定」にする", () => {
  const document = wrapping();
  for (const zoom of [0.25, 1, 4]) {
    const pulled = (dx: number, dy: number) => drag(document, [420, 140], [[420 + dx / zoom, 140 + dy / zoom]], { selected: ["card"], resizable: ["card"], zoom });
    const name = `倍率 ${zoom}`;
    assert.deepEqual(pulled(100, 3), { resize: { card: { width: 320 + 100 / zoom, widthBy: "" } } }, name);
    assert.deepEqual(pulled(100, -3), { resize: { card: { width: 320 + 100 / zoom, widthBy: "" } } }, name);
    assert.deepEqual(pulled(100, 4), { resize: { card: { width: 320 + 100 / zoom, height: 40 + 4 / zoom, ...FIXED } } }, name);
  }
  const narrowed = drag(document, [420, 140], [[400, 141]], { selected: ["card"], resizable: ["card"] });
  assert.ok("resize" in narrowed);
  assert.deepEqual(settledRects(laidOut(withRects(document, narrowed.resize)), "card", "three"), [["card", 100, 100, 300, 90], ["three", 0, 50, 100, 40]], "次の行に移った要素が、切り取られない");
});

const flow = (children: string[]) => ({ frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children });
const note = element(100, 100, 60, 24, { text: { ...everyKind().elements!.label!.text!, autoWidth: true } });

test("角を引くと、どの種類のどの角でも、4 ポイント動かしていない向きは、「内容に合わせる」「親に合わせる」のまま、値を送らない", () => {
  const card = (more: Partial<Element>) => element(100, 100, 100, 60, { ...flow(["box"]), ...more });
  const box = element(0, 0, 80, 40, rectangle());
  const scenes: [string, Contents, ("x" | "y")[]][] = [
    ["内容に合わせるフレーム", file({ target: card({ widthBy: "hug", heightBy: "hug" }), box }, ["target"]), ["x", "y"]],
    ["親に合わせる要素", file({ list: element(100, 100, 200, 200, flow(["target"])), target: { ...box, widthBy: "fill", heightBy: "fill" } }, ["list"]), ["x", "y"]],
    ["折り返しの中の、親に合わせる要素", withRects(wrapping(), { one: { widthBy: "fill", heightBy: "fill" } }), ["x", "y"]],
    ["親に合わせる直線", file({ list: element(100, 100, 200, 200, flow(["target"])), target: element(0, 0, 9, 40, { line: { stroke, opacity: 100, rising: false }, widthBy: "fill" }) }, ["list"]), ["x"]],
    ["幅が自動の文字", file({ target: note }, ["target"]), ["x"]],
    ["幅が自動の文字があるグループ", file({ target: element(0, 0, 0, 0, { group: {}, children: ["note"] }), note }, ["target"]), ["x"]],
    [
      "フレームの中に、内容に合わせるフレームがあるグループ",
      file({ target: element(0, 0, 0, 0, { group: {}, children: ["holder"] }), holder: element(0, 0, 300, 300, { frame: { mode: "" }, children: ["card"] }), card: card({ widthBy: "hug", heightBy: "hug" }), box }, ["target"]),
      ["x", "y"],
    ],
  ];
  for (const [kind, contents, axes] of scenes) {
    const document = laidOut(contents);
    const id = document.elements!.target ? "target" : "one";
    const { x, y, width, height } = boxOf(document, id);
    const corners: Point[] = [{ x, y }, { x: x + width, y }, { x, y: y + height }, { x: x + width, y: y + height }].filter((at) => handle(document, [id], at));
    assert.equal(corners.length, document.elements![id]!.line ? 2 : 4, kind);
    for (const [axis, corner, by] of axes.flatMap((axis) => corners.flatMap((corner) => [3, -3, 4, -4].map((by) => [axis, corner, by] as const)))) {
      const to = { x: corner.x + (axis === "x" ? by : 20), y: corner.y + (axis === "y" ? by : 20) };
      const pressed = dragTo(press(document, [corner.x, corner.y], { selected: [id], resizable: [id] }), to, 1);
      const rects = draggedRects(pressed, document, pieces(document), snapped(pressed, undefined, 1, document));
      const name = `${kind}、(${corner.x}, ${corner.y}) から ${axis} に ${by}`;
      assert.deepEqual(release(pressed, 1, document, pieces(document)), { resize: rects }, `${name}: 引いている途中と、離した後`);
      const sent = Object.values(rects).some((rect) => (axis === "x" ? [rect.x, rect.width, rect.widthBy] : [rect.y, rect.height, rect.heightBy]).some((value) => value !== undefined));
      assert.equal(sent, Math.abs(by) === 4, name);
    }
  }
});

test("大きさが中身や親で決まらない向きは、角を引く間、4 ポイントより細かく変えられる", () => {
  const document = laidOut(
    file(
      {
        shape: element(500, 100, 50, 50, rectangle()),
        group: element(0, 0, 0, 0, { group: {}, children: ["list"] }),
        list: element(100, 100, 100, 100, flow(["rule"])),
        rule: element(0, 0, 80, 10, { ...rectangle(), widthBy: "fill" }),
        holder: element(300, 300, 200, 200, { frame: { mode: "" }, children: ["card"] }),
        card: element(20, 20, 0, 0, { ...flow(["box"]), widthBy: "hug", heightBy: "hug" }),
        box: element(0, 0, 80, 40, rectangle()),
        pair: element(0, 0, 0, 0, { group: {}, children: ["note", "under"] }),
        note: { ...note, x: 700 },
        under: element(700, 130, 60, 40, rectangle()),
      },
      ["shape", "group", "holder", "pair"],
    ),
  );
  const start = (id: string) => ({ selected: [id], resizable: [id] });
  assert.deepEqual(drag(document, [550, 150], [[570, 152]], start("shape")), { resize: { shape: { width: 70, height: 52, ...FIXED } } });
  const grouped = drag(document, [200, 200], [[202, 220]], start("group"));
  assert.deepEqual("resize" in grouped && grouped.resize.list, { x: 100, y: 100, width: 102, height: 120 }, "中に「内容に合わせる」がないグループ");
  assert.deepEqual(drag(document, [500, 500], [[520, 502]], start("holder")), { resize: { holder: { width: 220, height: 202, ...FIXED } } }, "中に「内容に合わせる」がある、「固定」のフレーム");
  const paired = drag(document, [760, 170], [[780, 172]], start("pair"));
  assert.notEqual("resize" in paired && paired.resize.under!.height, undefined, "幅が自動の文字があるグループの高さ");
});

test("並んだ文字の角を縦へ引いても、何も送らない。文字の高さは、中身で決まる", () => {
  for (const [kind, words] of [["親に合わせる", { ...note, widthBy: "fill", text: { ...note.text!, autoWidth: false } }], ["自動", note]] as const) {
    const document = laidOut(file({ list: element(100, 100, 300, 200, flow(["words"])), words }, ["list"]));
    const { x, y, width, height } = boxOf(document, "words");
    for (const corner of [{ x, y }, { x: x + width, y }, { x, y: y + height }, { x: x + width, y: y + height }]) {
      for (const [dx, dy] of [[0, 30], [2, 30], [-2, -30]] as const) {
        const released = drag(document, [corner.x, corner.y], [[corner.x + dx, corner.y + dy]], { selected: ["words"], resizable: ["words"] });
        assert.deepEqual(released, { resize: { words: {} } }, `幅が「${kind}」、(${corner.x}, ${corner.y}) から (${dx}, ${dy})`);
      }
    }
  }
});

test("角を引いて、元の所へ戻してから離すと、「内容に合わせる」のまま、何も送らない。引いている間に要素が消えても止まらない", () => {
  const document = laidOut(file({ card: element(100, 100, 9, 9, { widthBy: "hug", heightBy: "hug", ...flow(["box"]) }), box: element(0, 0, 80, 40, rectangle()) }, ["card"]));
  const start = { selected: ["card"], resizable: ["card"] };
  assert.deepEqual(drag(document, [200, 160], [[260, 200], [202, 158]], start), { resize: {} });
  const pressed = dragTo(press(document, [200, 160], start), { x: 260, y: 161 }, 1);
  const gone = laidOut(file({}, []));
  assert.deepEqual(draggedRects(pressed, gone, pieces(gone), snapped(pressed, undefined, 1, gone)), {});
});

test("揃えるときは、自動配置に並んだ要素を動かさず、数にも入れない", () => {
  const document = flowing();
  const shown = pieces(document);
  assert.deepEqual(movable(document, shown, ["short", "front", "wide", "other", "screen"]), ["screen", "front", "other"]);
  assert.deepEqual(movable(document, shown, ["short", "front", "dot"]), ["dot", "front"]);
  assert.deepEqual(arranged(document, shown, ["short", "front", "other"], { axis: "x", to: "start" }), { other: { x: 400, y: 100 } });
});

test("原本の直下のフレームは、ほかのグループの中のフレームと同じく、原本の中の大きい長方形へ入る", () => {
  const document = file({ big: element(0, 0, 400, 400, rectangle()), small: element(600, 0, 100, 100, { frame: { mode: "", fill: { direct: color(2) } } }) }, ["big", "small"]);
  for (const from of [inGroup(document), asOriginal(document)]) {
    const released = drag(from, [650, 50], [[200, 200]], { selected: ["small"] });
    assert.ok("move" in released);
    assert.deepEqual(newParents(released.rects), { small: "big" });
  }
});

test("原本の中の要素も、ほかのグループの中の要素と同じ所へ動き、同じ入れ物に入り、同じ形に描く", () => {
  const document = everyKind();
  document.elements!.screen!.children = document.elements!.screen!.children!.filter((id) => id !== "button");
  const movedBy = (from: [number, number], to: [number, number]) => (document: Contents) => {
    const released = drag(document, from, [to], { selected: ["screen"] });
    assert.ok("move" in released, String(from));
    return released.rects;
  };
  type Edit = [string, (document: Contents) => ReturnType<typeof positioned>, { [id: string]: string }];
  const edits: Edit[] = document.elements!.screen!.children!.flatMap((id): Edit[] => {
    const { x, y, width, height } = boxOf(document, id);
    const spot = document.elements![id]!.path?.points?.[0] ?? { x: Math.min(width / 2, 20), y: Math.min(height / 2, 20) };
    const from: [number, number] = [x + spot.x, y + spot.y];
    return [
      [`${id} をフレームの外へドラッグ`, movedBy(from, [from[0] - 300, from[1]]), { [id]: "" }],
      [`${id} をフレームの中でドラッグ`, movedBy(from, [from[0] + 1, from[1] + 5]), {}],
      [`${id} の X`, (document) => typed(document, [id], { x: 250 }), { [id]: "" }],
    ];
  });
  edits.push(["front をフレームの中へドラッグ", movedBy([425, 125], [275, 215]), { front: "screen" }], ["左にそろえる", (document) => arranged(document, pieces(document), ["screen", "front"], { axis: "x", to: "start" }), {}]);
  edits.push(
    ["原本をドラッグ", (document) => (drag(document, [425, 125], [[455, 105]]) as { rects: Rects }).rects, {}],
    ["原本の X", (document) => typed(document, ["edited"], { x: 250 }), {}],
    ["原本の幅", (document) => reshaped(document, pieces(document), { edited: { width: 700 } }), {}],
  );
  for (const [name, edit, into] of edits) {
    const [inside, onOriginal] = [inGroup(document), asOriginal(document)].map((from) => {
      const rects = edit(from);
      const after = withRects(from, rects);
      return { rects, children: after.pages![0]!.children, drawn: resolve(after, after.pages![0]!) };
    });
    assert.deepEqual([Object.keys(inside!.rects).length > 0, newParents(inside!.rects)], [true, into], name);
    assert.deepEqual(onOriginal, inside, name);
  }
});
