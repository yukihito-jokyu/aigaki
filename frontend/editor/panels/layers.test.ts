import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { element, everyKind, file, kinds, layout, rectangle, stroke } from "../tools/sample.ts";
import { dragTo, pressAt, release, withRects } from "../tools/gestures.ts";
import { chosenOf, outlinesOf, piecesOf } from "../tools/selection.ts";
import { type Action, actionsOf, ancestorsOf, clickedRow, detachable, dragOn, dropAt, editable, endsDrag, forgetArrived, heightIn, heldRow, layersOf, lineIn, marked, menuRow, menuTargets, opening, picked, pulled, regrouped, rowsOf, sameRows, shiftsInto, targetsIn, ungrouped } from "./layers.ts";

const layers = (document: Contents) => layersOf(document, document.pages![0]);
const rows = (document: Contents, ...opened: string[]) => rowsOf(layers(document), new Set(opened));
const list = (document: Contents, ...opened: string[]) => rows(document, ...opened).map(({ id, within }) => " ".repeat(within.length) + id);
const change = (document: Contents, id: string, change: Partial<Element>) => {
  document.elements![id] = { ...document.elements![id]!, ...change };
  return document;
};

const nested = () => {
  const document = everyKind();
  document.elements!.detail = element(500, 0, 100, 100, { frame: { mode: "" }, children: ["inner"] });
  document.elements!.inner = element(0, 0, 0, 0, { group: {}, children: ["dot"] });
  document.elements!.dot = element(0, 0, 5, 5, rectangle());
  document.pages![0]!.children!.push("detail");
  return document;
};

test("一覧は、上ほど手前になる順に並べ、開いた親の中だけを 1 段ずらして出す", () => {
  assert.deepEqual(list(nested()), ["detail", "front", "screen"]);
  assert.deepEqual(list(nested(), "screen", "group"), ["detail", "front", "screen", " star", " rising", " falling", " ring", " drop", " curved", " straight", " circle", " button", " photo", " group", "  label", " shape"]);
  assert.deepEqual(list(nested(), "group", "inner"), ["detail", "front", "screen"], "閉じた親の中は、開いていても出さない");
});

test("一覧を開くために、選んだ要素の祖先をすべて求める", () => {
  assert.deepEqual(ancestorsOf(layers(nested()), ["label", "dot", "gone", "front"]), ["screen", "group", "detail", "inner"]);
});

test("一覧で選べる要素は、キャンバスで選べる要素と同じになる", () => {
  for (const id of ["screen", "group", "label", "photo", "button", "shape", "circle", "falling", "star", "straight", "drop", "ring"]) {
    for (const state of [{}, { hidden: true }, { locked: true }]) {
      const document = change(everyKind(), id, state);
      const page = document.pages![0]!;
      const every = Object.keys(document.elements!);
      const onCanvas = chosenOf(document, page, piecesOf(document, page), every).map(({ id }) => id);
      assert.deepEqual(editable(layers(document), [...every, "gone"]), onCanvas, `${id} ${JSON.stringify(state)}`);
    }
  }
});

test("非表示とロックは、文書が受け付けるものだけを、一覧から戻せる", () => {
  const fixes = (document: Contents, ...ids: string[]) => ids.map((id) => layers(document).get(id)!.fix);
  assert.deepEqual(fixes(change(everyKind(), "group", { hidden: true }), "group", "label"), ["show", undefined]);
  assert.deepEqual(fixes(change(everyKind(), "group", { locked: true }), "group", "label"), ["unlock", undefined]);
  assert.deepEqual(fixes(change(everyKind(), "group", { locked: true, hidden: true }), "group"), ["unlock"]);
  assert.deepEqual(fixes(change(change(everyKind(), "group", { hidden: true }), "label", { hidden: true }), "label"), ["show"], "祖先が非表示");
  for (const state of [{ hidden: true }, { locked: true }]) {
    assert.deepEqual(fixes(change(change(everyKind(), "screen", { locked: true }), "label", state), "label"), [undefined], "祖先がロック中");
  }
});

const ALL = ["screen", "group", "detail", "inner"];
const falling = { line: { stroke, opacity: 100, rising: false } };

function drop(document: Contents, moving: string[], row: string | undefined, part: number, opened: string[] = ALL) {
  const shown = rows(document, ...opened);
  const at = row === undefined ? shown.length + part : shown.findIndex(({ id }) => id === row) + part;
  const found = dropAt(layers(document), shown, new Set(opened), moving, at);
  return found && { parent: found.parent, before: found.before };
}

test("行の上の端はその手前、下の端はその奥、フレームとグループの中央はその中の一番手前に入る", () => {
  const document = nested();
  assert.deepEqual(
    [drop(document, ["front"], "photo", 0.4), drop(document, ["front"], "photo", 0.6)],
    [
      { parent: "screen", before: "button" },
      { parent: "screen", before: "photo" },
    ],
  );
  assert.deepEqual(drop(document, ["front"], "star", 0.1), { parent: "screen", before: undefined }, "一番手前");
  for (const [holder, back] of [["detail", undefined], ["group", "photo"]] as const) {
    const parent = holder === "group" ? "screen" : undefined;
    assert.deepEqual(drop(document, ["shape"], holder, 0.1), { parent, before: back }, holder);
    assert.deepEqual(drop(document, ["shape"], holder, 0.5), { parent: holder, before: undefined }, holder);
    assert.deepEqual(drop(document, ["shape"], holder, 0.9, ["screen"]), { parent, before: holder }, `閉じた ${holder}`);
    assert.deepEqual(drop(document, ["shape"], holder, 0.9), { parent: holder, before: undefined }, `開いた ${holder}`);
  }
  assert.deepEqual(drop(document, ["shape"], undefined, 3), { parent: undefined, before: "screen" }, "最後の行より下");
});

test("長方形の中にも、一覧から入れて外へ出せる。中に入れられる種類は、キャンバスと同じにする", () => {
  const document = change(nested(), "shape", { children: ["mark"] });
  document.elements!.mark = element(5, 5, 10, 10, rectangle());
  assert.deepEqual(list(document, "screen", "shape").slice(-3), [" group", " shape", "  mark"], "長方形の子を 1 段ずらす");
  assert.deepEqual(drop(document, ["photo"], "shape", 0.5), { parent: "shape", before: undefined }, "中央");
  assert.deepEqual(drop(document, ["photo"], "shape", 0.9, ["screen", "shape"]), { parent: "shape", before: undefined }, "開いた長方形の下の端");
  assert.deepEqual(drop(document, ["mark"], "shape", 0.1, ["screen", "shape"]), { parent: "screen", before: "group" }, "外へ出す");
  assert.equal(drop(document, ["shape"], "mark", 0.5, ["screen", "shape"]), undefined, "自分の子の中");
  const pieces = piecesOf(document, document.pages![0]);
  for (const id of ["screen", "shape", "circle", "star", "falling", "straight", "drop", "label", "photo", "button"]) {
    const entered = drop(document, ["front"], id, 0.4)!.parent === id;
    assert.equal(entered, pieces.find(({ node }) => node.id === id)!.holds, id);
  }
});

const inside = (document: Contents, ids: string[], parent?: string, before?: string) => shiftsInto(document, document.pages![0]!, piecesOf(document, document.pages![0]), ids, { parent, before });

const originOf = (document: Contents, id: string) =>
  [...layers(document).get(id)!.within, id].map((above) => document.elements![above]!).reduce((sum, { x, y }) => ({ x: sum.x + x, y: sum.y + y }), { x: 0, y: 0 });

const landed = (document: Contents, ids: string[], parent: string, before?: string) =>
  Object.entries(inside(document, ids, parent, before)).map(([id, by]) => {
    const { x, y } = originOf(document, id);
    return [id, x + by.x, y + by.y];
  });

function windows(more: { [id: string]: Element } = {}) {
  const document = file(
    {
      screen: element(100, 100, 200, 300, { frame: { mode: "" }, children: ["pair", "card", "part", "beyond", "parked", "resting"] }),
      pair: element(10, 10, 0, 0, { group: {}, children: ["inner"] }),
      inner: element(0, 0, 20, 20, rectangle()),
      card: element(20, 200, 50, 50, rectangle()),
      part: element(150, 250, 100, 100, { frame: { mode: "" }, children: null }),
      beyond: element(400, 0, 100, 100, { frame: { mode: "" }, children: null }),
      parked: element(-500, 0, 20, 20, rectangle()),
      resting: element(100, 100, 20, 20, rectangle()),
      ground: element(1000, 1000, 40, 40, rectangle()),
      ...more,
    },
    ["screen", "ground", ...Object.keys(more)],
  );
  return document;
}

const still = { x: 0, y: 0 };

