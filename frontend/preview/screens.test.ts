import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element, Layout, Page } from "../render/document.ts";
import { laidOut, opened } from "../render/layout.ts";
import type { Node, Point } from "../render/scene.ts";
import { clickAt, comingIn, type Direction, firstOf, hoverAt, outlineOf, placed, pointIn, type Scrolled, screenOf, scrolledTo, scrollersAt, startOf } from "./screens.ts";

const red = { direct: { r: 255, g: 0, b: 0, a: 255 } };
const click = { frame: "other", effect: "fade", seconds: 0.2 };
const element = (more: Partial<Element>, [x, y, width, height] = [0, 0, 0, 0]): Element => ({ name: "", x, y, width, height, hidden: false, locked: false, children: null, ...more });
const frame = (at: number[], children: string[] = [], more: Partial<Element> = {}, look: object = {}) => element({ frame: { mode: "", ...look }, children, ...more }, at);
const box = (at: number[], more: Partial<Element> = {}) => element({ rectangle: { fill: red, opacity: 100, cornerRadius: { direct: 0 } }, ...more }, at);
const page = (id: string, children: string[], mode = ""): Page => ({ id, name: "", mode, children });
const file = (elements: Contents["elements"], pages: Page[], more: Partial<Contents> = {}) =>
  opened(laidOut({ id: "file", name: "", mode: "light", pages, elements, components: {}, colors: {}, numbers: {}, ...more }));
const one = (elements: Contents["elements"], more: Partial<Contents> = {}) => file(elements, [page("page", ["screen"])], more);

const flat = (node: Node): Node[] => [node, ...(node.type === "frame" ? node.children.flatMap(flat) : [])];
const pressed = (document: ReturnType<typeof file>, at: Point, scrolled: Scrolled = {}) => clickAt(document, scrolledTo(document, screenOf(document, "screen"), scrolled), at, 1);

test("始める画面は、選んだ要素が入っている、ページの直下の画面にする。画面の外の要素か、何も選んでいなければ、ページの最初の画面にする。画面がなければ、始められない", () => {
  const elements = { hidden: frame([0, 0, 10, 10], [], { hidden: true }), first: frame([0, 0, 10, 10]), group: element({ group: {}, children: ["apart"] }), apart: box([0, 0, 1, 1]), second: frame([0, 0, 10, 10], ["card"]), card: frame([0, 0, 5, 5], ["button"]), button: box([0, 0, 1, 1]) };
  const shown = page("page", ["hidden", "group", "first", "second"]);
  const document = file(elements, [page("empty", ["apart"]), shown]);
  assert.deepEqual([undefined, "button", "card", "second", "apart", "hidden"].map((id) => startOf(document, shown, id)), ["first", "second", "second", "second", "first", "first"]);
  assert.deepEqual([startOf(document, page("empty", ["apart"]), undefined), firstOf(document), firstOf(file({ apart: elements.apart }, [page("page", ["apart"])]))], [undefined, "first", undefined]);
});

test("移動先のフレームを、置いてあるページと、外側のフレームのモードで、1 枚の画面にする。非表示でも出し、中の非表示の要素は出さない", () => {
  const colors = { accent: { name: "", light: { r: 1, g: 1, b: 1, a: 255 }, dark: { r: 2, g: 2, b: 2, a: 255 } } };
  const fill = { fill: { variable: "accent" } };
  const elements = {
    plain: frame([0, 0, 10, 10], ["gone"], { hidden: true }, fill),
    gone: box([0, 0, 1, 1], { hidden: true }),
    night: frame([30, 40, 50, 60], ["group"], {}, { ...fill, mode: "dark" }),
    group: element({ group: {}, children: ["inner"] }),
    inner: frame([5, 6, 7, 8], [], {}, fill),
  };
  const document = file(elements, [page("day", ["night"]), page("dark", ["plain"], "dark")], { colors });
  const seen = (id: string) => {
    const screen = screenOf(document, id);
    return [screen.id, screen.fill?.r, screen.width, screen.children.length];
  };
  assert.deepEqual(["plain", "night", "inner"].map(seen), [["plain", 2, 10, 0], ["night", 2, 50, 1], ["inner", 2, 7, 0]]);
});

