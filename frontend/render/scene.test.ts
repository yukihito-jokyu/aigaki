import assert from "node:assert/strict";
import { test } from "node:test";
import type { Color, Contents, Element, Value } from "./document.ts";
import { cornersOf, type Node, resolve } from "./scene.ts";

const red = { r: 255, g: 0, b: 0, a: 255 };
const blue = { r: 0, g: 0, b: 255, a: 255 };

const element = (kind: Partial<Element>): Element => ({
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  hidden: false,
  locked: false,
  children: null,
  ...kind,
});
const rectangle = (fill: Value<Color>, at: Partial<Element> = {}) =>
  element({ ...at, rectangle: { fill, cornerRadius: { direct: 0 } } });
const text = (role: string, at: Partial<Element> = {}) =>
  element({ ...at, text: { text: "原本の文字", role, color: { direct: red }, fontSize: { direct: 16 } } });

const picture = { asset: "a&b", type: "png", file: "写真.png", width: 40, height: 30 };

const file = (children: string[], elements: Contents["elements"], rest: Partial<Contents> = {}): Contents => ({
  id: "file",
  name: "",
  mode: "light",
  pages: [{ id: "page", name: "", mode: "", children }],
  elements,
  components: {},
  colors: { accent: { light: red, dark: blue } },
  numbers: { radius: { light: 4, dark: 8 } },
  ...rest,
});

const listed = (document: Contents) => resolve(document, document.pages![0]);
const flat = (nodes: Node[]): Node[] =>
  nodes.flatMap((node) => [node, ...(node.type === "frame" ? flat(node.children) : [])]);

test("一覧は背面から前面へ並び、親の位置を足した座標になる", () => {
  const nodes = listed(
    file(["frame", "front"], {
      frame: element({ x: 100, y: 50, frame: { mode: "" }, children: ["group", "photo"] }),
      group: element({ x: 10, y: 20, children: ["back"] }),
      back: rectangle({ direct: red }, { x: 1, y: 2, children: ["label", "badge"] }),
      label: text("", { x: -7, y: 8 }),
      badge: rectangle({ direct: blue }, { x: 9, y: 9, children: ["circle"] }),
      circle: element({ x: 1, y: 1, ellipse: { opacity: 50 }, children: ["star"] }),
      star: element({ x: 2, y: 3, polygon: { opacity: 100, sides: 3 }, children: ["mark"] }),
      mark: element({ x: 4, y: 5, image: picture }),
      photo: element({ x: 3, y: 4, image: picture }),
      front: rectangle({ direct: blue }, { x: 5, y: 6 }),
    }),
  );

  assert.deepEqual(
    flat(nodes).map(({ type, x, y }) => [type, x, y]),
    [
      ["frame", 100, 50],
      ["rectangle", 111, 72],
      ["text", 104, 80],
      ["rectangle", 120, 81],
      ["ellipse", 121, 82],
      ["polygon", 123, 85],
      ["image", 127, 90],
      ["image", 103, 54],
      ["rectangle", 5, 6],
    ],
  );
  assert.deepEqual(flat(nodes).flatMap((node) => (node.type === "ellipse" || node.type === "polygon" ? [node.opacity] : [])), [50, 100], "図形の不透明度は、中の要素に掛けない");
});

test("非表示の要素は、子も一覧に入らない", () => {
  const nodes = listed(
    file(["group", "card", "shown"], {
      card: rectangle({ direct: red }, { hidden: true, children: ["onCard"] }),
      onCard: rectangle({ direct: red }),
      group: element({ hidden: true, children: ["inside"] }),
      inside: rectangle({ direct: red }),
      shown: rectangle({ direct: blue }),
    }),
  );

  assert.deepEqual(nodes.map((node) => node.type === "rectangle" && node.fill), [blue]);
});

test("変数の値は、フレーム、ページ、ファイルの順に、最も近いモードで決まる", () => {
  const accent = { variable: "accent" };
  const fills = (mode: string, page: string, frame: string) => {
    const elements = {
      frame: element({ frame: { mode: frame, fill: accent }, children: ["inside"] }),
      inside: rectangle(accent),
      outside: rectangle(accent),
    };
    const pages = [{ id: "page", mode: page, children: ["frame", "outside"] }];
    return flat(listed(file([], elements, { mode, pages }))).map((node) => "fill" in node && node.fill);
  };

  assert.deepEqual(fills("dark", "", ""), [blue, blue, blue]);
  assert.deepEqual(fills("dark", "light", ""), [red, red, red]);
  assert.deepEqual(fills("light", "light", "dark"), [blue, blue, red]);
});

