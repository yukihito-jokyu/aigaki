import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Color, Contents, Element, Layout, Value } from "./document.ts";
import { foreseen, laidOut, laidOutWithFonts, laidRects, opened, partRects, staysFrom, withFonts } from "./layout.ts";
import { createEngine } from "./painter.ts";
import { partOf, type Node, resolve } from "./scene.ts";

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
  rowGap: px(0),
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

const rects = (document: Contents) => Object.entries(laidOut(document, engine).elements!).map(([id, element]) => [id, element!.x, element!.y, element!.width, element!.height]);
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

test("原本は、ページのモードの間隔と色で出す。画面の中にあれば、画面のモードにする", () => {
  const elements = {
    root: element({ x: 0, y: 0, group: {}, children: ["row"] }),
    row: element({ x: 0, y: 0, frame: { mode: "", layout: flow("horizontal", [0, 0, 0, 0], { variable: "gap" }) }, children: ["dot", "last"] }, { width: 72, height: 10 }),
    dot: shape({ width: 20, height: 10 }),
    last: shape({ width: 5, height: 5 }, { rectangle: { opacity: 100, cornerRadius: px(0), fill: { variable: "ink" } } }),
  };
  const [light, dark] = [{ r: 1, g: 1, b: 1, a: 255 }, { r: 2, g: 2, b: 2, a: 255 }];
  const lastIn = (mode: string, page = "", screen?: string) => {
    const around = screen === undefined ? {} : { screen: element({ x: 0, y: 0, frame: { mode: screen }, children: ["root"] }) };
    const children = screen === undefined ? ["root"] : ["screen"];
    const document = file({ ...elements, ...around }, { mode, colors: { ink: { light, dark } }, pages: [{ id: "page", name: "", mode: page, children }], components: { card: [{ choice: null, root: "root" }] } });
    const nodes = resolve(laidOut(document, engine), document.pages![0]!);
    const [row] = nodes[0]!.id === "screen" && nodes[0]!.type === "frame" ? nodes[0]!.children : nodes;
    const last = row!.type === "frame" && row!.children[1]!;
    return last && last.type === "rectangle" && [last.x, last.fill];
  };
  assert.deepEqual([lastIn("light"), lastIn("dark")], [[24, light], [40, dark]], "ファイル");
  assert.deepEqual([lastIn("light", "dark"), lastIn("dark", "light")], [[40, dark], [24, light]], "ページ");
  assert.deepEqual([lastIn("light", "light", "dark"), lastIn("dark", "dark", "light")], [[40, dark], [24, light]], "画面");
});

test("ファイル、ページ、画面、中のフレームのモードのどの組み合わせでも、色と間隔と、「親に合わせる」文字に合わせる幅が、内側から最初に見つかったモードの値になる。置いた部品も同じで、直接の色は変わらない", () => {
  const [light, dark] = [{ r: 1, g: 1, b: 1, a: 255 }, { r: 2, g: 2, b: 2, a: 255 }];
  const ink = { variable: "ink" };
  const filled = (mode: string, fill: Value<Color>, more: Partial<Element> = {}) => element({ x: 0, y: 0, frame: { mode, fill, layout: flow("horizontal", [0, 0, 0, 0], { variable: "gap" }) }, ...more }, { width: 90, height: 90 });
  const drawn = (base: string, page: string, screen: string, inner: string) => {
    const document = file(
      {
        screen: filled(screen, ink, { children: ["plain", "inner"] }),
        plain: shape({ width: 10, height: 10 }, { rectangle: { opacity: 100, cornerRadius: px(0), fill: { direct: black } } }),
        inner: filled(inner, ink, { children: ["placed"] }),
        placed: element({ x: 0, y: 0, instance: { component: "card", choice: null, texts: null } }),
        root: element({ x: 0, y: 0, group: {}, children: ["row"] }),
        row: filled("", ink, { children: ["dot", "last", "note"] }),
        dot: shape({ width: 10, height: 10 }),
        last: shape({ width: 5, height: 5 }),
        note: column({ width: "hug", height: "hug" }, ["words"]),
        words: element({ text: { text: "あ", role: "", color: black, fontSize: { variable: "gap" }, font: "", lineHeight: null, align: "", autoWidth: false } }, { width: "fill" }),
      },
      {
        mode: base,
        colors: { ink: { light, dark } },
        pages: [{ id: "page", name: "", mode: page, children: ["screen"] }, { id: "parts", name: "", mode: "", children: ["root"] }],
        components: { card: [{ choice: null, root: "root" }] },
      },
    );
    const nodes = (all: Node[]): Node[] => all.flatMap((node) => [node, ...("children" in node ? nodes(node.children) : [])]);
    const [around, plain, inside, row, dot, last, note] = nodes(resolve(laidOut(document, engine), document.pages![0]!));
    const fill = (node?: Node) => node && "fill" in node && node.fill;
    assert.deepEqual(fill(plain), black, "直接の色");
    return [fill(around), inside!.x - plain!.x - 10, fill(inside), fill(row), last!.x - dot!.x - 10, note && "width" in note && note.width];
  };
  for (const base of ["light", "dark"])
    for (const page of ["", "light", "dark"])
      for (const screen of ["", "light", "dark"])
        for (const inner of ["", "light", "dark"]) {
          const outside = screen || page || base;
          const [shown, within] = [outside, inner || outside].map((mode) => (mode === "dark" ? [dark, 20] : [light, 4]));
          assert.deepEqual(drawn(base, page, screen, inner), [...shown!, within![0], ...within!, within![1]], `ファイル ${base}、ページ ${page}、画面 ${screen}、中 ${inner}`);
        }
});

