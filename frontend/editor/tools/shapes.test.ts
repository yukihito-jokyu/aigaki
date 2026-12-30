import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { commandOfKey } from "../../sync/commands.ts";
import { onLatest } from "../../sync/editing.ts";
import type { Tool } from "./frames.ts";
import { draggedRects, dragTo, pressAt, release } from "./gestures.ts";
import { drop, element, everyKind, file, kinds, picture, rectangle, stroke } from "./sample.ts";
import { elementAt, outlinesOf, piecesOf } from "./selection.ts";
import { besideGroup, type Drawn, droppedInstance, NEW_FILL, NEW_STROKE, nameOfNew, newFrame, type Placed, SHAPES, saveDrawn, shapeShown, withDrawn, withoutPlaced, withPlaced } from "./shapes.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);

function draw(tool: Tool, document: Contents, from: [number, number], to: [number, number], zoom = 1): Drawn | undefined {
  const pressed = pressAt(tool, { x: from[0], y: from[1] }, pieces(document), [], false, undefined, zoom);
  const released = release(dragTo(pressed, { x: to[0], y: to[1] }, zoom), zoom, document, pieces(document));
  assert.ok("place" in released);
  return released.place;
}

const box = ({ x, y, width, height }: Drawn) => [x, y, width, height];
const blank = () => file({}, []);

test("図形のツールで引くと、その図形を、見える色で置く", () => {
  const at = { x: 10, y: 20, width: 30, height: 40 };
  const [fill, stroke] = [{ direct: { r: 217, g: 217, b: 217, a: 255 } }, { color: { direct: { r: 29, g: 36, b: 51, a: 255 } }, width: 1 }];
  assert.deepEqual([NEW_FILL, NEW_STROKE], [fill, stroke]);
  assert.deepEqual(
    SHAPES.map(({ shape }) => draw(shape, blank(), [10, 20], [40, 60])),
    [
      { ...at, rectangle: { fill, opacity: 100, cornerRadius: { direct: 0 } } },
      { ...at, ellipse: { fill, opacity: 100 } },
      { ...at, line: { stroke, opacity: 100, rising: false } },
      { ...at, polygon: { fill, opacity: 100, sides: 5 } },
    ],
  );
});

test("図形のボタンには、選んでいる図形の絵を出し、選んでいなければ長方形にする", () => {
  const tools: Tool[] = ["select", "frame", "rectangle", "ellipse", "line", "polygon"];
  assert.deepEqual(tools.map(shapeShown), ["rectangle", "rectangle", "rectangle", "ellipse", "line", "polygon"]);
});

test("図形も、どの向きへ引いても、角から角までになる。直線は、引いた向きを残す", () => {
  const corners: [number, number][] = [[10, 20], [310, 20], [310, 220], [10, 220]];
  for (const { shape } of SHAPES) {
    const drawn = corners.map((from, i) => draw(shape, blank(), from, corners[(i + 2) % 4]!)!);
    for (const [i, one] of drawn.entries()) assert.deepEqual(box(one), [10, 20, 300, 200], `${shape} を ${corners[i]} から`);
    if (shape === "line") assert.deepEqual(drawn.map(({ line }) => line!.rising), [false, true, false, true]);
  }
});

test("短すぎるドラッグでは図形を置かない。直線は、水平と垂直なら置く", () => {
  const drawn = (to: [number, number], zoom = 1) => SHAPES.filter(({ shape }) => draw(shape, blank(), [0, 0], to, zoom)).map(({ shape }) => shape);
  assert.deepEqual([drawn([0, 0]), drawn([3, 3])], [[], []]);
  assert.deepEqual([drawn([50, 0]), drawn([0, 50]), drawn([50, 3])], [["line"], ["line"], ["line"]]);
  assert.deepEqual([drawn([4, 4]).length, drawn([4, 4], 0.5).length], [4, 0]);
  assert.deepEqual(box(draw("line", blank(), [10, 20], [60, 20])!), [10, 20, 50, 0]);
});

