import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { valueOf } from "../panels/sections.ts";
import { asOriginal, color, combined, corner, drop, element, everyKind, file, picture, rectangle, stroke } from "./sample.ts";
import { chosenOf, CORNERS, elementAt, enclosed, movedBy, outermost, outlinesOf, pathAt, piecesOf, targetsOf, uncovered, unitsIn } from "./selection.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const at = (document: Contents, x: number, y: number) => elementAt(pieces(document), { x, y }, 1);
const inside = (document: Contents, x: number, y: number, width: number, height: number) =>
  enclosed(pieces(document), { x, y, width, height }, unitsIn(pieces(document), []));
const outlines = (document: Contents, ...ids: string[]) => outlinesOf(document, pieces(document), ids, true);

test("押した所で一番手前にある要素を選ぶ。フレームの中の要素も、どの種類でも選べる", () => {
  const document = everyKind();
  assert.deepEqual(
    [at(document, 120, 120), at(document, 220, 115), at(document, 260, 260), at(document, 180, 210), at(document, 105, 105), at(document, 420, 120)],
    ["shape", "label", "photo", "button", "screen", "front"],
  );
  assert.deepEqual([at(document, 100, 100), at(document, 299.9, 299.9), at(document, 300, 200), at(document, 99.9, 200)], ["screen", "photo", undefined, undefined]);
});

test("重なった要素は、手前を選ぶ", () => {
  const document = file({ back: element(0, 0, 100, 100, rectangle()), front: element(50, 50, 100, 100, rectangle()) }, ["back", "front"]);
  assert.deepEqual([at(document, 10, 10), at(document, 60, 60), at(document, 149, 149)], ["back", "front", "front"]);
});

test("非表示の要素と、自分か祖先がロック中の要素は選べず、後ろの要素を選ぶ", () => {
  for (const state of [{ hidden: true }, { locked: true }]) {
    const document = everyKind();
    document.elements!.shape = { ...document.elements!.shape!, ...state };
    document.elements!.group = { ...document.elements!.group!, ...state };
    assert.deepEqual([at(document, 120, 120), at(document, 220, 115)], ["screen", "screen"], JSON.stringify(state));

    document.elements!.screen = { ...document.elements!.screen!, ...state };
    assert.deepEqual([at(document, 105, 105), at(document, 260, 260)], [undefined, undefined], JSON.stringify(state));
    assert.deepEqual(inside(document, 0, 0, 1000, 1000), ["front"], JSON.stringify(state));
  }
});

test("親のフレームに切り取られた部分は選べない", () => {
  const document = everyKind();
  assert.deepEqual([at(document, 299, 260), at(document, 301, 260), at(document, 260, 320)], ["photo", undefined, undefined]);
  const frame = (size: number, children: string[]) => element(0, 0, size, size, { frame: { mode: "" }, children });
  const nested = file({ outer: frame(50, ["inner"]), inner: frame(100, ["shape"]), shape: element(0, 0, 100, 100, rectangle()) }, ["outer"]);
  assert.deepEqual([at(nested, 49, 10), at(nested, 51, 10)], ["shape", undefined], "外側のフレームに切り取られた部分");
});

test("長方形の中の要素は、はみ出した所でも選べる。長方形がロック中か非表示なら選べない", () => {
  const holding = (state: Partial<Element> = {}) =>
    file(
      {
        back: element(0, 0, 300, 100, { image: picture(300, 100) }),
        card: element(0, 0, 100, 100, { ...rectangle(), children: ["spilled"], ...state }),
        spilled: element(80, 10, 60, 20, rectangle()),
      },
      ["back", "card"],
    );
  assert.deepEqual([at(holding(), 90, 20), at(holding(), 130, 20), at(holding(), 130, 50)], ["spilled", "spilled", "back"]);
  assert.deepEqual(inside(holding(), 0, 0, 150, 100), ["card"], "長方形が入ったら、中の要素は選ばない");
  assert.deepEqual(inside(holding(), 70, 0, 80, 100), ["spilled"]);
  for (const state of [{ hidden: true }, { locked: true }]) assert.deepEqual([at(holding(state), 90, 20), at(holding(state), 130, 20)], ["back", "back"], JSON.stringify(state));
});