test("原本の中に同じ部品が入った、検査を通る前の文書でも、並べる計算が終わる", () => {
  const part = element({ x: 0, y: 0, instance: { component: "card", choice: null, texts: { words: "長い文字" } } });
  const document = file(
    {
      flowing: column({ width: "hug", height: "hug" }, ["placed", "last"], [0, 0, 0, 0], 5),
      placed: part,
      last: shape({ width: 6, height: 6 }),
      root: element({ x: 0, y: 0, group: {}, children: ["row"] }),
      row: row({ width: "hug", height: "hug" }, ["dot", "words", "itself"]),
      dot: shape({ width: 20, height: 10 }),
      words: letters("字", { width: "hug", height: 1 }),
      itself: part,
    },
    { pages: [{ id: "page", name: "", mode: "", children: ["flowing", "root"] }], components: { card: [{ choice: null, root: "root" }] } },
  );
  const laid = laidOut(document, engine);
  assert.ok(laid.parts!.has(partOf("placed", "row")));
  assert.ok(resolve(laid, document.pages![0]!).length > 0);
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
      root: element({ x: 0, y: 0, group: {}, children: ["row", "loose"] }),
      row: element({ x: -5, y: 0, frame: { mode: "", layout: flow("horizontal", [0, 0, 0, 0], { variable: "gap" }) }, children: ["dot", "words"] }, { width: 72, height: "hug" }),
      dot: shape({ width: 20, height: 10 }),
      words: letters("あいう", { width: "fill", height: 1 }),
      loose: shape({ width: 9, height: 9 }, { x: 1, y: 100 }),
    },
    {
      pages: [
        { id: "page", name: "", mode: "", children: ["light", "dark", "flowing"] },
        { id: "parts", name: "", mode: "", children: ["root"] },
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
    pages: [{ id: "page", name: "", mode: "", children }, { id: "parts", name: "", mode: "", children: ["root"] }],
    components: { card: [{ choice: null, root: "root" }] },
    numbers: { size: { light: 10, dark: 20 } },
    ...more,
  });

test("個別の文字は、原本の設定と、置いた所のモードで測り直す。自動配置のないファイルでも、非表示の文字でも測る。左上と、個別の文字も変数もない所は変えない", () => {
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
  const plain = withOriginal({ one: instance({ auto: "あいう" }), auto: written("あ", true, { width: 16, height: 24 }) }, ["one"], ["auto"]);
  assert.equal(laidOut(plain, engine).parts?.get("one/auto")?.width, 48, "変数を使う文字がないファイル");
  assert.deepEqual([...laidOut(document).parts!].filter(([id]) => id.endsWith("/auto")).map(([, { width, height }]) => [width, height]), [[16, 24], [16, 24]], "文字を測れない間は、原本の大きさにする");
});

test("置いた部品を中の要素に開いても、描く形は変わらない。写しの識別子は「部品/要素」になる", () => {
  const states = [{ choice: ["通常"], root: "root" }, { choice: ["選択中"], root: "chosen" }];
  const inside = { dot: shape({ width: 20, height: 10 }), words: letters("あ", { width: "fill", height: 1 }), sized: written("あ", true, { width: 10, height: 24 }, {}, { variable: "size" }), hidden: shape({ width: 9, height: 9 }, { hidden: true }), nested: instance() };
  const document = withOriginal(
    {
      one: instance({ words: "あいうえお" }),
      dark: element({ frame: { mode: "dark" }, children: ["two", "beside"] }, { width: 300, height: 300 }),
      two: element({ instance: { component: "card", choice: ["選択中"], texts: { mark: "済" } } }),
      beside: shape({ width: 5, height: 5 }),
      flowing: column({ width: "hug", height: "hug" }, ["three", "last"], [0, 0, 0, 0], 5),
      three: instance(),
      last: shape({ width: 6, height: 6 }),
      row: element({ x: 0, y: 0, frame: { mode: "", layout: flow("horizontal", [0, 0, 0, 0], { variable: "size" }) }, children: ["dot", "words"] }, { width: 100, height: "hug" }),
      ...inside,
      chosen: element({ group: {}, children: ["mark", "star"] }),
      mark: written("未", false, { width: 30, height: 24 }),
      star: element({ polygon: { opacity: 50, sides: 5 }, x: 40, y: 0 }, { width: 10, height: 10 }),
    },
    ["one", "dark", "flowing"],
    ["row", "sized", "hidden", "nested"],
    { components: { card: states } },
  );
  const laid = laidOut(document, engine);
  const drawn = (nodes: Node[]): unknown[] => nodes.map(({ id: _, locked: __, ...node }) => ("children" in node ? { ...node, children: drawn(node.children) } : node));
  for (const page of document.pages!) assert.deepEqual(drawn(resolve(opened(laid), page)), drawn(resolve(laid, page)), page.id);
  assert.deepEqual(resolve(opened(laid), document.pages![0]!).map(({ id }) => id), ["one/row", "one/sized", "dark", "flowing"]);
});

const size = (light: number, dark = light) => ({ numbers: { size: { name: "", light, dark } } });
const bySize = (sizes: Sizes, autoWidth: boolean, more: Partial<Element> = {}) => written("あいうえお", autoWidth, sizes, more, { variable: "size" });

test("大きさか行間に変数を使う文字は、変数の値が変わると、幅が自動でも固定でも測り直す。非表示でもロック中でも測り、位置は変えない", () => {
  const spaced = written("あいうえお", false, { width: 48, height: 24 });
  spaced.text!.lineHeight = { variable: "size" };
  const document = (light: number, dark = light) =>
    file(
      { auto: bySize({ width: 80, height: 24 }, true, { locked: true }), fixed: bySize({ width: 80, height: 24 }, false, { hidden: true }), spaced, plain: written("あいうえお", true, { width: 1, height: 1 }) },
      { ...size(light, dark), pages: [{ id: "page", name: "", mode: "dark", children: ["auto", "fixed", "spaced", "plain"] }] },
    );
  const ids = ["auto", "fixed", "spaced", "plain"];
  assert.deepEqual(placed(document(16), ...ids), [["auto", 3, 4, 80, 24], ["fixed", 3, 4, 80, 24], ["spaced", 3, 4, 48, 32], ["plain", 3, 4, 1, 1]]);
  assert.deepEqual(placed(document(1, 40), ...ids), [["auto", 3, 4, 200, 24], ["fixed", 3, 4, 80, 72], ["spaced", 3, 4, 48, 80], ["plain", 3, 4, 1, 1]], "ページのモードの値で測る");
  assert.equal(laidOut(document(40)).elements!.auto!.width, 80, "描画の準備ができる前は、文書の大きさを使う");
});

test("置いた部品の中の、大きさに変数を使う文字は、置いた所のモードで測る", () => {
  const document = withOriginal(
    { night: element({ frame: { mode: "dark" }, children: ["two"] }, { width: 300, height: 300 }), one: instance(), two: instance(), words: bySize({ width: 80, height: 24 }, true) },
    ["one", "night"],
    ["words"],
    size(16, 40),
  );
  const laid = laidOut(document, engine);
  const widthOf = (id: string) => laid.parts!.get(partOf(id, "words"))!.width;
  assert.deepEqual([widthOf("one"), widthOf("two"), laid.elements!.words!.width], [80, 200, 80]);
});

test("コピーと貼り付けには、置いた部品の中の、原本と違う位置と大きさだけを添える", () => {
  const document = withOriginal(
    { one: instance({ words: "あいう" }), two: instance(), words: written("あ", true, { width: 16, height: 24 }), dot: shape({ width: 9, height: 9 }) },
    ["one", "two"],
    ["list", "words"],
  );
  document.elements!.list = row({ width: "hug", height: "hug" }, ["label", "dot"], [0, 0, 0, 0], 1, { x: 5, y: 6 });
  document.elements!.label = written("あ", true, { width: 16, height: 24 });
  document.elements!.one!.instance!.texts!.label = "あい";
  const laid = laidOut(document, engine);
  assert.deepEqual(Object.keys(laidRects(document, laid)).sort(), ["dot", "label", "list"], "ほかの操作に添える値には、部品の中を入れない");
  assert.deepEqual(partRects(laid), {
    "one/list": { x: 5, y: 6, width: 42, height: 24 },
    "one/label": { x: 0, y: 0, width: 32, height: 24 },
    "one/dot": { x: 33, y: 0, width: 9, height: 9 },
    "one/words": { x: 3, y: 4, width: 48, height: 24 },
  });
  const sized = withOriginal(
    { night: element({ frame: { mode: "dark" }, children: ["two"] }, { width: 300, height: 300 }), one: instance(), two: instance(), words: bySize({ width: 80, height: 24 }, true) },
    ["one", "night"],
    ["words"],
    size(16, 40),
  );
  assert.deepEqual(partRects(laidOut(sized, engine)), { "two/words": { x: 3, y: 4, width: 200, height: 24 } }, "変数の値が、置いた所のモードで違う");
});

test("組み合わせを替えた部品では、選んだ原本の中の、個別の文字で変わった大きさだけを、コピーと貼り付けに添える", () => {
  const label = written("あ", true, { width: 16, height: 24 });
  const labeled = { ...label, text: { ...label.text!, role: "label" } };
  const choosing = (choice: string) =>
    withOriginal(
      { one: element({ instance: { component: "card", choice: [choice], texts: { label: "あいう" } } }), normal: labeled, off: element({ group: {}, children: ["disabled"] }), disabled: labeled },
      ["one"],
      ["normal"],
      { components: { card: [{ choice: ["通常"], root: "root" }, { choice: ["無効"], root: "off" }] } },
    );
  const rect = { x: 3, y: 4, width: 48, height: 24 };
  assert.deepEqual(["通常", "無効"].map((choice) => partRects(laidOut(choosing(choice), engine))), [{ "one/normal": rect }, { "one/disabled": rect }]);
});

test("自動配置の中では、変数で文字が大きくなると、次の要素も動く。「親に合わせる」文字は、決まった幅で折り返す", () => {
  const document = (light: number, words: Element) => file({ card: column({ width: 80, height: "hug" }, ["words", "next"], [0, 0, 0, 0], 5), words, next: shape({ width: 10, height: 10 }) }, size(light));
  const auto = bySize({ width: 80, height: 24 }, true);
  assert.deepEqual([placed(document(16, auto), "words", "next"), placed(document(40, auto), "words", "next")], [[["words", 0, 0, 80, 24], ["next", 0, 29, 10, 10]], [["words", 0, 0, 200, 24], ["next", 0, 29, 10, 10]]]);
  for (const text of [bySize({ width: 80, height: 24 }, false), bySize({ width: "fill", height: 24 }, false)])
    assert.deepEqual([placed(document(16, text), "words", "next"), placed(document(40, text), "words", "next")], [[["words", 0, 0, 80, 24], ["next", 0, 29, 10, 10]], [["words", 0, 0, 80, 72], ["next", 0, 77, 10, 10]]]);
});

test("大きさの変数が 0 か、表示できない値の文字は、文書の大きさにする", () => {
  for (const light of [0, 1e39]) {
    const unspaced = bySize({ width: 80, height: 24 }, true);
    unspaced.text!.lineHeight = null;
    const document = withOriginal({ one: instance(), own: instance({ words: "かきくけこさ" }), spaced: bySize({ width: 80, height: 24 }, true), unspaced }, ["one", "own", "spaced", "unspaced"], ["words"], size(light));
    document.elements!.words = bySize({ width: 80, height: 24 }, true);
    assert.deepEqual(placed(document, "spaced", "unspaced", "words"), [["spaced", 3, 4, 80, 24], ["unspaced", 3, 4, 80, 24], ["words", 3, 4, 80, 24]], `${light}`);
    for (const id of ["one", "own"]) assert.partialDeepStrictEqual(laidOut(document, engine).parts!.get(partOf(id, "words")), { x: 3, y: 4, width: 80, height: 24 }, `${id} ${light}`);
  }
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

const wraps = (holder: Element, wrap = true): Element => ({ ...holder, frame: { ...holder.frame!, layout: { ...holder.frame!.layout!, ...(wrap && { wrap }) } } });
const turned = (document: Contents): Contents => ({
  ...document,
  elements: Object.fromEntries(
    Object.entries(document.elements!).map(([id, element]) => {
      const { x, y, width, height, widthBy, heightBy, frame, text } = element!;
      if (text) return [id, element];
      const { direction, padding, ...rest } = frame?.layout ?? flow("", [0, 0, 0, 0], px(0));
      const { top, right, bottom, left } = padding;
      const layout = { ...rest, direction: direction === "vertical" ? "horizontal" : "vertical", padding: { top: left, right: bottom, bottom: right, left: top } };
      return [id, { ...element!, x: y, y: x, width: height, height: width, widthBy: heightBy, heightBy: widthBy, ...(frame && { frame: { ...frame, ...(frame.layout && { layout }) } }) }];
    }),
  ),
});
const lined = (elements: Contents["elements"], expected: { [id: string]: number[] }, message?: string, more: Partial<Contents> = {}) => {
  const document = file(elements, more);
  const ids = Object.keys(expected);
  const rectsIn = (contents: Contents) => Object.fromEntries(placed(contents, ...ids).map(([id, ...rect]) => [id, id === "card" ? rect.slice(2) : rect]));
  assert.deepEqual(rectsIn(document), expected, `横 ${message}`);
  const mirrored = Object.entries(expected).map(([id, rect]) => [id, rect.length === 2 ? rect.toReversed() : [rect[1], rect[0], rect[3], rect[2]]]);
  assert.deepEqual(rectsIn(turned(document)), Object.fromEntries(mirrored), `縦 ${message}`);
};
const box = (width: Sizes["width"], height: Sizes["height"]) => shape({ width, height });
const none = [0, 0, 0, 0];

test("幅か高さが 0 の要素は、その向きの大きさを決める子に数えない。文字は、空でも数える", () => {
  const line = box(80, 0);
  const card = (children: string[], wrap = false) => wraps(row({ width: 200, height: "hug" }, children, none, 0, { height: 100 }), wrap);
  const grouped = (...places: number[]) => ({ line: element({ group: {}, children: places.map(String) }), ...Object.fromEntries(places.map((y) => [y, { ...line, x: 0, y }])) });
  for (const wrap of [false, true]) {
    const both = { line, box: box(50, "fill") };
    lined({ card: card(["line", "box"], wrap), ...both }, { card: [200, 100], line: [0, 0, 80, 0], box: [80, 0, 50, 100] }, `線と、親に合わせる図形（折り返し ${wrap}）`);
    lined({ card: card(["line", "box", "other"], wrap), ...both, other: box(9, 40) }, { card: [200, 40], box: [80, 0, 50, 40] }, `ほかに決まる図形がある（折り返し ${wrap}）`);
  }
  lined({ card: card(["line"]), line }, { card: [200, 100], line: [0, 0, 80, 0] }, "線だけ");
  lined({ card: card(["line"]), ...grouped(5) }, { card: [200, 100] }, "線だけのグループ");
  lined({ card: card(["line"]), ...grouped(5, 25) }, { card: [200, 20] }, "離れた線のグループ");
  lined({ card: card(["line", "inner"]), line, inner: row(fill, ["box"], [2, 2, 2, 2]), box: box("fill", "fill") }, { card: [200, 100], inner: [80, 0, 120, 100], box: [2, 2, 116, 96] }, "線と、親に合わせる図形の行");
  lined({ card: column({ width: 200, height: "hug" }, ["line"], none, 0, { height: 100 }), line }, { card: [200, 100], line: [0, 0, 80, 0] }, "並ぶ向きに長さがない線だけ");
  for (const width of [0, "fill"] as const) {
    const typing = file({ card: row(hug, ["inner"], [4, 4, 4, 4], 0, seen), inner: row(fill, ["text"]), text: letters("", { width, height: 24 }) });
    assert.deepEqual(placed(typing, "card"), [["card", 900, 900, 8, 32]], `空の文字 ${width}`);
  }
  for (const inner of [element({ group: {}, children: ["text"] }), row(hug, ["text"], none, 0, { width: 48 })]) {
    const typing = file({ card: column(hug, ["inner", "rule"], [4, 4, 4, 4], 0, seen), inner, text: letters("", { width: 0, height: 24 }), rule: box("fill", 2) });
    assert.deepEqual(placed(typing, "card"), [["card", 900, 900, 8, 34]], "グループか行の中の空の文字");
  }
});

test("線しか入っていない「内容に合わせる」は、余白と間隔の大きさになる", () => {
  const line = box(80, 0);
  const card = (children: string[], wrap = false) => wraps(row({ width: 200, height: "hug" }, children, [8, 0, 8, 0], 6, { height: 60 }), wrap);
  for (const wrap of [false, true]) {
    lined({ card: card(["line"], wrap), line }, { card: [200, 16], line: [0, 8, 80, 0] }, `余白のある仕切り線（折り返し ${wrap}）`);
    lined({ card: card(["line", "box"], wrap), line, box: shape({ width: 50, height: 40 }, { hidden: true }) }, { card: [200, 60] }, `箱を隠した（折り返し ${wrap}）`);
    lined({ card: card(["line", "box"], wrap), line, box: box(50, "fill") }, { card: [200, 60], box: [86, 8, 50, 44] }, `親に合わせる図形が見える（折り返し ${wrap}）`);
  }
  const mark = column({ width: 200, height: "hug" }, ["a", "b", "c"], [8, 0, 8, 0], 6, { height: 90 });
  lined({ card: mark, a: line, b: line, c: line }, { card: [200, 28], a: [0, 8, 80, 0], b: [0, 14, 80, 0], c: [0, 20, 80, 0] }, "横線 3 本");
  const list = column({ width: 200, height: "hug" }, ["title", "rule", "text"], none, 4);
  lined({ card: list, title: box(90, 24), rule: card(["line"]), line, text: box(90, 40) }, { card: [200, 88], rule: [0, 28, 200, 16], text: [0, 48, 90, 40] }, "見出しと本文の間の仕切り線");
});

test("線と一緒に入れた箱を、2 つとも隠してから 1 つを出しても、箱は消えない", () => {
  let height = 60;
  const heights = [["blue"], ["blue", "red"], ["blue"]].map((hidden) => {
    const card = row({ width: 200, height: "hug" }, ["red", "line", "blue"], [8, 0, 8, 0], 6, { height });
    const red = shape({ width: 50, height: "fill" }, { hidden: hidden.includes("red") });
    const { elements } = laidOut(file({ card, red, line: box(80, 0), blue: shape({ width: 50, height: 40 }, { hidden: hidden.includes("blue") }) }), engine);
    height = elements!.card!.height; // 見える中身が変わると、文書は、見えていた高さを残す
    return [height, elements!.red!.height];
  });
  assert.deepEqual([heights[0], heights[2]], [[60, 44], [60, 44]]);
});

test("幅 100 の要素を 3 つ、間隔 10 で折り返すと、幅 320 で 1 行、319 で 3 つ目だけが次の行に移る。切ると 1 行に戻る。縦では次の列に移る", () => {
  const three = { a: box(100, 40), b: box(100, 40), c: box(100, 40) };
  const card = (width: number, wrap: boolean) => ({ card: wraps(row({ width, height: "hug" }, ["a", "b", "c"], none, 10), wrap), ...three });
  lined(card(320, true), { card: [320, 40], a: [0, 0, 100, 40], b: [110, 0, 100, 40], c: [220, 0, 100, 40] }, "320");
  lined(card(319, true), { card: [319, 90], a: [0, 0, 100, 40], b: [110, 0, 100, 40], c: [0, 50, 100, 40] }, "319");
  lined(card(319, false), { card: [319, 40], a: [0, 0, 100, 40], b: [110, 0, 100, 40], c: [220, 0, 100, 40] }, "折り返しを切った");
});

test("固定と「親に合わせる」の幅では折り返し、「内容に合わせる」の幅では折り返さない。「内容に合わせる」高さは、行の合計になる", () => {
  const card = (width: Sizes["width"], height: Sizes["height"]) => ({
    card: row({ width: 191, height: 200 }, ["list"], [10, 10, 10, 10]),
    list: wraps(row({ width, height }, ["a", "b", "c"], [1, 2, 3, 4], 10)),
    a: box(50, 20),
    b: box(50, 30),
    c: box(50, 25),
  });
  const broken = { a: [4, 1, 50, 20], b: [64, 1, 50, 30], c: [4, 41, 50, 25] };
  for (const [width, length] of [[171, 171], ["fill", 171]] as const) {
    lined(card(width, 90), { list: [10, 10, length, 90], ...broken }, `${width} 固定`);
    lined(card(width, "fill"), { list: [10, 10, length, 180], ...broken }, `${width} fill`);
    lined(card(width, "hug"), { list: [10, 10, length, 69], ...broken }, `${width} hug`);
  }
  const straight = { a: [4, 1, 50, 20], b: [64, 1, 50, 30], c: [124, 1, 50, 25] };
  for (const [height, length] of [[90, 90], ["fill", 180], ["hug", 34]] as const) lined(card("hug", height), { list: [10, 10, 176, length], ...straight }, `hug ${height}`);
  lined({ card: wraps(row({ width: "hug", height: 20 }, ["a", "empty"], none, 10)), a: box(50, 20), empty: row({ width: "fill", height: 20 }, []) }, { card: [60, 20], empty: [60, 0, 0, 20] }, "空のカードがある hug");
});

test("1 行に収まるときは、折り返さないときと同じ結果になる", () => {
  const same = (card: Element, inside: Contents["elements"], message: string) => {
    for (const way of [(document: Contents) => document, turned]) assert.deepEqual(rects(way(file({ card: wraps(card), ...inside }))), rects(way(file({ card, ...inside }))), message);
  };
  for (const [height, tall] of [[100, 40], ["hug", 40], [100, 140]] as const)
    same(row({ width: 300, height }, ["a", "b", "c", "d"], [5, 6, 7, 8], 9), { a: box(60, tall), b: box("fill", "fill"), c: letters("あいう", { width: "fill", height: 24 }), d: row({ width: "hug", height: "fill" }, ["e"]), e: box(30, 200) }, `高さ ${height} と ${tall}`);
  same(row({ width: 400, height: "hug" }, ["title", "space", "ok"], none, 10), { title: box(80, 40), space: element({ frame: { mode: "" } }, { width: "fill", height: 1 }), ok: box(80, 40) }, "見出し、すき間、ボタン");
  same(row({ width: 320, height: 40 }, ["a", "b", "c"], none, 10), { a: box("fill", "fill"), b: box("fill", "fill"), c: box("fill", "fill") }, "等分の 3 色");
  same(column({ width: 200, height: 300 }, ["title", "photo", "ok"], none, 10), { title: box("fill", 24), photo: box("fill", "fill"), ok: box("fill", 40) }, "見出し、余りを埋める枠、ボタン");
  const cards = { a: column({ width: "fill", height: "hug" }, ["words"], [8, 8, 8, 8]), words: letters("注文の一覧", { width: "fill", height: 24 }), b: column({ width: "fill", height: "hug" }, [], [8, 8, 8, 8]) };
  same(row({ width: 320, height: "hug" }, ["a", "b"], none, 10), cards, "片方の文字を消したカード");
  const squeezed = file({ card: wraps(row({ width: 200, height: 24 }, ["a", "words"], none, 10)), a: box(150, 24), words: cards.words });
  assert.deepEqual(placed(squeezed, "words"), [["words", 0, 34, 200, 24]], "自然な幅より縮んでいた文字は、次の行へ移る");
});

test("1 つだけで幅を超える要素は、その行に 1 つだけ置き、大きさを変えず、空の行を作らない", () => {
  const card = (...children: string[]) => ({ card: wraps(row({ width: 100, height: "hug" }, children, none, 10)), wide: box(150, 20), a: box(40, 20), b: box(40, 20) });
  lined(card("wide", "a", "b"), { card: [100, 50], wide: [0, 0, 150, 20], a: [0, 30, 40, 20], b: [50, 30, 40, 20] }, "先頭");
  lined(card("a", "wide", "b"), { card: [100, 80], a: [0, 0, 40, 20], wide: [0, 30, 150, 20], b: [0, 60, 40, 20] }, "途中");
  lined(card("a", "b", "wide"), { card: [100, 50], a: [0, 0, 40, 20], b: [50, 0, 40, 20], wide: [0, 30, 150, 20] }, "最後");
  lined(card("wide"), { card: [100, 20], wide: [0, 0, 150, 20] }, "1 つだけ");
  lined({ ...card("wide", "a", "c"), c: box(51, 20) }, { a: [0, 30, 40, 20], c: [0, 60, 51, 20] }, "2 行目でも、間隔を入れて数える");
});

test("幅を超えても、0.01 までは折り返さない", () => {
  const card = (width: number) => ({ card: wraps(row({ width, height: "hug" }, ["a", "b", "c"])), a: box(33.333334, 10), b: box(33.333334, 10), c: box(33.333334, 10) });
  lined(card(100), { card: [100, 10], c: [66.666668, 0, 33.333334, 10] }, "丸めた 3 等分");
  lined(card(99.991), { card: [99.991, 10], c: [66.666668, 0, 33.333334, 10] }, "0.009 超えた");
  lined(card(99.989), { card: [99.989, 20], c: [0, 10, 33.333334, 10] }, "0.011 超えた");
});

test("幅を「親に合わせる」要素は、自然な幅で数えて行に分け、行ごとに残りを等分する。自然な幅がないものは、1 と数える", () => {
  const card = (width: number, children: string[], more: Contents["elements"]) => ({ card: wraps(row({ width, height: "hug" }, children, none, 10)), a: box(100, 20), b: box(100, 20), ...more });
  const cards = { wide: row({ width: "fill", height: 20 }, ["w"]), w: box(80, 20), narrow: row({ width: "fill", height: 20 }, ["n"]), n: box(30, 20) };
  lined(card(200, ["a", "wide"], cards), { a: [0, 0, 100, 20], wide: [110, 0, 90, 20] }, "入るカード");
  lined(card(189, ["a", "wide"], cards), { a: [0, 0, 100, 20], wide: [0, 30, 189, 20] }, "入らないカード");
  lined(card(200, ["a", "wide", "b", "narrow"], cards), { wide: [110, 0, 90, 20], b: [0, 30, 100, 20], narrow: [110, 30, 90, 20] }, "行ごとに分ける");
  lined(card(250, ["wide", "a", "narrow", "b"], cards), { wide: [0, 0, 65, 20], a: [75, 0, 100, 20], narrow: [185, 0, 65, 20], b: [0, 30, 100, 20] }, "2 つで分ける行");
  const words = (width: number) => file(card(width, ["a", "words"], { words: letters("あいうえお", { width: "fill", height: 24 }) }));
  assert.deepEqual(placed(words(190), "words"), [["words", 110, 0, 80, 24]], "入る文字");
  assert.deepEqual(placed(words(189), "words"), [["words", 0, 30, 189, 24]], "入らない文字");

  const three = (width: number, second: Element) => card(width, ["a", "second", "b"], { second });
  lined(three(220, box(100, 20)), { card: [220, 50], second: [110, 0, 100, 20], b: [0, 30, 100, 20] }, "固定の箱 3 つ");
  lined(three(220, box(0, 20)), { card: [220, 20], second: [110, 0, 0, 20], b: [120, 0, 100, 20] }, "幅 0 に固定した要素は、0 と数える");
  for (const width of [1, 100, 300]) {
    const second = { ...box("fill", 20), width };
    lined(three(220, second), { card: [220, 50], a: [0, 0, 100, 20], second: [110, 0, 110, 20], b: [0, 30, 100, 20] }, `220。前の幅 ${width}`);
    lined(three(221, second), { card: [221, 20], second: [110, 0, 1, 20], b: [121, 0, 100, 20] }, `221。前の幅 ${width}`);
    lined(three(230, second), { card: [230, 20], second: [110, 0, 10, 20], b: [130, 0, 100, 20] }, `230。前の幅 ${width}`);
  }
  const shapes = { p: box("fill", 20), q: box("fill", 20), r: box("fill", 20) };
  lined(card(23, ["p", "q", "r"], shapes), { p: [0, 0, 1, 20], q: [11, 0, 1, 20], r: [22, 0, 1, 20] }, "1 ずつ入る図形 3 つ");
  lined(card(22, ["p", "q", "r"], shapes), { p: [0, 0, 6, 20], q: [16, 0, 6, 20], r: [0, 30, 22, 20] }, "1 ずつ入らない図形 3 つ");
  const inside = { dot: box(30, 20), hidden: shape({ width: 30, height: 20 }, { hidden: true }), rule: box("fill", 20) };
  const natureless = {
    直線: element({ line: { stroke: { color: black, width: 1 }, opacity: 100, rising: false } }, { width: "fill", height: 20 }),
    自動配置でないフレーム: element({ frame: { mode: "" }, children: ["dot"] }, { width: "fill", height: 20 }),
    空の自動配置: row({ width: "fill", height: 20 }, []),
    中身が見えない自動配置: row({ width: "fill", height: 20 }, ["hidden"]),
    図形だけを親に合わせる自動配置: row({ width: "fill", height: 20 }, ["rule"]),
  };
  for (const [name, second] of Object.entries(natureless)) lined({ ...three(220, second), ...inside }, { a: [0, 0, 100, 20], second: [110, 0, 110, 20], b: [0, 30, 100, 20] }, name);
});

test("行の高さは、その行で一番高い要素に合わせ、高さを「親に合わせる」要素は、その行の高さにする", () => {
  const card = (height: Sizes["height"], more: Contents["elements"]) => ({ card: wraps(row({ width: 100, height }, Object.keys(more!), none, 10)), ...more });
  const tall = { a: box(40, 30), b: box(40, "fill"), c: box(40, 50), d: box(40, "fill") };
  lined(card("hug", tall), { card: [100, 90], a: [0, 0, 40, 30], b: [50, 0, 40, 30], c: [0, 40, 40, 50], d: [50, 40, 40, 50] }, "行ごとの高さ");
  lined(card(200, { a: box(40, 30), b: box(40, 20), c: box(40, 50) }), { b: [50, 0, 40, 20], c: [0, 40, 40, 50] }, "余っても、上から詰める");
  lined(card(200, tall), { a: [0, 0, 40, 30], b: [50, 0, 40, 95], c: [0, 105, 40, 50], d: [50, 105, 40, 95] }, "余りは、低い行から広げてそろえる");
  lined(card(100, tall), { b: [50, 0, 40, 40], c: [0, 50, 40, 50], d: [50, 50, 40, 50] }, "余りが少なければ、低い行だけを広げる");
  lined(card(110, { a: box(40, 30), b: box(40, 20), c: box(40, "fill") }), { b: [50, 0, 40, 20], c: [0, 40, 40, 70] }, "固定だけの行は広げない");
  const inside = { tallInside: box(20, 80), lowInside: box(20, 50) };
  const cards = { a: box(40, 30), high: row({ width: 40, height: "fill" }, ["tallInside"]), low: row({ width: 40, height: "fill" }, ["lowInside"]) };
  const squeezed = (height: Sizes["height"]) => ({ ...card(height, cards), ...inside });
  lined(squeezed("hug"), { card: [100, 140], high: [50, 0, 40, 80], low: [0, 90, 40, 50] }, "中身のある、親に合わせるカード");
  lined(squeezed(110), { high: [50, 0, 40, 50], low: [0, 60, 40, 50] }, "足りなければ、高い行から縮める");
  lined(squeezed(90), { high: [50, 0, 40, 40], low: [0, 50, 40, 40] }, "そろったら、一緒に縮める");
  lined(squeezed(50), { high: [50, 0, 40, 30], low: [0, 40, 40, 10] }, "固定の要素より低くしない");
  lined(squeezed(30), { high: [50, 0, 40, 30], low: [0, 40, 40, 0] }, "残りがなければ 0 にする");
});

test("高さを「親に合わせる」要素があり、高さを決める要素がない行は、一番低い行と同じ高さとして数える。高さが 0 の要素は、決める要素に数えない。余白だけのカードは、余白より低くしない", () => {
  const card = (rule: Element, more: Contents["elements"] = {}, height: Sizes["height"] = "hug") => ({ card: wraps(row({ width: 100, height }, ["a", "b", "rule"], none, 10)), a: box(40, 30), b: box(100, 50), rule, ...more });
  const line = box(1, "fill");
  lined(card(line), { card: [100, 130], a: [0, 0, 40, 30], b: [0, 40, 100, 50], rule: [0, 100, 1, 30] }, "仕切り線だけの行");
  lined(card(line, { b: row({ width: 100, height: "fill" }, ["dot"]), dot: box(10, 20) }), { card: [100, 90], b: [0, 40, 100, 20], rule: [0, 70, 1, 20] }, "一番低い行が、中身から高さの決まるカード");
  lined(card(line, { a: box(100, 0) }), { card: [100, 120], b: [0, 10, 100, 50], rule: [0, 70, 1, 50] }, "高さ 0 の行は見ない");
  lined(card(box(1, 0)), { card: [100, 100], rule: [0, 100, 1, 0] }, "高さ 0 の固定の要素だけの行");
  lined(card(row({ width: 40, height: "fill" }, [], [1, 1, 1, 1])), { card: [100, 130], rule: [0, 100, 40, 30] }, "余白だけのカードの行");
  lined(card(row({ width: 40, height: "fill" }, [], [20, 1, 20, 1])), { card: [100, 140], rule: [0, 100, 40, 40] }, "余白が高いカードの行");
  lined(card(box(100, "fill"), { a: box(100, "fill"), b: box(100, "fill") }, 110), { a: [0, 0, 100, 30], b: [0, 40, 100, 30], rule: [0, 80, 100, 30] }, "どの行も決まらない");
  const lineBeside = (fill: Element, more: Contents["elements"] = {}) => ({ card: wraps(row({ width: 100, height: "hug" }, ["flat", "fill", ...Object.keys(more!), "b"], none, 10)), flat: box(50, 0), fill, ...more, b: box(100, 50) });
  lined(lineBeside(box(40, "fill")), { card: [100, 110], flat: [0, 0, 50, 0], fill: [60, 0, 40, 50], b: [0, 60, 100, 50] }, "高さ 0 の線と、図形の行");
  lined({ ...lineBeside(box(40, "fill")), flat: box(50, 1) }, { card: [100, 61], flat: [0, 0, 50, 1], fill: [60, 0, 40, 1], b: [0, 11, 100, 50] }, "高さ 1 の線は、決める要素に数える");
  const typing = file({ card: wraps(column({ width: "hug", height: 100 }, ["text", "rule", "b"], none, 10)), text: letters("", { width: 0, height: 24 }), rule: box("fill", 80), b: box(50, 80) });
  assert.deepEqual(placed(typing, "rule"), [["rule", 10, 0, 50, 80]], "空の文字だけの列");
  lined(lineBeside(row({ width: 40, height: "fill" }, [], [1, 1, 1, 1]), { rule: box(100, "fill") }), { card: [100, 170], fill: [60, 0, 40, 50], rule: [0, 60, 100, 50], b: [0, 120, 100, 50] }, "高さ 0 の線と、余白だけのカードの行");
});

const cardsOf = (width: number, by: Sizes["width"], inside: Element) => ({
  card: wraps(row({ width, height: "hug" }, ["a", "b", "c"], [10, 10, 10, 10], 10)),
  a: column({ width: by, height: "hug" }, ["inside"]),
  inside,
  long: box(208, 48),
  b: column({ width: by, height: "hug" }, ["short"]),
  short: box(48, 24),
  c: column({ width: by === "fill" ? "fill" : 320, height: "hug" }, ["last"]),
  last: box(48, 24),
});
const innerRow = row({ width: "fill", height: "hug" }, ["long"]);

test("折り返した行のカードを、見えていた幅の固定にすると、奥の自動配置を外して自然な幅が変わっても、カードの位置と大きさが変わらない", () => {
  const places = { card: [340, 102], a: [10, 10, 155, 48], b: [175, 10, 155, 24], c: [10, 68, 320, 24] };
  lined(cardsOf(340, "fill", innerRow), places, "外す前");
  lined(cardsOf(340, 155, element({ frame: { mode: "" }, children: ["long"] }, { width: 155, height: 48 })), places, "外した後");
});

test("折り返した行のカードを、見えていた幅の固定にすると、中の行をグループにしても、そのグループを解いても、カードの位置と大きさが変わらない", () => {
  const places = { card: [340, 102], a: [10, 10, 155, 48], b: [175, 10, 155, 24], c: [10, 68, 320, 24] };
  const loose = cardsOf(340, 155, row({ width: 155, height: "hug" }, ["long"]));
  lined({ ...loose, a: { ...loose.a, children: ["group"] }, group: element({ group: {}, children: ["inside"] }) }, places, "グループにした後");
  lined(loose, places, "解いた後");
});

test("グループにするとき、内側から何段目までを固定にすれば、外側が動かないかを返す", () => {
  const told = (elements: Contents["elements"], ...ids: string[]) => [file(elements), turned(file(elements))].map((document) => staysFrom(laidOut(document, engine), ids, engine));
  const wide = cardsOf(340, "fill", row({ width: "fill", height: "hug" }, ["long", "mark"]));
  const words = { ...wide, long: letters("あいうえおかきくけこさしす", { width: "fill", height: 24 }), mark: box(20, 24) };
  assert.deepEqual(told(cardsOf(340, "fill", innerRow), "inside"), [3, 3], "カードが別の行へ移る。カードを固定にすれば、動かない");
  assert.equal(staysFrom(laidOut(file(words), engine), ["long"], engine), 4, "文字を 1 つだけグループにすると、カードが別の行へ移る");
  assert.equal(staysFrom(laidOut(file(words), engine), ["long", "mark"], engine), 4, "隣とまとめても同じ");
  const nested = { ...words, mark: element({ group: {}, children: ["dot"] }), dot: box(20, 24) };
  assert.equal(staysFrom(laidOut(file(nested), engine), ["long", "mark"], engine), 4, "隣のグループとまとめても同じ");
  const beside = { ...cardsOf(340, "fill", innerRow), long: box(100, 48), short: letters("あいうえおかきくけこさしす", { width: "fill", height: 24 }) };
  assert.equal(staysFrom(laidOut(file(beside), engine), ["inside"], engine), 3, "まとめた図形の隣のカードにある、長い文字が次の行へ移る");
  assert.deepEqual(told(cardsOf(2000, "fill", innerRow), "inside"), [1, 1], "幅が余っていて、動かない");
  assert.deepEqual(told(cardsOf(340, "fill", innerRow), "long"), [1, 1], "「親に合わせる」でない要素だけ");
  const buttons = { ...cardsOf(340, "fill", row(hug, ["buy", "more"])), buy: row({ width: "fill", height: "hug" }, ["long"]), more: row({ width: "fill", height: "hug" }, ["mark"]), mark: box(20, 24) };
  assert.deepEqual(told(buttons, "buy"), [2, 2], "隣のボタンだけを固定にすれば、カードは固定にしなくてよい");
  assert.deepEqual(told(cardsOf(340, "fill", innerRow), "inside", "gone"), [3, 3], "届いたときに、もうない要素は数えない");
});

test("自動配置を外す変更に、内側から何段目までを固定にすれば、外側が動かないかを付ける", () => {
  const told = (elements: Contents["elements"], ...ids: string[]) =>
    [file(elements), turned(file(elements))].map((document) => foreseen(laidOut(document, engine), { ...Object.fromEntries(ids.map((id) => [id, { noLayout: true }])), short: { width: 1 } }, engine));
  const both = (staysFrom: number, ...ids: string[]) => Array(2).fill({ ...Object.fromEntries(ids.map((id) => [id, { noLayout: true, staysFrom }])), short: { width: 1 } });
  assert.deepEqual(told(cardsOf(340, "fill", innerRow), "inside"), both(3, "inside"), "カードが別の行へ移る。カードを固定にすれば、動かない");
  assert.deepEqual(told(cardsOf(2000, "fill", innerRow), "inside"), both(1, "inside"), "幅が余っていて、動かない");
  const nested = {
    card: row({ width: 500, height: 120 }, ["list"]),
    list: column({ width: 124, height: "hug" }, ["a", "b"]),
    a: row({ width: "fill", height: "fill" }, ["tall"]),
    tall: box(18, 93),
    b: row({ width: "fill", height: "fill" }, ["low"]),
    low: box(12, 56),
  };
  assert.deepEqual(told(nested, "card", "a"), both(2, "card", "a"), "一緒に外すフレームの中の、内容に合わせるフレームが縮む");
  const thirds = { card: row({ width: 341, height: 100 }, ["a", "b", "c"]), a: column({ width: "fill", height: "fill" }, []), b: box("fill", "fill"), c: box("fill", "fill") };
  assert.deepEqual(told(thirds, "a"), both(1, "a"), "割り切れない幅の、丸めの差だけがある");
  const pair = { card: column(hug, ["a", "b"]), a: row({ width: "fill", height: "hug" }, ["wide"]), wide: box(100, 20), b: row({ width: "fill", height: "hug" }, ["narrow"]), narrow: box(40, 20) };
  assert.deepEqual(told(pair, "a"), both(1, "a"), "外したフレームの見えている幅が、内容に合わせる親の幅を決める");
  const buttons = { ...cardsOf(340, "fill", row(hug, ["buy", "more"])), buy: row({ width: "fill", height: "hug" }, ["long"]), more: row({ width: "fill", height: "hug" }, ["mark"]), mark: box(20, 24) };
  assert.deepEqual(told(buttons, "buy"), both(2, "buy"), "隣のボタンだけを固定にすれば、カードは固定にしなくてよい");
  const shrunk = { ...cardsOf(100, "fill", innerRow), card: wraps(row({ width: 100, height: "hug" }, ["short", "a", "c"], none, 10)), b: box(1, 1), short: box(45, 24), long: box(60, 24), last: box(20, 24) };
  assert.deepEqual(told(shrunk, "inside"), both(0, "inside"), "縮んでいたカードが、前の行に入る。何を固定にしても動く");
  const plain = { short: { width: 1 }, long: { noLayout: true } };
  assert.equal(foreseen(laidOut(file(cardsOf(340, "fill", innerRow)), engine), plain, engine), plain, "外す自動配置がない");
});

test("編集画面は、送る番号の文書と、文字を測る道具で、外側が動かない段を確かめて送る", () => {
  const editor = readFileSync(join(import.meta.dirname, "../editor/EditorScreen.tsx"), "utf8");
  const linesOf = (name: string) => editor.match(new RegExp(`const ${name} = .*?\\n {2}\\};`, "s"))?.[0].split("\n").slice(1, -1).map((line) => line.trim());
  assert.deepEqual(
    linesOf("lay"),
    [
      "const engine = needsLayout(document) ? await loadEngine() : undefined;",
      "const laid = engine ? await laidOutWithFonts(engine, document) : laidOut(document);",
      "return { laid, rects: laidRects(document, laid), engine };",
    ],
    "文字を測れないと、動くのに「動かない」と送り、外側のカードが別の行へ移る。直し方: EditorScreen.tsx の lay を、この 3 行に戻す",
  );
  assert.ok(
    editor.includes("  const laying = async (revision: number) => lay((loaded!.revision === revision ? loaded! : await source.load()).document);\n"),
    "古い文書で確かめると、動くのに「動かない」と送り、外側のカードが別の行へ移る。直し方: EditorScreen.tsx の laying で、送る番号の文書を lay へ渡す",
  );
  const taking = "const { laid, rects, engine } = await laying(revision);";
  assert.deepEqual(
    linesOf("sendChanges"),
    [taking, "return changeElements(fileId, revision, foreseen(laid, changes, engine), rects);"],
    "確かめた段を送らないと、自動配置を外したときに、外側のカードが余計に固定になる。直し方: EditorScreen.tsx の sendChanges を、この 2 行に戻す",
  );
  assert.ok(
    linesOf("group")?.join("\n").includes(`${taking}\nreturn groupElements(fileId, revision, ids, as, name, rects, staysFrom(laid, ids, engine));`),
    "確かめた段を送らないと、グループにしたときに、外側のカードが別の行へ移るか、余計に固定になる。直し方: EditorScreen.tsx の group で、staysFrom(laid, ids, engine) を送る",
  );
});

test("折り返すフレームの自然な幅は、1 行に並べた幅にする。中の行の数が、外の行の高さに届く", () => {
  const inner = { a: box(40, 20), b: box(40, 20) };
  lined({ card: column(hug, ["list"], [5, 5, 5, 5]), list: wraps(row({ width: "fill", height: "hug" }, ["a", "b"], none, 10)), ...inner }, { card: [100, 30], list: [5, 5, 90, 20], b: [50, 0, 40, 20] }, "内容に合わせる親");
  const nested = { card: wraps(row({ width: 100, height: "hug" }, ["list", "c", "d"], none, 10)), list: wraps(row({ width: 60, height: "hug" }, ["a", "b"], none, 10)), ...inner, c: box(30, 10), d: box(30, 10) };
  lined(nested, { card: [100, 70], list: [0, 0, 60, 50], b: [0, 30, 40, 20], c: [70, 0, 30, 10], d: [0, 60, 30, 10] }, "折り返す行の中の、折り返す行");
});

test("文字は、決まった幅で折り返した後の高さを、行の高さに使う", () => {
  const card = file({ card: wraps(row({ width: 100, height: "hug" }, ["a", "words", "b"], none, 10)), a: box(90, 20), words: letters("あいうえおかきくけこ", { width: "fill", height: 1 }), b: box(90, 20) });
  assert.deepEqual(placed(card, "card", "words", "b"), [["card", 900, 900, 100, 108], ["words", 0, 30, 100, 48], ["b", 0, 88, 90, 20]]);
});

test("線の太さ、非表示の要素、見える中身のないグループは、行に数えない。グループと共通部品は、見える大きさで数える", () => {
  const stroke = { color: black, width: 30 };
  const lineless = { a: box(40, 20), hidden: shape({ width: 90, height: 90 }, { hidden: true }), empty: element({ group: {}, children: ["hidden"] }), thick: shape({ width: 50, height: 20 }, { rectangle: { opacity: 100, cornerRadius: px(0), stroke } }) };
  const card = (...children: string[]) => ({ card: wraps(row({ width: 100, height: "hug" }, children, none, 10)) });
  lined({ ...card("a", "hidden", "thick"), ...lineless }, { card: [100, 20], hidden: [900, 900, 90, 90], thick: [50, 0, 50, 20] }, "非表示の要素");
  lined({ ...card("a", "hidden", "empty", "thick"), ...lineless }, { card: [100, 20], hidden: [900, 900, 90, 90], thick: [50, 0, 50, 20] }, "数えない");
  const seenOnes = { a: box(40, 20), group: element({ group: {}, children: ["dot"] }), dot: shape({ width: 60, height: 30 }, { x: 5, y: 5 }), button: element({ instance: { component: "button", choice: null, texts: null } }, { width: 1, height: 1 }), root: element({ group: {}, children: ["back"] }), back: shape({ width: 70, height: 25 }, { x: 0, y: 0 }) };
  lined({ ...card("a", "group", "button"), ...seenOnes }, { card: [100, 95], group: [-5, 25, 0, 0], dot: [5, 5, 60, 30], button: [0, 70, 1, 1] }, "見える大きさ", { components: { button: [{ choice: null, root: "root" }] } });
});

test("要素が 0 個か 1 個なら、折り返さないときと同じ結果になる", () => {
  const card = (children: string[], wrap: boolean, sizes: Sizes) => ({ card: wraps(row(sizes, children, [5, 6, 7, 8], 10), wrap), a: box(40, 20) });
  for (const sizes of [{ width: 50, height: "hug" }, hug, { width: 50, height: 60 }] as const)
    for (const children of [[], ["a"]])
      for (const way of [(document: Contents) => document, turned]) assert.deepEqual(rects(way(file(card(children, true, sizes)))), rects(way(file(card(children, false, sizes)))), `${children.length} 個`);
});

test("縦の折り返しは、1 列とみなした高さで列に分け、列の幅が決まったら、分け方を変えずに計算し直す", () => {
  const words = letters("あいうえおかきくけこ", { width: "fill", height: 1 });
  const card = (width: Sizes["width"]) => file({ card: wraps(column({ width, height: 70 }, ["a", "words", "b"], none, 10)), a: box(60, 30), words, b: box(60, 30) });
  assert.deepEqual(placed(card(170), "card", "a", "words", "b"), [["card", 900, 900, 170, 70], ["a", 0, 0, 60, 30], ["words", 0, 40, 100, 48], ["b", 110, 0, 60, 30]], "文字が 2 行になって下がはみ出しても、列を分け直さない");
  assert.deepEqual(placed(card("hug"), "card", "words", "b"), [["card", 900, 900, 230, 70], ["words", 0, 40, 160, 24], ["b", 170, 0, 60, 30]], "内容に合わせる幅は、列の合計");
  const list = file({ card: wraps(column({ width: 200, height: 110 }, ["a", "list", "b"], none, 10)), list: wraps(row({ width: "fill", height: "hug" }, ["p", "q", "r"])), a: box(60, 60), b: box(100, 60), p: box(40, 20), q: box(40, 20), r: box(40, 20) });
  assert.deepEqual(placed(list, "list", "r", "b"), [["list", 0, 70, 90, 40], ["r", 0, 20, 40, 20], ["b", 100, 0, 100, 60]], "中で折り返す行は、決まった列の幅で分け直す");
  const lower = file({ card: wraps(row({ width: 400, height: 200 }, ["tall", "a"])), tall: wraps(column({ width: "hug", height: "fill" }, ["p", "q", "r"])), a: box(250, 50), p: box(100, 100), q: box(100, 100), r: box(100, 100) });
  assert.deepEqual(placed(lower, "tall", "q", "r", "a"), [["tall", 0, 0, 200, 150], ["q", 0, 100, 100, 100], ["r", 100, 0, 100, 100], ["a", 0, 150, 250, 50]], "列が増えて次の行へ分かれ、低くなっても、列を分け直さない");
  const filled = file({ card: wraps(column({ width: 170, height: 50 }, ["words", "a", "b"], none, 10)), words, a: box(20, "fill"), b: box(60, 50) });
  assert.deepEqual(placed(filled, "words", "a", "b"), [["words", 0, 0, 100, 48], ["a", 0, 58, 20, 0], ["b", 110, 0, 60, 50]], "文字が高くなって残りがなくなると、親に合わせる高さは 0 になる");
});

test("縦の折り返しが 2 列になっても、ほかの画面は計算し直さない", () => {
  const reads = (height: number) => {
    const document = file({ card: wraps(column({ width: 100, height }, ["a", "b"])), a: box(40, 30), b: box(40, 30), other: column({ width: 100, height: "hug" }, ["c"]), c: box(40, 30) }, { pages: [{ id: "page", name: "", mode: "", children: ["card", "other"] }] });
    let count = 0;
    laidOut({ ...document, elements: new Proxy(document.elements!, { get: (all, id: string) => ((count += Number(id === "c")), all[id]) }) }, engine);
    return count;
  };
  assert.equal(reads(59), reads(60));
});

const grid = (sizes: Sizes, children: string[], columns: number, padding = none, [gap, rowGap] = [0, 0], more: Partial<Element> = {}) =>
  element({ frame: { mode: "", layout: { ...flow("grid", padding, px(gap!)), columns, rowGap: px(rowGap!) } }, children, ...more }, sizes);
const gridded = (elements: Contents["elements"], expected: { [id: string]: number[] }, message = "グリッド", more: Partial<Contents> = {}) =>
  assert.deepEqual(Object.fromEntries(placed(file(elements, more), ...Object.keys(expected)).map(([id, ...rect]) => [id, id === "card" ? rect.slice(2) : rect])), expected, message);

test("幅 340、左右の余白 10、列間 10 の 3 列に 5 個置くと、列の幅が 100 になり、3 個と 2 個の 2 行になる。2 列に変えると 155 になり、5 個目が 3 行目に移る", () => {
  const card = (columns: number, width: Sizes["width"]) => ({
    card: grid({ width: 340, height: "hug" }, ["a", "b", "c", "d", "e"], columns, [3, 10, 4, 10], [10, 6]),
    ...{ a: box(width, 40), b: box(width, 30), c: box(width, 50), d: box(width, 20), e: box(width, 10) },
  });
  gridded(card(3, "fill"), { card: [340, 83], a: [10, 3, 100, 40], b: [120, 3, 100, 30], c: [230, 3, 100, 50], d: [10, 59, 100, 20], e: [120, 59, 100, 10] }, "3 列");
  gridded(card(2, "fill"), { card: [340, 119], a: [10, 3, 155, 40], b: [175, 3, 155, 30], c: [10, 49, 155, 50], d: [175, 49, 155, 20], e: [10, 105, 155, 10] }, "2 列");
  gridded(card(3, 80), { card: [340, 83], a: [10, 3, 80, 40], b: [120, 3, 80, 30], c: [230, 3, 80, 50], d: [10, 59, 80, 20], e: [120, 59, 80, 10] }, "固定の要素は、列の左に置く");
  gridded(card(1, "fill"), { card: [340, 181], a: [10, 3, 320, 40], e: [10, 167, 320, 10] }, "1 列");
});

test("グリッドは、上右下左の余白、列間、行間を取り違えず、変数の値も使う", () => {
  const four = { a: box("fill", 10), b: box("fill", 10), c: box("fill", 10), d: box("fill", 10) };
  const card = grid({ width: 200, height: "hug" }, ["a", "b", "c", "d"], 2, [1, 20, 300, 40], [6, 7]);
  gridded({ card, ...four }, { card: [200, 328], a: [40, 1, 67, 10], b: [113, 1, 67, 10], c: [40, 18, 67, 10], d: [113, 18, 67, 10] }, "直接の値");
  const bound = grid({ width: 200, height: "hug" }, ["a", "b", "c", "d"], 2);
  bound.frame = { mode: "dark", layout: { ...bound.frame!.layout!, gap: { variable: "gap" }, rowGap: { variable: "rows" } } };
  gridded({ card: bound, ...four }, { card: [200, 28], b: [110, 0, 90, 10], c: [0, 18, 90, 10] }, "変数の値", { numbers: { gap: { light: 4, dark: 20 }, rows: { light: 5, dark: 8 } } });
});

test("要素が列数より少なくても、0 個でも、列の幅は列数で決める", () => {
  const all = { a: box("fill", 20), b: box("fill", 20), c: box("fill", 20), d: box("fill", 20) };
  const card = (count: number, width: Sizes["width"] = 320) => ({ card: grid({ width, height: "hug" }, Object.keys(all).slice(0, count), 3, none, [10, 10]), ...all });
  gridded(card(1), { card: [320, 20], a: [0, 0, 100, 20] }, "1 個");
  gridded(card(2), { card: [320, 20], a: [0, 0, 100, 20], b: [110, 0, 100, 20] }, "2 個");
  gridded(card(3), { card: [320, 20], a: [0, 0, 100, 20], c: [220, 0, 100, 20] }, "3 個");
  gridded(card(4), { card: [320, 50], a: [0, 0, 100, 20], d: [0, 30, 100, 20] }, "4 個");
  gridded({ card: grid({ width: 320, height: 90 }, [], 3, [1, 2, 3, 4], [10, 10]) }, { card: [320, 90] }, "0 個で、固定");
  gridded({ card: grid(hug, [], 3, [1, 2, 3, 4], [10, 10], seen) }, { card: [320, 100] }, "0 個で、内容に合わせる");
  gridded({ card: grid(hug, ["a"], 3, none, [10, 10]), a: box(100, 20) }, { card: [320, 20], a: [0, 0, 100, 20] }, "1 個で、内容に合わせる");
});

test("幅が「内容に合わせる」グリッドは、一番広い要素の自然な幅を、すべての列の幅にする", () => {
  const inside = { a: box(30, 10), wide: box(70, 10), rule: box("fill", 10), inner: row({ width: "fill", height: 10 }, ["dot"], [0, 5, 0, 5]), dot: box(80, 5) };
  const card = (...children: string[]) => ({ card: grid({ width: "hug", height: "hug" }, children, 2, [1, 2, 3, 4], [10, 5]), ...inside });
  gridded(card("a", "wide", "rule"), { card: [156, 29], a: [4, 1, 30, 10], wide: [84, 1, 70, 10], rule: [4, 16, 70, 10] }, "固定と図形");
  gridded(card("a", "wide", "inner"), { card: [196, 29], wide: [104, 1, 70, 10], inner: [4, 16, 90, 10] }, "親に合わせる自動配置");
  const words = file({ card: grid(hug, ["a", "words", "rule"], 2, none, [10, 5]), ...inside, words: letters("文字の幅を測る", { width: "fill", height: 1 }) });
  assert.deepEqual(placed(words, "card", "words", "rule"), [["card", 900, 900, 234, 39], ["words", 122, 0, 112, 24], ["rule", 0, 29, 112, 10]], "文字");
});

test("グリッドの幅と高さは、固定、親に合わせる、内容に合わせるを別々に選べる", () => {
  const card = (width: Sizes["width"], height: Sizes["height"], cell = box("fill", "fill")) => ({
    card: row({ width: 191, height: 200 }, ["list"], [10, 10, 10, 10]),
    list: grid({ width, height }, ["a", "b", "c"], 2, [1, 2, 3, 4], [5, 7]),
    a: box(50, 20),
    b: cell,
    c: box(40, 30),
  });
  for (const [width, length, column] of [[111, 111, 50], ["fill", 171, 80], ["hug", 111, 50]] as const) {
    const [left, right] = [4, 4 + column + 5];
    gridded(card(width, 91), { list: [10, 10, length, 91], a: [left, 1, 50, 20], b: [right, 1, column, 50], c: [left, 58, 40, 30] }, `${width} 固定`);
    gridded(card(width, "fill"), { list: [10, 10, length, 180], a: [left, 1, 50, 20], b: [right, 1, column, 139], c: [left, 147, 40, 30] }, `${width} fill`);
    gridded(card(width, "hug"), { list: [10, 10, length, 61], a: [left, 1, 50, 20], b: [right, 1, column, 20], c: [left, 28, 40, 30] }, `${width} hug`);
  }
});

test("グリッドの要素は、固定と「内容に合わせる」なら自分の大きさのまま左上に、「親に合わせる」なら列の幅と行の高さになる", () => {
  const cell = (width: Sizes["width"], height: Sizes["height"]) =>
    placed(file({ card: grid({ width: 210, height: "hug" }, ["tall", "a"], 2, none, [10, 0]), tall: box(60, 80), a: row({ width, height }, ["dot"]), dot: box(33, 22) }), "a")[0]!.slice(1);
  const sizes = [40, "fill", "hug"] as const;
  assert.deepEqual(
    sizes.map((width) => sizes.map((height) => cell(width, height))),
    [
      [[110, 0, 40, 40], [110, 0, 40, 80], [110, 0, 40, 22]],
      [[110, 0, 100, 40], [110, 0, 100, 80], [110, 0, 100, 22]],
      [[110, 0, 33, 40], [110, 0, 33, 80], [110, 0, 33, 22]],
    ],
  );
});

test("列より広い要素は、大きさを変えず、ほかの要素を動かさない", () => {
  const card = (width: number) => ({ card: grid({ width: 320, height: "hug" }, ["a", "b", "c", "d"], 3, none, [10, 10]), a: box(width, 20), b: box("fill", 20), c: box("fill", 20), d: box("fill", 20) });
  const rest = { card: [320, 50], b: [110, 0, 100, 20], c: [220, 0, 100, 20], d: [0, 30, 100, 20] };
  gridded(card(100), { a: [0, 0, 100, 20], ...rest }, "列と同じ幅");
  gridded(card(150), { a: [0, 0, 150, 20], ...rest }, "列より広い");
  gridded(card(400), { a: [0, 0, 400, 20], ...rest }, "フレームより広い");
});

test("列数が多すぎるか、フレームが狭すぎても、列の幅は 1 より細くしない", () => {
  const card = (width: Sizes["width"], columns: number) => ({ card: grid({ width, height: "hug" }, ["a", "b", "c"], columns, [0, 5, 0, 5], [10, 0]), a: box("fill", 20), b: box("fill", 20), c: box("fill", 20) });
  gridded(card(33, 3), { a: [5, 0, 1, 20], b: [16, 0, 1, 20], c: [27, 0, 1, 20] }, "ちょうど 1");
  gridded(card(32, 3), { a: [5, 0, 1, 20], b: [16, 0, 1, 20], c: [27, 0, 1, 20] }, "1 より細くなる幅");
  gridded(card(4, 3), { a: [5, 0, 1, 20], b: [16, 0, 1, 20], c: [27, 0, 1, 20] }, "余白より狭い幅");
  gridded(card(320, 1e9), { card: [320, 20], a: [5, 0, 1, 20], b: [16, 0, 1, 20], c: [27, 0, 1, 20] }, "多すぎる列数");
  gridded({ ...card("hug", 3), a: box(0, 20) }, { card: [33, 20], a: [5, 0, 0, 20], b: [16, 0, 1, 20] }, "幅 0 の要素だけに合わせる");
});

test("グリッドの行の高さは、同じ行に分かれる折り返しと同じになる", () => {
  const inside = { dot: box(10, 80), low: box(10, 50) };
  const cards = { high: row({ width: 40, height: "fill" }, ["dot"]), lower: row({ width: 40, height: "fill" }, ["low"]) };
  for (const [name, cells] of Object.entries({
    "親に合わせる高さがある 2 行": { a: box(40, 30), b: box(40, "fill"), c: box(40, 50), d: box(40, "fill") },
    "固定だけの行がある": { a: box(40, 30), b: box(40, 20), c: box(40, "fill") },
    "高さを決める要素がない行がある": { a: box(40, 30), b: box(40, 60), c: box(40, "fill"), d: box(40, "fill") },
    "中身のある、親に合わせるカード": { a: box(40, 30), ...cards },
    "1 行だけ": { a: box(40, 30), b: box(40, "fill") },
  }))
    for (const height of ["hug", 200, 100, 50, 20] as const) {
      const of = (card: Element) => rects(file({ card, ...cells, ...inside }));
      assert.deepEqual(of(grid({ width: 90, height }, Object.keys(cells), 2, [1, 0, 2, 0], [10, 10])), of(wraps(row({ width: 90, height }, Object.keys(cells), [1, 0, 2, 0], 10))), `${name}、高さ ${height}`);
    }
  gridded({ card: grid({ width: 90, height: 200 }, ["a", "b", "c", "d"], 2, none, [10, 20]), a: box(40, 30), b: box(40, "fill"), c: box(40, 50), d: box(40, "fill") }, { b: [50, 0, 40, 90], c: [0, 110, 40, 50], d: [50, 110, 40, 90] }, "余りは、行間を引いてから分ける");
});

test("グリッドで、横にまっすぐな線と同じ行の箱を、高さを「親に合わせる」にしても、ほかの行と同じ高さで残る", () => {
  const rule = element({ line: { stroke: { color: black, width: 1 }, opacity: 100, rising: false } }, { width: 100, height: 0 });
  gridded({ card: grid({ width: 210, height: "hug" }, ["a", "rule", "b"], 2, none, [10, 10]), a: box(100, "fill"), rule, b: box(100, 40) }, { card: [210, 90], a: [0, 0, 100, 40], rule: [110, 0, 100, 0], b: [0, 50, 100, 40] });
});

test("グリッドの中のフレームの自動配置を外しても、列も行も変わらない。余白だけのフレームのほかに高さを決めるものがなければ、ほかの行がその高さまで広がる", () => {
  const around = (inner: Element, a: Element, height: Sizes["height"]) => ({ card: grid({ width: 210, height }, ["a", "b", "inner"], 2, none, [10, 10]), a, b: box("fill", "fill"), inner, dot: box(20, 20) });
  const fills = { width: "fill", height: "fill" } as const;
  const bare = (height: number) => element({ frame: { mode: "" }, children: ["dot"] }, { width: 100, height });
  for (const [height, first, inside] of [["hug", 50, 20], [150, 70, 70]] as const) {
    const expected = { card: [210, first + 10 + inside], a: [0, 0, 100, 50], b: [110, 0, 100, first], inner: [0, first + 10, 100, inside] };
    gridded(around(column(fills, ["dot"]), box("fill", 50), height), expected, `外す前 ${height}`);
    gridded(around(bare(inside), box("fill", 50), height), expected, `外した後 ${height}`);
  }
  const line = { a: [0, 0, 100, 0], b: [110, 0, 100, 0], inner: [0, 10, 100, 9] };
  gridded(around(column(fills, [], [0, 0, 9, 0]), box("fill", "fill"), "hug"), { card: [210, 19], ...line }, "余白だけのフレームを外す前");
  gridded(around(bare(9), box("fill", "fill"), "hug"), { card: [210, 28], a: [0, 0, 100, 9], b: [110, 0, 100, 9], inner: [0, 19, 100, 9] }, "余白だけのフレームを外した後");
});

test("グリッドの文字は、列の幅で折り返した後の高さを、行の高さに使う", () => {
  const card = (columns: number) => file({ card: grid({ width: 210, height: "hug" }, ["words", "a", "b"], columns, none, [10, 5]), words: letters("あいうえおかきくけこ", { width: "fill", height: 1 }), a: box("fill", "fill"), b: box("fill", 20) });
  assert.deepEqual(placed(card(2), "card", "words", "a", "b"), [["card", 900, 900, 210, 73], ["words", 0, 0, 100, 48], ["a", 110, 0, 100, 48], ["b", 0, 53, 100, 20]]);
  assert.deepEqual(placed(card(1), "card", "words", "a", "b"), [["card", 900, 900, 210, 74], ["words", 0, 0, 210, 24], ["a", 0, 29, 210, 20], ["b", 0, 54, 210, 20]]);
});

test("グリッドでも、非表示の要素と見える中身のないグループは場所を空けず、ロック中の要素は並べる。グループと共通部品は、見える大きさで置く", () => {
  const card = (...children: string[]) => ({
    card: grid({ width: 210, height: "hug" }, children, 2, none, [10, 5]),
    a: box("fill", 20),
    hidden: shape({ width: 90, height: 90 }, { hidden: true }),
    empty: element({ group: {}, children: ["hidden"] }),
    locked: shape({ width: 30, height: 10 }, { locked: true }),
    group: element({ group: {}, children: ["dot"] }),
    dot: shape({ width: 60, height: 30 }, { x: 5, y: 5 }),
    button: element({ instance: { component: "button", choice: null, texts: null } }, { width: 1, height: 1 }),
    root: element({ group: {}, children: ["back"] }), back: shape({ width: 70, height: 25 }, { x: 0, y: 0 }),
    photo: element({ image: {} }, { width: 50, height: 40 }),
  });
  const more = { components: { button: [{ choice: null, root: "root" }] } };
  gridded(card("hidden", "a", "locked"), { card: [210, 20], hidden: [900, 900, 90, 90], a: [0, 0, 100, 20], locked: [110, 0, 30, 10] }, "非表示の要素", more);
  gridded(card("hidden", "a", "empty", "locked"), { card: [210, 20], hidden: [900, 900, 90, 90], a: [0, 0, 100, 20], locked: [110, 0, 30, 10] }, "詰める", more);
  gridded(card("a", "group", "button", "photo"), { card: [210, 75], group: [105, -5, 0, 0], dot: [5, 5, 60, 30], button: [0, 35, 1, 1], photo: [110, 35, 50, 40] }, "見える大きさ", more);
});

test("グリッドのすぐ中の 2 つをグループにすると、1 つのマスに入り、後の要素が前のマスへ詰まる。グリッドの奥でグループにするときは、グリッドも 1 段と数える", () => {
  const loose = { card: grid({ width: 340, height: "hug" }, ["a", "b", "c"], 2, none, [10, 10]), a: box("fill", 40), b: box("fill", 40), c: box("fill", 40) };
  gridded(loose, { card: [340, 90], a: [0, 0, 165, 40], b: [175, 0, 165, 40], c: [0, 50, 165, 40] }, "グループにする前");
  const group = (...children: string[]) => element({ group: {}, children });
  const fixed = { a: shape({ width: 165, height: 40 }, { x: 0, y: 0 }), b: shape({ width: 165, height: 40 }, { x: 175, y: 0 }) };
  gridded({ ...loose, ...fixed, card: { ...loose.card, children: ["group", "c"] }, group: group("a", "b") }, { card: [340, 40], a: [0, 0, 165, 40], b: [175, 0, 165, 40], c: [175, 0, 165, 40] }, "2 つ");
  gridded({ ...loose, a: fixed.a, card: { ...loose.card, children: ["group", "b", "c"] }, group: group("a") }, { card: [340, 90], a: [0, 0, 165, 40], b: [175, 0, 165, 40], c: [0, 50, 165, 40] }, "1 つ");
  const deep = { ...cardsOf(340, "fill", innerRow), a: grid({ width: "fill", height: "hug" }, ["inside", "mark"], 2), long: box(104, 48), mark: box(20, 24) };
  assert.equal(staysFrom(laidOut(file(deep), engine), ["inside"], engine), 3, "グリッドを囲むカードを固定にすれば、動かない");
});

test("グリッドの中のグリッド、折り返しの中のグリッド、グリッドの中の折り返しも、外側から決めた幅で並ぶ", () => {
  const inside = { p: box("fill", 10), q: box("fill", 10), r: box("fill", 10), a: box("fill", 5) };
  const inner = (sizes: Sizes) => grid(sizes, ["p", "q", "r"], 2, none, [10, 4]);
  gridded({ card: grid({ width: 230, height: "hug" }, ["a", "inner"], 2, none, [10, 0]), inner: inner({ width: "fill", height: "hug" }), ...inside }, { card: [230, 24], inner: [120, 0, 110, 24], q: [60, 0, 50, 10], r: [0, 14, 50, 10] }, "グリッドの中のグリッド");
  const natural = { ...inside, q: box(40, 10) };
  gridded({ card: grid(hug, ["a", "inner"], 2, none, [10, 0]), inner: inner({ width: "fill", height: "fill" }), ...natural }, { card: [190, 24], a: [0, 0, 90, 5], inner: [100, 0, 90, 24], p: [0, 0, 40, 10], q: [50, 0, 40, 10] }, "内容に合わせるグリッドの中のグリッド");
  const crossed = (width: number) => ({ card: wraps(row({ width, height: "hug" }, ["s", "inner"], none, 10)), s: box(50, 5), inner: inner({ width: "fill", height: "hug" }), ...natural });
  gridded(crossed(150), { card: [150, 24], inner: [60, 0, 90, 24], r: [0, 14, 40, 10] }, "折り返しの中のグリッドは、自然な幅で数える");
  gridded(crossed(149), { card: [149, 39], inner: [0, 15, 149, 24], p: [0, 0, 69.5, 10] }, "入りきらないグリッドは、次の行へ移る");
  const chips = { s: box(50, 5), t: box(50, 5), u: box(50, 5) };
  gridded({ card: grid({ width: 230, height: "hug" }, ["list", "a"], 2, none, [10, 0]), list: wraps(row({ width: "fill", height: "hug" }, ["s", "t", "u"], none, 10)), ...chips, ...inside }, { card: [230, 20], list: [0, 0, 110, 20], t: [60, 0, 50, 5], u: [0, 15, 50, 5], a: [120, 0, 110, 5] }, "グリッドの中の折り返し");
  gridded({ card: grid(hug, ["list", "a"], 2, none, [10, 0]), list: wraps(column({ width: "hug", height: 20 }, ["s", "t", "u"], none, 10)), ...chips, ...inside }, { card: [230, 20], list: [0, 0, 110, 20], u: [60, 0, 50, 5], a: [120, 0, 110, 5] }, "列が増えた縦の折り返しに、グリッドの幅を合わせる");
});

test("グリッドでは折り返しの設定を使わず、縦と横では列数と行間を使わない", () => {
  const inside = { a: box(60, 20), b: box("fill", "fill"), c: box(60, 30), d: letters("あいう", { width: "fill", height: 24 }) };
  const of = (direction: string, height: Sizes["height"], more: Partial<Layout>) =>
    rects(file({ card: element({ frame: { mode: "", layout: { ...flow(direction, [1, 2, 3, 4], px(5)), ...more } }, children: Object.keys(inside) }, { width: 150, height }), ...inside }));
  for (const height of [90, "hug"] as const) assert.deepEqual(of("grid", height, { columns: 2, wrap: true }), of("grid", height, { columns: 2 }), `グリッド ${height}`);
  for (const [direction, wrap] of [["vertical", false], ["vertical", true], ["horizontal", false], ["horizontal", true]] as const)
    assert.deepEqual(of(direction, 90, { wrap, columns: 2, rowGap: px(40) }), of(direction, 90, { wrap }), `${direction} ${wrap}`);
});

test("グリッドを並べた結果をもう一度並べても、変わらない。グリッドがあっても、計算し直さない", () => {
  const document = file({
    card: grid({ width: 250, height: "hug" }, ["words", "group", "list", "a"], 3, [3, 4, 5, 6], [7, 8]),
    words: letters("折り返す文字を、もう一度測っても同じ高さになる", { width: "fill", height: 1 }),
    group: element({ group: {}, children: ["dot"] }),
    dot: shape({ width: 9, height: 9 }, { x: -3, y: 4 }),
    list: grid({ width: "fill", height: "fill" }, ["p", "q", "r"], 2, none, [1, 1]),
    ...{ p: box("fill", "fill"), q: box("fill", "fill"), r: box("fill", "fill"), a: box("fill", 10) },
  });
  const once = laidOut(document, engine);
  assert.deepEqual(laidOut(once, engine), once);
  assert.deepEqual(laidRects(once, laidOut(once, engine)), {});
  const reads = (card: Element) => {
    const contents = file({ card, a: box(40, 30), b: box(40, 30) });
    let count = 0;
    laidOut({ ...contents, elements: new Proxy(contents.elements!, { get: (all, id: string) => ((count += Number(id === "a")), all[id]) }) }, engine);
    return count;
  };
  assert.ok(reads(grid({ width: 100, height: 59 }, ["a", "b"], 1)) < 2 * reads(grid({ width: 100, height: 100 }, ["a", "b"], 2)), "行が増えても、計算は 1 回だけ");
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
  await laidOutWithFonts(another, plain, true);
  assert.deepEqual(asked, ["Late"], "ほかのページの書体も先に要るときは、読む");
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