const nested = () =>
  file(
    {
      back: element(100, 100, 300, 300, { frame: { mode: "" }, children: ["inner", "locked", "group"] }),
      inner: element(50.5, 50.5, 100, 100, { frame: { mode: "" }, children: ["cover", "button"] }),
      cover: element(0, 0, 40, 40, rectangle()),
      button: element(60, 60, 1, 1, { instance: { component: "button", choice: null, texts: null } }),
      locked: element(0, 200, 50, 50, { frame: { mode: "" }, locked: true }),
      group: element(200, 200, 0, 0, { children: ["grouped"] }),
      grouped: element(0, 0, 50, 50, { frame: { mode: "" } }),
      root: element(0, 0, 0, 0, { name: "ボタン", group: {}, children: ["panel"] }),
      panel: element(0, 0, 30, 30, { frame: { mode: "" } }),
    },
    ["back"],
    { components: { button: [{ choice: null, root: "root" }] } },
  );

test("図形は、押した所で一番手前のフレームの中に、その座標で置く。フレームの外ならページに置く", () => {
  for (const [name, from, parent, x, y] of [
    ["ページ", [10, 10], undefined, 10, 10],
    ["フレーム", [110, 120], "back", 10, 20],
    ["フレームの中のフレームにある要素の上", [160, 170], "inner", 10, 20],
    ["共通部品の上", [220, 220], "inner", 70, 70],
    ["ロック中のフレームの上", [110, 310], "back", 10, 210],
    ["グループの中のフレーム", [310, 320], "grouped", 10, 20],
  ] as const) {
    for (const { shape } of SHAPES) {
      const drawn = draw(shape, nested(), [...from], [from[0] + 500, from[1] + 30])!;
      assert.deepEqual([drawn.parent, box(drawn)], [parent, [x, y, 500, 30]], `${name}の${shape}`);
    }
  }
  assert.equal(draw("frame", nested(), [160, 170], [260, 270])!.parent, undefined, "フレームは、いつもページに置く");
});

test("部品は、見た目の中心を、離した所に置く。入る親は図形と同じにし、枠の左上を整数にして、名前は部品の名前にする", () => {
  const dropped = (document: Contents, x: number, y: number) => {
    const page = document.pages![0]!;
    const drawn = droppedInstance(document, page, "button", { x, y }, pieces(document));
    const placed = withDrawn(document, page, { ...drawn, id: "new" });
    const [outline] = outlinesOf(placed, pieces(placed), ["new"], false);
    return { drawn, box: outline && [outline.x, outline.y, outline.width, outline.height], name: nameOfNew(document, page, drawn) };
  };
  const instance = { component: "button", choice: null, texts: null };
  assert.deepEqual(dropped(nested(), 10, 20), { drawn: { x: -5, y: 5, width: 0, height: 0, instance }, box: [-5, 5, 30, 30], name: "ボタン" });
  const parents = ([[10, 10], [110, 120], [160, 170], [220, 220], [110, 310], [310, 320]] as const).map((at) => dropped(nested(), ...at).drawn.parent);
  assert.deepEqual(parents, [undefined, "back", "cover", "inner", "back", "grouped"], "図形と同じ親");
  assert.deepEqual(dropped(nested(), 170, 180).box, [155.5, 165.5, 30, 30], "親の中で、整数の位置");

  const spread = nested();
  Object.assign(spread.elements!.panel!, { x: 7.25, y: -300 });
  assert.deepEqual(dropped(spread, 170, 180), { drawn: { parent: "cover", x: -2.25, y: 315, width: 0, height: 0, instance }, box: [155.5, 165.5, 30, 30], name: "ボタン" }, "原本の中身が、離れた所にある");

  const states = nested();
  Object.assign(states.elements!, { second: element(0, 0, 0, 0, { name: "無効のボタン", group: {}, children: ["wide"] }), wide: element(0, 0, 90, 90, rectangle()) });
  states.components = { button: [{ ...states.components!.button![0]!, choice: ["通常"] }, { choice: ["無効"], root: "second" }] };
  assert.deepEqual(dropped(states, 10, 20), { drawn: { x: -5, y: 5, width: 0, height: 0, instance: { ...instance, choice: ["通常"] } }, box: [-5, 5, 30, 30], name: "ボタン" }, "組み合わせが 2 つあれば、最初の組み合わせ");

  const small = nested();
  Object.assign(small.elements!.cover!, { width: 25, height: 25 });
  assert.equal(dropped(small, 155, 155).drawn.parent, "inner", "部品より小さい長方形");
  const unseen = nested();
  unseen.elements!.panel!.hidden = true;
  assert.deepEqual(dropped(unseen, 10, 20), { drawn: { x: 10, y: 20, width: 0, height: 0, instance }, box: undefined, name: "ボタン" }, "中身がすべて非表示");
});