test("画面は、周りに 48 空けて、中央に等倍で出す。入らなければ、全体が入る大きさに縮め、広げない。大きさの違う画面へ動く間は、2 つが入る枠にする", () => {
  const seen = (screen: number[], room: number[], leaving?: number[]) => {
    const size = ([width, height]: number[]) => ({ width: width!, height: height! });
    const { places, base, whole, leaving: old } = placed([{ x: 900, y: 900, ...size(screen) }], size(room), leaving && { base: size(leaving), whole: size(leaving) });
    assert.deepEqual([base, places[0]!.behind, leaving && old], [whole, undefined, leaving && { ...size(leaving), x: (room[0]! - leaving[0]!) / 2, y: (room[1]! - leaving[1]!) / 2 }]);
    const { zoom, place } = places[0]!;
    return [zoom, place.width, place.height, whole.x, whole.y, whole.width, whole.height];
  };
  assert.deepEqual(seen([200, 100], [1000, 500]), [1, 200, 100, 400, 200, 200, 100]);
  assert.deepEqual(seen([200, 808], [1000, 500]), [0.5, 100, 404, 450, 48, 100, 404]);
  assert.deepEqual(seen([1808, 100], [1000, 500]), [0.5, 904, 50, 48, 225, 904, 50]);
  assert.deepEqual(seen([200, 100], [1000, 500], [100, 300]), [1, 200, 100, 400, 100, 200, 300]);
  const { base, whole } = placed([{ x: 0, y: 0, width: 200, height: 100 }], { width: 1000, height: 500 }, { base: { width: 100, height: 300 }, whole: { width: 400, height: 300 } });
  assert.deepEqual([base.width, base.height, whole.width, whole.height], [200, 300, 400, 300], "はみ出した重ねた画面から移る間も、影は、後ろの画面の大きさにする");
});

test("重ねた画面は、後ろの画面と同じ倍率で、中央に出す。入らなければ、その画面だけを縮める。暗くするのは、後ろに出ている画面の全部だけにする", () => {
  const seen = (...screens: number[][]) => {
    const { places, base, whole } = placed(screens.map(([width, height]) => ({ x: 900, y: 900, width: width!, height: height! })), { width: 1000, height: 500 });
    const at = (rect?: { x: number; y: number; width: number; height: number }) => rect && [rect.x, rect.y, rect.width, rect.height];
    return { places: places.map(({ zoom, place, behind }) => [zoom, at(place), behind?.map(at)]), base: at(base), whole: at(whole) };
  };
  const list = [450, 48, 100, 404];
  assert.deepEqual(seen([200, 808], [151, 100]), { places: [[0.5, list, undefined], [0.5, [462, 225, 76, 50], [list]]], base: list, whole: list });
  assert.deepEqual(seen([200, 300], [100, 808]), { places: [[1, [400, 100, 200, 300], undefined], [0.5, [475, 48, 50, 404], [[400, 100, 200, 300]]]], base: [400, 100, 200, 300], whole: [400, 48, 200, 404] });
  assert.deepEqual(seen([200, 300], [400, 100], [50, 50]).places.map(([, , behind]) => behind), [undefined, [[400, 100, 200, 300]], [[400, 100, 200, 300], [300, 200, 400, 100]]]);
});

test("暗くする形は、後ろのどの画面も、同じ向きに囲む", () => {
  assert.equal(outlineOf([{ x: 0, y: 5, width: 20, height: 30 }, { x: 4, y: 0, width: 10, height: 8 }]), "M0 5h20v30h-20zM4 0h10v8h-10z", "向きが違うと、重なった所が抜ける");
});

