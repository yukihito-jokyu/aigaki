import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element, Layout, Value } from "./document.ts";
import { laidOut, laidOutWithFonts, laidRects, withFonts } from "./layout.ts";
import { createEngine } from "./painter.ts";
import { type Node, resolve } from "./scene.ts";

const font = readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"));
const CK = await CanvasKitInit();
const engineWith = (read: Parameters<typeof createEngine>[2]) => createEngine(CK, new Uint8Array(font).buffer, read);
const engine = engineWith(async () => undefined);

type Sizes = { width?: number | "fill" | "hug"; height?: number | "fill" | "hug" };

const black = { direct: { r: 0, g: 0, b: 0, a: 255 } };
const px = (direct: number) => ({ direct });
const element = (more: Partial<Element>, { width = 0, height = 0 }: Sizes = {}): Element => ({
  name: "",
  x: 900,
  y: 900,
  width: typeof width === "number" ? width : 7,
  height: typeof height === "number" ? height : 7,
  ...(typeof width === "string" && { widthBy: width }),
  ...(typeof height === "string" && { heightBy: height }),
  hidden: false,
  locked: false,
  children: null,
  ...more,
});
const flow = (direction: string, [top, right, bottom, left]: number[], gap: Value<number>): Layout => ({
  direction,
  padding: { top: px(top!), right: px(right!), bottom: px(bottom!), left: px(left!) },
  gap,
});
const row = (sizes: Sizes, children: string[], padding = [0, 0, 0, 0], gap = 0, more: Partial<Element> = {}) =>
  element({ frame: { mode: "", layout: flow("horizontal", padding, px(gap)) }, children, ...more }, sizes);
const column = (sizes: Sizes, children: string[], padding = [0, 0, 0, 0], gap = 0, more: Partial<Element> = {}) =>
  element({ frame: { mode: "", layout: flow("vertical", padding, px(gap)) }, children, ...more }, sizes);
const shape = (sizes: Sizes, more: Partial<Element> = {}) => element({ rectangle: { opacity: 100, cornerRadius: px(0) }, ...more }, sizes);
const letters = (text: string, sizes: Sizes, more: Partial<Element> = {}) =>
  element({ text: { text, role: "", color: black, fontSize: px(16), font: "", lineHeight: px(24), align: "", autoWidth: false }, ...more }, sizes);

const file = (elements: Contents["elements"], more: Partial<Contents> = {}): Contents => ({
  id: "file",
  name: "",
  mode: "light",
  pages: [{ id: "page", name: "", mode: "", children: ["card"] }],
  elements,
  components: {},
  colors: {},
  numbers: { gap: { light: 4, dark: 20 } },
  ...more,
});

const placed = (document: Contents, ...ids: string[]) =>
  ids.map((id) => {
    const { x, y, width, height } = laidOut(document, engine).elements![id]!;
    return [id, x, y, width, height];
  });

test("左右の余白が 16 のカードの幅を 320 から 400 に変えると、中のボタンの行の幅が 288 から 368 に変わる", () => {
  const card = (width: number) =>
    file({ card: column({ width, height: "hug" }, ["buttons"], [16, 16, 16, 16]), buttons: row({ width: "fill", height: 40 }, ["ok"]), ok: shape({ width: 80, height: 40 }) });
  assert.deepEqual(placed(card(320), "card", "buttons"), [["card", 900, 900, 320, 72], ["buttons", 16, 16, 288, 40]]);
  assert.deepEqual(placed(card(400), "card", "buttons"), [["card", 900, 900, 400, 72], ["buttons", 16, 16, 368, 40]]);
});

test("高さ 40 の行を 3 つ、上下の余白 16、間隔 8 で並べると、全高が 168 になる。1 つ減らすと 120 になる", () => {
  const list = (...rows: string[]) =>
    file({ card: column({ width: 320, height: "hug" }, rows, [16, 0, 16, 0], 8), a: row({ width: "fill", height: 40 }, []), b: row({ width: "fill", height: 40 }, []), c: row({ width: "fill", height: 40 }, []) });
  assert.deepEqual(placed(list("a", "b", "c"), "card", "a", "b", "c"), [["card", 900, 900, 320, 168], ["a", 0, 16, 320, 40], ["b", 0, 64, 320, 40], ["c", 0, 112, 320, 40]]);
  assert.deepEqual(placed(list("a", "c"), "card", "a", "c"), [["card", 900, 900, 320, 120], ["a", 0, 16, 320, 40], ["c", 0, 64, 320, 40]]);
  assert.deepEqual(placed(list("c", "a"), "c", "a"), [["c", 0, 16, 320, 40], ["a", 0, 64, 320, 40]], "順番を入れ替えた");
});

test("上右下左の余白と間隔を、並べる向きに合わせて使う", () => {
  const inside = { a: shape({ width: 30, height: 10 }), b: shape({ width: 20, height: 25 }) };
  assert.deepEqual(placed(file({ card: column({ width: "hug", height: "hug" }, ["a", "b"], [1, 20, 300, 4000], 7), ...inside }), "card", "a", "b"), [
    ["card", 900, 900, 4050, 343],
    ["a", 4000, 1, 30, 10],
    ["b", 4000, 18, 20, 25],
  ]);
  assert.deepEqual(placed(file({ card: row({ width: "hug", height: "hug" }, ["a", "b"], [1, 20, 300, 4000], 7), ...inside }), "card", "a", "b"), [
    ["card", 900, 900, 4077, 326],
    ["a", 4000, 1, 30, 10],
    ["b", 4037, 1, 20, 25],
  ]);
});