test("部品を原本の中で離したら、原本の中のフレームと図形をないものとして、後ろのフレームの中に置く。原本がページの直下にあれば、ページに置く", () => {
  const document = nested();
  Object.assign(document.elements!, { edited: element(0, 0, 0, 0, { group: {}, children: ["inner"] }) });
  document.elements!.back!.children = ["edited", "locked", "group"];
  const parentAt = (x: number, y: number) => droppedInstance(document, document.pages![0]!, "button", { x, y }, pieces(document)).parent;
  assert.deepEqual([parentAt(160, 170), parentAt(220, 220)], ["cover", "inner"], "原本でないグループの中");
  document.components!.edited = [{ choice: null, root: "edited" }];
  assert.deepEqual([parentAt(160, 170), parentAt(220, 220)], ["back", "back"]);
  document.pages![0]!.children = ["root"];
  Object.assign(document.elements!.root!, { x: 0, y: 0 });
  assert.equal(parentAt(15, 15), undefined);
});

test("登録した原本は、グループの右へ 40 離し、上の端をそろえて置く。見えている要素との間が 40 より狭ければ、なくなるまで右へずらす", () => {
  const at = (more: { [id: string]: Element } = {}, group: Partial<Element> = {}) => {
    const elements = { group: element(100, 200, 0, 0, { group: {}, children: ["back", "mark"], ...group }), back: element(0, 0, 60, 30, rectangle()), mark: element(50, 10, 30, 10, rectangle()), ...more };
    const document = file(elements, ["group", ...Object.keys(more)]);
    return besideGroup(document, document.pages![0]!, "group");
  };
  const box = (x: number, y: number, width = 50, height = 30, more: Partial<Element> = {}) => element(x, y, width, height, { ...rectangle(), ...more });
  assert.deepEqual(at(), { x: 220, y: 200 }, "右に何もない");
  assert.deepEqual(at({ one: box(230, 210) }), { x: 320, y: 200 }, "重なる 1 つ");
  assert.deepEqual(at({ two: box(350, 210), one: box(230, 210) }), { x: 440, y: 200 }, "ずらした先で重なる 2 つ目");
  assert.deepEqual(at({ one: box(339, 200) }), { x: 429, y: 200 }, "右との間が 39");
  assert.deepEqual(at({ one: box(340, 200) }), { x: 220, y: 200 }, "右との間が 40");
  assert.deepEqual([at({ one: box(220, 269) }), at({ one: box(220, 131) })], [{ x: 310, y: 200 }, { x: 310, y: 200 }], "上下の間が 39");
  assert.deepEqual([at({ one: box(220, 270) }), at({ one: box(220, 130) })], [{ x: 220, y: 200 }, { x: 220, y: 200 }], "上下の間が 40");
  assert.deepEqual(at({ one: box(230, 210, 50, 30, { hidden: true }) }), { x: 220, y: 200 }, "非表示");
  assert.deepEqual(at({ one: box(230, 210, 50, 30, { locked: true }) }), { x: 320, y: 200 }, "ロック中");
  assert.deepEqual(at({ one: box(230.1, 210, 50.2) }), { x: 320.3, y: 200 }, "端数");
  assert.deepEqual(at({ a: box(219.99999999999997, 200, 0.1), b: box(260, 200, 1 / 3), c: box(300.33333333333337, 200, 0.7) }).x, 341.033333, "端数が続いても終わる");
  assert.deepEqual(at({}, { children: ["mark"] }), { x: 170, y: 200 }, "枠の左上が、グループの原点とずれる");
  assert.deepEqual(at({ one: box(230, 210) }, { children: ["mark"] }), { x: 270, y: 200 }, "原点がずれていて、重なる");
  const screen = element(10, 20, 390, 844, { frame: { mode: "" }, children: ["group"] });
  const inside = file({ screen, group: element(100, 200, 0, 0, { group: {}, children: ["back"] }), back: box(0, 0, 60, 30) }, ["screen"]);
  assert.deepEqual(besideGroup(inside, inside.pages![0]!, "group"), { x: 440, y: 220 }, "画面の中のグループは、画面の右");
  inside.elements!.group!.x = 500;
  assert.deepEqual(besideGroup(inside, inside.pages![0]!, "group"), { x: 610, y: 220 }, "画面からはみ出したグループ");
});

const onScreen = (look: Partial<Element>, more: { [id: string]: Element } = {}) =>
  file({ screen: element(100, 100, 400, 400, { frame: { mode: "" }, children: ["card", ...Object.keys(more)] }), card: element(50.5, 50.5, 200, 100, look), ...more }, ["screen"]);

