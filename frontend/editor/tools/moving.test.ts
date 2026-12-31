import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../../render/document.ts";
import { type LaidOut, laidOut } from "../../render/layout.ts";
import { createEngine } from "../../render/painter.ts";
import { type Node, type Rect, resolve } from "../../render/scene.ts";
import { ownSizes } from "../panels/components.ts";
import type { Arrangement } from "./alignment.ts";
import { arranged, draggedRects, dragTo, holdersOf, landingOf, positioned, type Press, pressAt, type Rects, release, snapped, stopsAt, withRects } from "./gestures.ts";
import { detached, element, everyKind, file, layout, rectangle, registered } from "./sample.ts";
import { chosenOf, drawnIn, flows, meets, outlinesOf, piecesAt, piecesOf, type Point } from "./selection.ts";

const engine = createEngine(await CanvasKitInit(), new Uint8Array(readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"))).buffer, async () => undefined);
const laidWith = (document: LaidOut) => (rects: Rects) => laidOut(withRects(document, rects), engine);

type Random = ReturnType<typeof randomFrom>;
type Start = { document: LaidOut; before: Map<string, Point>; chosen: string[] };
type Moved = { how: string; after: LaidOut; resized?: string };

const SEED = 137;
const TIMES = 6000;

function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const between = (least: number, most: number) => least + Math.floor(next() * (most - least + 1));
  const pick = <T>(all: readonly T[]) => all[between(0, all.length - 1)]!;
  const some = <T>(all: readonly T[]) => {
    const left = [...all];
    return Array.from({ length: Math.min(between(1, 5), left.length) }, () => left.splice(between(0, left.length - 1), 1)[0]!);
  };
  return { between, pick, some };
}

const { elements, components } = everyKind();
const { root, panel, caption, front, ...kinds } = elements as { [id: string]: Element };
const INSIDE_PARTS = {
  root: root!,
  panel: panel!,
  caption: caption!,
  pair: element(0, 0, 0, 0, { group: {}, children: ["left", "right"] }),
  left: element(0, 0, 20, 30, rectangle(10)),
  right: element(120, 120, 20, 30, rectangle()),
};
const KINDS: { [kind: string]: Element } = {
  ...kinds,
  shape: element(0, 0, 0, 0, rectangle(40)),
  split: element(0, 0, 0, 0, { instance: { component: "split", choice: null, texts: null } }),
};
const HOLDERS = ["screen", "group", "shape", "circle", "star"];
const WITH_LISTS = { ...KINDS, list: element(0, 0, 0, 0, { frame: { mode: "" } }) };
const STRETCHED = ["screen", "list", "shape", "circle", "star", "falling", "rising", "straight", "curved", "drop", "ring"];

const kindOf = (id: string) => id.replace(/\d+$/, "");

function sized(kind: string, inList: boolean, { between, pick }: Random): Partial<Element> {
  const isList = kind === "list";
  const stretches = inList && STRETCHED.includes(kind);
  if (!isList && !stretches) return {};
  const sizing = () => pick(["", ...(isList ? ["hug"] : []), ...(stretches ? ["fill"] : [])]);
  const spacing = () => between(0, 9);
  const set = { mode: "", layout: layout(pick(["vertical", "horizontal"]), [spacing(), spacing(), spacing(), spacing()], spacing()) };
  return { widthBy: sizing(), heightBy: sizing(), ...(isList && { frame: set }) };
}

function placed(random: Random, kinds: { [kind: string]: Element }): LaidOut {
  const { between, pick } = random;
  const elements: { [id: string]: Element } = { ...INSIDE_PARTS };
  const top: string[] = [];
  const holders = [top];
  const lists = new Set<string[]>();
  for (let i = 0, count = between(7, 10); i < count; i++) {
    const kind = i === 0 ? "screen" : pick(Object.keys(kinds));
    const id = `${kind}${i}`;
    const beside = pick([holders.at(-1)!, pick(holders)]);
    const children: string[] = [];
    const [least, most] = beside === top ? ([-300, 500] as const) : ([-20, 60] as const);
    const isHolder = HOLDERS.includes(kind) || kind === "list";
    const size = () => (kind === "group" ? 0 : isHolder ? between(30, 200) : between(5, 30));
    beside.splice(between(0, beside.length), 0, id);
    elements[id] = {
      ...kinds[kind]!,
      x: between(least, most) + pick([0, 0.5]),
      y: between(least, most) + pick([0, 0.25]),
      width: size(),
      height: size(),
      locked: between(1, 20) === 1,
      hidden: between(1, 40) === 1,
      children,
      ...sized(kind, lists.has(beside), random),
    };
    if (isHolder) holders.push(children);
    if (kind === "list") lists.add(children);
  }
  return laidOut(file(elements, top, { components: { ...components, split: [{ choice: null, root: "pair" }] } }));
}

const pageOf = (document: Contents) => document.pages![0]!;
const pieces = (document: Contents) => piecesOf(document, pageOf(document));

function overlap(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

function pressableIfUncovered(document: Contents): Map<string, Point> {
  const shown = pieces(document);
  const found = new Map<string, Point>();
  const visit = (nodes: Node[], clip?: Rect) => {
    for (const node of nodes) {
      const seen = clip ? overlap(node, clip) : node;
      const nearest = (start: number, length: number, center: number) => Math.min(Math.max(center, start), start + length - 0.001);
      const at = { x: nearest(seen.x, seen.width, node.x + node.width / 2), y: nearest(seen.y, seen.height, node.y + node.height / 2) };
      const own = shown.filter((piece) => piece.node.id === node.id);
      const isPressed = (spot: Point) => piecesAt(own, spot, Infinity).length > 0;
      const pressedBy = (columns: number, rows: number) => {
        for (let i = 0; i < columns * rows; i++) {
          const spot = { x: seen.x + (seen.width * ((i % columns) + 0.5)) / columns, y: seen.y + (seen.height * (Math.floor(i / columns) + 0.5)) / rows };
          if (isPressed(spot)) return spot;
        }
        return undefined;
      };
      const pressed =
        own.length > 0 && seen.width >= 0.5 && seen.height >= 0.5 && (isPressed(at) ? at : ((node.type === "path" ? node.points.find(isPressed) : undefined) ?? pressedBy(12, 12) ?? pressedBy(Math.ceil(seen.width * 2), Math.ceil(seen.height * 2))));
      if (pressed) found.set(node.id, pressed);
      if (node.type === "frame") visit(node.children, seen);
    }
  };
  visit(resolve(document, pageOf(document)));
  return found;
}

function pathsIn(document: Contents): Map<string, string[]> {
  const paths = new Map<string, string[]>();
  const visit = (ids: string[] | null, within: string[]) => {
    for (const id of ids ?? []) {
      paths.set(id, within);
      visit(document.elements![id]!.children, [...within, id]);
    }
  };
  visit(pageOf(document).children, []);
  return paths;
}

function pull({ document, before, chosen }: Start, { between, pick }: Random) {
  const at = before.get(chosen[0]!)!;
  const zoom = pick([0.5, 1, 2]);
  const to = pick([{ x: at.x + between(-250, 250), y: at.y + between(-250, 250) }, pick([...before.values()])]);
  const press = dragTo(pressAt("select", at, pieces(document), chosen, false, undefined, zoom), to, zoom);
  return { press, zoom, how: `x ${at.x}、y ${at.y} を押し、x ${to.x}、y ${to.y} で離す。倍率 ${zoom}` };
}

function drag(start: Start, random: Random): Moved {
  const { document } = start;
  const { press, zoom, how } = pull(start, random);
  const released = release(press, zoom, document, pieces(document), laidWith(document));
  return { how, after: laidWith(document)("move" in released ? released.rects : {}) };
}

const arrange =
  (...to: Arrangement["to"][]) =>
  ({ document, chosen }: Start, { pick }: Random): Moved => {
    const arrangement: Arrangement = { axis: pick(["x", "y"]), to: pick(to) };
    return { how: JSON.stringify(arrangement), after: laidWith(document)(arranged(document, pieces(document), chosen, arrangement, engine)) };
  };

function type({ document, chosen }: Start, { between, pick }: Random): Moved {
  const [item, value] = [pick(["x", "y"]), between(-150, 250)];
  const changes = Object.fromEntries(chosen.map((id) => [id, { [item]: value }]));
  return { how: `${item} の欄に ${value} を入れる`, after: laidWith(document)(positioned(document, pageOf(document).id, changes, engine)) };
}

const rewrapped = ({ elements }: Contents) => (rects: Rects): Rects =>
  Object.fromEntries(
    Object.entries(rects).map(([id, rect]) => {
      const { text, width, height } = elements![id]!;
      return [id, text && rect.width ? { ...rect, height: Math.ceil((width * height) / rect.width) } : rect];
    }),
  );

function resize({ document, before, chosen }: Start, { between, pick }: Random): Moved {
  const shown = pieces(document);
  const pressed = pressAt("select", before.get(chosen[0]!)!, shown, [], false, undefined, 1);
  const id = pick([chosen[0]!, pressed.kind === "move" ? pressed.grabbed : chosen[0]!]);
  const [outline] = outlinesOf(document, shown, [id], true);
  if (!outline?.handles.length) return { how: "角のハンドルがない", after: document };
  const corner = pick(outline.handles);
  const { group, line } = document.elements![id]!;
  const parts = shown.filter(({ node, within }) => node.type !== "group" && [...within, node.id].includes(id));
  const pulled = (side: "width" | "height", fromStart: boolean) => {
    const least = outline[side] / Math.min(outline[side], ...parts.map(({ node }) => node[side]));
    const most = group || line ? Math.max(0, Math.floor(outline[side] - least)) : 250;
    return (fromStart ? 1 : -1) * pick([between(0, most), between(-250, 0)]);
  };
  const at = { x: 0, y: 0 };
  const to = { x: pulled("width", corner.includes("w")), y: pulled("height", corner.includes("n")) };
  const after = (rects: Rects) => laidWith(document)(rewrapped(document)(rects));
  const released = release(dragTo(pressAt("select", at, shown, [id], false, { id, corner }, 1), to, 1), 1, document, shown, after);
  return { how: `${id} の角 ${corner} を、横に ${to.x}、縦に ${to.y} 引く`, after: "resize" in released ? after(released.resize) : document, resized: id };
}

const OPERATIONS: { [name: string]: (start: Start, random: Random) => Moved } = {
  ドラッグ: drag,
  揃える: arrange("start", "center", "end"),
  等間隔: arrange("even"),
  "X と Y の欄": type,
  大きさの変更: resize,
};

function relaid(document: LaidOut, after: LaidOut, resized: string): (id: string) => boolean {
  const [from, to] = [pathsIn(document), pathsIn(after)];
  const changed = [...from].filter(([id, within]) => within.at(-1) !== to.get(id)?.at(-1)).flatMap(([id, within]) => [...within, ...to.get(id)!]);
  const listsIn = (ids: string[]) => new Set(ids.filter((id) => flows(after.elements![id])));
  const [lists, around] = [listsIn(changed), listsIn([resized, ...(from.get(resized) ?? [])])];
  return (id) => [id, ...to.get(id)!].some((above) => lists.has(above) || (id !== resized && around.has(above)));
}

function faintIn(document: Contents, paths: Map<string, string[]>): (id: string) => boolean {
  const shown = pieces(document);
  const drawn = drawnIn(shown);
  return (id) => shown.some((frame) => frame.node.type === "frame" && paths.get(id)!.includes(frame.node.id) && !drawn.get(id)?.some((node) => meets(frame, node)));
}

function compare(document: LaidOut, before: Iterable<string>, { after, resized = "" }: Moved): { moved: string[]; lost: string[] } {
  const now = pressableIfUncovered(after);
  const [from, to] = [pathsIn(document), pathsIn(after)];
  const placeIn = ({ elements }: Contents, paths: Map<string, string[]>, id: string) => `${paths.get(id)?.at(-1)} ${elements![id]?.x} ${elements![id]?.y}`;
  const moved = [...from.keys()].filter((id) => id === resized || (!from.get(id)!.includes(resized) && placeIn(document, from, id) !== placeIn(after, to, id)));
  const [wasFaint, isFaint] = [faintIn(document, from), faintIn(after, to)];
  const staysTogether = (id: string, moved: string) =>
    [...to.get(id)!, id].some((inner, index, path) => index > path.indexOf(moved) && isFaint(inner) && !isFaint(path[index - 1]!) && (after.elements![path[index - 1]!]!.group || flows(after.elements![path[index - 1]!])));
  const wasScreen = (id: string) => from.get(id)!.length === 0 && !!document.elements![id]!.frame;
  const comesBackWithParent = (id: string) =>
    !moved.includes(id) &&
    to.get(id)?.some((parent) => moved.includes(parent) && (parent === resized || wasScreen(parent) || wasFaint(id) || staysTogether(id, parent)) && [...now.keys()].some((other) => other === parent || to.get(other)!.includes(parent)));
  const isRelaid = relaid(document, after, resized);
  return { moved, lost: [...before].filter((id) => !now.has(id) && !comesBackWithParent(id) && !isRelaid(id)) };
}

const listed = (document: Contents) =>
  [...pathsIn(document)].map(([id, within]) => {
    const { x, y, width, height, locked, hidden } = document.elements![id]!;
    return `${"  ".repeat(within.length + 1)}${id}: x ${x}、y ${y}、幅 ${width}、高さ ${height}${locked ? "、ロック中" : ""}${hidden ? "、非表示" : ""}`;
  });

function checkEveryOperation(kinds: { [kind: string]: Element }, times: number, cases: string[], vary = (document: LaidOut, _random: Random) => document) {
  const random = randomFrom(SEED);
  const untried = new Set(cases);
  for (let i = 0; i < times; i++) {
    const document = vary(placed(random, kinds), random);
    const before = pressableIfUncovered(document);
    if (before.size === 0) continue;
    for (const [name, operate] of Object.entries(OPERATIONS)) {
      const chosen = random.some([...before.keys()]);
      const result = operate({ document, before, chosen }, random);
      const { how, after } = result;
      const { moved, lost } = compare(document, before.keys(), result);
      if (lost.length > 0) {
        assert.fail(
          `「${name}」の後、${lost.join("、")} が、フレームに切り取られるか、文書からなくなり、キャンバスで押せなくなった。` +
            "直し方: 位置だけでなく、入れ物も決める。フレームの中に見える部分がなくなる要素は、フレームの外へ移す。" +
            "移す先は、frontend/editor/tools/gestures.ts の destinationsOf（ドラッグ）か destinationsInSight（揃える、等間隔、X と Y の欄）か leavingHolders（大きさの変更）か withLost（動かした親の中の要素）で、見えるかは、selection.ts の showsIn で決める。見本を減らしたり、押せるとみなす場合を増やしたりして通さない。押し方か形そのものを変えたときだけ、pressableIfUncovered を新しい押し方に合わせる\n" +
            [`選んでおいた要素: ${chosen.join("、")}`, `操作: ${how}`, `動いた要素: ${moved.join("、")}`, "前:", ...listed(document), "後:", ...listed(after)].join("\n"),
        );
      }
      const [from, to] = [pathsIn(document), pathsIn(after)];
      for (const id of moved) {
        const within = from.get(id)!;
        for (const parent of to.get(id)!) if (!within.includes(parent)) untried.delete(`${name}: 要素が ${kindOf(parent)} へ入る`);
        const frame = within.filter((parent) => document.elements![parent]!.frame).at(-1);
        if (!frame || to.get(id)!.includes(frame)) continue;
        untried.delete(`${name}: ${kindOf(id)} がフレームの外へ移る`);
        untried.delete(`${name}: ${kindOf(within.at(-1)!)} の中の要素がフレームの外へ移る`);
      }
    }
  }
  assert.deepEqual([...untried], [], "入れ物が変わる場合のうち、1 回も試していないものがある。直し方: moving.test.ts の placed で、位置と大きさの範囲を変えるか、TIMES を増やす");
}

const leaves = (name: string, what: string) => `${name}: ${what}がフレームの外へ移る`;

test("動かす前に見えて押せた要素は、動かした後にも、見えて押せる", () => {
  const leaving = [...Object.keys(KINDS).filter((kind) => kind !== "group").map((kind) => `${kind} `), ...HOLDERS.map((kind) => `${kind} の中の要素`)];
  const entering = ["screen", "shape"].map((kind) => `ドラッグ: 要素が ${kind} へ入る`);
  const unresizable = Object.keys(KINDS).filter((kind) => KINDS[kind]!.instance).map((kind) => leaves("大きさの変更", `${kind} `));
  const cases = Object.keys(OPERATIONS).flatMap((name) => leaving.map((what) => leaves(name, what))).filter((what) => !unresizable.includes(what));
  checkEveryOperation(KINDS, TIMES, [...cases, ...entering]);
});

test("自動配置があっても、見えなくなるのは、要素が入るか、抜けるか、大きさが変わって並べ直した、自動配置の中の要素だけにする", () => {
  const cases = ["ドラッグ: 要素が list へ入る", leaves("ドラッグ", "list の中の要素"), leaves("大きさの変更", "list の中の要素"), ...Object.keys(OPERATIONS).map((name) => leaves(name, "list "))];
  checkEveryOperation(WITH_LISTS, TIMES / 4, cases);
});

function withModes({ elements, ...rest }: Contents, { pick }: Random): LaidOut {
  const varied = Object.entries(elements!).map(([id, one]) => {
    const { frame, rectangle } = one!;
    return [id, {
      ...one!,
      ...(frame && { frame: { ...frame, mode: pick(["", "light", "dark"]), ...(frame.layout && { layout: { ...frame.layout, gap: { variable: "gap" } } }) } }),
      ...(rectangle && { rectangle: { ...rectangle, fill: { variable: "accent" } } }),
    }];
  });
  return laidOut({ ...rest, elements: Object.fromEntries(varied), numbers: { gap: { light: 3, dark: 40 } } });
}

const drawn = (nodes: Node[]): unknown[] => nodes.map(({ id: _, locked: _locked, ...node }) => ({ ...node, ...("children" in node && { children: drawn(node.children) }) }));

function withSizes(document: LaidOut, random: Random): LaidOut {
  const { elements, numbers, ...rest } = withModes(document, random);
  const written = Object.entries(elements!).map(([id, one]) => [id, one!.text ? { ...one!, text: { ...one!.text, autoWidth: random.pick([true, false]), fontSize: { variable: "size" } } } : one]);
  return laidOut({ ...rest, elements: Object.fromEntries(written), numbers: { ...numbers, size: { light: 4, dark: 40 } } }, engine);
}

test("モードで大きさが変わる要素も、動かす前に見えて押せたら、動かした後にも、見えて押せる", () => {
  const { screen, group, shape, label, button } = KINDS as { [kind: string]: Element };
  const cases = Object.keys(OPERATIONS).map((name) => leaves(name, "label "));
  checkEveryOperation({ screen, group, shape, label, button, title: label }, TIMES / 4, [...cases, "ドラッグ: 要素が screen へ入る"], withSizes);
});

test("グループを登録しても、続けて連動を解除しても、描く内容と、右の欄の X と Y が変わらない", () => {
  const { button: _button, split: _split, ...inside } = WITH_LISTS;
  const random = randomFrom(SEED);
  const kindsIn = Object.keys(inside).map((kind) => `${kind} を入れて登録`);
  const untried = new Set([...kindsIn, "light のグループ", "dark のグループ", "自動配置の中のグループ", "自動配置の外のグループ"]);
  for (let i = 0; i < TIMES / 4; i++) {
    const document = withModes(placed(random, inside), random);
    const looks = (document: LaidOut) => drawn(resolve(document, pageOf(document)));
    for (const [id, within] of pathsIn(document)) {
      if (!document.elements![id]!.group || resolve(document, { ...pageOf(document), children: [id] }).length === 0) continue;
      const placeOf = (document: LaidOut) => chosenOf(document, pageOf(document), pieces(document), [id]).map(({ x, y, laid }) => ({ x, y, laid }));
      const part = laidOut(registered(document, id));
      const besideOriginal = (after: LaidOut) => drawn(resolve(after, { ...pageOf(after), children: pageOf(after).children!.filter((id) => id !== "original") }));
      const apart = laidOut(detached(part, id));
      for (const [name, after] of Object.entries({ 登録: part, 解除: apart })) {
        const how = [`${name}の後、${id} の見た目か位置が変わった`, "前:", ...listed(document), "後:", ...listed(after)].join("\n");
        assert.deepEqual(besideOriginal(after), looks(document), how);
        assert.deepEqual(placeOf(after), placeOf(document), how);
      }
      for (const [inner, path] of pathsIn(document)) if (path.includes(id)) untried.delete(`${kindOf(inner)} を入れて登録`);
      untried.delete(`${within.map((above) => document.elements![above]!.frame?.mode).filter(Boolean).at(-1) ?? "light"} のグループ`);
      untried.delete(`自動配置の${flows(document.elements![within.at(-1) ?? ""]) ? "中" : "外"}のグループ`);
    }
  }
  assert.deepEqual([...untried], [], "1 回も試していない場合がある。直し方: TIMES を増やす");
});

test("個別の文字を付けた部品の連動を解除しても、描く内容と、右の欄の X と Y が変わらない", () => {
  const { button: _button, split: _split, ...inside } = WITH_LISTS;
  const letters = { text: "もとの文字", color: { direct: rectangle().rectangle.fill.direct }, role: "", font: "", align: "", autoWidth: false };
  const random = randomFrom(SEED + 1);
  const { pick, between } = random;
  const WIDTHS = ["自動", "固定", "親に合わせる"];
  const untried = new Set([...WIDTHS.flatMap((width) => ["短い", "長い", "複数行の"].map((own) => `幅が${width}の、${own}文字`)), "自動配置の中のグループ", "自動配置の外のグループ", "light のグループ", "dark のグループ", "非表示の文字", "個別の文字のない文字"]);
  for (let i = 0; i < TIMES / 3; i++) {
    const varied = withModes(placed(random, { ...inside, words: element(0, 0, 0, 0), more: element(0, 0, 0, 0) }), random);
    const elements = { ...varied.elements };
    for (const [id, within] of pathsIn(varied)) {
      if (!["words", "more"].includes(kindOf(id))) continue;
      const text = { ...letters, align: pick(["", "center", "right"]), autoWidth: pick([true, false]), fontSize: pick([{ direct: 16 }, { variable: "size" }]) };
      const fills = flows(elements[within.at(-1) ?? ""]) && pick([true, false]);
      elements[id] = { ...elements[id]!, text: { ...text, autoWidth: text.autoWidth && !fills }, ...(fills && { widthBy: "fill" }) };
    }
    const document = laidOut({ ...varied, elements, numbers: { ...varied.numbers, size: { light: 10, dark: 20 } } }, engine);
    for (const [id, within] of pathsIn(document)) {
      const texts = [...pathsIn(document)].filter(([inner, path]) => path.includes(id) && document.elements![inner]!.text).map(([inner]) => inner);
      if (!document.elements![id]!.group || texts.length === 0) continue;
      const own = Object.fromEntries(texts.filter(() => between(1, 4) > 1).map((inner) => [inner, pick(["字", "とても長い文字に変えたところ", "一行目\n二行目\n三行目"])]));
      const made = registered(document, id);
      const written = { ...made, elements: { ...made.elements, [id]: { ...made.elements![id]!, instance: { component: "made", choice: null, texts: own } } } };
      const part = laidOut(written, engine);
      const copied = detached(written, id, ownSizes(part, [id])[id]);
      const apart = laidOut(copied, engine);
      const looks = (document: LaidOut) => drawn(resolve(document, pageOf(document)));
      const allShown = (document: Contents) => looks(laidOut({ ...document, elements: Object.fromEntries(Object.entries(document.elements!).map(([id, one]) => [id, { ...one!, hidden: false }])) }, engine));
      const placeOf = (document: LaidOut) => chosenOf(document, pageOf(document), pieces(document), [id]).map(({ x, y, laid }) => ({ x, y, laid }));
      const how = [`解除の後、${id} の見た目か位置が変わった。個別の文字は ${JSON.stringify(own)}`, "前:", ...listed(document), "後:", ...listed(apart)].join("\n");
      assert.deepEqual(looks(apart), looks(part), how);
      assert.deepEqual(allShown(copied), allShown(written), `すべて表示に戻すと違う。${how}`);
      if (placeOf(part).length > 0) assert.deepEqual(placeOf(apart), placeOf(part), how);
      for (const inner of texts) {
        const { text, widthBy, hidden } = document.elements![inner]!;
        const changed = own[inner];
        if (changed === undefined) untried.delete("個別の文字のない文字");
        else untried.delete(`幅が${widthBy === "fill" ? "親に合わせる" : text!.autoWidth ? "自動" : "固定"}の、${changed.includes("\n") ? "複数行の" : changed.length === 1 ? "短い" : "長い"}文字`);
        if (changed !== undefined && hidden) untried.delete("非表示の文字");
      }
      untried.delete(`${within.map((above) => document.elements![above]!.frame?.mode).filter(Boolean).at(-1) ?? "light"} のグループ`);
      untried.delete(`自動配置の${flows(document.elements![within.at(-1) ?? ""]) ? "中" : "外"}のグループ`);
    }
  }
  assert.deepEqual([...untried], [], "1 回も試していない場合がある。直し方: TIMES を増やす");
});

function drawnWhile(press: Press, zoom: number, document: LaidOut, snaps = true): LaidOut {
  const shown = pieces(document);
  const landing = landingOf(press, document, shown);
  const after = laidWith(document);
  const travel = landing && snaps ? snapped(press, stopsAt(press, landing, document, shown, after), zoom, document) : undefined;
  return after(draggedRects(press, document, shown, travel, after));
}

const idsOf = (nodes: { id: string }[]) => nodes.map(({ id }) => id).sort();

function holdersIn(document: Contents, moved: string[]): string[] {
  const paths = pathsIn(document);
  const outer = moved.filter((id) => !paths.get(id)!.some((above) => moved.includes(above)));
  return [...new Set(outer.flatMap((id) => paths.get(id)!.filter((above) => !document.elements![above]!.group).slice(-1)))].sort();
}

test("ドラッグの途中に囲む所は、離した後に、動かした要素が入っている所と、いつも同じ", () => {
  const random = randomFrom(SEED);
  const kinds = [...HOLDERS.filter((kind) => kind !== "group"), "list"];
  const untried = new Set([...kinds.flatMap((kind) => [`${kind} へ入る`, `${kind} に残る`]), "ページに置く", "グループの中に残る", "2 つ以上に分かれる", "合わせて置くと、入る所が変わる"]);
  for (let i = 0; i < TIMES / 4; i++) {
    const document = placed(random, WITH_LISTS);
    const before = pressableIfUncovered(document);
    if (before.size === 0) continue;
    const { press, zoom, how } = pull({ document, before, chosen: random.some([...before.keys()]) }, random);
    if (press.kind !== "move" || !press.moved) continue;
    const marked = holdersOf(press, pieces(drawnWhile(press, zoom, document)));
    const released = release(press, zoom, document, pieces(document));
    const after = laidOut(withRects(document, "move" in released ? released.rects : {}));
    const [was, now] = [holdersIn(document, press.ids), holdersIn(after, press.ids)];
    const boxes = new Map(pieces(after).map(({ node }) => [node.id, node]));
    assert.deepEqual(
      [idsOf(marked), marked],
      [now, marked.map(({ id }) => boxes.get(id))],
      "ドラッグの途中に囲んだ所と、離した後に入っている所か、その大きさが違う。直し方: frontend/editor/tools/gestures.ts の holdersOf で、入る先を計算し直さず、Canvas.tsx が描いている文書の要素の一覧から、動かした要素のすぐ外のフレームか図形を読む\n" +
        [`動かした要素: ${press.ids.join("、")}`, how, `囲んだ所: ${idsOf(marked).join("、")}`, "前:", ...listed(document), "後:", ...listed(after)].join("\n"),
    );
    for (const id of now) untried.delete(`${kindOf(id)} ${was.includes(id) ? "に残る" : "へ入る"}`);
    if (now.length === 0) untried.delete("ページに置く");
    if (now.length > 1) untried.delete("2 つ以上に分かれる");
    if (now.length > 0 && press.ids.some((id) => pathsIn(after).get(id)!.at(-1)?.startsWith("group"))) untried.delete("グループの中に残る");
    if (!isDeepStrictEqual(now, holdersIn(drawnWhile(press, zoom, document, false), press.ids))) untried.delete("合わせて置くと、入る所が変わる");
  }
  assert.deepEqual([...untried], [], "囲む所が違う場合のうち、1 回も試していないものがある。直し方: moving.test.ts の placed で、位置と大きさの範囲を変えるか、TIMES を増やす");
});

test("押しただけのときと、動かすほかのドラッグと、やめた後は、どこも囲まない", () => {
  const document = laidOut(file({ screen: element(0, 0, 200, 200, { frame: { mode: "" }, children: ["shape"] }), shape: element(20, 20, 40, 40, rectangle()) }, ["screen"]));
  const [from, to] = [{ x: 30, y: 30 }, { x: 60, y: 60 }];
  const press = (tool: Parameters<typeof pressAt>[0], at = from, handle?: Parameters<typeof pressAt>[5]) => pressAt(tool, at, pieces(document), [], false, handle, 1);
  const marked = (now?: Press) => idsOf(holdersOf(now, pieces(document)));
  assert.deepEqual(marked(dragTo(press("select"), to, 1)), ["screen"]);
  const others: { [name: string]: Press | undefined } = {
    やめた後: undefined,
    押しただけ: press("select"),
    大きさを変える: dragTo(press("select", from, { id: "shape", corner: "se" }), to, 1),
    範囲で選ぶ: dragTo(press("select", { x: 300, y: 300 }), to, 1),
    置く: dragTo(press("rectangle"), to, 1),
    文字を置く: dragTo(press("text"), to, 1),
  };
  for (const [name, now] of Object.entries(others)) assert.deepEqual(marked(now), [], name);
});