test("固定、親に合わせる、内容に合わせるを、並ぶ向きと直角の向きの、幅と高さで別々に選べる", () => {
  const card = (make: typeof row, sizes: Sizes) =>
    placed(file({ card: make({ width: 200, height: 100 }, ["a", "b"], [10, 10, 10, 10], 10), a: row(sizes, ["dot"]), dot: shape({ width: 33, height: 22 }), b: shape({ width: 50, height: 20 }) }), "a")[0]!.slice(3);
  const sizes = [40, "fill", "hug"] as const;
  const every = (make: typeof row) => sizes.map((width) => sizes.map((height) => card(make, { width, height })));
  assert.deepEqual(every(row), [
    [[40, 40], [40, 80], [40, 22]],
    [[120, 40], [120, 80], [120, 22]],
    [[33, 40], [33, 80], [33, 22]],
  ]);
  assert.deepEqual(every(column), [
    [[40, 40], [40, 50], [40, 22]],
    [[180, 40], [180, 50], [180, 22]],
    [[33, 40], [33, 50], [33, 22]],
  ]);
});

test("親に合わせる要素が 2 つ以上あれば、残りを等分する。残りがなければ 0 にする", () => {
  const card = (width: number, count: number) => {
    const ids = Array.from({ length: count }, (_, index) => `fill${index}`);
    const fills = Object.fromEntries(ids.map((id) => [id, shape({ width: "fill", height: 10 })]));
    return placed(file({ card: row({ width, height: 10 }, ["a", ...ids], [0, 0, 0, 0], 5), a: shape({ width: 30, height: 10 }), ...fills }), ...ids).map(([, x, , width]) => [x, width]);
  };
  assert.deepEqual(card(100, 2), [[35, 30], [70, 30]]);
  assert.deepEqual(card(100, 3), [[35, 18.333333], [58.333333, 18.333333], [81.666667, 18.333333]]);
  assert.deepEqual(card(20, 2), [[35, 0], [40, 0]]);
});

test("入れ子の自動配置は、内側から必要な大きさを求め、外側から残りを配る", () => {
  const document = file({
    card: column({ width: "hug", height: "hug" }, ["head", "body"], [5, 5, 5, 5], 5),
    head: row({ width: "fill", height: "hug" }, ["left", "right"], [2, 2, 2, 2], 2),
    left: shape({ width: 40, height: 12 }),
    right: column({ width: "hug", height: "fill" }, ["dot"]),
    dot: shape({ width: 11, height: 9 }),
    body: column({ width: "hug", height: 30 }, ["wide"], [1, 1, 1, 1]),
    wide: shape({ width: 100, height: "fill" }),
  });
  assert.deepEqual(placed(document, "card", "head", "right", "body", "wide"), [
    ["card", 900, 900, 112, 61],
    ["head", 5, 5, 102, 16],
    ["right", 44, 2, 11, 12],
    ["body", 5, 26, 102, 30],
    ["wide", 1, 1, 100, 28],
  ]);
});

test("内容に合わせる親は、親に合わせる子の自然な大きさから決める", () => {
  const words = letters("文字の幅を測る", { width: "fill", height: 1 });
  const cards = {
    縦の文字: column({ width: "hug", height: "hug" }, ["words"]),
    縦の文字と画像: column({ width: "hug", height: "hug" }, ["words", "photo"], [0, 0, 0, 0], 6),
    横の文字と画像: row({ width: "hug", height: "hug" }, ["words", "photo", "fixed"], [0, 0, 0, 0], 6),
    横の文字と自動配置: row({ width: "hug", height: "hug" }, ["words", "inner"], [0, 0, 0, 0], 6),
    縦の自動配置: column({ width: "hug", height: "hug" }, ["inner"]),
    横の高さ: row({ width: "hug", height: "hug" }, ["inner", "fixed"]),
  };
  const got = Object.fromEntries(
    Object.entries(cards).map(([name, card]) => {
      const document = file({
        card,
        words,
        photo: element({ image: {} }, { width: 200, height: 100 }),
        inner: column({ width: "fill", height: "fill" }, ["fixed2"], [3, 3, 3, 3]),
        fixed2: shape({ width: 20, height: 10 }),
        fixed: shape({ width: 10, height: 50 }),
      });
      return [name, placed(document, "card", ...card.children!).map(([, , , width, height]) => [width, height])];
    }),
  );
  assert.deepEqual(got, {
    縦の文字: [[112, 24], [112, 24]],
    縦の文字と画像: [[200, 130], [200, 24], [200, 100]],
    横の文字と画像: [[334, 100], [112, 24], [200, 100], [10, 50]],
    横の文字と自動配置: [[230, 24], [112, 24], [112, 24]],
    縦の自動配置: [[26, 16], [26, 16]],
    横の高さ: [[36, 50], [26, 50], [10, 50]],
  });
});

test("内容に合わせる親は、直角の向きで大きさが決まる子に合わせ、ほかの子をその大きさに伸ばす", () => {
  const divider = shape({ width: "fill", height: 1 }, { width: 400 });
  assert.deepEqual(placed(file({ card: column({ width: "hug", height: "hug" }, ["a", "divider"]), a: shape({ width: 50, height: 10 }), divider }), "card", "divider"), [["card", 900, 900, 50, 11], ["divider", 0, 10, 50, 1]]);
  const card = file({
    card: row({ width: 300, height: "hug" }, ["photo", "side"], [16, 16, 16, 16], 16),
    photo: shape({ width: 120, height: 128 }),
    side: column({ width: "fill", height: "fill" }, ["title", "rest", "button"]),
    title: shape({ width: 10, height: 24 }),
    rest: element({ frame: { mode: "" } }, { width: 10, height: "fill" }),
    button: shape({ width: "fill", height: 44 }),
  });
  assert.deepEqual(placed(card, "card", "side", "rest", "button"), [["card", 900, 900, 300, 160], ["side", 152, 16, 132, 128], ["rest", 0, 24, 10, 60], ["button", 0, 84, 132, 44]]);
});