function checkPlaced(name: string, document: Contents, from: [number, number], to: [number, number], parent: string | undefined, at: [number, number]) {
  for (const { shape } of SHAPES) {
    const drawn = draw(shape, document, from, to)!;
    assert.deepEqual([drawn.parent, drawn.x, drawn.y], [parent, ...at], `${name}: ${shape}`);
    const placed = withDrawn(document, document.pages![0]!, { ...drawn, id: "new" });
    const { x, y, width, height } = outlinesOf(placed, pieces(placed), ["new"], false)[0]!;
    const middle = { x: x + width / 2, y: y + height / 2 };
    assert.equal(elementAt(pieces(placed), middle, 1), "new", `${name}: ${shape}`);
    const dragged = dragTo(pressAt("select", middle, pieces(placed), [], false, undefined, 1), { x: middle.x + 4, y: middle.y }, 1);
    assert.deepEqual(draggedRects(dragged, placed, pieces(placed)), { new: { x: drawn.x + 4, y: drawn.y } }, `${name}: ${shape} を、描いてすぐに少し動かす`);
  }
}

test("図形は、描き始めた所の長方形、楕円、多角形の中に、それより小さければ置く", () => {
  for (const [kind, look] of Object.entries(kinds)) {
    checkPlaced(`${kind}の中`, onScreen(look), [250, 200], [280, 230], "card", [100, 50]);
    checkPlaced(`${kind}からはみ出す`, onScreen(look), [250, 200], [340, 300], "card", [100, 50]);
    checkPlaced(`${kind}と同じ大きさ`, onScreen(look), [250, 200], [450, 300], "screen", [150, 100]);
    checkPlaced(`${kind}の枠の角`, onScreen(look), [155, 155], [165, 165], ...(kind === "長方形" ? (["card", [5, 5]] as const) : (["screen", [55, 55]] as const)));
    checkPlaced(`ロック中の${kind}の上`, onScreen({ ...look, locked: true }), [250, 200], [280, 230], "screen", [150, 100]);
  }
  assert.equal(draw("frame", onScreen(rectangle()), [250, 200], [280, 230])!.parent, undefined, "フレームは、いつもページに置く");
});

test("描いた図形が、手前の要素の裏に隠れる所と、中に見えない所には置かない", () => {
  const photo = element(200, 60, 50, 50, { image: picture(50, 50) });
  checkPlaced("手前の要素に重ならない", onScreen(rectangle(), { photo }), [250, 200], [280, 230], "card", [100, 50]);
  checkPlaced("手前の要素に重なる", onScreen(rectangle(), { photo }), [250, 200], [310, 208], "screen", [150, 100]);
  checkPlaced("手前のロック中の要素に重なる", onScreen(rectangle(), { photo: { ...photo, locked: true } }), [250, 220], [310, 200], "screen", [150, 100]);
  const flat = (x: number, y: number, width: number, height: number) => ({ line: element(x, y, width, height, { line: { stroke, opacity: 100, rising: false } }) });
  checkPlaced("手前の水平の直線に重なる", onScreen(rectangle(), flat(40, 115, 220, 0)), [250, 200], [280, 230], "screen", [150, 100]);
  checkPlaced("手前の垂直の直線に重なる", onScreen(rectangle(), flat(165, 40, 0, 120)), [250, 200], [280, 230], "screen", [150, 100]);
  checkPlaced("端から外へ描き、中に見える部分がない", onScreen(rectangle()), [100, 200], [60, 230], undefined, [60, 200]);
  const parents = (document: Contents, from: [number, number], to: [number, number]) => SHAPES.map(({ shape }) => draw(shape, document, from, to)!.parent);
  assert.deepEqual(parents(onScreen(rectangle()), [495, 495], [600, 600]), ["screen", undefined, "screen", undefined], "楕円と多角形は、枠の角だけがフレームに重なる");
  assert.deepEqual(parents(onScreen(rectangle(), { photo }), [250, 200], [310, 230]), ["screen", "screen", "card", "screen"], "直線は、枠だけが手前の要素に重なる");
  const pentagon = file({ card: element(0, 0, 200, 100, { polygon: { ...kinds.多角形.polygon, sides: 5 } }) }, ["card"]);
  assert.equal(draw("line", pentagon, [80, 99.7], [120, 99.7])!.parent, "card", "五角形の底に沿った水平の直線");
  const line = element(160, 40, 80, 80, { line: { stroke, opacity: 100, rising: false } });
  checkPlaced("手前の直線の枠だけに重なる", onScreen(rectangle(), { line }), [250, 200], [270, 210], "card", [100, 50]);

  const above = file(
    { screen: element(100, 100, 400, 400, { frame: { mode: "" } }), card: element(150, 150, 200, 100, rectangle()), photo: element(300, 160, 50, 50, { image: picture(50, 50) }) },
    ["screen", "card", "photo"],
  );
  for (const { shape } of SHAPES) assert.equal(draw(shape, above, [250, 200], [310, 230])!.parent, "card", `置かないと、長方形の裏に回る: ${shape}`);

  const screen = (children: string[]) => element(0, 0, 300, 300, { frame: { mode: "" }, children });
  const cover = (x: number, width: number) => element(x, 0, width, 300, { ...rectangle(), locked: true });
  const cases: [string, Contents, string | undefined][] = [
    ["裏に隠れるフレーム", file({ low: screen([]), cover: cover(0, 300) }, ["low", "cover"]), undefined],
    ["外側のフレームでは手前になる", file({ low: screen(["inner", "cover"]), inner: screen([]), cover: cover(0, 300) }, ["low"]), "low"],
    ["描き始めた所にかからない", file({ low: screen([]), cover: cover(200, 100) }, ["low", "cover"]), "low"],
  ];
  for (const [name, document, parent] of cases) checkPlaced(name, document, [100, 100], [150, 150], parent, [100, 100]);
});