test("直線は、画面の上で線から 4 ポイント以内か、線の太さの中で選べる", () => {
  const line = (width: number, height: number, rising: boolean, thick: number) =>
    file({ line: element(100, 100, width, height, { line: { stroke: { ...stroke, width: thick }, opacity: 100, rising } }) }, ["line"]);
  const hits = (document: Contents, points: [number, number][], zoom = 1) => points.map(([x, y]) => elementAt(pieces(document), { x, y }, zoom) === "line");

  assert.deepEqual(hits(line(80, 80, false, 1), [[140, 140], [140, 144], [140, 147], [101, 179], [98, 98], [96, 96]]), [true, true, false, false, true, false]);
  assert.deepEqual(hits(line(80, 80, true, 1), [[140, 140], [101, 179], [101, 101]]), [true, true, false]);
  assert.deepEqual(hits(line(80, 0, false, 1), [[140, 104], [140, 105], [183, 100], [185, 100]]), [true, false, true, false], "水平");
  assert.deepEqual(hits(line(0, 80, false, 1), [[96, 140], [95, 140]]), [true, false], "垂直");
  assert.deepEqual(hits(line(0, 0, false, 1), [[100, 100], [103, 100], [105, 100]]), [true, true, false], "長さ 0");
  assert.deepEqual([hits(line(80, 0, false, 1), [[140, 107]], 0.5), hits(line(80, 0, false, 1), [[140, 103]], 2)], [[true], [false]], "倍率");
  assert.deepEqual(hits(line(80, 0, false, 40), [[140, 119], [140, 121], [190, 100]]), [true, false, false], "太い線");
});

test("塗りのない開いたパスは、画面の上で線から 4 ポイント以内か、線の太さの中で選べる。内側では選べない", () => {
  const points = [corner(0, 0), corner(60, 0), { ...corner(60, 60), before: { x: 100, y: 30 } }];
  const opened = (thick: number, more: object = {}) =>
    file({ path: element(100, 100, 100, 60, { path: { stroke: { ...stroke, width: thick }, opacity: 100, points: points.map((at) => ({ ...at })), closed: false, ...more } }) }, ["path"]);
  const hits = (document: Contents, places: [number, number][], zoom = 1) => places.map(([x, y]) => elementAt(pieces(document), { x, y }, zoom) === "path");
  const inner: [number, number] = [170, 25 + 100];
  assert.deepEqual(hits(opened(1), [[150, 100], [150, 104], [150, 105], [97, 100], [95, 100], inner]), [true, true, false, true, false, false]);
  assert.deepEqual(hits(opened(20), [[150, 109], [150, 111], [97, 100], [95, 100], inner]), [true, false, true, false, false]);
  assert.deepEqual([hits(opened(1), [[150, 107]], 0.5), hits(opened(1), [[150, 103]], 2)], [[true], [false]], "倍率");
  assert.deepEqual(hits(opened(1, { fill: { direct: color(1) } }), [inner, [150, 104]]), [true, true], "塗りがある");
  assert.deepEqual(hits(opened(1, { closed: true }), [inner, [150, 97]]), [true, false], "閉じている");

  const flat = (width: number, height: number) => file({ path: element(100, 100, width, height, { path: { stroke, opacity: 100, points: [corner(0, 0), corner(width, height)], closed: false } }) }, ["path"]);
  assert.deepEqual(hits(flat(80, 0), [[140, 104], [140, 105], [183, 100], [185, 100]]), [true, false, true, false], "水平");
  assert.deepEqual(hits(flat(0, 80), [[96, 140], [95, 140]]), [true, false], "垂直");
  assert.deepEqual(hits(flat(0, 0), [[100, 100], [103, 100], [105, 100]]), [true, true, false], "長さ 0");
});