test("親に合わせる文字は、決まった幅で折り返した後の高さで並ぶ", () => {
  const card = (width: number) =>
    file({ card: column({ width, height: "hug" }, ["words", "below"], [0, 10, 0, 10], 8), words: letters("あいうえおかきくけこ", { width: "fill", height: 1 }), below: shape({ width: "fill", height: 5 }) });
  assert.deepEqual(placed(card(200), "card", "words", "below"), [["card", 900, 900, 200, 37], ["words", 10, 0, 180, 24], ["below", 10, 32, 180, 5]]);
  assert.deepEqual(placed(card(100), "card", "words", "below"), [["card", 900, 900, 100, 61], ["words", 10, 0, 80, 48], ["below", 10, 56, 80, 5]]);
  const unmeasured = laidOut(card(100)).elements!;
  assert.deepEqual([unmeasured.words!.height, unmeasured.below!.y], [1, 9], "描画の準備ができる前は、文書の高さを使う");
});

test("変わっていない文字は、文書を読み直しても測り直さない。幅、文字、大きさ、行間、書体が変わったら測り直す", () => {
  const MakeFromFontProvider = CK.ParagraphBuilder.MakeFromFontProvider;
  let built = 0;
  CK.ParagraphBuilder.MakeFromFontProvider = (...given) => {
    built++;
    return MakeFromFontProvider.apply(CK.ParagraphBuilder, given);
  };
  const measures = (document: Contents, using = engine) => {
    built = 0;
    const { width, height } = laidOut(document, using).elements!.words!;
    return [built, width, height];
  };
  try {
    const words = letters("さしすせそたちつてと", { width: "fill", height: 1 });
    const card = (width: number, text = words) => file({ card: column({ width, height: "hug" }, ["words"]), words: text });
    assert.deepEqual([measures(card(100)), measures(card(100)), measures(card(80)), measures(card(80))], [[1, 100, 48], [0, 100, 48], [1, 80, 48], [0, 80, 48]]);
    assert.deepEqual(measures(structuredClone(card(80))), [0, 80, 48], "読み直した文書");
    assert.deepEqual(measures(card(80, { ...words, text: { ...words.text!, text: "あ" } })), [1, 80, 24]);
    measures(card(80));
    const sized = (light: number) => ({ ...card(80, words), numbers: { size: { light, dark: 1 } } });
    words.text!.fontSize = { variable: "size" } as Value<number>;
    assert.deepEqual([measures(sized(16)), measures(sized(16)), measures(sized(40))], [[0, 80, 48], [0, 80, 48], [1, 80, 120]]);
    const fonts = { ...engine.fonts, runsOf: (lettering: Parameters<typeof engine.fonts.runsOf>[0]) => engine.fonts.runsOf(lettering).map((run) => ({ ...run, fonts: [...run.fonts, "届いた書体"] })) };
    assert.deepEqual(measures(sized(40), { ...engine, fonts })[0], 1, "書体が届いた");
    const spaced = card(100, { ...words, text: { ...words.text!, fontSize: px(16), lineHeight: px(30) } });
    assert.deepEqual([measures(card(100, { ...words, text: { ...words.text!, fontSize: px(16) } })), measures(spaced)], [[1, 100, 48], [1, 100, 60]], "行間が変わった");
    measures(card(80));
    assert.deepEqual(measures(spaced), [1, 100, 60], "覚えておくのは、最後に並べた文書の分だけ");
    const row = file({ card: column({ width: "hug", height: "hug" }, ["words"]), words: letters("あいう", { width: "fill", height: 1 }) });
    assert.deepEqual([measures(row), measures(row)], [[2, 48, 24], [0, 48, 24]], "自然な幅と、折り返した高さ");
  } finally {
    CK.ParagraphBuilder.MakeFromFontProvider = MakeFromFontProvider;
  }
});

test("幅を決めない文字は、文書の大きさのまま並ぶ", () => {
  const auto = letters("幅は自動", { width: 64, height: 24 });
  auto.text!.autoWidth = true;
  assert.deepEqual(placed(file({ card: row({ width: "hug", height: "hug" }, ["auto", "fixed"], [0, 0, 0, 0], 4), auto, fixed: letters("固定の幅", { width: 50, height: 48 }) }), "card", "auto", "fixed"), [
    ["card", 900, 900, 118, 48],
    ["auto", 0, 0, 64, 24],
    ["fixed", 68, 0, 50, 48],
  ]);
});