test("フレームを送ると、中のすべての種類の要素が、同じだけ動く。フレームは動かず、ほかの所は変わらない", () => {
  const look = { stroke: { color: red, width: 1 }, opacity: 100 };
  const points = [{ x: 0, y: 0, smooth: false }, { x: 1, y: 1, smooth: false, before: { x: 0.5, y: 0.5 } }];
  const kinds = {
    rectangle: box([0, 0, 10, 10]),
    ellipse: element({ ellipse: look }, [0, 10, 10, 10]),
    line: element({ line: { ...look, rising: true } }, [0, 20, 10, 10]),
    polygon: element({ polygon: { ...look, sides: 3 } }, [0, 30, 10, 10]),
    path: element({ path: { ...look, points, closed: false } }, [0, 40, 10, 10]),
    text: element({ text: { text: "あ", role: "", color: red, fontSize: { direct: 10 }, font: "", align: "", autoWidth: false } }, [0, 50, 10, 10]),
    image: element({ image: { asset: "a", type: "png", file: "", width: 1, height: 1 } }, [0, 60, 10, 10]),
    frame: frame([0, 70, 10, 10], ["inside"]),
  };
  for (const [scroll, by] of [["vertical", { x: 0, y: -25 }], ["horizontal", { x: -25, y: 0 }]] as const) {
    const document = one({ screen: frame([100, 200, 50, 50], ["list", "beside"]), list: frame([0, 0, 40, 40], Object.keys(kinds), {}, { scroll }), beside: box([0, 0, 1, 1]), ...kinds, inside: box([1, 1, 1, 1]), far: box([200, 200, 1, 1]) });
    document.elements!.list!.children!.push("far");
    const [still, moved] = [{}, { list: 25 }].map((scrolled) => flat(scrolledTo(document, screenOf(document, "screen"), scrolled)));
    const outside = new Set(["screen", "list", "beside"]);
    const shift = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(shift);
      if (typeof value !== "object" || value === null) return value;
      const inner = Object.fromEntries(Object.entries(value).map(([key, value]) => [key, key === "children" ? value : shift(value)]));
      return "x" in inner && "y" in inner ? { ...inner, x: (inner.x as number) + by.x, y: (inner.y as number) + by.y } : inner;
    };
    const own = (node: Node) => ({ ...node, children: undefined });
    for (const [at, node] of still!.entries()) assert.deepEqual(own(moved![at]!), outside.has(node.id) ? own(node) : shift(own(node)), `${scroll} ${node.id}`);
    assert.equal(still!.length, 3 + 8 + 2);
  }
});

test("送れるのは、設定した向きに、右か下へはみ出した分までである。自動配置の終わりの余白も入れる。左と上へのはみ出しと、向きのないフレームは送れない", () => {
  const layout: Layout = { direction: "vertical", padding: { top: { direct: 5 }, right: { direct: 6 }, bottom: { direct: 7 }, left: { direct: 8 } }, gap: { direct: 0 }, rowGap: { direct: 0 } };
  const roomOf = (look: object, at: number[], direction: Direction = "vertical") => {
    const document = one({ screen: frame([0, 0, 100, 100], ["inside"], {}, look), inside: box(at) });
    return scrollersAt(document, screenOf(document, "screen"), {}, { x: 50, y: 50 }, direction).map(({ room }) => room);
  };
  assert.deepEqual(roomOf({ scroll: "vertical" }, [0, 80, 150, 60]), [40]);
  assert.deepEqual(roomOf({ scroll: "horizontal" }, [0, 80, 150, 60], "horizontal"), [50]);
  assert.deepEqual(roomOf({ scroll: "vertical", layout }, [0, 0, 10, 120]), [32]);
  assert.deepEqual([roomOf({ scroll: "vertical" }, [0, -80, 150, 60]), roomOf({ scroll: "vertical" }, [0, 0, 100, 100])], [[0], [0]]);
  assert.deepEqual([roomOf({}, [0, 80, 150, 60]), roomOf({ scroll: "horizontal" }, [0, 80, 150, 60]), roomOf({ scroll: "vertical" }, [0, 80, 150, 60], "horizontal")], [[], [], []]);
  const empty = one({ screen: frame([0, 0, 100, 100], [], {}, { scroll: "vertical" }) });
  assert.deepEqual(scrollersAt(empty, screenOf(empty, "screen"), { screen: 9 }, { x: 5, y: 5 }, "vertical"), [{ id: "screen", room: 0 }]);
  const node = scrolledTo(empty, screenOf(empty, "screen"), { screen: 9 });
  assert.deepEqual([node.x, node.y, node.children], [0, 0, []]);
});

test("中身が短くなって、スクロール位置が終わりを超えていたら、終わりを出す", () => {
  const document = one({ screen: frame([0, 0, 100, 100], ["inside"], {}, { scroll: "vertical" }), inside: box([0, 0, 10, 130]) });
  assert.deepEqual([20, 30, 500].map((screen) => scrolledTo(document, screenOf(document, "screen"), { screen }).children[0]!.y), [-20, -30, -30]);
});

