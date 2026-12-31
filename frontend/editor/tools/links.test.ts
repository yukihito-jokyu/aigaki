import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import type { Rect } from "../../render/scene.ts";
import { linksOf, routeOf, stubOf } from "./links.ts";
import { element, file, layout, rectangle } from "./sample.ts";
import { outlinesOf, piecesOf } from "./selection.ts";

const go = (frame: string | null, x = 10): Element => element(x, 20, 30, 40, { ...rectangle(), click: { frame, effect: "fade", seconds: 0.2 } });
const screen = (x: number, y: number, name: string, children: string[] = [], more: Partial<Element> = {}) => element(x, y, 100, 200, { name, frame: { mode: "" }, children, ...more });

const linked = (more: { [id: string]: Element } = {}) =>
  file(
    {
      login: screen(1000, 100, "ログイン", ["press", "closes", "plain"]),
      press: go("home"),
      closes: go(null),
      plain: element(0, 0, 5, 5, rectangle()),
      home: screen(2000, 100, "ホーム", ["card"]),
      card: screen(7, 8, "カード"),
      menu: screen(0, 0, "メニュー"),
      ...more,
    },
    [],
    { pages: [{ id: "page", name: "いま", mode: "", children: ["login", "home"] }, { id: "other", name: "部品のページ", mode: "", children: ["menu"] }] },
  );

const links = (contents: Contents, ...selected: string[]) => {
  const document = laidOut(contents);
  const page = document.pages![0]!;
  return linksOf(document, page, outlinesOf(document, piecesOf(document, page), selected, true)).map(({ from, to, ...rest }) => ({ ...rest, from: rectOf(from), ...(to && { to: rectOf(to) }) }));
};
const rectOf = ({ x, y, width, height }: Rect) => [x, y, width, height];

test("矢印は、選んだ要素の動作の分だけを、移動先のフレームへ引く。動作のない要素、閉じる動作、選んでいない要素には引かない", () => {
  const from = [1010, 120, 30, 40];
  assert.deepEqual(links(linked(), "press"), [{ id: "press", from, to: [2000, 100, 100, 200] }]);
  assert.deepEqual(links(linked(), "press", "closes", "plain", "login", "home"), links(linked(), "press"));
  assert.deepEqual([links(linked(), "closes"), links(linked(), "plain"), links(linked())], [[], [], []]);
  assert.deepEqual(links(linked({ press: element(10, 20, 30, 40, rectangle()) }), "press"), [], "動作を外すと、矢印も消える");
  assert.deepEqual(links(linked({ closes: go("card", 50) }), "press", "closes").map(({ id, to }) => [id, to]), [["press", [2000, 100, 100, 200]], ["closes", [2007, 108, 100, 200]]]);
});

test("移動先が、画面の中、グループの中、並べたフレームの中、ロック中のどれでも、画面に出ている所へ矢印を引く", () => {
  const to = (more: { [id: string]: Element }, frame = "card") => links(linked({ ...more, press: go(frame) }), "press")[0]?.to;
  assert.deepEqual(to({}), [2007, 108, 100, 200]);
  assert.deepEqual(to({ home: element(2000, 100, 0, 0, { group: {}, children: ["card"] }) }), [2007, 108, 100, 200]);
  assert.deepEqual(to({ home: screen(2000, 100, "ホーム", ["card"], { frame: { mode: "", layout: layout("vertical", [30, 0, 0, 40], 0) } }) }), [2040, 130, 100, 200]);
  assert.deepEqual(to({ home: screen(2000, 100, "ホーム", ["card"], { locked: true }) }), [2007, 108, 100, 200]);
});

test("移動先が、ほかのページにあるか、非表示なら、その名前を添える。ほかのページなら、ページの名前も添える", () => {
  const called = (contents: Contents) => links(contents, "press").map(({ called, to }) => [called, to]);
  assert.deepEqual(called(linked({ press: go("menu") })), [["メニュー（部品のページ）", undefined]]);
  assert.deepEqual(called(linked({ home: screen(2000, 100, "ホーム", [], { hidden: true }) })), [["ホーム", undefined]]);
  assert.deepEqual(called(linked({ press: go("card"), home: screen(2000, 100, "ホーム", ["card"], { hidden: true }) })), [["カード", undefined]]);
});

const box = (x: number, y: number, width = 100, height = 40): Rect => ({ x, y, width, height });

test("矢印は、移動先がまるごと右なら右の端から左の端へ、まるごと左なら左の端から右の端へ引き、横が重なれば、右の端から外を回して右の端へ引く", () => {
  const ends = (to: Rect) => {
    const { start, end } = routeOf(box(0, 0), to);
    return [start.x, start.y, end.x, end.y];
  };
  assert.deepEqual([ends(box(300, 100)), ends(box(100, 100))], [[100, 20, 300, 120], [100, 20, 100, 120]], "右");
  assert.deepEqual([ends(box(-300, 100)), ends(box(-100, 100))], [[0, 20, -200, 120], [0, 20, 0, 120]], "左");
  assert.deepEqual([ends(box(0, 300)), ends(box(99, 300)), ends(box(-99, 300))], [[100, 20, 100, 320], [100, 20, 199, 320], [100, 20, 1, 320]], "横が重なる");
});

test("矢印の線は、始まりと終わりで横を向き、先の形は、移動先を指す。横が重なるときの線は、どちらの右の端よりも外を通る", () => {
  assert.deepEqual(routeOf(box(0, 0), box(300, 100)), { start: { x: 100, y: 20 }, end: { x: 300, y: 120 }, line: "M100 20C200 20 200 120 300 120", tip: "M292 115L300 120L292 125" });
  assert.deepEqual(routeOf(box(0, 0), box(-300, 100)), { start: { x: 0, y: 20 }, end: { x: -200, y: 120 }, line: "M0 20C-100 20 -100 120 -200 120", tip: "M-192 115L-200 120L-192 125" });
  assert.deepEqual(routeOf(box(0, 0), box(50, 300)), { start: { x: 100, y: 20 }, end: { x: 150, y: 320 }, line: "M100 20C230 20 230 320 150 320", tip: "M158 315L150 320L158 325" });
  assert.deepEqual(stubOf(box(0, 0)), { start: { x: 100, y: 20 }, end: { x: 140, y: 20 }, line: "M100 20H140", tip: "M132 15L140 20L132 25" });
});

const sourceOf = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");

test("矢印は、「プロトタイプ」の間だけ、ドラッグ中の位置から描く。押しても反応せず、下の要素を選べる", () => {
  assert.match(sourceOf("../canvas/Canvas.tsx"), /\{linked && shownPage && view && <Links document=\{document\} page=\{shownPage\} view=\{view\} outlines=\{outlines\} \/>\}/);
  const [layer] = sourceOf("../../app.css").match(/^\.frames,\n(?:\.[\w-]+,\n)*\.[\w-]+ \{[^}]*\}/m)!;
  assert.match(layer, /^\.links \{/m);
  assert.match(layer, /pointer-events: none;/);
});