test("非表示の要素と、見える中身がないグループと共通部品は並べず、ロック中の要素は並べる", () => {
  const document = file({
    card: column({ width: "hug", height: "hug" }, ["a", "hidden", "empty", "unseen", "locked"], [0, 0, 0, 0], 10),
    a: shape({ width: 10, height: 10 }),
    hidden: shape({ width: 500, height: 500 }, { hidden: true }),
    empty: element({ group: {}, children: ["inside"] }),
    inside: shape({ width: 500, height: 500 }, { hidden: true }),
    unseen: element({ instance: { component: "part", choice: null, texts: null } }),
    root: element({ group: {}, children: ["inside"] }),
    locked: shape({ width: 20, height: 20 }, { locked: true }),
  }, { components: { part: [{ choice: null, root: "root" }] } });
  assert.deepEqual(placed(document, "card", "hidden", "empty", "unseen", "locked"), [["card", 900, 900, 20, 40], ["hidden", 900, 900, 500, 500], ["empty", 900, 900, 0, 0], ["unseen", 900, 900, 0, 0], ["locked", 0, 20, 20, 20]]);
});

test("グループと共通部品は、見えている中身の枠で並べる", () => {
  const document = file(
    {
      card: row({ width: "hug", height: "hug" }, ["group", "button", "last"], [1, 0, 0, 2], 10),
      group: element({ group: {}, children: ["back", "list", "hidden"] }),
      back: shape({ width: 10, height: 10 }, { x: -5, y: 6 }),
      list: column({ width: "hug", height: "hug" }, ["dot"], [0, 0, 0, 0], 0, { x: 3, y: 8 }),
      dot: shape({ width: 40, height: 30 }),
      hidden: shape({ width: 9, height: 9 }, { x: 999, y: 999, hidden: true }),
      button: element({ instance: { component: "button", choice: ["大"], texts: null } }, { width: 1, height: 1 }),
      small: element({ group: {}, children: ["dotted"] }),
      dotted: shape({ width: 3, height: 3 }),
      large: element({ group: {}, children: ["wide", "hidden"] }),
      wide: shape({ width: 80, height: 33 }, { x: -4, y: 6 }),
      last: shape({ width: 6, height: 6 }),
    },
    { components: { button: [{ choice: ["小"], root: "small" }, { choice: ["大"], root: "large" }] } },
  );
  assert.deepEqual(placed(document, "card", "group", "back", "list", "button", "last"), [
    ["card", 900, 900, 156, 34],
    ["group", 7, -5, 0, 0],
    ["back", -5, 6, 10, 10],
    ["list", 3, 8, 40, 30],
    ["button", 64, -5, 1, 1],
    ["last", 150, 1, 6, 6],
  ]);
  document.elements!.back!.x -= 10;
  assert.deepEqual(placed(document, "card", "group", "back", "list"), [
    ["card", 900, 900, 166, 34],
    ["group", 17, -5, 0, 0],
    ["back", -15, 6, 10, 10],
    ["list", 3, 8, 40, 30],
  ], "左の端の要素を外側へ動かすと、その要素の代わりに、ほかの要素が右へ動く");
});

test("原本は、ファイルの基本のモードの間隔と色で出す", () => {
  const elements = {
    root: element({ group: {}, children: ["row"] }),
    row: element({ x: 0, y: 0, frame: { mode: "", layout: flow("horizontal", [0, 0, 0, 0], { variable: "gap" }) }, children: ["dot", "last"] }, { width: 72, height: 10 }),
    dot: shape({ width: 20, height: 10 }),
    last: shape({ width: 5, height: 5 }, { rectangle: { opacity: 100, cornerRadius: px(0), fill: { variable: "ink" } } }),
  };
  const [light, dark] = [{ r: 1, g: 1, b: 1, a: 255 }, { r: 2, g: 2, b: 2, a: 255 }];
  const lastIn = (mode: string) => {
    const document = file(elements, { mode, colors: { ink: { light, dark } }, pages: [{ id: "root", name: "カード", mode: "", children: ["row"], component: "card" }], components: { card: [{ choice: null, root: "root" }] } });
    const [row] = resolve(laidOut(document, engine), document.pages![0]!);
    const last = row!.type === "frame" && row!.children[1]!;
    return last && last.type === "rectangle" && [last.x, last.fill];
  };
  assert.deepEqual([lastIn("light"), lastIn("dark")], [[24, light], [40, dark]]);
});

test("原本の中身をすべて動かすと、自動配置の外に置いた部品は同じだけ動き、自動配置の中に置いた部品と、次の要素は動かない", () => {
  const instance = { instance: { component: "card", choice: null, texts: null } };
  const document = file(
    {
      free: element({ ...instance, x: 100, y: 200 }),
      flowing: column({ width: "hug", height: "hug" }, ["inside", "last"], [0, 0, 0, 0], 5),
      inside: element(instance),
      last: shape({ width: 6, height: 6 }),
      root: element({ group: {}, children: ["back", "mark"] }),
      back: shape({ width: 50, height: 20 }, { x: 0, y: 0 }),
      mark: shape({ width: 5, height: 5 }, { x: 10, y: 10 }),
    },
    { pages: [{ id: "page", name: "", mode: "", children: ["free", "flowing"] }], components: { card: [{ choice: null, root: "root" }] } },
  );
  const corners = () => {
    const nodes = resolve(laidOut(document, engine), document.pages![0]!);
    return nodes.flatMap((node) => (node.type === "frame" ? node.children : [node])).map(({ x, y }) => [x, y]);
  };
  assert.deepEqual(corners(), [[100, 200], [110, 210], [900, 900], [910, 910], [900, 925]]);
  for (const id of ["back", "mark"]) Object.assign(document.elements![id]!, { x: document.elements![id]!.x + 30, y: document.elements![id]!.y - 7 });
  assert.deepEqual(corners(), [[130, 193], [140, 203], [900, 900], [910, 910], [900, 925]]);
});

