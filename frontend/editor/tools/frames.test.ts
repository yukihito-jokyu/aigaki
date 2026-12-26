import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { drawnFrame, fillOf, framesOf, nextName, pressOn, release, selectionAfterRefusal, SIZES, toolOf, workingOn } from "./frames.ts";

const element = (name: string, x: number, y: number, more: Partial<Element> = { frame: { mode: "" } }): Element => ({
  name,
  x,
  y,
  width: 100,
  height: 100,
  hidden: false,
  children: null,
  ...more,
});

const page = (elements: { [id: string]: Element }, children = Object.keys(elements)) => {
  const shown = { id: "page", name: "", mode: "", children };
  const document: Contents = { id: "a", name: "", mode: "light", pages: [shown], elements, components: {}, colors: {}, numbers: {} };
  return [document, shown] as const;
};

const drag = (from: [number, number], to: [number, number], zoom = 1) =>
  drawnFrame({ page: "page", tool: "frame", from: { x: from[0], y: from[1] }, to: { x: to[0], y: to[1] } }, zoom);

test("どの向きにドラッグしても、角から角までのフレームになる", () => {
  const corners: [number, number][] = [[10, 20], [310, 20], [310, 220], [10, 220]];
  for (const [i, from] of corners.entries()) {
    assert.deepEqual(drag(from, corners[(i + 2) % 4]), { x: 10, y: 20, width: 300, height: 200 }, `${from} から`);
  }
});

test("置くフレームの位置と大きさは、整数になる", () => {
  assert.deepEqual(drag([0.4, 1.6], [99.7, 50.2]), { x: 0, y: 2, width: 100, height: 48 });
});

test("画面の上で 4 ポイントに満たないドラッグは、フレームにしない", () => {
  assert.equal(drag([0, 0], [0, 0]), undefined);
  assert.equal(drag([0, 0], [3, 300]), undefined);
  assert.equal(drag([0, 0], [300, 3]), undefined);
  assert.deepEqual(drag([0, 0], [4, 4]), { x: 0, y: 0, width: 4, height: 4 });
  assert.equal(drag([0, 0], [4, 4], 0.5), undefined);
  assert.deepEqual(drag([0, 0], [2, 2], 2), { x: 0, y: 0, width: 2, height: 2 });
});

test("選択のツールでドラッグしても、フレームにならない", () => {
  assert.equal(drawnFrame({ page: "page", tool: "select", from: { x: 0, y: 0 }, to: { x: 100, y: 100 } }, 1), undefined);
});

test("速いドラッグでも、ボタンを離した所までのフレームになる", () => {
  const [document, shown] = page({});
  const press = { page: "page", tool: "frame", from: { x: 10, y: 20 }, to: { x: 10, y: 20 } } as const;
  assert.deepEqual(release(press, { x: 310, y: 220 }, 1, document, shown), { place: { x: 10, y: 20, width: 300, height: 200 } });
  assert.deepEqual(release({ ...press, to: { x: 110, y: 120 } }, { x: 310, y: 220 }, 1, document, shown), {
    place: { x: 10, y: 20, width: 300, height: 200 },
  });
  assert.deepEqual(release({ ...press, to: { x: 310, y: 220 } }, { x: 11, y: 21 }, 1, document, shown), { place: undefined }, "押した所に戻して離したら、置かない");
});

test("置くのを断られたら、前の選択に戻す", () => {
  assert.equal(selectionAfterRefusal("new", "new", "before"), "before");
  assert.equal(selectionAfterRefusal("new", "new", undefined), undefined);
  assert.equal(selectionAfterRefusal("chosen since", "new", "before"), "chosen since", "その間に選んだものは残す");
});

test("押した所で一番手前にある、見えているフレームを選ぶ", () => {
  const [document, shown] = page({
    back: element("奥", 0, 0),
    front: element("手前", 50, 50),
    hidden: element("非表示", 0, 0, { hidden: true, frame: { mode: "" } }),
    shape: element("図形", 0, 0, { rectangle: { cornerRadius: { direct: 0 } } }),
  });
  const at = (x: number, y: number, to = { x, y }) => {
    const released = release({ page: "page", tool: "select", from: { x, y }, to }, to, 1, document, shown);
    return "select" in released ? released.select : "選択を変えない";
  };

  assert.deepEqual([at(10, 10), at(60, 60), at(149, 149)], ["back", "front", "front"]);
  assert.deepEqual([at(0, 0), at(150, 60), at(-1, 10), at(120, 10)], ["back", undefined, undefined, undefined]);
  assert.equal(at(10, 10, { x: 149, y: 149 }), "back", "離した所のフレームは選ばない");
  assert.deepEqual(framesOf(document, shown).map(({ id }) => id), ["back", "front"]);
});

test("ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる", () => {
  const [, empty] = page({});
  const [, placed] = page({ a: element("画面1", 0, 0) });

  assert.deepEqual([toolOf(undefined, empty), toolOf(undefined, placed), toolOf(undefined)], ["frame", "select", "select"]);
  assert.deepEqual([toolOf("select", empty), toolOf("frame", placed)], ["select", "frame"]);
});

test("背景の欄には、変数とモードを当てはめた、いまの色を出す", () => {
  const color = (r: number) => ({ r, g: 0, b: 0, a: 255 });
  const [document, shown] = page({
    direct: element("直接", 0, 0, { frame: { mode: "", fill: { direct: color(1) } } }),
    light: element("変数", 0, 0, { frame: { mode: "", fill: { variable: "accent" } } }),
    dark: element("変数のダーク", 0, 0, { frame: { mode: "dark", fill: { variable: "accent" } } }),
    none: element("背景なし", 0, 0),
  });
  document.colors = { accent: { light: color(2), dark: color(3) } };

  assert.deepEqual(["direct", "light", "dark", "none"].map((id) => fillOf(document, shown, id)), [color(1), color(2), color(3), undefined]);
});

test("フレームの名前は、ページの中で空いている最も小さい番号にする", () => {
  assert.equal(nextName(...page({})), "画面1");
  assert.equal(nextName(...page({ a: element("画面1", 0, 0), b: element("画面3", 0, 0) })), "画面2");
  assert.equal(nextName(...page({ a: element("画面1", 0, 0), other: element("画面2", 0, 0) }, ["a"])), "画面2");
});

test("最初の画面は、スマホ、Webサイト、正方形の大きさから選べる", () => {
  assert.deepEqual(SIZES, [
    { name: "スマホ", width: 390, height: 844 },
    { name: "Webサイト", width: 1440, height: 900 },
    { name: "正方形", width: 800, height: 800 },
  ]);
});

test("出しているページが替わると、選択を外し、ツールを初めのものに戻す。替わらなければ変えない", () => {
  const working = { page: "a", selected: "frame", chosen: "frame" } as const;
  assert.equal(workingOn(working, "a"), working);
  assert.deepEqual(workingOn(working, "b"), { page: "b" });
  assert.deepEqual(workingOn(workingOn(working, "b"), "a"), { page: "a" });
});

test("ドラッグの途中で出しているページが替わると、ドラッグをやめる。文書だけが変わったら続ける", () => {
  const press = { page: "a", tool: "frame", from: { x: 10, y: 20 }, to: { x: 110, y: 120 } } as const;
  assert.equal(pressOn(press, "a"), press);
  assert.equal(pressOn(press, "b"), undefined);
});