test("ポインターの下にある、その向きに送るフレームを、手前から並べる。送った分だけ動いた所で決め、切り取られて見えない所は入れない", () => {
  const scroll = { scroll: "vertical" };
  const document = one({
    screen: frame([0, 0, 100, 100], ["list", "wide"], {}, scroll),
    list: frame([0, 60, 100, 60], ["inner"], {}, scroll),
    inner: frame([10, 10, 50, 100], ["tall"], {}, scroll),
    tall: box([0, 0, 10, 300]),
    wide: frame([0, 0, 100, 50], ["long"], {}, { scroll: "horizontal" }),
    long: box([0, 0, 300, 10]),
  });
  const at = (x: number, y: number, direction: Direction = "vertical", scrolled = {}) => scrollersAt(document, screenOf(document, "screen"), scrolled, { x, y }, direction).map(({ id }) => id);
  assert.deepEqual([at(20, 80), at(5, 80), at(5, 20), at(5, 20, "horizontal")], [["inner", "list", "screen"], ["list", "screen"], ["screen"], ["wide"]]);
  assert.deepEqual([at(20, 55), at(20, 55, "vertical", { screen: 20 })], [["screen"], ["inner", "list", "screen"]]);
  assert.deepEqual([at(20, 99), at(20, 101)], [["inner", "list", "screen"], []]);
});

test("押した所にある、動作の付いた要素のうち、一番手前のものを使う。動作のない要素は、ないものとして扱う", () => {
  const document = one({
    screen: frame([0, 0, 200, 200], ["behind", "front", "card", "cover"], { click }),
    behind: box([0, 0, 40, 40], { click }),
    front: box([20, 20, 40, 40], { click }),
    card: frame([100, 0, 80, 80], ["heart", "label"], { click }),
    heart: box([0, 0, 20, 20], { click }),
    label: box([40, 0, 20, 20]),
    cover: box([0, 0, 200, 100]),
  });
  const found = { 後ろだけ: [10, 10], 重なり: [30, 30], 手前だけ: [50, 50], カードの中のボタン: [110, 10], カードの中の文字: [150, 10], カードの空き: [170, 70], 画面の空き: [10, 190] };
  assert.deepEqual(Object.fromEntries(Object.entries(found).map(([name, [x, y]]) => [name, pressed(document, { x: x!, y: y! })])), {
    後ろだけ: "behind",
    重なり: "front",
    手前だけ: "front",
    カードの中のボタン: "heart",
    カードの中の文字: "card",
    カードの空き: "card",
    画面の空き: "screen",
  });
});

test("要素の範囲は、見えている形にする。塗りのないフレームは枠の全体、グループは中の要素の形で、切り取られた所と非表示の要素は押せない。ロック中の要素は押せる", () => {
  const document = one({
    screen: frame([0, 0, 100, 100], ["empty", "group", "round", "clip", "locked", "gone", "out"]),
    empty: frame([0, 0, 20, 20], [], { click }),
    group: element({ group: {}, children: ["left", "right"], click }, [0, 30, 0, 0]),
    left: box([0, 0, 10, 10]),
    right: box([30, 0, 10, 10]),
    round: element({ ellipse: { fill: red, opacity: 100 }, click }, [50, 0, 20, 20]),
    clip: frame([0, 50, 20, 20], ["wide"]),
    wide: box([0, 0, 60, 20], { click }),
    locked: box([80, 0, 10, 10], { click, locked: true }),
    gone: box([80, 30, 10, 10], { click, hidden: true }),
    out: box([95, 90, 30, 10], { click }),
  });
  const at = (...points: [number, number][]) => points.map(([x, y]) => pressed(document, { x, y }));
  assert.deepEqual(at([10, 10], [5, 35], [35, 35], [20, 35]), ["empty", "group", "group", undefined]);
  assert.deepEqual(at([60, 10], [51, 1], [10, 60], [40, 60]), ["round", undefined, "wide", undefined]);
  assert.deepEqual(at([85, 5], [85, 35], [97, 95], [110, 95]), ["locked", undefined, "out", undefined]);
});

test("送った分だけ動いた所を押す", () => {
  const document = one({ screen: frame([0, 0, 100, 100], ["button"], {}, { scroll: "vertical" }), button: box([0, 150, 50, 50], { click }) });
  assert.deepEqual([pressed(document, { x: 10, y: 80 }), pressed(document, { x: 10, y: 80 }, { screen: 100 })], [undefined, "button"]);
});

