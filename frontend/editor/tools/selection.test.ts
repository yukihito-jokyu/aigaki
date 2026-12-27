import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { createEngine, createPainter } from "../../render/painter.ts";
import { resolve } from "../../render/scene.ts";
import { color, element, everyKind, file, rectangle, stroke } from "./sample.ts";
import { chosenOf, elementAt, enclosed, outermost, outlinesOf, piecesOf, resizable, targetsOf } from "./selection.ts";

const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const at = (document: Contents, x: number, y: number) => elementAt(pieces(document), { x, y }, 1);
const inside = (document: Contents, x: number, y: number, width: number, height: number) =>
  enclosed(pieces(document), { x, y, width, height });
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

test("楕円と多角形は、輪郭の外側では選べない。線があれば、はみ出した半分でも選べる", () => {
  const shaped = (width: number) => {
    const look = { stroke: { ...stroke, width }, opacity: 100 };
    return file(
      {
        circle: element(0, 0, 100, 60, { ellipse: look }),
        star: element(200, 0, 100, 100, { polygon: { ...look, sides: 4 } }),
        box: element(400, 0, 100, 60, { rectangle: { ...look, cornerRadius: { direct: 0 } } }),
        round: element(600, 0, 100, 60, { rectangle: { ...look, cornerRadius: { direct: 30 } } }),
      },
      ["circle", "star", "box", "round"],
    );
  };
  const points: [number, number][] = [[50, 30], [0, 0], [50, -5], [250, 50], [210, 10], [221, 21], [401, 1], [395, -5], [389, 30], [600, 0], [650, -5]];
  const found = (width: number) => points.map(([x, y]) => at(shaped(width), x, y));
  assert.deepEqual(found(0), ["circle", undefined, undefined, "star", undefined, undefined, "box", undefined, undefined, undefined, undefined]);
  assert.deepEqual(found(20), ["circle", undefined, "circle", "star", undefined, "star", "box", "box", undefined, undefined, "round"]);
});

test("図形は、描いた所だけを押せる。鋭い角も、平たい楕円も、描いた形に合わせる", async () => {
  const CK = await CanvasKitInit();
  const engine = createEngine(CK, new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer);
  const size = 250;
  const info = { width: size, height: size, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
  const differences = (document: Contents) => {
    const [painter, surface] = [createPainter(engine), CK.MakeSurface(size, size)!];
    painter.show(resolve(document, document.pages![0]!));
    painter.draw(surface.getCanvas(), CK.WHITE, { x: 0, y: 0 }, 1, info);
    const pixels = surface.makeImageSnapshot().readPixels(0, 0, info) as Uint8Array;
    painter.delete();
    surface.delete();
    const shown = pieces(document);
    const count = { missed: 0, extra: 0 };
    for (let i = 0; i < size * size; i++) {
      const hit = elementAt(shown, { x: (i % size) + 0.5, y: Math.floor(i / size) + 0.5 }, 1);
      if (pixels[i * 4 + 1] === 0 && !hit) count.missed++;
      if (pixels[i * 4 + 1] === 255 && hit) count.extra++;
    }
    return count;
  };
  for (const [width, height] of [[120, 120], [200, 40], [30, 160]] as const) {
    for (const thick of [0, 20, 40]) {
      const look = { fill: { direct: color(1) }, stroke: { ...stroke, width: thick }, opacity: 100 };
      const kinds: { [kind: string]: Partial<Element> } = {
        ellipse: { ellipse: look },
        sharp: { rectangle: { ...look, cornerRadius: { direct: 0 } } },
        round: { rectangle: { ...look, cornerRadius: { direct: 30 } } },
        ...Object.fromEntries([3, 5].map((sides) => [sides, { polygon: { ...look, sides } }])),
      };
      for (const [kind, more] of Object.entries(kinds)) {
        const document = file({ a: element((size - width) / 2, (size - height) / 2, width, height, more) }, ["a"]);
        assert.deepEqual(differences(document), { missed: 0, extra: 0 }, `${kind} ${width}×${height} 線 ${thick}`);
      }
    }
  }
});

test("幅か高さが 0 の図形は、線の太さの半分より離れた所では選べない", () => {
  const look = { stroke: { ...stroke, width: 20 }, opacity: 100 };
  const kinds: Partial<Element>[] = [{ ellipse: look }, { rectangle: { ...look, cornerRadius: { direct: 0 } } }, ...[3, 4, 5, 60].map((sides) => ({ polygon: { ...look, sides } }))];
  for (const more of kinds) {
    for (const [width, height] of [[0, 0], [1e-7, 1e-7], [40, 0], [0, 40]] as const) {
      const document = file({ a: element(100, 100, width, height, more) }, ["a"]);
      const found = [[105, 105], [89, 100], [100, 89], [width + 111, 100], [100, height + 111], [1000, 1000], [-1000, 100]].map(([x, y]) => at(document, x!, y!));
      assert.deepEqual(found, ["a", ...Array(6).fill(undefined)], `${JSON.stringify(more)} ${width}×${height}`);
    }
  }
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

  document.elements!.root = element(0, 0, 1, 1, { children: ["caption", "icon"] });
  document.elements!.icon = element(0, 0, 10, 10, { image: {} });
  assert.deepEqual([at(document, 180, 210), at(document, 112, 202), at(document, 150, 210)], ["button", "button", "screen"]);
  assert.deepEqual(outlines(document, "button"), [{ id: "button", x: 110, y: 200, width: 100, height: 25, handles: [] }]);
  assert.deepEqual(inside(document, 105, 195, 90, 40), [], "一部だけ入った");
  assert.deepEqual(inside(document, 105, 195, 110, 40), ["button"]);
  assert.equal(resizable(document.elements!.button!), false);
  assert.equal(resizable(document.elements!.label!), true);
});

test("枠の大きさは、位置に小数があっても、文書の値と同じになる", () => {
  const document = file(
    {
      screen: element(10.5, 0.1, 300, 300, { frame: { mode: "" }, children: ["shape"] }),
      shape: element(109.5, 119.9, 45.3, 0.1, rectangle()),
    },
    ["screen"],
  );
  assert.deepEqual(outlines(document, "shape", "none", "screen").map(({ id, width, height }) => [id, width, height]), [
    ["shape", 45.3, 0.1],
    ["screen", 300, 300],
  ]);
});

test("祖先も選んでいる要素は、祖先だけを対象にする。グループを挟んでも同じにする", () => {
  assert.deepEqual(outermost(pieces(everyKind()), ["label", "front", "screen", "shape"]), ["screen", "front"]);
  assert.deepEqual(outermost(pieces(everyKind()), ["label", "shape"]), ["shape", "label"]);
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