test("合わせた形は、塗った所と線の上で選べ、穴の中では選べない。範囲は、穴の中だけを囲んでも選ばない", () => {
  const placed = (more: object = {}) => file({ under: element(0, 0, 300, 300, rectangle()), ring: element(100, 100, 120, 60, { combined: { ...combined, ...more } }) }, ["under", "ring"]);
  const found = (document: Contents, ...places: [number, number][]) => places.map(([x, y]) => at(document, x, y));
  assert.deepEqual(found(placed(), [105, 102], [125, 112], [160, 130], [99, 130]), ["ring", "under", "ring", "under"]);
  const lined = placed({ stroke: { ...stroke, width: 4 } });
  assert.deepEqual(found(lined, [111, 112], [125, 112], [99, 130], [97, 130]), ["ring", "under", "ring", "under"], "線");
  assert.deepEqual([inside(placed(), 111, 106, 28, 13), inside(placed(), 99, 99, 122, 62)], [[], ["ring"]], "範囲");
  const [moved] = [movedBy(pieces(placed())[1]!.node, { dx: 5, dy: 7 })];
  assert.deepEqual(moved.type === "combined" && moved.contours.map(({ points }) => [points[0]!.x, points[0]!.y]), [[105, 107], [115, 112]]);
});

test("水平と垂直のパスも、範囲で選べる。フレームで切り取られて見えないパスは選ばない", () => {
  const flat = (x: number, y: number, width: number, height: number) => element(x, y, width, height, { path: { stroke, opacity: 100, points: [corner(0, 0), corner(width, height)], closed: false } });
  const document = file(
    { flat: flat(10, 10, 80, 0), upright: flat(10, 20, 0, 80), screen: element(200, 0, 50, 50, { frame: { mode: "" }, children: ["out"] }), out: flat(100, 10, 30, 0) },
    ["flat", "upright", "screen"],
  );
  assert.deepEqual(inside(document, 0, 0, 100, 110), ["flat", "upright"]);
  assert.deepEqual(inside(document, 280, 0, 100, 100), []);
});

test("水平と垂直の直線も、範囲で選べる。フレームで切り取られて見えない直線は選ばない", () => {
  const line = (x: number, y: number, width: number, height: number) => element(x, y, width, height, { line: { stroke, opacity: 100, rising: false } });
  const document = file(
    { flat: line(10, 10, 80, 0), upright: line(10, 20, 0, 80), screen: element(200, 0, 50, 50, { frame: { mode: "" }, children: ["out"] }), out: line(100, 10, 30, 0) },
    ["flat", "upright", "screen"],
  );
  assert.deepEqual(inside(document, 0, 0, 100, 110), ["flat", "upright"]);
  assert.deepEqual(inside(document, 0, 0, 50, 110), ["upright"]);
  assert.deepEqual(inside(document, 280, 0, 100, 100), []);
});

test("フレームの端に接しただけの直線は、範囲で選ばない。端の上に置いた水平と垂直の直線は選ぶ", () => {
  const chosen = (x: number, y: number, width: number, height: number) => {
    const line = element(x, y, width, height, { line: { stroke, opacity: 100, rising: false } });
    return inside(file({ screen: element(100, 100, 50, 50, { frame: { mode: "" }, children: ["line"] }), line }, ["screen"]), 90, 90, 200, 55);
  };
  assert.deepEqual([chosen(50, 10, 30, 0), chosen(50, 10, 30, 20), chosen(-30, 10, 30, 20), chosen(10, -20, 0, 20), chosen(60, 10, 0, 20)], [[], [], [], [], []]);
  assert.deepEqual([chosen(10, 0, 30, 0), chosen(50, 10, 0, 20)], [["line"], ["line"]]);
});

test("範囲で選ぶのは、見えている部分がすべて入った要素にする。フレームが入ったら、中の要素は選ばない", () => {
  const document = everyKind();
  assert.deepEqual(inside(document, 90, 90, 100, 100), ["shape"], "フレームは一部だけ");
  assert.deepEqual(inside(document, 90, 90, 75, 75), ["shape"]);
  assert.deepEqual(inside(document, 90, 90, 60, 75), [], "触れただけ");
  assert.deepEqual(inside(document, 240, 240, 60, 60), ["photo"], "切り取られて見えない部分は数えない");
  assert.deepEqual(inside(document, 90, 90, 210, 210), ["screen"]);
  assert.deepEqual(inside(document, 90, 90, 400, 400), ["screen", "front"]);
});