test("一覧で移すと移した先のフレームの中に見えなくなる要素は、中の一番近い所へ寄せる。少しでも見えれば動かさない", () => {
  const cases: [string, Element, string, { x: number; y: number }][] = [
    ["右の外", element(500, 150, 40, 30, rectangle()), "screen", { x: -240, y: 0 }],
    ["左上の外", element(-50.5, 20.25, 20, 5, rectangle()), "screen", { x: 151, y: 80 }],
    ["右下の外", element(500.25, 900, 40, 30, rectangle()), "screen", { x: -241, y: -530 }],
    ["端に接するだけ", element(300, 150, 40, 30, rectangle()), "screen", { x: -40, y: 0 }],
    ["一部が見える", element(299, 399, 40, 30, rectangle()), "screen", still],
    ["角丸の外側だけが重なる", element(30, 390, 80, 80, rectangle(40)), "screen", { x: 70, y: -70 }],
    ["フレームより大きく、右の外", element(900, 0, 250, 500, rectangle()), "screen", { x: -800, y: 0 }],
    ["フレームより大きく、左の外", element(-900, 0, 250, 500, rectangle()), "screen", { x: 950, y: 0 }],
    ["中のグループへ", element(500, 150, 40, 30, rectangle()), "pair", { x: -240, y: 0 }],
    ["外のフレームに切り取られたフレームへ。切り取られる所にある", element(310, 360, 20, 20, rectangle()), "part", { x: -30, y: 0 }],
    ["外のフレームの外にあるフレームへ", element(0, 0, 20, 20, rectangle()), "beyond", { x: 500, y: 100 }],
    ["フレームを", element(500, 150, 40, 30, { frame: { mode: "" }, children: null }), "screen", { x: -240, y: 0 }],
  ];
  for (const [name, moved, parent, by] of cases) {
    const document = windows({ moved });
    assert.deepEqual(inside(document, ["moved"], parent), { moved: by }, name);
    const origin = originOf(document, parent);
    const after = withRects(document, { moved: { x: moved.x + by.x - origin.x, y: moved.y + by.y - origin.y, into: parent } });
    const { seen } = piecesOf(after, after.pages![0]).find(({ node }) => node.id === "moved")!;
    assert.equal(seen.width > 0 && seen.height > 0, parent !== "beyond", `${name}: 移した後に見える`);
  }
  const hidden = change(windows({ moved: element(500, 150, 40, 30, rectangle()) }), "screen", { hidden: true });
  assert.deepEqual(inside(hidden, ["moved"], "screen"), { moved: { x: -240, y: 0 } }, "非表示のフレームへ");
  assert.deepEqual(inside(windows({ moved: element(199, 190, 104, 50, rectangle()) }), ["moved"], "screen"), { moved: still }, "一部が見えていて、中の要素を隠す");
});

test("入れ物のフレームか長方形が変わらなければ、一覧で移しても位置を変えない", () => {
  const document = windows({ outside: element(-500, 0, 0, 0, { group: {}, children: null }) });
  assert.deepEqual([inside(document, ["parked"], "screen"), inside(document, ["parked"], "pair")], [{}, {}], "同じフレームの中");
  assert.deepEqual([inside(document, ["parked"]), inside(document, ["parked"], "outside")], [{}, {}], "ページの直下と、その中のグループ");
  assert.deepEqual(inside(document, ["ground", "parked", "resting"], "screen"), { ground: { x: -740, y: -640 } }, "初めから中にある要素は、一緒に移しても動かさない");
});

test("自動配置のフレームへ移す要素は、並ぶ所が順番で決まるので、寄せない。その中の長方形へ移すなら寄せる", () => {
  const document = change(windows(), "screen", { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) } });
  assert.deepEqual([inside(document, ["ground"], "screen"), inside(document, ["ground"], "screen", "card")], [{}, {}]);
  assert.deepEqual(Object.keys(inside(document, ["ground"], "card")), ["ground"]);
});

test("一覧で長方形へ移した要素は、長方形と少しも重ならなければ、重なる所まで寄せる。見えない長方形なら、外のフレームの中へ寄せる", () => {
  const document = windows({ moved: element(500, 150, 40, 30, rectangle()), near: element(1039, 1039, 40, 30, rectangle()), bunch: element(0, 0, 0, 0, { group: {}, children: null }) });
  change(document, "ground", { children: ["bunch"] }).pages![0]!.children!.pop();
  assert.deepEqual(landed(document, ["moved"], "ground"), [["moved", 1000, 1000]], "ページの直下の長方形へ");
  assert.deepEqual(landed(document, ["moved"], "bunch"), [["moved", 1000, 1000]], "長方形の中のグループへ");
  assert.deepEqual(landed(document, ["near"], "ground"), [["near", 1039, 1039]], "一部が重なる");
  assert.deepEqual(landed(document, ["moved"], "card"), [["moved", 130, 300]], "フレームの中の長方形へ");
  assert.deepEqual(landed(document, ["resting"], "card"), [["resting", 150, 300]], "同じフレームの中で、見えていても、離れている");
  assert.deepEqual(landed(document, ["moved"], "parked"), [["moved", 260, 150]], "フレームの外にあって見えない長方形へ");
  assert.deepEqual(landed(document, ["resting"], "parked"), [["resting", 200, 200]], "フレームの外にあって見えない長方形へ、見えている要素を");
  change(document, "resting", { x: 160, y: 50, width: 40, height: 30 });
  assert.deepEqual(landed(document, ["moved"], "parked"), [["moved", 244, 150]], "見えない長方形へ移しても、ほかの要素に隠れない");
  change(document, "near", { x: 110, y: 110, width: 180, height: 180 });
  assert.deepEqual(landed(document, ["near"], "card"), [["near", 110, 110]], "見えていて、重ねると必ず長方形を隠す");
  const several = windows({ moved: element(1200, 1000, 40, 30, rectangle()), second: element(1260, 1010, 40, 30, rectangle()) });
  assert.deepEqual(landed(several, ["moved", "second"], "ground"), [["moved", 1000, 1000], ["second", 1060, 1010]], "複数は、位置の関係を保って、どれか 1 つが重なる所へ");
  assert.deepEqual(landed(several, ["moved", "resting"], "card"), [["resting", 150, 300], ["moved", 130, 320]], "まとめると、フレームに入りきらない複数");
  change(document, "card", { x: 180 });
  assert.deepEqual(landed(document, ["moved"], "card"), [["moved", 248, 332]], "端が切り取られた長方形へは、端が切れずに重なる所へ");
});

test("一覧で楕円か多角形へ移した要素は、描かれる形の中に見える所まで寄せる", () => {
  const triangle = { polygon: { ...kinds.多角形.polygon, sides: 3 } };
  const line = { line: { stroke, opacity: 100, rising: false } };
  const rising = { line: { ...line.line, rising: true } };
  const into = (holder: Element, moved: Element, parent = "holder") => {
    const inside = { bunch: element(0, 0, 0, 0, { group: {}, children: null }), tile: element(0, 0, 40, 40, rectangle()) };
    const document = file({ holder: { ...holder, children: Object.keys(inside) }, ...inside, moved }, ["holder", "moved"]);
    return landed(document, ["moved"], parent, parent === "holder" ? "bunch" : undefined)[0]!.slice(1);
  };
  const disc = element(1000, 1000, 200, 200, kinds.楕円);
  const cases: [string, Element, Element, number[], string?][] = [
    ["楕円の、枠の角だけに重なる", disc, element(1002, 1002, 20, 20, rectangle()), [1018, 1018]],
    ["楕円の中のグループへ", disc, element(1002, 1002, 20, 20, rectangle()), [1018, 1018], "bunch"],
    ["楕円の、右下の枠の角だけに重なる", disc, element(1178, 1178, 20, 20, rectangle()), [1162, 1162]],
    ["楕円に、ほとんど見えないほど浅く重なる", disc, element(1009.5, 1009.5, 20, 20, rectangle()), [1025.5, 1025.5]],
    ["楕円に、角が見えて重なる", disc, element(1013, 1013, 20, 20, rectangle()), [1013, 1013]],
    ["三角形の、枠の角だけに重なる", { ...disc, ...triangle, ellipse: undefined }, element(1002, 1002, 20, 20, rectangle()), [1050, 1050]],
    ["円を、枠の角どうしだけが重なる所へ", disc, element(900, 900, 32, 32, kinds.楕円), [1016, 1016]],
    ["角丸で円に見える長方形を、枠の角どうしだけが重なる所へ", disc, element(900, 900, 32, 32, rectangle(16)), [1016, 1016]],
    ["角丸の長方形の、右下だけが重なる", disc, element(960, 960, 80, 80, rectangle(16)), [960, 960]],
    ["三角形を、枠の角どうしだけが重なる所へ", disc, element(900, 1300, 30, 30, triangle), [1016, 1154]],
    ["斜めの直線の、枠だけが重なる", disc, element(1158, 985, 50, 50, line), [1134, 1016]],
    ["斜めの直線が、横切っている", disc, element(1000, 1000, 200, 200, line), [1000, 1000]],
    ["斜めの直線の先が、三角形の頂点の横を通る", { ...disc, ...triangle, ellipse: undefined }, element(1060, 920, 100, 100, rising), [1060, 1000]],
    ["16 ずつずらすと通り過ぎる、細い楕円", element(1000, 1000, 400, 10, kinds.楕円), element(1001, 1001, 4, 2, rectangle()), [1198, 1004]],
    ["小さい六角形へ、横切る長い斜めの直線", element(1000, 1000, 48, 48, { polygon: { ...triangle.polygon, sides: 6 } }), element(983, 1080, 168, 93, rising), [983, 936]],
    ["楕円の中の、枠の角にある長方形へ", disc, element(900, 900, 10, 10, rectangle()), [1000, 1000], "tile"],
  ];
  for (const [name, holder, moved, at, parent] of cases) assert.deepEqual(into(holder, moved, parent), at, name);

  const pair = file({ disc, near: element(1000, 1300, 20, 20, rectangle()), far: element(1090, 1300, 20, 20, rectangle()) }, ["disc", "near", "far"]);
  assert.deepEqual(landed(pair, ["near", "far"], "disc"), [["near", 1000, 1180], ["far", 1090, 1180]], "複数は、どれか 1 個が見えればよい");
  const apart = file({ disc, slope: element(840, 1720, 60, 40, rising), far: element(1320, 1720, 54, 34, rectangle()) }, ["disc", "slope", "far"]);
  assert.deepEqual(landed(apart, ["slope", "far"], "disc"), [["slope", 1000, 1160], ["far", 1480, 1160]], "寄せた向きにずらして重なるなら、まん中へはずらさない");
});

