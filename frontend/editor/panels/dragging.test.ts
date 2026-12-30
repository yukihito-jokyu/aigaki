import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { type LaidOut, laidOut } from "../../render/layout.ts";
import { onEscape } from "../canvas/escape.ts";
import { toDocument, type View } from "../canvas/view.ts";
import { stopsOf } from "../tools/alignment.ts";
import { cursorTo, draggedRects, dragInView, type Handle, landingOf, panelDocument, type Press, pressAt, type Rects, release, snapped, withRects } from "../tools/gestures.ts";
import { drop, element, file, layout, rectangle, stroke } from "../tools/sample.ts";
import type { Tool } from "../tools/frames.ts";
import { asDrawn, chosenOf, piecesOf } from "../tools/selection.ts";
import { type Item, sectionsOf, valueOf } from "./sections.ts";
import { common, MIXED } from "./values.ts";

type At = [number, number];

const NONE = undefined;
const STILL: View = { x: 0, y: 0, zoom: 1 };

const document = laidOut(file(
  {
    left: element(10.5, 20.25, 200, 300, { frame: { mode: "" }, children: ["a", "b", "group"] }),
    a: element(20, 30, 40, 40, rectangle()),
    b: element(20, 130, 40, 40, rectangle()),
    group: element(100, 200, 0, 0, { group: {}, children: ["c"] }),
    c: element(10.25, 5, 40, 40, rectangle()),
    right: element(310.5, 7.25, 200, 400, { frame: { mode: "" } }),
    card: element(600, 0, 200, 200, rectangle()),
    loose: element(20, 500, 40, 40, rectangle()),
    path: element(20, 600, 30, 40, { path: { stroke, opacity: 100, ...drop } }),
    stack: element(900, 0, 200, 300, { frame: { mode: "", layout: layout("vertical", [10, 10, 10, 10], 10) }, children: ["first", "second"] }),
    first: element(0, 0, 60, 40, rectangle()),
    second: element(0, 0, 60, 40, rectangle()),
  },
  ["left", "right", "card", "loose", "path", "stack"],
));

const pieces = (document: LaidOut) => piecesOf(document, document.pages![0]);
const chosen = (document: LaidOut, selected: string[]) => chosenOf(document, document.pages![0], pieces(document), selected);

function panel(selected: string[], press?: Press, settling: Rects = {}, stored = document) {
  const written = laidOut(withRects(stored, settling));
  const shown = pieces(written);
  const landing = press && landingOf(press, written, shown);
  const stops = landing && stopsOf(shown, landing.ids, landing.into);
  const drawn = press ? laidOut(withRects(written, draggedRects(press, written, shown, snapped(press, stops, 1, written)))) : written;
  const elements = asDrawn(chosen(stored, selected), chosen(panelDocument(press, written, drawn), selected));
  const items = sectionsOf(elements).flatMap(({ items }) => items);
  return (["x", "y", "width", "height"] as Item[]).map((item) => (items.includes(item) ? common(elements.map((element) => valueOf(element, item))) : NONE));
}

function drag(selected: string[], from: At, to: At, view = STILL, handle?: Handle, tool: Tool = "select"): Press {
  const [start, end] = [from, to].map(([x, y]) => ({ x, y }));
  const press = pressAt(tool, toDocument(STILL, start!), pieces(document), selected, false, handle, 1);
  return dragInView(cursorTo({ press, cursor: start! }, end!), view);
}

test("ドラッグの途中の X と Y は、同じ所で離した後と同じ値を出し、やめると元の値に戻る", () => {
  const cases: [string, string[], At, At, unknown[], unknown[], View?][] = [
    ["フレームの中の 1 つ", ["a"], [50, 70], [67, 81], [20, 30], [37, 41]],
    ["フレームの外の 1 つ", ["loose"], [40, 520], [63, 533], [20, 500], [43, 513]],
    ["複数", ["a", "b"], [50, 70], [67, 81], [20, MIXED], [37, MIXED]],
    ["グループ", ["group"], [140, 245], [131, 232], [110.25, 205], [101.25, 192]],
    ["別のフレームへ入る", ["a"], [50, 70], [400, 130], [20, 30], [70, 103]],
    ["図形へ入り、ガイドに合う", ["a"], [50, 70], [700, 90], [20, 30], [80, 70.25]],
    ["フレームの外へ出る", ["a"], [50, 70], [250, 440], [20, 30], [230.5, 420.25]],
    ["グループが、別のフレームへ入る", ["group"], [140, 245], [400, 130], [110.25, 205], [70.25, 103]],
    ["複数が、別々の所へ移る", ["a", "loose"], [40, 520], [57, 270], [20, MIXED], [MIXED, MIXED]],
    ["ドラッグの途中で、表示が動く", ["a"], [50, 70], [67, 81], [20, 30], [47, 81], { x: 10, y: 40, zoom: 1 }],
    ["パス", ["path"], [35, 615], [52, 626], [20, 600], [37, 611]],
    ["自動配置で並んだ要素は、引いても動かない", ["first"], [930, 30], [960, 200], [NONE, NONE], [NONE, NONE]],
    ["自動配置のフレームへ入る", ["a"], [50, 70], [960, 200], [20, 30], [NONE, NONE]],
    ["自動配置のフレームの外へ出る", ["first"], [930, 30], [700, 440], [NONE, NONE], [680, 420]],
  ];
  for (const [name, selected, from, to, before, after, view] of cases) {
    const place = (...given: Parameters<typeof panel>) => panel(...given).slice(0, 2);
    const press = drag(selected, from, to, view);
    const released = release(press, 1, document, pieces(document));
    const rects = "move" in released ? released.rects : {};
    assert.equal("move" in released, !isDeepStrictEqual(before, after), name);
    assert.deepEqual(place(selected, press), after, `${name}: 途中`);
    assert.deepEqual(place(selected, undefined, rects), after, `${name}: 離してから、変更が届くまで`);
    assert.deepEqual(place(selected, undefined, {}, laidOut(withRects(document, rects))), after, `${name}: 変更が届いた後`);
    assert.deepEqual(place(selected), before, `${name}: やめた後`);
  }
});