test("置いた部品の中の自動配置は、置いた所ごとに、そのモードの値で並べ、文字も折り返し直す。ほかの所と、原本の大きさは変えない", () => {
  const document = file(
    {
      light: element({ frame: { mode: "light" }, children: ["one"] }, { width: 300, height: 300 }),
      dark: element({ frame: { mode: "dark" }, children: ["two"] }, { width: 300, height: 300 }),
      one: element({ instance: { component: "card", choice: null, texts: null }, x: 10, y: 20 }),
      two: element({ instance: { component: "card", choice: null, texts: null }, x: 10, y: 20 }),
      flowing: column({ width: "hug", height: "hug" }, ["three", "last"], [0, 0, 0, 0], 5),
      three: element({ instance: { component: "card", choice: null, texts: null } }),
      last: shape({ width: 6, height: 6 }),
      root: element({ group: {}, children: ["row", "loose"] }),
      row: element({ x: -5, y: 0, frame: { mode: "", layout: flow("horizontal", [0, 0, 0, 0], { variable: "gap" }) }, children: ["dot", "words"] }, { width: 72, height: "hug" }),
      dot: shape({ width: 20, height: 10 }),
      words: letters("あいう", { width: "fill", height: 1 }),
      loose: shape({ width: 9, height: 9 }, { x: 1, y: 100 }),
    },
    {
      pages: [
        { id: "page", name: "", mode: "", children: ["light", "dark", "flowing"] },
        { id: "root", name: "カード", mode: "", children: ["row", "loose"], component: "card" },
      ],
      components: { card: [{ choice: null, root: "root" }] },
    },
  );
  const laid = laidOut(document, engine);
  const rectsIn = (nodes: Node[]): unknown[] => nodes.flatMap((node) => [[node.type, node.x, node.y, node.width, node.height], ...("children" in node ? rectsIn(node.children) : [])]);
  const [light, dark] = resolve(laid, document.pages![0]!).map((node) => rectsIn("children" in node ? node.children : []));
  assert.deepEqual(light, [["frame", 905, 920, 72, 24], ["rectangle", 905, 920, 20, 10], ["text", 929, 920, 48, 24], ["rectangle", 911, 1020, 9, 9]], "ライト");
  assert.deepEqual(dark, [["frame", 905, 920, 72, 48], ["rectangle", 905, 920, 20, 10], ["text", 945, 920, 32, 48], ["rectangle", 911, 1020, 9, 9]], "ダーク");
  assert.deepEqual(rectsIn(resolve(laid, document.pages![1]!)), [["frame", -5, 0, 72, 24], ["rectangle", -5, 0, 20, 10], ["text", 19, 0, 48, 24], ["rectangle", 1, 100, 9, 9]], "原本");
  assert.deepEqual(placed(document, "flowing", "three", "last"), [["flowing", 900, 900, 72, 120], ["three", 5, 0, 0, 0], ["last", 0, 114, 6, 6]], "自動配置の中では、中身を囲む枠で並べる");
  assert.deepEqual(laidOut(laid, engine).parts, laid.parts, "もう一度並べても変わらない");
});

const written = (text: string, autoWidth: boolean, sizes: Sizes, more: Partial<Element> = {}, fontSize: Value<number> = px(16)) => {
  const element = letters(text, sizes, { x: 3, y: 4, ...more });
  return { ...element, text: { ...element.text!, autoWidth, fontSize } };
};
const instance = (texts: { [role: string]: string } | null = null, more: Partial<Element> = {}) => element({ instance: { component: "card", choice: null, texts }, x: 10, y: 20, ...more });
const withOriginal = (elements: Contents["elements"], children: string[], root: string[], more: Partial<Contents> = {}) =>
  file({ ...elements, root: element({ group: {}, children: root }) }, {
    pages: [{ id: "page", name: "", mode: "", children }, { id: "root", name: "カード", mode: "", children: root, component: "card" }],
    components: { card: [{ choice: null, root: "root" }] },
    numbers: { size: { light: 10, dark: 20 } },
    ...more,
  });

test("個別の文字は、原本の設定と、置いた所のモードで測り直す。自動配置のないファイルでも、非表示の文字でも測る。左上と、個別の文字のない所は変えない", () => {
  const own = { auto: "あいう", fixed: "あいう", inside: "いろは", sized: "あいう" };
  const document = withOriginal(
    {
      dark: element({ frame: { mode: "dark" }, children: ["two"] }, { width: 300, height: 300 }),
      one: instance(own),
      two: instance(own),
      three: instance(),
      auto: written("あ", true, { width: 16, height: 24 }),
      fixed: written("あ", false, { width: 32, height: 24 }),
      covered: element({ group: {}, hidden: true, children: ["inside"] }),
      inside: written("あ", true, { width: 16, height: 24 }),
      sized: written("あ", true, { width: 10, height: 24 }, {}, { variable: "size" }),
      shape: shape({ width: 9, height: 9 }),
    },
    ["one", "dark", "three"],
    ["auto", "fixed", "covered", "sized", "shape"],
  );
  const laid = laidOut(document, engine);
  const sizeOf = (id: string) => {
    const part = laid.parts?.get(id);
    return part && [part.x, part.y, part.width, part.height];
  };
  for (const [id, sized] of Object.entries({ one: 30, two: 60 })) {
    assert.deepEqual(sizeOf(`${id}/auto`), [3, 4, 48, 24], "幅が自動");
    assert.deepEqual(sizeOf(`${id}/fixed`), [3, 4, 32, 48], "幅が固定");
    assert.deepEqual(sizeOf(`${id}/inside`), [3, 4, 48, 24], "非表示のグループの中");
    assert.deepEqual(sizeOf(`${id}/sized`), [3, 4, sized, 24], "大きさに変数を割り当てた文字");
  }
  const textsIn = (page: number) => resolve(laid, document.pages![page]!).flatMap((node) => ("children" in node ? node.children : [node])).flatMap((node) => (node.type === "text" ? [[node.id, node.text, node.width]] : []));
  const [three, original] = ["three", "auto"].map((id) => (id === "three" ? textsIn(0).filter(([of]) => of === id) : textsIn(1)));
  assert.deepEqual(three!.map(([, ...rest]) => rest), [["あ", 16], ["あ", 32], ["あ", 10]], "個別の文字のない所");
  assert.deepEqual(original, [["auto", "あ", 16], ["fixed", "あ", 32], ["sized", "あ", 10]], "原本");
  assert.deepEqual(textsIn(0).filter(([id]) => id === "one"), [["one", "あいう", 48], ["one", "あいう", 32], ["one", "あいう", 30]]);
  assert.deepEqual(laid.elements, document.elements, "文書の要素は変えない");
  assert.deepEqual([...laidOut(document).parts!].filter(([id]) => id.endsWith("/auto")).map(([, { width, height }]) => [width, height]), [[16, 24], [16, 24]], "文字を測れない間は、原本の大きさにする");
});