test("ドラッグの途中と置いた直後は、置く要素を加えた文書を描く", () => {
  const document = nested();
  const page = document.pages![0]!;
  for (const { shape } of SHAPES) {
    const inside = withDrawn(document, page, { ...draw(shape, document, [200, 170], [230, 200])!, id: "new" });
    assert.deepEqual(inside.elements!.inner!.children, ["cover", "button", "new"], shape);
    assert.deepEqual(outlinesOf(inside, pieces(inside), ["new"], false).map(({ x, y, width, height }) => [x, y, width, height]), [[200.5, 170.5, 30, 30]], shape);
    const outside = withDrawn(document, page, { ...draw(shape, document, [10, 10], [40, 40])!, id: "new" });
    assert.equal(elementAt(pieces(outside), { x: 25, y: 25 }, 1), "new", shape);
    assert.deepEqual(outside.pages![0]!.children, ["back", "new"], shape);
  }
  assert.deepEqual([page.children, document.elements!.inner!.children, "new" in document.elements!], [["back"], ["cover", "button"], false], "元の文書は変えない");

  const drawn = { ...draw("ellipse", document, [160, 170], [190, 200])!, id: "new" };
  const arrived = withDrawn(document, page, drawn);
  assert.equal(withDrawn(arrived, arrived.pages![0]!, drawn), arrived, "もう届いた要素を、二重に加えない");
  const gone = file({}, []);
  assert.equal(withDrawn(gone, gone.pages![0]!, drawn), gone, "置く先のフレームがなくなった");
});

test("図形の名前は種類で決め、ファイル全体で空いている最も小さい番号にする", () => {
  const named = (name: string, more: Partial<Element> = rectangle()) => element(0, 0, 10, 10, { ...more, name });
  const frame = (name: string, children: string[]) => element(100, 100, 100, 100, { frame: { mode: "" }, name, children });
  const alike = ["長方形 4", "長方形04", "長方形4a", "長方形９", "長方形9007199254740993"].map((name, i) => [`alike${i}`, named(name)] as const);
  const elsewhere = { path: named("パス1", { path: { opacity: 100, ...drop } }), circle: named("楕円1", kinds.楕円), line: named("直線1", { line: { stroke, opacity: 100, rising: false } }), star: named("多角形1", kinds.多角形), ...Object.fromEntries(alike) };
  const document = file(
    { frame: frame("画面1", ["inside"]), inside: named("長方形1"), top: named("長方形3"), other: frame("画面2", ["deep"]), deep: named("長方形2", { ...rectangle(), children: Object.keys(elsewhere) }), ...elsewhere },
    [],
    { pages: [{ id: "page", name: "", mode: "", children: ["frame", "top"] }, { id: "second", name: "", mode: "", children: ["other"] }] },
  );
  const [page, second] = document.pages!;
  const names = (at: [number, number], shown = page!) =>
    (["rectangle", "ellipse", "line", "polygon", "frame"] as const).map((tool) => nameOfNew(document, shown, draw(tool, document, at, [at[0] + 20, at[1] + 20])!));
  assert.deepEqual(names([10, 50]), ["長方形4", "楕円2", "直線2", "多角形2", "画面2"], "ページの直下");
  assert.deepEqual(names([150, 150]), ["長方形4", "楕円2", "直線2", "多角形2", "画面2"], "画面の中");
  assert.deepEqual(names([10, 50], second), ["長方形4", "楕円2", "直線2", "多角形2", "画面1"], "別のページ");
  document.elements!.deep!.name = "見出し";
  assert.equal(names([10, 50])[0], "長方形2", "名前を変えて空いた番号");
  const path = { x: 0, y: 0, width: 9, height: 9, path: { opacity: 100, ...drop } };
  assert.equal(nameOfNew(document, document.pages![0]!, path), "パス2", "パス");
});