test("大きさを変えている間は、右の欄の値を変えない。離したら、変更が届く前から、新しい値を出す", () => {
  const press = drag(["a"], [30, 50], [20, 35], STILL, { id: "a", corner: "nw" });
  assert.deepEqual(panel(["a"], press), [20, 30, 40, 40]);
  assert.deepEqual(panel(["a"], press, { a: { x: 37, y: 41 } }), [37, 41, 40, 40], "動かした変更が届く前に、大きさを変える");
  const released = release(press, 1, document, pieces(document));
  assert.ok("resize" in released);
  assert.deepEqual(panel(["a"], undefined, released.resize), [10, 15, 50, 55]);
  assert.deepEqual(panel(["a"], drag([], [250, 440], [260, 450]), released.resize), [10, 15, 50, 55], "続けて、何もない所を押す");
});

test("どのドラッグも、Escape を押したときだけやめる。ほかのキーと、離した後の Escape は、受け取らない", () => {
  const presses: { [kind in Press["kind"]]: Press } = {
    move: drag(["a"], [50, 70], [67, 81]),
    resize: drag(["a"], [30, 50], [20, 35], STILL, { id: "a", corner: "nw" }),
    place: drag(["a"], [250, 440], [280, 470], STILL, undefined, "rectangle"),
    area: drag(["a"], [250, 440], [280, 470]),
    write: drag(["a"], [250, 440], [280, 470], STILL, undefined, "text"),
  };
  for (const [kind, press] of Object.entries(presses)) {
    const page = new EventTarget();
    const type = (key: string) => !page.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key }));
    let cancelled = 0;
    const stop = onEscape({ press, cursor: press.to }, page, () => cancelled++);
    assert.deepEqual([press.kind, press.moved, type("r"), cancelled], [kind, true, false, 0]);
    assert.deepEqual([type("Escape"), cancelled], [true, 1], kind);
    stop?.();
    onEscape(undefined, page, () => cancelled++);
    assert.deepEqual([type("Escape"), cancelled], [false, 1], `${kind}: 離した後`);
  }
});

test("キャンバスは、描いている要素を右の欄に渡し、Escape を押すか、モーダルが出たら、ドラッグをやめる。右の欄は、渡された要素の値を出す", () => {
  const lines = (path: string, about: RegExp) => readFileSync(join(import.meta.dirname, path), "utf8").match(about)?.map((line) => line.trim());
  assert.deepEqual(lines("../canvas/Canvas.tsx", /.*(?:pressOn|usePen|panelDocument|chosenOf|onFollow|onEscape)\(.*/g), [
    "const held = pressOn(started, covered ? undefined : pageId);",
    "const penning = usePen(pen, { document: written, page: covered ? undefined : page, pieces, selected: tool === \"pencil\" ? NOTHING : selected, view });",
    "const seen = panelDocument(press, written, document);",
    "const chosen = useMemo(() => chosenOf(seen, pageOf(seen, pageId), seen === written ? pieces : shown, selected), [seen, pageId, pieces, shown, selected]);",
    "useLayoutEffect(() => onFollow(chosen), [chosen]);",
    "useEffect(() => onEscape(held, window, () => setHeld(undefined)), [!!held]);",
  ], "直し方: ドラッグは、いまのページと一緒に frontend/editor/tools/frames.ts の pressOn に渡し、戻った値だけを使う");
  assert.deepEqual(lines("../EditorScreen.tsx", /.*\bpanel\b.*/g), [
    "const panel = useRef<(drawn: Chosen[]) => void>(null);",
    "onFollow={(drawn) => panel.current?.(drawn)}",
    "ref={panel}",
  ]);
  assert.deepEqual(lines("DesignPanel.tsx", /.*(?:setDrawn|asDrawn\(|\(drawn[,)]|drawn\.).*/g), [
    "const [drawn, setDrawn] = useState<Chosen[]>([]);",
    "useImperativeHandle(ref, () => setDrawn, []);",
    "<Settings key={chosen.map(({ id }) => id).join()} {...props} drawn={asDrawn(chosen, drawn)} />",
    "{(path ? paintsOf(chosen) : sectionsOf(drawn)).map(({ title, items, part, open, removable }) => (",
    "const value = common(drawn.map((element) => valueOf(element, item)));",
    "const options = sizingsOf(drawn, item);",
    "sizing={sizingOf(drawn, item)}",
  ]);
});