test("見えない要素は、範囲で選ばない", () => {
  const document = file(
    {
      screen: element(0, 0, 100, 100, { frame: { mode: "" }, children: ["outside"] }),
      outside: element(200, 0, 10, 10, rectangle()),
      thin: element(200, 200, 0, 10, rectangle()),
    },
    ["screen", "thin"],
  );
  assert.deepEqual(inside(document, 150, -50, 500, 500), []);
});

test("置いた共通部品は、部品 1 つとして選び、枠は描かれている大きさにする", () => {
  const document = everyKind();
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 80, height: 30, handles: [] }]);

  document.elements!.root = element(0, 0, 1, 1, { group: {}, children: ["caption", "icon"] });
  document.elements!.icon = element(0, 0, 10, 10, { image: picture(10, 10) });
  assert.deepEqual([at(document, 180, 210), at(document, 112, 202), at(document, 150, 210)], ["button", "button", "screen"]);
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 100, height: 25, handles: [] }]);
  assert.deepEqual(inside(document, 105, 195, 90, 40), [], "一部だけ入った");
  assert.deepEqual(inside(document, 105, 195, 110, 40), ["button"]);
  assert.deepEqual(outlines(document, "label").map(({ handles }) => handles), [CORNERS]);
});

test("枠の大きさは、位置に小数があっても、文書の値と同じになる", () => {
  const sized = Object.keys(everyKind().elements!).filter((id) => !["button", "root", "panel", "caption"].includes(id));
  const lengths = [0, 0.1, 100 / 3, 45.3, 100.1, 390];
  const rounded = (length: number) => Math.round(length * 1e3) / 1e3;
  for (const place of [-20.7, 0.1, 10.5, 120, 1234.56]) {
    for (const [i, width] of lengths.entries()) {
      const document = everyKind();
      const height = lengths.at(-1 - i)!;
      for (const id of sized) Object.assign(document.elements![id]!, { x: place, y: place, width, height });
      const { node } = pieces(document).find(({ node }) => node.id === "group")!;
      assert.deepEqual(
        [node.width, node.height],
        [width, height],
        `X と Y が ${place} の要素を囲む枠が、丸める前に「${node.width} × ${node.height}」で、文書の値「${width} × ${height}」とそろわない。` +
          "直し方: frontend/render/scene.ts の around で、位置どうしを先に引いてから、大きさを足す（rect.x - x + rect.width）。位置に大きさを足してから引くと、計算の誤差が残る",
      );
      const texts = (rects: { id: string; width: number; height: number }[]) => rects.map((rect) => `${rect.id} ${rect.width} × ${rect.height}`);
      const label = texts(outlines(document, ...sized, "none"));
      const chosen = chosenOf(document, document.pages![0], pieces(document), sized);
      const fields = texts(chosen.map((element) => ({ id: element.id, width: valueOf(element, "width"), height: valueOf(element, "height") })));
      const typed = sized.map((id) => `${id} ${rounded(width)} × ${rounded(height)}`);
      assert.deepEqual(
        { label, fields },
        { label: typed, fields: typed },
        `X と Y が ${place} のとき、枠の下は「${label.join("、")}」、右の欄は「${fields.join("、")}」で、小数第 3 位に丸めた文書の値「${rounded(width)} × ${rounded(height)}」とそろわない。` +
          "直し方: 枠の下は frontend/editor/tools/selection.ts の outlinesOf、右の欄は chosenOf と frontend/editor/panels/sections.ts の valueOf で出す。どちらも、文書の値を selection.ts の neat で 1 回だけ丸める",
      );
    }
  }
});

test("祖先も選んでいる要素は、祖先だけを対象にする。グループを挟んでも同じにする", () => {
  assert.deepEqual(outermost(pieces(everyKind()), ["label", "front", "screen", "shape"]), ["screen", "front"]);
  assert.deepEqual(outermost(pieces(everyKind()), ["label", "shape"]), ["shape", "label"]);
});