test("図形のメニューに出すキーは、その図形を選ぶキーと同じにする", () => {
  assert.deepEqual(SHAPES.map(({ name, key }) => [name, key]), [["長方形", "R"], ["楕円", "O"], ["直線", "L"], ["多角形", undefined]]);
  for (const { shape, key } of SHAPES) {
    if (key) assert.equal(commandOfKey({ key: key.toLowerCase(), metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }), shape);
  }
});

test("4 種類とも、ドラッグで動かせて、フレームを動かすとついてくる", () => {
  for (const id of ["shape", "circle", "falling", "rising", "star", "drop"]) {
    const document = everyKind();
    const { x, y, width, height } = document.elements![id]!;
    const at = { x: 100 + x + width / 2, y: 100 + y + height / 2 };
    const pressed = pressAt("select", at, pieces(document), [], false, undefined, 1);
    assert.deepEqual(release(dragTo(pressed, { x: at.x + 5, y: at.y - 5 }, 1), 1, document, pieces(document)), {
      move: { ids: [id], dx: 5, dy: -5 },
      rects: { [id]: { x: x + 5, y: y - 5 } },
    });
    document.elements!.screen!.x += 40;
    document.elements!.screen!.width = 1000;
    const [moved] = outlinesOf(document, pieces(document), [id], true);
    assert.deepEqual([moved!.x, moved!.width, moved!.height], [140 + x, width, height], id);
  }
});

test("続けて置いた要素は、文書に届くまで、どれも見せる。届いた要素は二重にせず、消えたページの要素は出さない", () => {
  const placing = ["one", "two", "gone"].map((id) => ({ page: id === "gone" ? "other" : "page", drawn: { ...newFrame({ x: 0, y: 0, width: 9, height: 9 }), id } }));
  const shown = (document: Contents, now: Placed[]) => withPlaced(document, now).pages![0]!.children;
  assert.deepEqual(shown(file({}, []), placing), ["one", "two"]);
  const arrived = withPlaced(file({}, []), placing.slice(0, 1));
  assert.deepEqual(shown(arrived, placing), ["one", "two"]);
  assert.deepEqual(shown(arrived, withoutPlaced(placing, placing[0]!)), ["one", "two"]);
  assert.deepEqual(shown(file({}, []), withoutPlaced(placing, placing[0]!)), ["two"]);
});

test("続けて置いた要素の名前は、送る順番が来たときの最新の文書で決め、同じ名前にしない", async () => {
  const at = { x: 0, y: 0, width: 9, height: 9 };
  let latest = { document: file({}, []), revision: 1 };
  const [page] = latest.document.pages!;
  const names: string[] = [];
  const line = { ...at, path: { opacity: 100, ...drop } };
  const sends = [line, line, newFrame(at), newFrame(at)].map((look, i) => {
    const id = `new${i}`;
    const drawn = { ...look, id };
    const create = async (revision: number, made: { id: string; page: string; name: string }) => {
      names.push(made.name);
      assert.deepEqual([made.page, made.id, revision], [page!.id, id, latest.revision]);
      latest = { document: withDrawn(latest.document, page!, { ...drawn, name: made.name }), revision: revision + 1 };
      return latest.revision;
    };
    return onLatest(async () => latest, saveDrawn(page!, drawn, create));
  });
  for (const send of sends) await send();
  assert.deepEqual(names, ["パス1", "パス2", "画面1", "画面2"]);
});