test("個別の文字は、原本の書体と揃えで測り、原本の書体で描く", () => {
  const words = written("あ", true, { width: 16, height: 24 });
  const document = withOriginal({ one: instance({ words: "あいう" }), words: { ...words, text: { ...words.text!, font: "Late", align: "center" } } }, ["one"], ["words"]);
  const fonts = new Set<string>();
  const watched = { ...engine, fonts: { ...engine.fonts, runsOf: (letters: Parameters<typeof engine.fonts.runsOf>[0]) => (fonts.add(letters.font), engine.fonts.runsOf(letters)) } };
  const laid = laidOut(document, watched);
  assert.equal(laid.parts?.get("one/words")?.width, 48);
  assert.deepEqual([...fonts], ["Late"]);
  assert.match(JSON.stringify(resolve(laid, laid.pages![0]!)), /"font":"Late"/);
});

test("自動配置の中の個別の文字を測り直すと、その部品の中と、部品を置いた自動配置を並べ直す", () => {
  const label = (width: Sizes["width"], autoWidth: boolean) => written("あい", autoWidth, { ...(width !== undefined && { width }), height: 24 });
  const document = (button: Element, words: Element, texts: { [role: string]: string } | null) =>
    withOriginal({ list: row(hug, ["one", "last"], [0, 0, 0, 0], 5), one: instance(texts), last: shape({ width: 6, height: 6 }), button, words, icon: shape({ width: 10, height: 10 }) }, ["list"], ["button"]);
  const rects = (from: Contents) => [...["button", "words", "icon"].map((id) => Object.values(laidOut(from, engine).parts!.get(`one/${id}`)!)), placed(from, "last")[0]!.slice(1)];
  const hugging = row(hug, ["words", "icon"], [8, 16, 8, 16], 4, { x: 0, y: 0 });
  assert.deepEqual(rects(document(hugging, label(32, true), null)), [[0, 0, 78, 40], [16, 8, 32, 24], [52, 8, 10, 10], [83, 0, 6, 6]], "原本の文字");
  assert.deepEqual(rects(document(hugging, label(32, true), { words: "あいうえ" })), [[0, 0, 110, 40], [16, 8, 64, 24], [84, 8, 10, 10], [115, 0, 6, 6]], "幅が自動");
  const narrow = column({ width: 64, height: "hug" }, ["words", "icon"], [8, 16, 8, 16], 4, { x: 0, y: 0 });
  assert.deepEqual(rects(document(narrow, label("fill", false), { words: "あいうえ" })), [[0, 0, 64, 78], [16, 8, 32, 48], [16, 60, 10, 10], [69, 0, 6, 6]], "幅が親に合わせる");
});

test("グループの枠には、長方形、楕円、多角形の外へはみ出た中身も入れ、フレームの外は入れない", () => {
  const inside = (kind: Partial<Element>) => {
    const document = file({
      card: row(hug, ["group", "last"], [0, 0, 0, 0], 10),
      group: element({ group: {}, children: ["holder"] }),
      holder: element({ ...kind, children: ["spilled"], x: 5, y: 5 }, { width: 40, height: 30 }),
      spilled: shape({ width: 20, height: 10 }, { x: -15, y: 25 }),
      last: shape({ width: 6, height: 6 }),
    });
    return placed(document, "card", "group", "last").map(([, ...rect]) => rect);
  };
  const look = { opacity: 100, cornerRadius: px(0), sides: 3 };
  for (const kind of [{ rectangle: look }, { ellipse: look }, { polygon: look }]) assert.deepEqual(inside(kind), [[900, 900, 71, 35], [10, -5, 0, 0], [65, 0, 6, 6]], Object.keys(kind)[0]);
  assert.deepEqual(inside({ frame: { mode: "" } }), [[900, 900, 56, 30], [-5, -5, 0, 0], [50, 0, 6, 6]]);
});