const nestedGroups = () =>
  file(
    {
      outer: element(10, 20, 999, 999, { group: {}, children: ["shape", "inner", "screen"] }),
      shape: element(-5.5, 0, 10, 10, rectangle()),
      inner: element(100, 0, 0, 0, { group: {}, children: ["fixed", "ghost"] }),
      fixed: element(0, 0, 30, 40, { ...rectangle(), locked: true }),
      ghost: element(0, 0, 500, 500, { ...rectangle(), hidden: true }),
      screen: element(0, 50, 20, 20, { frame: { mode: "" }, children: ["large"] }),
      large: element(0, 0, 900, 900, rectangle()),
      empty: element(7, 8, 99, 99, { group: {} }),
    },
    ["outer", "empty"],
  );

test("選んだグループの枠は、中の見えている要素を囲む。見えている要素がなければ、グループの位置に大きさ 0 で出す", () => {
  assert.deepEqual(outlines(nestedGroups(), "outer", "inner", "empty"), [
    { id: "outer", x: 4.5, y: 20, width: 135.5, height: 70, handles: [] },
    { id: "inner", x: 110, y: 20, width: 30, height: 40, handles: [] },
    { id: "empty", x: 7, y: 8, width: 0, height: 0, handles: [] },
  ]);

  const card = { ...rectangle(), children: ["spilling"] };
  const shapes = file({ group: element(10, 10, 0, 0, { group: {}, children: ["card"] }), card: element(0, 0, 50, 50, card), spilling: element(40, 40, 30, 30, rectangle()) }, ["group"]);
  assert.deepEqual(outlines(shapes, "group"), [{ id: "group", x: 10, y: 10, width: 70, height: 70, handles: CORNERS }], "長方形からはみ出した要素");
});

test("グループの、要素がない所は押せない。範囲では、見えている要素がすべて入ったグループを選ぶ", () => {
  const document = nestedGroups();
  assert.deepEqual([at(document, 7, 22), at(document, 60, 30), at(document, 7, 8)], ["shape", undefined, undefined]);
  assert.deepEqual(inside(document, 0, 0, 200, 100), ["outer"]);
  assert.deepEqual(inside(document, 0, 0, 25, 35), [], "一部だけ");
});

test("中に、ロック中の要素か共通部品があるグループと、幅か高さがないグループには、ハンドルを出さない", () => {
  const holding = (more: Partial<Element>, height = 10) =>
    file(
      {
        group: element(0, 0, 0, 0, { group: {}, children: ["shape", "screen"] }),
        shape: element(0, 0, 20, height, rectangle()),
        screen: element(5, 0, 10, height, { frame: { mode: "" }, children: ["deep"] }),
        deep: element(0, 0, 5, height, { ...rectangle(), ...more }),
        root: element(0, 0, 0, 0, { group: {}, children: ["part"] }),
        part: element(0, 0, 5, 5, rectangle()),
      },
      ["group"],
      { components: { part: [{ choice: null, root: "root" }] } },
    );
  const cases: [string, Contents, boolean][] = [
    ["変えられる要素だけ", holding({}), true],
    ["非表示の要素", holding({ hidden: true }), true],
    ["ロック中の要素", holding({ locked: true }), false],
    ["ロック中で非表示の要素", holding({ locked: true, hidden: true }), false],
    ["共通部品", holding({ rectangle: null, instance: { component: "part", choice: null, texts: null } }), false],
    ["高さがない", holding({}, 0), false],
  ];
  for (const [name, document, want] of cases) {
    assert.deepEqual(outlines(document, "group").map(({ handles }) => handles), [want ? CORNERS : []], name);
    assert.deepEqual(chosenOf(document, document.pages![0], pieces(document), ["group"]).map(({ resizable }) => resizable), [want], name);
  }
});

test("選択の枠と右の欄の値は、小数第 3 位に丸める", () => {
  const document = file(
    {
      group: element(10, 20, 0, 0, { group: {}, children: ["left", "inner"] }),
      left: element(-3, 0, 10, 40, rectangle()),
      inner: element(33.333333, 0, 0, 0, { group: {}, children: ["right"] }),
      right: element(33.333333, 0, 33.333333, 40, rectangle()),
    },
    ["group"],
  );
  const values = (id: string) => [outlines(document, id), chosenOf(document, document.pages![0], pieces(document), [id])].map(([{ x, y, width, height }]) => [x, y, width, height]);
  assert.deepEqual(values("group"), [[7, 20, 103, 40], [7, 20, 103, 40]]);
  assert.deepEqual(values("right"), [[76.667, 20, 33.333, 40], [33.333, 0, 33.333, 40]]);
});