test("切り取られた楕円へは、フレームの中に見えている部分に重なる所へ寄せる。形が見えなければ、フレームの中へ寄せる", () => {
  const into = (x: number, y: number, ...moved: Element[]) => {
    const disc = element(x, y, 200, 200, { ...kinds.楕円, children: null });
    const ids = moved.map((_, index) => `moved${index}`);
    const screen = element(0, 0, 300, 400, { frame: { mode: "" }, children: ["disc", "card"] });
    const document = file({ screen, disc, card: element(270, 140, 30, 40, rectangle()), ...Object.fromEntries(moved.map((one, index) => [ids[index]!, one])) }, ["screen", ...ids]);
    return landed(document, ids, "disc").map((one) => one.slice(1));
  };
  assert.deepEqual(into(-150, -150, element(400, 400, 20, 20, rectangle())), [[16, 16]], "左上の角だけが見えている");
  assert.deepEqual(into(-150, -150, element(-60, 45, 120, 20, rectangle())), [[-60, 16]], "フレームの中に出ていても、形にはフレームの外でだけ重なる");
  assert.deepEqual(into(-180, -180, element(500, 145, 20, 20, rectangle())), [[264, 145]], "枠の角だけがフレームの中にあり、形は見えない");
  const huge = element(-10, -10, 1400, 1400, kinds.楕円);
  assert.deepEqual(into(0, 0, huge, huge), [[-600, -600], [-600, -600]], "フレームに入りきらない大きい円の、枠の角だけに重なる");
});

const phone = (children: string[] = []) => element(0, 0, 300, 400, { frame: { mode: "" }, children });

test("長方形を一覧で移すと、はみ出した子も入る所へ寄せる。入りきらなければ、長方形だけで決める", () => {
  const cardWith = (tag: Element) => file({ phone: phone(), card: element(100, 440, 180, 100, { ...rectangle(), children: ["tag"] }), tag }, ["phone", "card"]);
  assert.deepEqual(landed(cardWith(element(200, -12, 40, 24, rectangle())), ["card"], "phone"), [["card", 60, 300]]);
  assert.deepEqual(landed(cardWith(element(670, -350, 40, 24, rectangle())), ["card"], "phone"), [["card", 100, 300]], "子が離れすぎている");
  assert.deepEqual(landed(cardWith(element(0, -200, 40, 24, rectangle())), ["card"], "phone"), [["card", 100, 300]], "子だけが見えている");
  const framed = file({ phone: phone(), card: element(100, 440, 180, 100, { ...rectangle(), children: ["window"] }), window: element(0, 0, 50, 50, { frame: { mode: "" }, children: ["cut"] }), cut: element(150, 0, 50, 24, rectangle()) }, ["phone", "card"]);
  assert.deepEqual(landed(framed, ["card"], "phone"), [["card", 100, 300]], "中のフレームに切り取られた子は数えない");

  const tagged = (x: number, y: number) => ({ card: element(x, y, 40, 30, { ...rectangle(), children: ["tag"] }), tag: element(-60, 0, 20, 20, rectangle()) });
  const ground = file({ ground: element(0, 0, 100, 100, rectangle()), ...tagged(110, 50) }, ["ground", "card"]);
  assert.deepEqual(landed(ground, ["card"], "ground"), [["card", 60, 50]], "子だけが、移した先の長方形に重なっている");
  const panel = file({ phone: phone(["ground"]), ground: element(0, 0, 200, 200, rectangle()), first: element(100, 100, 40, 30, rectangle()), ...tagged(310, 100) }, ["phone", "first", "card"]);
  assert.deepEqual(landed(panel, ["first", "card"], "ground"), [["first", 0, 100], ["card", 210, 100]], "まとめて移した 1 つは、子だけがフレームの中に出ている");
});

test("寄せる先でほかの要素を隠すか、ほかの要素に隠れるなら、寄せる向きへ 16 ずつずらす", () => {
  const square = (x: number, y: number) => element(x, y, 28, 28, rectangle());
  const squares = file({ phone: phone(), a: square(700, 700), b: square(800, 700), c: square(900, 700), glass: element(240, 340, 60, 60, rectangle()) }, ["phone", "a", "b", "c"]);
  assert.deepEqual(landed(squares, ["a"], "phone"), [["a", 272, 372]]);
  const drop = (id: string, x: number, y: number) => {
    squares.pages![0]!.children = squares.pages![0]!.children!.filter((other) => other !== id);
    squares.elements!.phone!.children!.push(id);
    change(squares, id, { x, y });
  };
  drop("a", 272, 372);
  assert.deepEqual(landed(squares, ["b"], "phone"), [["b", 256, 356]], "同じ大きさの要素がある所");
  drop("b", 256, 356);
  assert.deepEqual(landed(squares, ["c"], "phone"), [["c", 240, 340]], "2 つ続けて移した後");

  squares.elements!.phone!.children = ["rule"];
  squares.pages![0]!.children = ["phone", "c"];
  for (const [name, rule] of [["水平", element(272, 386, 28, 0, falling)], ["垂直", element(286, 372, 0, 28, falling)]] as const) {
    squares.elements!.rule = rule;
    assert.deepEqual(landed(squares, ["c"], "phone"), [["c", 256, 356]], `${name}の直線がある所`);
  }

  const slim = file({ slim: element(0, 0, 0, 100, { frame: { mode: "" }, children: ["other"] }), other: element(0, 72, 0, 28, falling), rule: element(0, 430, 0, 28, falling) }, ["slim", "rule"]);
  assert.deepEqual(landed(slim, ["rule"], "slim"), [["rule", 0, 56]], "幅 0 のフレームの、垂直の直線がある所");

  squares.elements!.phone!.children = ["glass"];
  assert.deepEqual(landed(squares, ["c"], "phone"), [["c", 272, 372]], "大きい要素の手前");
  assert.deepEqual(landed(squares, ["c"], "phone", "glass"), [["c", 224, 324]], "大きい要素の裏");
  squares.elements!.phone!.children = ["veiled", "glass"];
  squares.elements!.veiled = { ...square(0, 0), hidden: true };
  assert.deepEqual(landed(squares, ["c"], "phone", "veiled"), [["c", 272, 372]], "見えない行の裏は、入れ物の一番手前とみなす");
  change(squares, "glass", { rectangle: { ...squares.elements!.glass!.rectangle!, fill: undefined } } as Partial<Element>);
  assert.deepEqual(landed(squares, ["c"], "phone", "glass"), [["c", 224, 324]], "塗りのない要素の裏");
  squares.elements!.glass = element(240, 340, 60, 60, { text: { text: "字", role: "", color: { direct: { r: 0, g: 0, b: 0, a: 255 } }, fontSize: { direct: 16 }, font: "", align: "", autoWidth: false } });
  assert.deepEqual(landed(squares, ["c"], "phone", "glass"), [["c", 224, 324]], "文字の裏。字のない所も、枠の全体を数える");
  change(squares, "glass", { hidden: true });
  assert.deepEqual(landed(squares, ["c"], "phone", "glass"), [["c", 272, 372]], "非表示の要素は、ほかの要素に数えない");
  change(squares, "glass", { hidden: false });
  squares.elements!.phone!.children = [];
  squares.pages![0]!.children = ["phone", "glass", "c"];
  assert.deepEqual(landed(squares, ["c"], "phone"), [["c", 224, 324]], "フレームの手前に重なる要素の裏");
  change(squares, "glass", { x: 0, y: 0, width: 300, height: 400 });
  assert.deepEqual(landed(squares, ["c"], "phone"), [["c", 272, 372]], "どこへ寄せても隠れるなら、一番近い所");

  const tagged = file({ phone: phone(["glass"]), glass: element(240, 340, 60, 60, rectangle()), card: element(700, 700, 100, 60, { ...rectangle(), children: ["tag"] }), tag: element(60, 20, 20, 20, rectangle()) }, ["phone", "card"]);
  assert.deepEqual(landed(tagged, ["card"], "phone", "glass"), [["card", 168, 308]], "移した長方形の、子だけが隠れる");

  const items = [0, 1, 2, 3, 4, 5].map((index) => `item${index}`);
  const web = element(340, 0, 700, 400, { frame: { mode: "" }, children: items });
  const menu = file({ phone: phone(), web, ...Object.fromEntries(items.map((id, index) => [id, element(20 + index * 110, 40, 80, 40, rectangle())])) }, ["phone", "web"]);
  assert.deepEqual(landed(menu, items, "phone").map(([, x]) => x), [0, 110, 220, 204, 188, 172], "まとめると入りきらない要素は、見えない要素だけを別に寄せる");

  const cards = file({ card: element(0, 268, 340, 172, rectangle()), next: element(0, 460, 340, 900, rectangle()), above: element(20, 124, 40, 30, rectangle()), below: element(20, 551, 40, 30, rectangle()) }, ["card", "next", "above", "below"]);
  assert.deepEqual(landed(cards, ["above", "below"], "card"), [["above", 20, 268], ["below", 20, 410]], "まとめて長方形へ寄せると、手前の長方形に隠れる");

  const shelf = file({ shelf: element(0, 0, 100, 100, { ...rectangle(), children: ["plate"] }), plate: element(60, 60, 40, 40, rectangle()), moved: element(300, 300, 90, 90, rectangle()) }, ["shelf", "moved"]);
  assert.deepEqual(landed(shelf, ["moved"], "shelf"), [["moved", -6, -6]], "ページの直下の長方形では、長方形からはみ出す所までずらす");
});