test("間隔に割り当てた変数は、フレームのモードの値を使う", () => {
  const gaps = (mode: string, more: Partial<Contents> = {}) => {
    const card = column({ width: 10, height: "hug" }, ["a", "b"]);
    card.frame = { mode, layout: flow("vertical", [0, 0, 0, 0], { variable: "gap" }) };
    return placed(file({ card, a: shape({ width: 1, height: 1 }), b: shape({ width: 1, height: 1 }) }, more), "b")[0]![2];
  };
  assert.equal(gaps(""), 5);
  assert.equal(gaps("dark"), 21);
  assert.equal(gaps("", { mode: "dark" }), 21);
  assert.equal(gaps("", { pages: [{ id: "page", name: "", mode: "dark", children: ["card"] }] }), 21);
});

test("自動配置でないフレームやグループの中の自動配置も並べ、自動配置でない要素は変えない", () => {
  const document = file({
    card: element({ frame: { mode: "" }, children: ["free", "group"] }, { width: 300, height: 300 }),
    free: shape({ width: 5, height: 5 }, { x: 12, y: 13 }),
    group: element({ group: {}, children: ["list"] }, {}),
    list: column({ width: "hug", height: "hug" }, ["a", "b"], [1, 1, 1, 1], 2, { x: 20, y: 30 }),
    a: shape({ width: 5, height: 5 }),
    b: shape({ width: 5, height: 5 }),
  });
  assert.deepEqual(placed(document, "list", "a", "b"), [["list", 20, 30, 7, 14], ["a", 1, 1, 5, 5], ["b", 1, 8, 5, 5]]);
  const laid = laidOut(document, engine);
  for (const id of ["card", "free", "group"]) assert.equal(laid.elements![id], document.elements![id], id);
  assert.deepEqual(laidRects(document, laid), { list: { x: 20, y: 30, width: 7, height: 14 }, a: { x: 1, y: 1, width: 5, height: 5 }, b: { x: 1, y: 8, width: 5, height: 5 } });
});

test("並べた結果をもう一度並べても、変わらない", () => {
  const document = file({
    card: column({ width: 250, height: "hug" }, ["words", "group", "row"], [3, 4, 5, 6], 7),
    words: letters("折り返す文字を、もう一度測っても同じ高さになる", { width: "fill", height: 1 }),
    group: element({ group: {}, children: ["dot"] }),
    dot: shape({ width: 9, height: 9 }, { x: -3, y: 4 }),
    row: row({ width: "fill", height: 20 }, ["a", "b", "c"], [0, 0, 0, 0], 1),
    a: shape({ width: "fill", height: "fill" }),
    b: shape({ width: "fill", height: "fill" }),
    c: shape({ width: "fill", height: "fill" }),
  });
  const once = laidOut(document, engine);
  assert.deepEqual(laidOut(once, engine), once);
  assert.deepEqual(laidRects(once, laidOut(once, engine)), {});
});

test("見える中身のない「内容に合わせる」は、文書の大きさになり、中身が見えるとまた合わせる", () => {
  const emptied = (children: string[], more: Contents["elements"] = {}) =>
    placed(file({ card: column({ width: "hug", height: "hug" }, children, [1, 2, 3, 4], 100, { width: 120, height: 80 }), ...more }), "card");
  const hidden = shape({ width: 50, height: 50 }, { hidden: true });
  assert.deepEqual(emptied([]), [["card", 900, 900, 120, 80]]);
  assert.deepEqual(emptied(["a"], { a: hidden }), [["card", 900, 900, 120, 80]]);
  assert.deepEqual(emptied(["g"], { g: element({ group: {}, children: ["a"] }), a: hidden }), [["card", 900, 900, 120, 80]]);
  assert.deepEqual(emptied(["a"], { a: shape({ width: 50, height: 50 }) }), [["card", 900, 900, 56, 54]]);
});

const seen = { width: 320, height: 100 };
const hug = { width: "hug", height: "hug" } as const;
const fill = { width: "fill", height: "fill" } as const;

test("大きさを決める子が見えない「内容に合わせる」は、消えずに、文書の大きさになる", () => {
  const card = (children: string[], more: Contents["elements"], padding = [0, 0, 0, 0]) => file({ card: column(hug, children, padding, 8, seen), ...more });
  const hidden = shape({ width: 80, height: 40 }, { hidden: true });
  assert.deepEqual(placed(card(["inner"], { inner: row(fill, []) }), "card", "inner"), [["card", 900, 900, 320, 100], ["inner", 0, 0, 320, 100]], "空の自動配置");
  const ruled = card(["title", "rule"], { title: letters("見出し", { width: 240, height: 24 }, { hidden: true }), rule: shape({ width: "fill", height: 2 }) });
  assert.deepEqual(placed(ruled, "card", "rule"), [["card", 900, 900, 320, 2], ["rule", 0, 0, 320, 2]], "仕切り線だけが見える");
  const plain = card(["inner"], { inner: element({ frame: { mode: "" }, children: ["ok"] }, { width: "fill", height: 48 }), ok: shape({ width: 80, height: 40 }) });
  assert.deepEqual(placed(plain, "card", "inner"), [["card", 900, 900, 320, 48], ["inner", 0, 0, 320, 48]], "自動配置でないフレーム");
  const buttons = card(["inner"], { inner: row({ width: "fill", height: 48 }, ["ok"], [4, 4, 4, 4]), ok: hidden }, [16, 16, 16, 16]);
  assert.deepEqual(placed(buttons, "card", "inner"), [["card", 900, 900, 320, 80], ["inner", 16, 16, 288, 48]], "ボタンが見えない行");
  const nested = card(["inner"], { inner: row(fill, ["deep"]), deep: column(fill, ["ok"]), ok: hidden });
  assert.deepEqual(placed(nested, "card", "inner", "deep"), [["card", 900, 900, 320, 100], ["inner", 0, 0, 320, 100], ["deep", 0, 0, 320, 100]], "行の中の行");
});