test("非表示の要素と、自分か祖先がロック中の要素は、キャンバスと一覧のどちらで選んでも、選んでいないものとする", () => {
  for (const id of ["group", "screen"]) {
    for (const state of [{ hidden: true }, { locked: true }]) {
      const document = everyKind();
      document.elements![id] = { ...document.elements![id]!, ...state };
      const found = chosenOf(document, document.pages![0], pieces(document), ["group", "label"]);
      assert.deepEqual(found, [], `${id} ${JSON.stringify(state)}`);
    }
  }
});

test("原本のある所は、自分か祖先が非表示かロック中でも求める。中の、非表示の要素は数えない", () => {
  const placeOf = (states: { [id: string]: Partial<Element> }) => {
    const document = everyKind();
    document.elements!.screen!.children!.push("root");
    document.elements!.root = { ...document.elements!.root!, x: 20, y: 30, children: ["panel", "far"] };
    document.elements!.far = element(900, 900, 5, 5, { ...rectangle(), hidden: true });
    for (const [id, state] of Object.entries(states)) document.elements![id] = { ...document.elements![id]!, ...state };
    const now = uncovered(laidOut(document), "root");
    return outlinesOf(now, pieces(now), ["root"], false).map(({ x, y, width, height }) => [x, y, width, height]);
  };
  for (const states of [{}, { root: { locked: true } }, { root: { hidden: true } }, { screen: { locked: true } }, { screen: { hidden: true }, root: { hidden: true, locked: true } }]) {
    assert.deepEqual(placeOf(states), [[120, 130, 80, 30]], JSON.stringify(states));
  }
  assert.deepEqual(uncovered(laidOut(everyKind()), "まだない要素"), laidOut(everyKind()));
});

test("グループの中の要素は、グループも選んでいれば対象にしない", () => {
  const document = nestedGroups();
  assert.deepEqual(outermost(pieces(document), ["large", "inner", "shape", "outer"]), ["outer"]);
  assert.deepEqual(targetsOf(document, pieces(document), ["inner", "shape"]).sort(), ["inner", "shape"]);
});

test("文書から消えた要素と、選べなくなった要素は、選んでいないものとする", () => {
  const document = everyKind();
  document.elements!.photo = { ...document.elements!.photo!, hidden: true };
  document.elements!.front = { ...document.elements!.front!, locked: true };
  const ids = (selected: string[]) => chosenOf(document, document.pages![0], pieces(document), selected).map(({ id }) => id);
  assert.deepEqual(ids(["none", "photo", "front", "shape"]), ["shape"]);
});

test("複製と削除の対象には、まだ文書が届いていない複製も入れる。選べなくなった要素は入れない", () => {
  const document = everyKind();
  document.elements!.front = { ...document.elements!.front!, locked: true };
  assert.deepEqual(targetsOf(document, pieces(document), ["shape", "screen", "front", "copy"]), ["screen", "copy"]);
});

test("塗りの欄には、変数とモードを当てはめた、いまの色を出す", () => {
  const filled = (mode: string, fill?: object) => element(0, 0, 10, 10, { frame: { mode, fill } });
  const document = file(
    {
      direct: filled("", { direct: color(1) }),
      light: filled("", { variable: "accent" }),
      dark: { ...filled("dark", { variable: "accent" }), children: ["shape"] },
      shape: element(0, 0, 5, 5, { rectangle: { fill: { variable: "accent" }, cornerRadius: { direct: 0 } } }),
      none: { ...filled(""), children: ["nested"] },
      nested: filled(""),
    },
    ["direct", "light", "dark", "none"],
  );
  const chosen = chosenOf(document, document.pages![0], pieces(document), ["direct", "light", "dark", "shape", "none", "nested"]);
  assert.deepEqual(chosen.map(({ fill }) => fill), [color(1), color(2), color(3), color(3), undefined, undefined]);
  assert.deepEqual(chosen.map(({ screen }) => screen), [true, true, true, false, true, false], "画面として扱うのは、ページの直下のフレームだけ");
});