test("寄せる先で隠すか隠れるかを決めるとき、非表示かロック中の要素は数えない。落とした行のすぐ手前がその要素なら、一番手前に落としたとみなす", () => {
  const moved = (states: { [id: string]: Partial<Element> }, before?: string) => {
    const document = file(
      {
        screen: element(0, 0, 300, 300, { frame: { mode: "" }, children: ["seal", "bar"] }),
        bar: element(150, 200, 150, 100, rectangle()),
        seal: element(0, 0, 10, 10, rectangle()),
        card: element(400, 210, 100, 40, { ...rectangle(), children: ["badge"] }),
        badge: element(40, 0, 100, 40, rectangle()),
      },
      ["screen", "card"],
    );
    for (const [id, state] of Object.entries(states)) change(document, id, state);
    return inside(document, ["card"], "screen", before).card;
  };
  assert.deepEqual([moved({}, "seal"), moved({})], [{ x: -304, y: 0 }, { x: -240, y: 0 }], "帯の奥と、手前");
  for (const state of [{ hidden: true }, { locked: true }]) {
    assert.deepEqual(moved({ bar: state }, "seal"), { x: -240, y: 0 }, "数えない帯には、隠れてもよい");
    assert.deepEqual(moved({ seal: state }, "seal"), { x: -240, y: 0 }, "すぐ手前の行を数えない");
    assert.deepEqual(moved({ seal: state, bar: { x: 220, y: 215, width: 20, height: 20 } }, "seal"), { x: -304, y: 0 }, "すぐ手前の行を数えないときも、ほかの要素を隠さない");
    assert.deepEqual(moved({ badge: state }), { x: -200, y: 0 }, "数えない子は、枠に入れない");
  }
});

test("寄せる向きへずらすのは、移した先と枠の、幅の合計と高さの合計の大きいほうに届く手前までにする", () => {
  const document = file(
    {
      screen: element(0, 0, 300, 300, { frame: { mode: "" }, children: ["card", "bar"] }),
      card: element(30, 0, 60, 50, rectangle()),
      bar: element(80, 110, 170, 90, rectangle()),
      group: element(0, 0, 0, 0, { group: {}, children: ["back", "front"] }),
      back: element(50, -150, 30, 30, rectangle()),
      front: element(80, -380, 30, 30, rectangle()),
    },
    ["screen", "group"],
  );
  assert.deepEqual(inside(document, ["group"], "card"), { group: { x: 0, y: 380 } });
});

test("まとめて移した要素の並びは、崩さないと見えない要素だけを、別に寄せる", () => {
  const sheet = [element(0, 440, 300, 400, rectangle()), element(20, 460, 80, 24, rectangle()), element(40, 780, 220, 40, rectangle())];
  const set = Object.fromEntries(["back", "title", "button"].map((id, index) => [id, sheet[index]!]));
  const moved = (more: { [id: string]: Element }, into = "phone", before?: string) =>
    landed(file({ phone: phone(Object.keys(more)), ...set, ...more }, ["phone", ...Object.keys(set)]), Object.keys(set), into, before).map(([, x, y]) => [x, y]);
  const kept = [[0, 0], [20, 20], [40, 340]];
  const logo = element(20, 20, 40, 24, rectangle());
  assert.deepEqual(moved({ logo }), kept, "元からある要素を隠す");
  assert.deepEqual(moved({ logo, card: element(24, 150, 252, 60, rectangle()) }, "card"), kept, "長方形に合わせると、フレームからはみ出す");
  const tall = { back: element(0, 440, 300, 390, rectangle()), button: element(40, 790, 220, 40, { ...rectangle(), children: ["tag"] }), tag: element(0, 18, 40, 30, rectangle()) };
  const small = file({ phone: phone(["card"]), card: element(24, 156, 252, 60, rectangle()), ...tall }, ["phone", "back", "button"]);
  assert.deepEqual(landed(small, ["back", "button"], "card"), [["back", 0, 2], ["button", 40, 352]], "フレームに合わせるときも、はみ出した子を入れる");
  const low = file({ phone: phone(["card"]), card: element(24, 150, 252, 60, rectangle()), ...tall, back: element(0, 440, 300, 360, rectangle()), button: element(40, 750, 220, 40, rectangle()) }, ["phone", "back", "button"]);
  assert.deepEqual(landed(low, ["back", "button"], "card"), [["back", 0, 38], ["button", 40, 348]], "ずらす途中でフレームに収まらない所は飛ばし、収まる所を候補にする");
  assert.deepEqual(moved({ cover: element(0, 330, 300, 70, rectangle()) }, "phone", "cover"), [[0, 0], [20, 20], [40, 328]], "1 つだけが、手前の要素に隠れる");
  assert.deepEqual(moved({ cover: element(0, 0, 300, 400, rectangle()) }, "phone", "cover"), kept, "どこへ寄せても、手前の要素に隠れる");

  const [buy, all] = [element(0, 0, 100, 40, rectangle()), element(120, 0, 100, 40, rectangle())];
  const cover = element(150, 330, 150, 70, rectangle());
  const grouped = file({ phone: phone(["cover"]), cover, ...set, button: element(40, 780, 0, 0, { group: {}, children: ["buy", "all"] }), buy, all }, ["phone", ...Object.keys(set)]);
  assert.deepEqual(landed(grouped, Object.keys(set), "phone", "cover").map(([, x, y]) => [x, y]), kept, "グループの一部だけが隠れる");

  const pair = file({ phone: phone(["dot"]), dot: element(205, 105, 10, 10, rectangle()), left: element(700, 100, 40, 24, rectangle()), right: element(760, 100, 40, 24, rectangle()) }, ["phone", "left", "right"]);
  assert.deepEqual(landed(pair, ["left", "right"], "phone"), [["left", 168, 100], ["right", 228, 100]], "並びを保ったまま、隠さない所へ");

  const bars = file({ phone: phone(["bar"]), bar: element(0, 340, 300, 60, rectangle()), foot: element(0, 780, 300, 60, rectangle()), head: element(0, 440, 300, 56, rectangle()) }, ["phone", "foot", "head"]);
  assert.deepEqual(landed(bars, ["foot", "head"], "phone", "bar"), [["foot", 0, 324], ["head", 0, -16]], "端が切れても、並びを崩さずに全部が見える所へ");
});

test("隠すか、隠れるかは、移した先のフレームの中に見えている部分だけで比べる", () => {
  const bar = element(0, 340, 300, 60, rectangle());
  const set = (x: number) => ({ title: element(x + 80, 16, 80, 24, rectangle()), photo: element(x, 60, 260, 200, rectangle()), button: element(x, 350, 260, 40, rectangle()) });
  for (const [x, by, name] of [[420, -380, "右から"], [-590, 590, "左から"]] as const) {
    const document = file({ phone: phone(["bar"]), bar, ...set(x) }, ["phone", "title", "photo", "button"]);
    const near = [["title", x + by + 80, 16], ["photo", x + by, 60], ["button", x + by, 350]];
    assert.deepEqual(landed(document, ["title", "photo", "button"], "phone"), near, `${name}、帯の手前へ`);
    assert.deepEqual(landed(document, ["title", "photo", "button"], "phone", "bar"), near, `${name}、帯の後ろへ。ボタンの端を切り取らせるために、遠くへ寄せない`);
  }

  const shelf = file({ phone: phone(["dot", "bar"]), dot: element(200, 100, 10, 10, rectangle()), bar: { ...bar, width: 150 }, photo: element(420, 60, 140, 200, rectangle()), pair: element(420, 350, 0, 0, { group: {}, children: ["near", "far"] }), near: element(0, 0, 80, 30, rectangle()), far: element(400, 0, 40, 30, rectangle()) }, ["phone", "photo", "pair"]);
  assert.deepEqual(landed(shelf, ["photo", "pair"], "phone", "bar"), [["photo", 160, 60], ["pair", 160, 350]], "グループの 1 つが隠れ、残りが切り取られるなら、見えない");

  const tagged = file({ phone: phone(), card: element(400, 100, 200, 40, { ...rectangle(), children: ["tag"] }), tag: element(500, 0, 20, 20, rectangle()), other: element(600, 90, 200, 60, rectangle()) }, ["phone", "card", "other"]);
  assert.deepEqual(landed(tagged, ["card"], "phone"), [["card", 100, 100]], "切り取られて見えない子は、隠れたと数えない");

  const sheet = { back: element(0, 440, 300, 400, rectangle()), button: element(40, 780, 220, 40, { ...rectangle(), children: ["tag"] }), tag: element(0, -30, 20, 20, rectangle()) };
  const under = file({ phone: phone(["cover"]), cover: element(0, 330, 300, 70, rectangle()), ...sheet }, ["phone", "back", "button"]);
  assert.deepEqual(landed(under, ["back", "button"], "phone", "cover"), [["back", 0, 0], ["button", 40, 328]], "子が見えていても、長方形が隠れるなら、見えない");

  const edge = file({ phone: phone(), sliver: element(-350, 100, 355, 24, rectangle()), gone: element(-900, 100, 100, 40, rectangle()) }, ["phone", "sliver", "gone"]);
  assert.deepEqual(landed(edge, ["sliver", "gone"], "phone"), [["sliver", -350, 100], ["gone", 16, 100]], "一緒に移した要素の、端に見えている所を隠さない");
});

const form = (more: { [id: string]: Element } = {}) => {
  const icons = Object.fromEntries([35, 132, 230, 327].map((x) => [`icon${x}`, element(x, 10, 28, 28, rectangle())]));
  return { label: element(16, 76, 100, 20, rectangle()), field: element(16, 100, 358, 44, rectangle()), send: element(16, 720, 358, 48, rectangle()), head: element(0, 0, 390, 56, { ...rectangle(), children: ["name"] }), name: element(155, 20, 80, 24, rectangle()), foot: element(0, 784, 390, 60, { ...rectangle(), children: Object.keys(icons) }), ...icons, ...more };
};
const screenAt = (x: number, y: number, children: string[], height = 844) => element(x, y, 390, height, { frame: { mode: "" }, children });
const inFrame = (document: Contents, ids: string[], before?: string) => {
  const [home, by] = [originOf(document, "home"), inside(document, ids, "home", before)];
  return ids.map((id) => ({ x: originOf(document, id).x - home.x + by[id]!.x, y: originOf(document, id).y - home.y + by[id]!.y }));
};