test("文字の色と大きさの変数も、モードの値になる", () => {
  const label = element({ text: { text: "", role: "", color: { variable: "accent" }, fontSize: { variable: "radius" } } });
  const [node] = listed(file(["label"], { label }, { mode: "dark" }));

  assert.deepEqual(node.type === "text" && [node.color, node.fontSize], [blue, 8]);
});

test("数値の変数も、モードの値になる", () => {
  const rounded = element({ rectangle: { cornerRadius: { variable: "radius" } } });
  const [node] = listed(file(["shape"], { shape: rounded }, { mode: "dark" }));

  assert.equal(node.type === "rectangle" && node.radius, 8);
});

test("図形の塗りと線の色の変数も、モードの値になり、形、太さ、不透明度をそのまま持つ", () => {
  const accent = { variable: "accent" };
  const look = { fill: accent, stroke: { color: accent, width: 2.5 }, opacity: 40 };
  const at = { x: 1, y: 2, width: 30, height: 20 };
  const place = { ...at, x: 101, y: 52, locked: false };
  const shown = { fill: blue, stroke: { color: blue, width: 2.5 }, opacity: 40 };
  const nodes = listed(
    file(
      ["frame"],
      {
        frame: element({ x: 100, y: 50, frame: { mode: "" }, children: ["box", "circle", "falling", "rising", "star", "logo", "ring"] }),
        box: element({ ...at, rectangle: { ...look, cornerRadius: { direct: 4 } } }),
        circle: element({ ...at, ellipse: look }),
        falling: element({ ...at, line: { stroke: look.stroke, opacity: 40, rising: false } }),
        rising: element({ ...at, line: { stroke: look.stroke, opacity: 40, rising: true } }),
        star: element({ ...at, polygon: { ...look, sides: 6 } }),
        logo: element({ ...at, path: { ...look, points: [{ x: 5, y: 5, smooth: false }, { x: 15, y: 45, before: { x: 15, y: 25 }, smooth: true }], closed: true } }),
        ring: element({
          ...at,
          combined: {
            ...look,
            outline: [[{ x: 0, y: 0, smooth: false }, { x: 15, y: 10, before: { x: 3, y: 5 }, smooth: true }], [{ x: 6, y: 5, smooth: false }, { x: 9, y: 5, smooth: false }]],
            drawn: { width: 15, height: 10 },
            back: element({}),
            front: element({}),
          },
        }),
      },
      { mode: "dark" },
    ),
  );

  const stroked = { fill: undefined, stroke: shown.stroke, opacity: 40 };
  assert.deepEqual(nodes[0]!.type === "frame" && nodes[0]!.children, [
    { ...place, ...shown, id: "box", type: "rectangle", radius: 4 },
    { ...place, ...shown, id: "circle", type: "ellipse" },
    { ...place, ...stroked, id: "falling", type: "line", ends: [{ x: 101, y: 52 }, { x: 131, y: 72 }] },
    { ...place, ...stroked, id: "rising", type: "line", ends: [{ x: 101, y: 72 }, { x: 131, y: 52 }] },
    { ...place, ...shown, id: "star", type: "polygon", corners: cornersOf(place, 6) },
    { ...place, ...shown, id: "logo", type: "path", points: [{ x: 101, y: 52, smooth: false }, { x: 131, y: 72, before: { x: 131, y: 62 }, smooth: true }], closed: true },
    {
      ...place,
      ...shown,
      id: "ring",
      type: "combined",
      contours: [
        { points: [{ x: 101, y: 52, smooth: false }, { x: 131, y: 72, before: { x: 107, y: 62 }, smooth: true }], closed: true },
        { points: [{ x: 113, y: 62, smooth: false }, { x: 119, y: 62, smooth: false }], closed: true },
      ],
    },
  ]);
});