test("部品の中の要素の動作は、その上だけで使い、残りは置いた部品の動作を使う。置いた部品になければ、使っている組み合わせの原本そのものの動作を使う。同じ部品を 2 つ置いても、別々に押せる", () => {
  const placed = (at: number[], more: Partial<Element> = {}, choice = "通常") => element({ instance: { component: "card", choice: [choice], texts: {} }, ...more }, at);
  const file = (root: Partial<Element>) =>
    one(
      {
        screen: frame([0, 0, 200, 300], ["own", "bare", "off"]),
        own: placed([0, 0, 0, 0], { click: { ...click, frame: "screen" } }),
        bare: placed([0, 100, 0, 0]),
        off: placed([0, 200, 0, 0], {}, "無効"),
        second: element({ group: {}, children: ["dark"], click: { ...click, frame: "second" } }),
        dark: box([0, 0, 100, 50]),
        root: element({ group: {}, children: ["ground", "heart"], ...root }),
        ground: box([0, 0, 100, 50]),
        heart: box([0, 0, 20, 20], { click }),
      },
      { components: { card: [{ choice: ["通常"], root: "root" }, { choice: ["無効"], root: "second" }] }, pages: [page("page", ["screen", "root", "second"])] },
    );
  const points = [[10, 10], [50, 10], [10, 110], [50, 110], [10, 210]].map(([x, y]) => ({ x: x!, y: y! }));
  const linked = file({ click });
  const used = points.map((at) => pressed(linked, at)!);
  assert.deepEqual(used, ["own/heart", "own", "bare/heart", "bare", "off"]);
  assert.deepEqual(used.map((id) => linked.elements![id]!.click!.frame), ["other", "screen", "other", "other", "second"]);
  assert.deepEqual(points.map((at) => pressed(file({}), at)), ["own/heart", "own", "bare/heart", undefined, "off"]);
});

test("ポインターの下にある、組み合わせを替える部品のうち、一番手前の 1 つを選ぶ。手前の飾りと、設定のない部品は、ないものとして扱う。範囲は、押すときと同じにする", () => {
  const put = (at: number[], more: Partial<Element> = {}) => element({ instance: { component: "card", choice: [], texts: {} }, ...more }, at);
  const document = one(
    {
      screen: frame([0, 0, 200, 200], ["back", "front", "plain", "deco", "locked", "gone", "clip"]),
      back: put([0, 0, 0, 0]),
      front: put([30, 0, 0, 0]),
      plain: put([0, 60, 0, 0]),
      deco: box([0, 0, 10, 10], { click }),
      locked: put([100, 0, 0, 0], { locked: true }),
      gone: put([100, 60, 0, 0], { hidden: true }),
      clip: frame([0, 120, 20, 20], ["cut"]),
      cut: put([0, 0, 0, 0]),
      root: element({ group: {}, children: ["ground"] }),
      ground: box([0, 0, 50, 50]),
    },
    { components: { card: [{ choice: [], root: "root" }] }, pages: [page("page", ["screen", "root"])] },
  );
  const design = { document, allHovered: document, hovers: new Map(["back", "front", "locked", "gone", "cut"].map((id) => [id, () => document])) };
  const at = (...points: [number, number][]) => points.map(([x, y]) => hoverAt(design, document, screenOf(document, "screen"), { x, y }, 1));
  assert.deepEqual(at([5, 5], [40, 5], [70, 5], [90, 5]), ["back", "front", "front", undefined]);
  assert.deepEqual(at([5, 65], [105, 5], [105, 65], [5, 125], [30, 125]), [undefined, "locked", undefined, "cut", undefined]);
});

test("縮めて出した画面と、ページの中で離れた所にある画面でも、ポインターの下の所を求める", () => {
  assert.deepEqual(pointIn({ x: 900, y: 100, width: 200, height: 400 }, { zoom: 0.5, place: { x: 450, y: 50, width: 100, height: 200 } }, { x: 460, y: 80 }), { x: 920, y: 160 });
});

test("替えた組み合わせだけが使う、いまの画面の画像を、先に読むために並べる", () => {
  const picture = (asset: string) => element({ image: { asset, type: "png", file: "", width: 1, height: 1 } }, [0, 0, 10, 10]);
  const put = () => element({ instance: { component: "card", choice: [], texts: {} } });
  const made = (root: string) =>
    one(
      {
        screen: frame([0, 0, 200, 200], ["own", "first", "inner"]),
        own: picture("own"),
        inner: frame([0, 100, 50, 50], ["second"]),
        first: put(),
        second: put(),
        other: frame([0, 0, 10, 10], ["third"]),
        third: put(),
        calm: element({ group: {}, children: ["cold"] }),
        cold: picture("calm"),
        lit: element({ group: {}, children: ["warm"] }),
        warm: picture("lit"),
      },
      { components: { card: [{ choice: [], root }] }, pages: [page("page", ["screen", "other", "calm", "lit"])] },
    );
  assert.deepEqual(comingIn({ document: made("calm"), allHovered: made("lit"), hovers: new Map() }, "screen").map(({ id, picture }) => [id, picture.source.includes("lit")]), [["first/warm", true], ["second/warm", true]]);
});