test("画面の中身を全部、別の画面へ移すと、元からある要素を隠しても、元の画面と同じ所に入る", () => {
  const sides = { 右から: [430, 0], 左から: [-430, 0], 下から: [0, 884], 上から: [0, -884] };
  const contents = { "画面に入りきる": form(), "写真が画面から少しはみ出す": form({ photo: element(16, 160, 390, 200, rectangle()) }) };
  for (const [side, [x, y]] of Object.entries(sides)) {
    for (const [size, set] of Object.entries(contents)) {
      for (const order of [["home", "form"], ["form", "home"]]) {
        const ids = Object.keys(set).filter((id) => !id.startsWith("icon") && id !== "name");
        const document = file({ home: screenAt(0, 0, ["photo0", "bar"]), photo0: element(0, 56, 390, 138, rectangle()), bar: element(0, 0, 390, 56, { ...rectangle(), children: ["menu"] }), menu: element(16, 20, 24, 24, rectangle()), form: screenAt(x!, y!, ids), ...set }, order);
        const places = ids.map((id) => ({ x: set[id as keyof typeof set]!.x, y: set[id as keyof typeof set]!.y }));
        assert.deepEqual(inFrame(document, ids), places, `${side}、${size}、奥は ${order[0]}`);
      }
    }
  }
});

test("見える数が同じなら、全部が切れずに入る所へ寄せる。元からある要素を隠さないためだけに、端を切らない", () => {
  const set = { title: element(155, 16, 80, 24, rectangle()), photo: element(20, 80, 350, 200, rectangle()), button: element(20, 548, 350, 44, rectangle()) };
  const document = file({ home: screenAt(0, 0, ["logo", "bar"], 600), logo: element(60, 100, 60, 24, rectangle()), bar: element(0, 540, 390, 60, rectangle()), form: screenAt(430, 0, Object.keys(set), 600), ...set }, ["home", "form"]);
  assert.deepEqual(inFrame(document, Object.keys(set), "bar"), [{ x: 175, y: 16 }, { x: 40, y: 80 }, { x: 40, y: 548 }], "写真がロゴを隠すだけなら、写真の端を切らない");

  const dots = Object.fromEntries([10, 90, 170].map((x) => [`dot${x}`, element(x, 110, 10, 10, rectangle())]));
  const tagged = file({ phone: phone(Object.keys(dots)), ...dots, card: element(400, 100, 100, 40, { ...rectangle(), children: ["tag"] }), tag: element(100, 0, 40, 20, rectangle()) }, ["phone", "card"]);
  assert.deepEqual(landed(tagged, ["card"], "phone"), [["card", 160, 100]], "はみ出した子の端も切らない");
});

test("並びから外した要素は、並びの中の所に一番近い、隠れない所へ寄せる。一緒に移した要素にも隠れない", () => {
  const bars = { head: element(0, 0, 390, 56, rectangle()), button: element(20, 470, 350, 44, rectangle()), foot: element(0, 540, 390, 60, rectangle()) };
  const stacked = file({ home: screenAt(0, 640, ["bar"], 600), bar: element(0, 540, 390, 60, rectangle()), form: screenAt(0, 0, Object.keys(bars), 600), ...bars }, ["home", "form"]);
  assert.deepEqual(inFrame(stacked, Object.keys(bars), "bar"), [{ x: 0, y: 0 }, { x: 20, y: 470 }, { x: 0, y: 528 }], "下の帯は、画面の上の端ではなく、手前の帯のすぐ上に出る");

  const set = { back: element(0, 0, 390, 600, rectangle()), top: element(0, 0, 390, 56, rectangle()), mark: element(350, 16, 24, 24, rectangle()), photo: element(20, 80, 350, 172, rectangle()), button: element(20, 546, 350, 48, rectangle()) };
  const small = file({ form: screenAt(0, 0, Object.keys(set), 600), ...set, home: element(0, 640, 300, 400, { frame: { mode: "" }, children: null }) }, ["form", "home"]);
  assert.deepEqual(inFrame(small, Object.keys(set))[2], { x: 244, y: 32 }, "印は、一緒に移した手前の写真に隠れない");

  const wide = file({ phone: phone(["glass"]), glass: element(100, 0, 200, 400, rectangle()), left: element(0, 440, 40, 40, rectangle()), right: element(700, 440, 60, 300, rectangle()) }, ["phone", "left", "right"]);
  assert.deepEqual(landed(wide, ["left", "right"], "phone", "glass"), [["left", 0, 100], ["right", 240, 100]], "どこへ寄せても隠れ、並びの中の所がフレームの外なら、フレームの中へ");
});

test("グループと置いた部品は、描かれている所で、見えるかどうかを決める", () => {
  const grouped = (first: Element) => {
    const document = windows({ moved: element(1000, 150, 0, 0, { group: {}, children: ["first", "second"] }), empty: element(900, 0, 0, 0, { group: {} }) });
    return { ...document, elements: { ...document.elements, first, second: element(30, 20, 10, 10, rectangle()) } };
  };
  assert.deepEqual(inside(grouped(element(0, 0, 10, 10, rectangle())), ["moved", "empty"], "screen"), { moved: { x: -740, y: 0 } });
  assert.deepEqual(inside(grouped(element(-800, 0, 10, 10, rectangle())), ["moved"], "screen"), { moved: still }, "中の 1 つが見える");
  assert.deepEqual(landed(grouped(element(-1500, 0, 10, 10, rectangle())), ["moved"], "screen"), [["moved", 1600, 150]], "中の要素が、フレームの左右に離れている");

  const parts = { components: { button: [{ choice: null, root: "root" }] } };
  const document = { ...windows({ button: element(500, 150, 1, 1, { instance: { component: "button", choice: null, texts: null } }) }), ...parts };
  document.elements!.root = element(9, 9, 0, 0, { group: {}, children: ["face"] });
  document.elements!.face = element(0, 0, 80, 30, rectangle());
  assert.deepEqual(inside(document, ["button"], "screen"), { button: { x: -280, y: 0 } });
});

test("複数を移すと、1 個でも見えなくなるときは、位置の関係を保ってまとめて寄せる。入りきらない要素だけは、別に寄せる", () => {
  const near = element(250, 150, 20, 20, rectangle());
  const document = windows({ near, far: element(350, 200, 20, 20, rectangle()), gone: element(-900, 0, 20, 20, rectangle()) });
  assert.deepEqual(inside(document, ["near"], "screen"), { near: still });
  assert.deepEqual(inside(document, ["near", "far"], "screen"), { near: { x: -70, y: 0 }, far: { x: -70, y: 0 } });
  assert.deepEqual(inside(document, ["near", "gone"], "screen"), { near: still, gone: { x: 1000, y: 100 } }, "まとめるとフレームより広い。初めから見えている要素は動かさない");
  const wide = windows({ left: element(500, 150, 20, 20, rectangle()), right: element(690, 150, 20, 20, rectangle()) });
  assert.deepEqual(inside(wide, ["left", "right"], "screen"), { left: { x: -400, y: 0 }, right: { x: -400, y: 0 } }, "まとめるとフレームより広いが、どれも一部は見える");
  document.elements!.near = { ...near, children: ["far"] };
  document.pages![0]!.children!.splice(document.pages![0]!.children!.indexOf("far"), 1);
  assert.deepEqual(inside(document, ["near", "far"], "screen"), { near: still }, "祖先も移す要素は、祖先だけで決める");
});

test("落とす先は、動かす要素を除いた並びで示す", () => {
  const document = nested();
  assert.deepEqual(drop(document, ["photo", "button"], "group", 0.1), { parent: "screen", before: "circle" });
  assert.deepEqual(drop(document, ["photo", "button"], "photo", 0.9), { parent: "screen", before: "circle" });
  assert.deepEqual(drop(document, ["screen"], undefined, 0), { parent: undefined, before: "front" });
});

test("自動配置のフレームの中は、並ぶ順に上から出し、落とした行の前か後に入れる", () => {
  const document = change(nested(), "screen", { frame: { mode: "", layout: layout("vertical", [0, 0, 0, 0], 0) } });
  assert.deepEqual(list(document, "screen", "group"), ["detail", "front", "screen", " shape", " group", "  label", " photo", " button", " circle", " straight", " curved", " drop", " ring", " falling", " rising", " star"]);
  const into = (moving: string, row: string, part: number) => drop(document, [moving], row, part, ["screen"]);
  assert.deepEqual(
    [into("front", "photo", 0.4), into("front", "photo", 0.6), into("front", "star", 0.9), into("front", "screen", 0.9), into("front", "screen", 0.5)],
    [
      { parent: "screen", before: "photo" },
      { parent: "screen", before: "button" },
      { parent: "screen", before: undefined },
      { parent: "screen", before: "shape" },
      { parent: "screen", before: undefined },
    ],
  );
  assert.deepEqual([into("photo", "photo", 0.1), into("photo", "group", 0.9), into("shape", "screen", 0.9)], [
    { parent: "screen", before: "button" },
    { parent: "screen", before: "button" },
    { parent: "screen", before: "group" },
  ], "動かす要素を除いた並び");
  assert.deepEqual(into("front", "screen", 0.1), { parent: undefined, before: "detail" }, "自動配置のフレームの手前");
});

test("落とす所の線と、親の強調は、実際に入る所に出す", () => {
  const document = nested();
  const shown = rows(document, ...ALL);
  const at = (id: string) => shown.findIndex((row) => row.id === id);
  const mark = (id: string, part: number) => {
    const { row, depth, inside } = dropAt(layers(document), shown, new Set(ALL), ["front"], at(id) + part)!;
    return { row, depth, inside };
  };
  assert.deepEqual(mark("label", 0.2), { row: at("label"), depth: 2, inside: false });
  assert.deepEqual(mark("label", 0.8), { row: at("label") + 1, depth: 2, inside: false });
  assert.deepEqual(mark("group", 0.5), { row: at("group"), depth: 2, inside: true });
  assert.deepEqual(mark("group", 0.9), { row: at("group") + 1, depth: 2, inside: false });
});