test("共通部品は、選んだ組み合わせの原本を配置先の位置に置き、配置先の文字に替える。役割のない文字は、要素の識別子で引く。原本の一番上の位置と表示は使わない", () => {
  const nodes = listed(
    file(
      ["placed"],
      {
        placed: element({ x: 200, y: 100, instance: { component: "button", choice: ["無効"], texts: { label: "保存", plain: "役割のない文字" } } }),
        normal: element({ group: {} }),
        disabled: element({ x: 900, y: 900, hidden: true, group: {}, children: ["panel"] }),
        panel: element({ frame: { mode: "" }, children: ["words", "note", "plain"] }),
        words: text("label", { x: 8, y: 9 }),
        note: text("constructor"),
        plain: text(""),
      },
      {
        components: {
          button: [
            { choice: ["通常"], root: "normal" },
            { choice: ["無効"], root: "disabled" },
          ],
        },
      },
    ),
  );

  assert.deepEqual(
    flat(nodes).map((node) => [node.x, node.y, node.type === "text" ? node.text : node.type]),
    [
      [200, 100, "frame"],
      [208, 109, "保存"],
      [200, 100, "原本の文字"],
      [200, 100, "役割のない文字"],
    ],
  );
});

test("置いた部品の中では、部品を描かない。原本の中に同じ部品が入った、検査を通る前の文書でも、描く処理が終わる", () => {
  const instance = (component: string, x: number) => element({ x, instance: { component, choice: null, texts: null } });
  const nodes = listed(
    file(
      ["placed", "root"],
      {
        placed: instance("card", 100),
        root: element({ x: 500, group: {}, children: ["back", "itself", "other"] }),
        back: rectangle({ direct: red }),
        itself: instance("card", 20),
        other: instance("mark", 30),
        markRoot: element({ group: {}, children: ["dot"] }),
        dot: rectangle({ direct: blue }),
      },
      { components: { card: [{ choice: null, root: "root" }], mark: [{ choice: null, root: "markRoot" }] } },
    ),
  );
  assert.deepEqual(nodes.map(({ id, x }) => [id, x]), [["placed", 100], ["back", 500], ["itself", 520], ["other", 530]]);
});

test("描く要素は、どの要素のものかと、自分か祖先がロック中かを持つ。共通部品の中は、置いた部品のものになる", () => {
  const nodes = flat(
    listed(
      file(["screen", "sealed", "fixed"], {
        fixed: rectangle({ direct: red }, { locked: true, children: ["onFixed"] }),
        onFixed: text("", {}),
        screen: element({ frame: { mode: "" }, children: ["group", "locked", "button"] }),
        group: element({ locked: true, children: ["inGroup"] }),
        inGroup: rectangle({ direct: red }),
        locked: element({ locked: true, image: picture }),
        button: element({ instance: { component: "button", choice: null, texts: null } }),
        root: element({ locked: true, group: {}, children: ["panel"] }),
        panel: element({ locked: true, frame: { mode: "" }, children: ["label"] }),
        label: text("label", { locked: true }),
        sealed: element({ locked: true, frame: { mode: "" }, children: ["inSealed", "sealedButton", "card"] }),
        inSealed: text("", {}),
        card: rectangle({ direct: red }, { children: ["onCard"] }),
        onCard: text("", {}),
        sealedButton: element({ instance: { component: "button", choice: null, texts: null } }),
      }, { components: { button: [{ choice: null, root: "root" }] } }),
    ),
  );
  assert.deepEqual(nodes.map(({ id, type, locked }) => [id, type, locked]), [
    ["screen", "frame", false],
    ["inGroup", "rectangle", true],
    ["locked", "image", true],
    ["button", "frame", false],
    ["button", "text", false],
    ["sealed", "frame", true],
    ["inSealed", "text", true],
    ["sealedButton", "frame", true],
    ["sealedButton", "text", true],
    ["card", "rectangle", true],
    ["onCard", "text", true],
    ["fixed", "rectangle", true],
    ["onFixed", "text", true],
  ]);
});

test("画像は、元データの場所と、元の大きさを持つ", () => {
  const [node] = listed(file(["photo"], { photo: element({ width: 5, height: 5, image: picture }) }, { id: "ファイル" }));
  assert.ok(node?.type === "image");
  const { source, ...size } = node.picture;
  assert.deepEqual(size, { width: 40, height: 30 });
  assert.deepEqual(Object.fromEntries(new URL(source, "wails://app").searchParams), { file: "ファイル", asset: "a&b", type: "png" });
});
