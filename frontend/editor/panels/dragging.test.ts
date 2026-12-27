import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents } from "../../render/document.ts";
import { onEscape } from "../canvas/escape.ts";
import { toDocument, type View } from "../canvas/view.ts";
import { stopsOf } from "../tools/alignment.ts";
import { cursorTo, draggedRects, dragInView, type Handle, holdersAfter, panelFollows, type Press, pressAt, type Rects, release, snapped, withRects } from "../tools/gestures.ts";
import { element, file, rectangle } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import { following, placeOf } from "./following.ts";
import { MIXED } from "./values.ts";

type At = [number, number];

const STILL: View = { x: 0, y: 0, zoom: 1 };

const document = file(
  {
    left: element(10.5, 20.25, 200, 300, { frame: { mode: "" }, children: ["a", "b", "group"] }),
    a: element(20, 30, 40, 40, rectangle()),
    b: element(20, 130, 40, 40, rectangle()),
    group: element(100, 200, 0, 0, { group: {}, children: ["c"] }),
    c: element(10.25, 5, 40, 40, rectangle()),
    right: element(310.5, 7.25, 200, 400, { frame: { mode: "" } }),
    card: element(600, 0, 200, 200, rectangle()),
    loose: element(20, 500, 40, 40, rectangle()),
  },
  ["left", "right", "card", "loose"],
);

const follower = following();
const pieces = (document: Contents) => piecesOf(document, document.pages![0]);
const chosen = (document: Contents, selected: string[]) => chosenOf(document, document.pages![0], pieces(document), selected);

function panel(selected: string[], press?: Press, settling: Rects = {}, stored = document) {
  const written = withRects(stored, settling);
  const shown = pieces(written);
  const stops = press?.kind === "move" ? stopsOf(shown, press.ids, holdersAfter(press, written, shown)) : undefined;
  const drawn = press ? withRects(written, draggedRects(press, written, shown, snapped(press, stops, 1))) : written;
  let fields: unknown[] = [];
  const leave = follower.subscribe(() => {
    fields = (["x", "y", "width", "height"] as const).map((item) => follower.valueOf(chosen(stored, selected), item));
  });
  follower.show(panelFollows(press, settling) ? placeOf(chosen(drawn, selected)) : undefined);
  leave();
  return fields;
}

function drag(selected: string[], from: At, to: At, view = STILL, handle?: Handle): Press {
  const [start, end] = [from, to].map(([x, y]) => ({ x, y }));
  const press = pressAt("select", toDocument(STILL, start!), pieces(document), selected, false, handle, 1);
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
  ];
  for (const [name, selected, from, to, before, after, view] of cases) {
    const place = (...given: Parameters<typeof panel>) => panel(...given).slice(0, 2);
    const press = drag(selected, from, to, view);
    const released = release(press, 1, document, pieces(document));
    assert.ok("move" in released, name);
    assert.deepEqual(place(selected, press), after, `${name}: 途中`);
    assert.deepEqual(place(selected, undefined, released.rects), after, `${name}: 離してから、変更が届くまで`);
    assert.deepEqual(place(selected, undefined, {}, withRects(document, released.rects)), after, `${name}: 変更が届いた後`);
    assert.deepEqual(place(selected), before, `${name}: やめた後`);
  }
});

test("大きさを変えている間は、右の欄の値を変えない。離したら、変更が届く前から、新しい値を出す", () => {
  const press = drag(["a"], [30, 50], [20, 35], STILL, { id: "a", corner: "nw" });
  assert.deepEqual(panel(["a"], press), [20, 30, 40, 40]);
  const released = release(press, 1, document, pieces(document));
  assert.ok("resize" in released);
  assert.deepEqual(panel(["a"], undefined, released.resize), [10, 15, 50, 55]);
  assert.deepEqual(panel(["a"], drag([], [250, 440], [260, 450]), released.resize), [10, 15, 50, 55], "続けて、何もない所を押す");
});

test("Escape を押したときだけ、ドラッグをやめる。ほかのキーと、離した後の Escape は、受け取らない", () => {
  const page = new EventTarget();
  let press: Press | undefined = drag(["a"], [50, 70], [67, 81]);
  const stop = onEscape(page, () => {
    press = undefined;
  });
  const type = (key: string) => !page.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key }));
  assert.deepEqual([type("r"), panel(["a"], press)], [false, [37, 41, 40, 40]]);
  assert.deepEqual([type("Escape"), panel(["a"], press)], [true, [20, 30, 40, 40]]);
  stop();
  assert.equal(type("Escape"), false);
});