test("自分の中、子孫の中、ロック中の親の中には落とせない", () => {
  const document = nested();
  assert.equal(drop(document, ["screen"], "screen", 0.5), undefined, "自分の中");
  assert.equal(drop(document, ["front", "screen"], "label", 0.2), undefined, "子孫の中");
  assert.deepEqual(drop(document, ["shape"], "shape", 0.2), { parent: "screen", before: "group" }, "自分の行");
  change(document, "screen", { locked: true });
  assert.equal(drop(document, ["front"], "screen", 0.5), undefined, "ロック中の親");
  assert.equal(drop(document, ["front"], "label", 0.2), undefined, "祖先がロック中");
  assert.deepEqual(drop(document, ["front"], "screen", 0.1), { parent: undefined, before: "detail" }, "ロック中の要素の手前");
});

test("ページの直下のフレームは、一緒に移す要素も、長方形と、長方形の中のグループには落とせない", () => {
  const document = everyKind();
  change(document, "front", { children: ["bunch", "sheet"] });
  document.elements!.bunch = element(0, 0, 0, 0, { group: {}, children: ["dot"] });
  document.elements!.dot = element(0, 0, 5, 5, rectangle());
  document.elements!.sheet = element(0, 0, 40, 40, { frame: { mode: "" }, children: null });
  const into = (ids: string[], id: string) => dropAt(layers(document), rows(document, "front"), new Set(["front"]), ids, rows(document, "front").findIndex((row) => row.id === id) + 0.5)?.parent;
  assert.deepEqual(["front", "bunch", "sheet"].map((id) => into(["screen"], id)), [undefined, undefined, "sheet"], "中のフレームへは入る");
  assert.equal(into(["label", "screen"], "front"), undefined, "一緒に移す要素");
  assert.deepEqual(["front", "bunch"].map((id) => into(["label"], id)), ["front", "bunch"], "フレームでない要素");
  assert.equal(into(["sheet"], "bunch"), "bunch", "ページの直下にないフレーム");
  document.elements!.pile = element(0, 0, 0, 0, { group: {}, children: ["chip"] });
  document.elements!.chip = element(0, 0, 5, 5, rectangle());
  document.pages![0]!.children!.push("pile");
  assert.equal(into(["screen"], "pile"), "pile", "長方形の中にないグループ");
  for (const [name, look] of Object.entries(kinds)) {
    change(document, "front", { rectangle: undefined, ...look });
    assert.deepEqual(["front", "bunch"].map((id) => into(["screen"], id)), [undefined, undefined], name);
    assert.equal(into(["label"], "front"), "front", `${name}へ、フレームでない要素`);
  }
});

test("ドラッグの途中で、行の要素、段、選べるかどうかが変わったことを見分ける", () => {
  const before = rows(nested(), ...ALL);
  assert.equal(sameRows(before, rows(change(nested(), "label", { x: 999, name: "後" }), ...ALL)), true);
  assert.equal(sameRows(before, rows(nested(), "screen")), false);
  assert.equal(sameRows(before.slice(0, -1), before), false);
  assert.equal(sameRows(before, rows(change(nested(), "label", { locked: true }), ...ALL)), false);
  const swapped = nested();
  swapped.pages![0]!.children!.reverse();
  assert.equal(sameRows(rows(nested()), rows(swapped)), false);
  const [first, ...others] = before;
  assert.equal(sameRows(before, [{ ...first!, within: ["other"] }, ...others]), false);
});

const actions = (document: Contents, ...ids: string[]) => actionsOf(layers(document), ids).join(" ");

test("メニューには、選んだ要素に効く操作だけを出す", () => {
  const document = nested();
  for (const id of ["screen", "shape"]) {
    assert.equal(actions(document, id), "rename duplicate group forward hide lock delete", id);
  }
  for (const id of ["label", "dot", "inner"]) {
    assert.equal(actions(document, id), `rename duplicate group ${id === "inner" ? "ungroup register " : ""}hide lock delete`, id);
  }
  assert.equal(actions(document, "photo"), "rename duplicate group forward backward hide lock delete");
  assert.equal(actions(document, "group"), "rename duplicate group ungroup register forward backward hide lock delete");
  assert.equal(actions(document, "star"), "rename duplicate group backward hide lock delete");
  assert.equal(actions(document, "group", "front"), "duplicate group ungroup forward backward hide lock delete");
  assert.equal(actions(document, "rising", "star"), "duplicate group backward hide lock delete", "端に並んだ 2 つ");
  assert.equal(actions(document, "gone"), "");
  assert.equal(actions(document, "gone", "dot"), "rename duplicate group hide lock delete", "もうない要素は数えない");
});