test("選んだ文字は、色と、書体などの設定を、モードに合わせた値で持つ", () => {
  const document = everyKind();
  document.elements!.label!.text!.color = { variable: "accent" };
  document.elements!.screen!.frame!.mode = "dark";
  const [label, shape] = chosenOf(document, document.pages![0], pieces(document), ["label", "shape"]);
  assert.deepEqual([label!.fill, label!.letters?.fontSize, label!.letters?.text], [color(3), 16, "注文"]);
  assert.equal(shape!.letters, undefined);
});

test("中身が文字 1 つだけでも、置いた共通部品には、文字の設定と色を出さない", () => {
  const document = everyKind();
  document.elements!.root!.children = ["caption"];
  const [button] = chosenOf(document, document.pages![0], pieces(document), ["button"]);
  assert.deepEqual([button!.id, button!.letters, button!.fill], ["button", undefined, undefined]);
});

test("線の色、角丸の欄にも、変数とモードを当てはめた、いまの値を出す", () => {
  const accent = { variable: "accent" };
  const document = file(
    {
      dark: element(0, 0, 10, 10, { frame: { mode: "dark" }, children: ["box", "line"] }),
      box: element(0, 0, 5, 5, { rectangle: { stroke: { color: accent, width: 2 }, opacity: 50, cornerRadius: { variable: "radius" } } }),
      line: element(0, 0, 5, 5, { line: { stroke: { color: accent, width: 3 }, opacity: 100, rising: true } }),
    },
    ["dark"],
    { numbers: { radius: { light: 4, dark: 8 } } },
  );
  const chosen = chosenOf(document, document.pages![0], pieces(document), ["dark", "box", "line"]);
  assert.deepEqual(chosen.map(({ stroke, radius }) => [stroke, radius]), [
    [undefined, undefined],
    [{ color: color(3), width: 2 }, 8],
    [{ color: color(3), width: 3 }, undefined],
  ]);
});

test("描く一覧を作れない文書では、何も選べない", () => {
  const document = file({ screen: element(0, 0, 10, 10, { frame: { mode: "" }, children: ["screen"] }) }, ["screen"]);
  assert.deepEqual(pieces(document), []);
});

test("ダブルクリックで点の編集に入るのは、押した所で一番手前がパスのときだけにする", () => {
  const document = everyKind();
  document.elements!.button!.instance!.component = "bowl";
  document.components = { bowl: [{ choice: null, root: "bowl" }] };
  document.elements!.bowl = element(0, 0, 0, 0, { group: {}, children: ["dish"] });
  document.elements!.dish = element(0, 0, 30, 40, { path: { fill: { direct: color(1) }, opacity: 100, ...drop } });
  const found = (x: number, y: number) => pathAt(document, pieces(document), { x, y }, 1, elementAt(pieces(document), { x, y }, 1));
  assert.deepEqual([found(225, 255), found(120, 120), found(500, 500)], ["drop", undefined, undefined]);
  assert.equal(found(125, 210), undefined, "共通部品の中のパス");
  assert.equal(at(document, 235, 225), "ring");
  assert.equal(found(235, 225), undefined, "合わせた形");
});

test("閉じたグループの中のパスは、選んでからダブルクリックすると、点の編集に入る", () => {
  const document = everyKind();
  document.elements!.screen!.children = ["group"];
  document.elements!.group!.children = ["drop"];
  document.elements!.drop!.x = 10;
  const found = (selected: string[]) => {
    const shown = pieces(document);
    const at = { x: 225, y: 255 };
    return pathAt(document, shown, at, 1, elementAt(shown, at, 1, unitsIn(shown, selected)));
  };
  assert.deepEqual([found([]), found(["group"]), found(["drop"])], [undefined, undefined, "drop"]);
});

test("原本の直下のフレームは、画面として扱わない", () => {
  const screens = (document: Contents) => chosenOf(document, document.pages![0], pieces(document), ["screen", "front"]).map(({ screen }) => screen);
  assert.deepEqual([screens(everyKind()), screens(asOriginal(everyKind()))], [[true, false], [false, false]]);
});