test("大きさを決める子が 1 つでも見えれば、「内容に合わせる」は、それに合わせる", () => {
  const width = (child: Element, more: Contents["elements"] = {}) =>
    laidOut(file({ card: column(hug, ["rule", "child"], [0, 0, 0, 0], 0, seen), rule: shape({ width: "fill", height: 2 }), child, ...more }), engine).elements!.card!.width;
  const ok = shape({ width: 80, height: 40 });
  assert.equal(width(ok), 80, "固定");
  assert.equal(width(letters("ああ", { width: "fill", height: 24 })), 32, "親に合わせる文字");
  assert.equal(width(element({ image: {} }, { width: 60, height: 30 })), 60, "画像");
  assert.equal(width(row(hug, ["ok"]), { ok }), 80, "内容に合わせるフレーム");
  assert.equal(width(element({ group: {}, children: ["ok"] }), { ok }), 80, "グループ");
  assert.equal(width(row(fill, ["deep"]), { deep: column(fill, ["ok"]), ok }), 80, "親に合わせる行の中の行");
});

test("大きさを決める子が見えない「内容に合わせる」も、余白と間隔より小さくしない", () => {
  const card = (width: number) =>
    file({ card: row(hug, ["a", "b"], [16, 16, 16, 16], 8, { width, height: 10 }), a: row(fill, [], [4, 4, 4, 4]), b: row(fill, []) });
  assert.deepEqual(placed(card(10), "card", "a", "b"), [["card", 900, 900, 56, 40], ["a", 16, 16, 8, 8], ["b", 32, 16, 8, 8]]);
  assert.deepEqual(placed(card(100), "card", "a", "b"), [["card", 900, 900, 100, 40], ["a", 16, 16, 30, 8], ["b", 54, 16, 30, 8]]);
});

test("子のない自動配置と、子より小さい自動配置でも、0 以上の大きさになる", () => {
  const empty = file({ card: row(hug, ["inner", "a"]), inner: row(fill, [], [1, 2, 3, 4], 100), a: shape({ width: 5, height: 5 }) });
  assert.deepEqual(placed(empty, "card", "inner"), [["card", 900, 900, 11, 5], ["inner", 0, 0, 6, 5]]);
  const crowded = file({ card: row({ width: 10, height: 10 }, ["a", "b"], [20, 20, 20, 20], 5), a: shape({ width: "fill", height: "fill" }), b: shape({ width: 50, height: 50 }) });
  assert.deepEqual(placed(crowded, "card", "a", "b"), [["card", 900, 900, 10, 10], ["a", 20, 20, 0, 0], ["b", 25, 20, 50, 50]]);
});

test("自動配置のない文書と、参照が欠けた文書は、そのまま返す", () => {
  const plain = file({ card: element({ frame: { mode: "" } }, { width: 1, height: 1 }) });
  assert.equal(laidOut(plain, engine), plain);
  const broken = file({ card: column({ width: 1, height: "hug" }, ["gone"]) });
  assert.equal(laidOut(broken, engine), broken);
});

test("送る前の計算は、並べる文字の書体の読み込みを待つ", async () => {
  const words = letters("あいうえお", { width: "fill", height: 1 });
  words.text!.font = "Late";
  const document = file({ card: column({ width: "hug", height: "hug" }, ["words"]), words });
  let arrive = () => {};
  const late = engineWith(() => new Promise((resolve) => (arrive = () => resolve(undefined))));
  let settled = false;
  const laying = laidOutWithFonts(late, document).finally(() => (settled = true));
  await new Promise(setImmediate);
  assert.equal(settled, false, "読み終わるまで計算しない");
  arrive();
  assert.equal((await laying).elements!.card!.width, 80);
  const plain = file({ card: { ...words, widthBy: undefined } });
  const asked: string[] = [];
  const another = engineWith(async (name) => {
    asked.push(name);
    return undefined;
  });
  assert.equal(await laidOutWithFonts(another, plain), plain);
  assert.deepEqual(asked, [], "自動配置のない文書では、書体を読まない");
});

test("送る前の計算は、個別の文字に要る書体も読み込む", async () => {
  const asked: string[] = [];
  const another = engineWith(async (name) => {
    asked.push(name);
    return undefined;
  });
  const document = (own: string) => withOriginal({ one: instance({ words: own }), words: written("あ", true, { width: 16, height: 24 }) }, ["one"], ["words"]);
  assert.equal((await laidOutWithFonts(another, document("いろは"))).parts!.get("one/words")!.width, 48);
  assert.deepEqual(asked, []);
  await laidOutWithFonts(another, document("いろは😀"));
  assert.deepEqual(asked, ["AppleColorEmoji"], "原本にない絵文字");
});

test("ほかの計算が先に読み込んだ書体でも、それを使うページを開いたら並べ直す", async () => {
  const words = letters("WWWWiiii", { width: "fill", height: 1 });
  words.text!.font = "Late";
  const document = file({ card: column({ width: "hug", height: "hug" }, ["words"]), words });
  const engine = engineWith(async () => new Uint8Array(font).buffer);
  const shown = (await withFonts(engine, []))!;
  await laidOutWithFonts(engine, document);
  const arrived = await withFonts(shown, [words.text!]);
  assert.ok(arrived && arrived !== shown, "並べ直すための、新しい値を返す");
  assert.ok(!(await withFonts(arrived, [words.text!])), "増えていなければ、並べ直さない");
});