test("コピーは、⌘C を押したときの中身を、順番を待って覚える。貼り付けは、複製と同じく増えた要素を先に選び、変えられなければ選択を戻し、増えた要素が見えていなければページの全体を出す", () => {
  const editor = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(editor.split("\n").filter((line) => /\b(?:partRects\(|copied|NOT_COPIED\)|copyElements\(|pasteElements\(|const reveal|next !== revision|addCopies|send\(revision, as\)|const copy|const paste|chosenCommand)/.test(line)).map((line) => line.trim()), [
    "const reveal = useRef<(whole?: string) => void>(null);",
    "const copied = useRef<string[]>(null);",
    "return { ...rects, ...partRects(laid) };",
    "const addCopies = (ids: string[], send: (revision: QueuedRevision, as: { [id: string]: string }) => Promise<number>) => {",
    "change(whenUnchanged((revision) => send(revision, as), giveUp)).catch(giveUp);",
    "const duplicate = (ids: string[]) => addCopies(ids, (revision, as) => duplicateElements(fileId, revision, as, BESIDE, BESIDE));",
    "const copy = (ids: string[]) => {",
    "copied.current = ids;",
    "const remembered = await copyElements(fileId, revision, ids, await boxesAt(revision));",
    "if (copied.current === ids) copied.current = remembered;",
    "change(send, NOT_COPIED).catch(() => (copied.current = null));",
    "const paste = () => {",
    "if (!copied.current || !page) return false;",
    "const next = await pasteElements(fileId, revision, as, page.id, selected, BESIDE, await boxesAt(revision));",
    "if (next !== revision) edits.whenShown(next, () => reveal.current?.());",
    "addCopies(copied.current, send);",
    "const chosenCommand = elementCommand(command, document);",
    "const step = commanded(chosenCommand, drawnPath.current?.(), pen);",
    'if (chosenCommand === "paste") return paste();',
    "if (!chosenCommand || ids.length === 0) return false;",
    'if (chosenCommand === "copy") copy(ids);',
    "else act(chosenCommand, ids);",
  ], "何も選ばずに ⌘C を押すと、前に覚えたものが消えるか、すぐ後の ⌘V が、コピーを追い越す。直し方: EditorScreen.tsx で、コピーと貼り付けは change を通し、覚えた識別子は、Go が返した、いま覚えている要素に合わせる");
  assert.ok(readFileSync(join(import.meta.dirname, "../canvas/Canvas.tsx"), "utf8").includes("if (view && isOutOfView(outlines, view, host.current!)) stage?.fit();"), "空のページに貼り付けた要素が、見える所の外にあって、何も起きないように見える。直し方: Canvas.tsx の reveal で、増えた要素が 1 つも見えていなければ、ページの全体を出す");
});

test("「共通部品に登録」は、グループを 1 つだけ選び、原本でも原本の中でもなく、中に置いた部品も原本もないときだけ出す", () => {
  const document = nested();
  const offered = (...ids: string[]) => actionsOf(layers(document), ids).includes("register");
  const only = Object.keys(document.elements!).filter((id) => offered(id));
  assert.deepEqual(only, Object.keys(document.elements!).filter((id) => layers(document).get(id)?.element.group), "グループだけ");
  assert.equal(offered("group", "inner"), false, "2 つのグループ");
  const asRoot = (root: string) => {
    const now = { ...document, components: { ...document.components, other: [{ choice: null, root }] } };
    return ["group", "inner"].map((id) => actionsOf(layers(now), [id]).includes("register"));
  };
  change(document, "group", { children: ["label", "inner"] });
  change(document, "detail", { children: [] });
  assert.deepEqual([asRoot("group"), asRoot("inner")], [[false, false], [false, false]], "原本、原本の中のグループ、中に原本があるグループ");
  change(document, "group", { children: ["label"] });
  change(document, "detail", { children: ["inner"] });
  const instance = element(0, 0, 0, 0, { instance: { component: "button", choice: null, texts: null } });
  for (const hidden of [false, true]) {
    Object.assign(document.elements!, { dot: element(0, 0, 0, 0, { group: {}, children: ["deep"] }), deep: { ...instance, hidden } });
    assert.deepEqual(["inner", "dot", "deep", "group"].map((id) => offered(id)), [false, false, false, true], "中の共通部品は、奥にあっても、非表示でも数える");
  }
});

test("「連動を解除」は、置いた部品だけを選んだときに出し、中身がすべて非表示の部品も、一緒に解除する", () => {
  const document = nested();
  const instance = element(0, 0, 0, 0, { instance: { component: "button", choice: null, texts: null } });
  Object.assign(document.elements!, { front: instance, photo: { ...instance }, star: { ...instance, locked: true } });
  const linked = (...ids: string[]) => detachable(layers(document), ids);
  document.elements!.panel!.hidden = true;
  assert.equal(chosenOf(laidOut(document), document.pages![0], piecesOf(document, document.pages![0]), ["front"]).length, 0, "右の欄には出ない");
  assert.deepEqual([linked("front"), linked("photo", "front", "gone")], [["front"], ["photo", "front"]]);
  assert.deepEqual([linked("front", "shape"), linked("group"), linked("star"), linked()], [[], [], [], []]);
  assert.equal(actions(document, "front"), "rename duplicate group detach forward backward hide lock delete");
  assert.equal(actions(document, "front", "shape").includes("detach"), false);
});

test("祖先と子孫を一緒に選んだときのメニューは、キーの操作と同じく、祖先だけを対象にする", () => {
  const document = nested();
  const targets = (...ids: string[]) => menuTargets(layers(document), ids);
  assert.deepEqual(targets("screen", "group", "front"), ["screen", "front"]);
  assert.equal(actions(document, ...targets("detail", "inner")), "rename duplicate group backward hide lock delete", "解除できないグループ");
  assert.deepEqual(ungrouped(layers(document), targets("inner", "dot")), ["dot"], "グループと、その中の要素");
  change(document, "photo", { locked: true });
  assert.deepEqual([targets("photo", "front"), targets("photo")], [["front"], ["photo"]]);
  const screen = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(screen.match(/setMenu\(\{ ids\b[^(]*/g), ["setMenu({ ids: menuTargets"], "直し方: 選んだ要素のメニューには、menuTargets で祖先だけに絞ったものを渡す");
});

test("メニューとキーは、同じ要素を対象にする。中身がすべて非表示の部品とグループ、まだ文書が届いていない複製も入れ、選べなくなった要素は入れない", () => {
  const document = nested();
  Object.assign(document.elements!, { front: element(0, 0, 0, 0, { instance: { component: "button", choice: null, texts: null } }) });
  change(document, "panel", { hidden: true });
  change(document, "photo", { locked: true });
  for (const id of document.elements!.inner!.children!) change(document, id, { hidden: true });
  assert.deepEqual(chosenOf(laidOut(document), document.pages![0], piecesOf(document, document.pages![0]), ["front"]), [], "部品は、キャンバスに出ない");
  const ids = ["front", "inner", "shape", "photo", "copy"];
  assert.deepEqual([targetsIn(layers(document), ids), menuTargets(layers(document), ids)], [ids.filter((id) => id !== "photo"), ids.filter((id) => id !== "photo")]);
  assert.deepEqual([targetsIn(layers(document), ["photo"]), menuTargets(layers(document), ["photo"])], [[], ["photo"]], "ロック中の要素だけなら、キーは何もせず、メニューはロックの解除を出す");
});

const withOriginal = () => {
  const document = nested();
  document.pages![0]!.children!.push("root");
  change(document, "panel", { children: ["caption", "tile"] });
  document.elements!.tile = element(0, 0, 40, 30, rectangle());
  return document;
};

test("ロック中か非表示の原本を開いて、選んだ形になっても、キー、キャンバスのドラッグ、右の欄の値は、原本に効かない", () => {
  for (const id of ["root", "detail"]) {
    for (const state of [{ locked: true }, { hidden: true }]) {
      const document = withOriginal();
      document.pages![0]!.children!.pop();
      change(document, "detail", { children: ["inner", "root"], x: 0, y: 500 });
      change(document, "root", { x: 10, y: 10 });
      const now = laidOut(change(document, id, state));
      const pieces = piecesOf(now, now.pages![0]);
      const name = `${id} ${JSON.stringify(state)}`;
      assert.deepEqual([marked(layers(now), ["root"]), targetsIn(layers(now), ["root"])], [["root"], []], name);
      assert.deepEqual([chosenOf(now, now.pages![0], pieces, ["root"]), outlinesOf(now, pieces, ["root"], true)], [[], []], name);
      const pressed = pressAt("select", { x: 15, y: 515 }, pieces, ["root"], false, undefined, 1);
      assert.ok(pressed.kind === "area" || !pressed.ids.includes("root"), name);
      const press = pressAt("select", { x: 425, y: 125 }, pieces, ["root"], true, undefined, 1);
      const moved = release(dragTo(press, { x: 445, y: 145 }, 1), 1, now, pieces);
      assert.deepEqual(Object.keys((moved as { rects: object }).rects), ["front"], name);
    }
  }
});

test("原本も、中身をすべて隠した原本も、一覧に並び、ほかのグループと同じに開け、隠し、ロックし、メニューから戻せる", () => {
  assert.deepEqual(list(withOriginal(), "root", "panel").slice(0, 4), ["root", " panel", "  tile", "  caption"]);
  assert.equal(actions(withOriginal(), "root"), "rename duplicate group backward hide lock delete");
  const document = change(withOriginal(), "panel", { hidden: true });
  assert.deepEqual([actions(document, "root"), actions(document, "panel")], ["rename duplicate group backward hide lock delete", "show"]);
  for (const [state, fix] of [[{ hidden: true }, "show"], [{ locked: true }, "unlock"]] as const) assert.equal(actions(change(withOriginal(), "root", state), "root"), fix);
});

test("原本のグループは解除しない。原本だけなら「グループを解除」を出さず、ほかのグループと一緒なら、ほかのグループだけを解除して、原本は選んだままにする", () => {
  const listed = layers(withOriginal());
  assert.deepEqual([["root"], ["root", "front"], ["root", "inner"]].map((ids) => actionsOf(listed, ids).includes("ungroup")), [false, false, true]);
  assert.deepEqual(ungrouped(listed, ["root", "inner"]), ["root", "dot"]);
  assert.deepEqual(readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").match(/const others = ids\.filter.*\n.*\n.*|.*ungroupElements\(file.*/g)?.map((lines) => lines.split("\n").map((line) => line.trim())), [
    ["const others = ids.filter((id) => layers.get(id)?.original === undefined);", "if (others.length === 0) return;", "const inside = ungrouped(layers, ids, made);"],
    ["change(async (revision) => ungroupElements(fileId, revision, others, await laidAt(revision)), NOT_UNGROUPED).catch(() => setSelected(selectionBefore(inside, selected)));"],
  ], "⇧⌘G も、原本だけなら何もしない");
});

test("置いた部品、原本、どちらかを含む要素を運ぶときは、原本の中に、入る所の線を出さない。ほかの要素なら出す", () => {
  const document = withOriginal();
  document.elements!.other = element(700, 0, 0, 0, { group: {}, children: ["mark"] });
  document.elements!.mark = element(0, 0, 5, 5, rectangle());
  document.pages![0]!.children!.push("other");
  document.components!.other = [{ choice: null, root: "other" }];
  const opened = [...ALL, "root", "panel", "other"];
  const into = (moving: string[], row: string, part: number) => drop(document, moving, row, part, opened)?.parent;
  for (const moving of [["button"], ["screen"], ["other"], ["front", "button"]]) {
    assert.deepEqual([into(moving, "root", 0.5), into(moving, "panel", 0.5), into(moving, "tile", 0.1), into(moving, "tile", 0.5)], Array(4).fill(undefined), moving.join());
    assert.ok(drop(document, moving, "root", 0.1, opened), "原本のすぐ上は、原本の外");
  }
  assert.deepEqual([into(["front"], "root", 0.5), into(["front"], "panel", 0.5), into(["front"], "tile", 0.5)], ["root", "panel", "tile"]);
});

test("非表示かロック中の要素のメニューには、元に戻す操作だけを出す", () => {
  const only = (state: Partial<Element>): Action[] => actionsOf(layers(change(nested(), "screen", state)), ["screen"]);
  assert.deepEqual([only({ hidden: true }), only({ locked: true }), only({ hidden: true, locked: true })], [["show"], ["unlock"], ["unlock"]]);
  assert.equal(actions(change(nested(), "screen", { locked: true }), "label"), "");
});

test("グループを解除したら、中の要素を選ぶ。一緒に選んでいた要素は残す", () => {
  assert.deepEqual(ungrouped(layers(nested()), ["group", "front", "inner", "gone"]), ["label", "front", "dot", "gone"]);
});

const shown = (layers: Layers) => ({ page: "page", layers });

test("グループが文書に戻ったら、選んでいた中の要素の代わりに、グループを選ぶ", () => {
  const grouped = layers(nested());
  const without = new Map([...grouped].filter(([id]) => id !== "inner"));
  const selected = ["dot", "front", "gone"];
  assert.deepEqual(regrouped(shown(without), shown(grouped), selected), ["inner", "front", "gone"]);
  assert.equal(regrouped(shown(grouped), shown(grouped), selected), selected, "前からあるグループ");
  assert.equal(regrouped(shown(new Map([...grouped].filter(([id]) => id !== "detail"))), shown(grouped), selected), selected, "戻ったのがフレーム");
});

test("別のページへ移って、グループの中の要素を選んだら、グループではなく、その要素を選んだままにする", () => {
  const document = nested();
  const parts = { id: "parts", name: "部品", mode: "", children: ["used"] };
  document.pages!.push(parts);
  document.elements!.used = element(0, 0, 0, 0, { group: {}, children: ["first", "again"] });
  Object.assign(document.elements!, { first: element(0, 0, 5, 5, { instance: { component: "a" } }), again: element(9, 0, 5, 5, { instance: { component: "a" } }) });
  const [before, after] = [document.pages![0]!, parts].map((page) => ({ page: page.id, layers: layersOf(document, page) }));
  const selected = ["first", "again"];
  assert.equal(regrouped(before!, after!, selected), selected, "選んでいない要素ごと、グループを選ぶ。直し方: regrouped は、前と違うページなら、何も選び直さない");

  const editor = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(editor.match(/.*\{ page: .*, layers \}.*/g)?.map((line) => line.trim()), [
    "const [shown, setShown] = useState({ page: page?.id, layers });",
    "const next = { page: page?.id, layers };",
  ], "直し方: EditorScreen.tsx で、一覧と一緒に、いま出しているページを regrouped に渡す");
});

test("グループにした後、文書に届く前に解除しても、中の要素を選び、続けてグループにできる", () => {
  const made = new Map([["new", ["label", "dot"]], ["inner", ["dot"]], ["group", ["gone"]]]);
  assert.deepEqual(ungrouped(layers(nested()), ["new", "front", "group"], made), ["label", "dot", "front", "label"], "直し方: ungrouped は、文書にまだないグループの中身を made から決める");

  const grouped = layers(nested());
  const selected = ["dot", "front"];
  assert.equal(regrouped(shown(new Map([...grouped].filter(([id]) => id !== "inner"))), shown(grouped), selected, made), selected, "解除した後に、解除する前の文書が届くと、選択が外れる。直し方: regrouped は、made にあるグループを選び直さない");

  const editor = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(editor.match(/.*(?:\bmade\b|flushSync\(\(\) => setSelected).*/g)?.map((line) => line.trim()), [
    "const [made] = useState(() => new Map<string, string[]>());",
    "setWorking((now) => ({ ...now, selected: regrouped(shown, next, now.selected, made) }));",
    "useEffect(() => forgetArrived(made, layers), [made, layers]);",
    "flushSync(() => setSelected(copies));",
    "made.set(as, ids);",
    "flushSync(() => setSelected(grouped));",
    "const inside = ungrouped(layers, ids, made);",
    "flushSync(() => setSelected(inside));",
    "flushSync(() => setSelected(placed));",
    "flushSync(() => setSelected(placed));",
    "flushSync(() => setSelected(placed));",
    "made.clear();",
  ], "まだ届いていない文書から次の選択を決めると、選択が外れる。直し方: EditorScreen.tsx で、グループにした要素を made に覚え、ungrouped と regrouped に渡し、届いたら forgetArrived で忘れる");
});

test("届いたグループの中身は忘れ、グループがなくなった後に、外へ出してあった要素を選ばない", () => {
  const made = new Map([["inner", ["label", "dot"]], ["new", ["front"]]]);
  forgetArrived(made, layers(nested()));
  const gone = {
    "label を外へ出し、グループを dot ごと消した": change(nested(), "detail", { children: [] }),
    "AI が label を外へ出し、グループを解除した": change(nested(), "detail", { children: ["dot"] }),
  };
  for (const [scene, document] of Object.entries(gone)) assert.deepEqual(ungrouped(layers(document), ["inner"], made), ["inner"], `${scene}: 続く delete が、選んでいない要素を消す。直し方: forgetArrived で、文書に届いたグループを made から消す`);
  assert.deepEqual(ungrouped(layers(nested()), ["new"], made), ["front"], "まだ届いていないグループの中身は忘れない");
});

test("選択に選べない要素が残っていても、ドラッグの線と結果は、動く要素だけで決まる", () => {
  for (const state of [{ hidden: true }, { locked: true }]) {
    const document = change(nested(), "photo", state);
    const moving = picked(layers(document), ["photo", "button"], "button", false);
    assert.deepEqual(moving, ["button"], "直し方: 一覧で動かす要素は、frontend/editor/panels/layers.ts の picked で、いま動かせるものだけに絞る");
    assert.deepEqual(drop(document, moving, "photo", 0.9), { parent: "screen", before: "photo" });
    assert.deepEqual(picked(layers(document), ["photo", "button"], "shape", true), ["button", "shape"]);
    assert.deepEqual(picked(layers(document), ["photo", "button"], "shape", false), ["shape"]);
  }
});

test("落とす所は、カーソルの下の行にし、一覧の外では、見えている端の行の間にする", () => {
  const box = { top: 100, height: 136 };
  assert.deepEqual([heightIn(box, 0, 151), heightIn(box, 68, 151)], [1.5, 3.5], "カーソルを動かさずに 2 行分スクロールした");
  assert.deepEqual([heightIn(box, 136, 40), heightIn(box, 136, 900)], [4, 8]);
  assert.deepEqual([heightIn(box, 50, 40), heightIn(box, 50, 900)], [1, 5], "一覧の外では、行の間だけにし、行の中には入れない");
  assert.equal(heightIn({ top: 100, height: 135.6 }, 204, 900), 10, "端数のある高さで下端まで動かした一覧の下は、最後の行より下");
});

test("落とす所の線は、一覧の見えている範囲に出す", () => {
  assert.deepEqual([lineIn(136, 0, 0), lineIn(136, 0, 2), lineIn(136, 40, 1), lineIn(136, 40, 6)], [0, 66, 40, 174]);
});

test("ドラッグの途中は、選んだ要素の親を開かない", () => {
  const opened = new Set(["screen"]);
  assert.equal(opening(opened, ["group"], true), opened);
  assert.deepEqual(opening(opened, ["group"], false), new Set(["screen", "group"]));
});

test("行のドラッグは、画面の上で 4 ポイント動いたら始める", () => {
  const press = { id: "photo", ids: ["photo"], from: 200, at: 3, moved: false, rows: [] };
  assert.deepEqual(pulled(press, 203, 3.1), { ...press, at: 3.1 });
  assert.deepEqual(pulled(press, 201, 5), { ...press, at: 5 }, "押したまま一覧がスクロールした");
  assert.deepEqual([pulled(press, 204, 3.2).moved, pulled(press, 196, 2.8).moved], [true, true]);
  assert.equal(pulled({ ...press, moved: true }, 200, 3).moved, true, "動き始めた後に戻した");
});

test("レイヤーは、押してからの動きが届いていなくても、離した所へ移す", () => {
  const list = readFileSync(join(import.meta.dirname, "LayerList.tsx"), "utf8");
  assert.deepEqual(
    list.match(/^ .*(?:\bfollow\(|\bdropAt\(|= press && pulled\(|onSelect\(next).*$/gm)?.map((line) => line.trim()),
    [
      "const drop = moving ? dropAt(layers, rows, opened, press.ids, press.at) : undefined;",
      "const next = press && pulled(press, clientY, heightOf(clientY));",
      "onSelect(next.ids);",
      "const next = follow(event);",
      "const next = follow(event);",
      "const to = next?.moved && dropAt(layers, rows, opened, next.ids, next.at);",
    ],
    "画面の処理が止まると、押してからの動きは、離した後に届く。直し方: frontend/editor/panels/LayerList.tsx の finish で、離した位置を follow に渡し、返った moved と at で、移すかと、移す所を決める",
  );
});

test("ドラッグの途中で行の並びが変わるか、モーダルが出ると、ドラッグをやめる", () => {
  const shown = rows(nested(), ...ALL);
  const press = { id: "photo", ids: ["photo"], from: 200, at: 3, moved: true, rows: shown };
  assert.equal(dragOn(press, rows(change(nested(), "label", { name: "後" }), ...ALL), false), press);
  assert.deepEqual([dragOn(press, rows(nested(), "screen"), false), dragOn(press, shown, true), dragOn(undefined, shown, false)], [undefined, undefined, undefined]);
});

test("行を押しただけなら、並びが変わっても、押した行をつかんだままにする", () => {
  const press = { id: "photo", ids: ["photo"], from: 200, at: 3, moved: false, rows: rows(nested(), "screen") };
  const shown = rows(nested(), ...ALL);
  const held = dragOn(press, shown, false);
  assert.deepEqual(held, { ...press, rows: shown });
  assert.equal(dragOn(held, shown, false), held);
  assert.deepEqual([dragOn(press, rows(nested()), false), dragOn(press, shown, true)], [undefined, undefined], "押した行がなくなった、モーダルが出た");
  assert.equal(dragOn(press, rows(change(nested(), "photo", { locked: true }), ...ALL), false), undefined, "押した行を選べなくなった");
  assert.equal(dragOn({ ...press, ids: ["photo", "button"] }, rows(change(nested(), "button", { hidden: true }), ...ALL), false), undefined, "一緒に選んだ行を選べなくなった");
});

test("押してから行の並びが変わっても、選ぶのも、右クリックのメニューも、押した行にする", () => {
  assert.equal(clickedRow({ pressed: "photo" }), "photo", "離した所が、押した行ではない");
  assert.equal(menuRow({ pressed: "photo", under: "button" }), "photo", "メニューが出るときには、隣の行がカーソルの下にある");
  assert.deepEqual([clickedRow({ under: "button" }), menuRow({ under: "button" })], ["button", "button"], "キーボードや読み上げで押した");
  assert.equal(clickedRow({ pressed: "photo", under: "button" }), "button", "押したボタンが分かる");
  assert.deepEqual([clickedRow({}), menuRow({})], [undefined, undefined], "行のない所");
});

test("カーソルに付ける行は、つかんだ 1 行にし、複数なら個数を名前の前に出す", () => {
  const document = layers(change(nested(), "label", { name: "見出し" }));
  const name = (...ids: string[]) => heldRow(document, { id: "label", ids, from: 0, at: 0, moved: true, rows: [] }).element.name;
  assert.deepEqual([name("label"), name("shape", "label", "front")], ["見出し", "3 個: 見出し"]);
});

test("ドラッグの終わりのクリックだけを無視し、キーボードで押したときは受ける", () => {
  const mouse = { detail: 1 };
  const keyboard = { detail: 0 };
  assert.deepEqual([endsDrag(true, mouse), endsDrag(true, keyboard), endsDrag(false, mouse), endsDrag(false, keyboard)], [true, false, false, false]);
});

test("一覧を作れない文書でも、画面を止めない", () => {
  const document = file({ screen: element(0, 0, 10, 10, { frame: { mode: "" }, children: ["screen"] }) }, ["screen"]);
  assert.equal(layers(document).size, 0);
});
