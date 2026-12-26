import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { color, element, everyKind, file, rectangle } from "./sample.ts";
import { chosenOf, elementAt, enclosed, outermost, outlinesOf, piecesOf, targetsOf, unitsIn } from "./selection.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const at = (document: Contents, x: number, y: number) => elementAt(pieces(document), { x, y });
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
});

test("長方形の中の要素は、はみ出した所でも選べる。長方形がロック中か非表示なら選べない", () => {
  const holding = (state: Partial<Element> = {}) =>
    file(
      {
        back: element(0, 0, 300, 100, { image: {} }),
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

test("角丸の外側は選べない。塗りのない要素は、輪郭の内側で選べる", () => {
  const document = file(
    {
      round: element(0, 0, 100, 40, rectangle(999)),
      empty: element(200, 0, 100, 40, { rectangle: { cornerRadius: { direct: 0 } } }),
    },
    ["round", "empty"],
  );
  assert.deepEqual([at(document, 2, 2), at(document, 98, 38), at(document, 20, 1), at(document, 1, 20)], [undefined, undefined, "round", "round"]);
  assert.equal(at(document, 250, 20), "empty");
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
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 80, height: 30, handles: false }]);

  document.elements!.root = element(0, 0, 1, 1, { children: ["caption", "icon"] });
  document.elements!.icon = element(0, 0, 10, 10, { image: {} });
  assert.deepEqual([at(document, 180, 210), at(document, 112, 202), at(document, 150, 210)], ["button", "button", "screen"]);
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 100, height: 25, handles: false }]);
  assert.deepEqual(inside(document, 105, 195, 90, 40), [], "一部だけ入った");
  assert.deepEqual(inside(document, 105, 195, 110, 40), ["button"]);
  assert.deepEqual(outlines(document, "label").map(({ handles }) => handles), [true]);
});

test("枠の大きさは、位置に小数があっても、文書の値と同じになる", () => {
  const document = file(
    {
      screen: element(10.5, 0.1, 300, 300, { frame: { mode: "" }, children: ["group"] }),
      group: element(100, 100, 0, 0, { group: {}, children: ["shape"] }),
      shape: element(9.5, 19.9, 45.3, 0.1, rectangle()),
    },
    ["screen"],
  );
  const { width, height } = pieces(document).find(({ node }) => node.id === "group")!.node;
  assert.deepEqual([width, height], [45.3, 0.1], "グループの枠の、丸める前の値");
  assert.deepEqual(outlines(document, "shape", "none", "screen").map(({ id, width, height }) => [id, width, height]), [
    ["shape", 45.3, 0.1],
    ["screen", 300, 300],
  ]);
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
    { id: "outer", x: 4.5, y: 20, width: 135.5, height: 70, handles: false },
    { id: "inner", x: 110, y: 20, width: 30, height: 40, handles: false },
    { id: "empty", x: 7, y: 8, width: 0, height: 0, handles: false },
  ]);

  const card = { ...rectangle(), children: ["spilling"] };
  const shapes = file({ group: element(10, 10, 0, 0, { group: {}, children: ["card"] }), card: element(0, 0, 50, 50, card), spilling: element(40, 40, 30, 30, rectangle()) }, ["group"]);
  assert.deepEqual(outlines(shapes, "group"), [{ id: "group", x: 10, y: 10, width: 70, height: 70, handles: true }], "長方形からはみ出した要素");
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
        root: element(0, 0, 5, 5, rectangle()),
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
    assert.deepEqual(outlines(document, "group").map(({ handles }) => handles), [want], name);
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

test("描く一覧を作れない文書では、何も選べない", () => {
  const document = file({ screen: element(0, 0, 10, 10, { frame: { mode: "" }, children: ["screen"] }) }, ["screen"]);
  assert.deepEqual(pieces(document), []);
});
