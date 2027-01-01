import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { drawnFrame, fallbacks, framesOf, nextName, placedOn, pressOn, SIZES, toolOf, withTool, type Working, workingOn } from "./frames.ts";

const element = (name: string, x: number, y: number, more: Partial<Element> = { frame: { mode: "" } }): Element => ({
  name,
  x,
  y,
  width: 100,
  height: 100,
  hidden: false,
  locked: false,
  children: null,
  ...more,
});

const page = (elements: { [id: string]: Element }, children = Object.keys(elements)) => {
  const shown = { id: "page", name: "", mode: "", children };
  const document: Contents = { id: "a", name: "", mode: "light", pages: [shown], elements, components: {}, colors: {}, numbers: {} };
  return [document, shown] as const;
};

const drag = (from: [number, number], to: [number, number], zoom = 1) =>
  drawnFrame({ from: { x: from[0], y: from[1] }, to: { x: to[0], y: to[1] } }, zoom);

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

test("置くか複製するのを断られたら、前の選択に戻す", () => {
  const [placed, before, since] = [["new"], ["before", "other"], ["chosen since"]];
  const selectionBefore = fallbacks()(placed, before);
  assert.equal(selectionBefore(placed), before);
  assert.equal(selectionBefore(since), since, "その間に選んだものは残す");
});

test("続けて複製して、どれも複製できなければ、最初の選択に戻す", () => {
  const [first, copies, copiesOfCopies, later] = [["deleted"], ["copy"], ["copy of copy"], ["later"]];
  const selectionBefore = fallbacks();
  assert.equal(selectionBefore(copies, first)(copiesOfCopies), copiesOfCopies);
  assert.equal(selectionBefore(copiesOfCopies, copies)(copiesOfCopies), first);
  assert.equal(fallbacks()(later, copies)(later), copies, "前の複製は確定した");
});

test("名前を出すのは、ページの直下にある、見えているフレームだけにする", () => {
  const [document, shown] = page(
    {
      back: element("奥", 0, 0, { frame: { mode: "" }, children: ["inside"] }),
      inside: element("中", 0, 0),
      hidden: element("非表示", 0, 0, { hidden: true, frame: { mode: "" } }),
      shape: element("図形", 0, 0, { rectangle: { cornerRadius: { direct: 0 } } }),
      front: element("手前", 50, 50),
    },
    ["back", "hidden", "shape", "front"],
  );
  assert.deepEqual(framesOf(document, shown).map(({ id }) => id), ["back", "front"]);
});

test("ツールを選んでいなければ、要素がないページではフレーム、あれば選択のツールになる", () => {
  const [, empty] = page({});
  const [, placed] = page({ a: element("画面1", 0, 0) });

  assert.deepEqual([toolOf(undefined, empty), toolOf(undefined, placed), toolOf(undefined)], ["frame", "select", "select"]);
  assert.deepEqual([toolOf("select", empty), toolOf("frame", placed)], ["select", "frame"]);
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
  const working: Working = { page: "a", selected: ["frame"], chosen: "frame", pen: {} };
  assert.equal(workingOn(working, "a"), working);
  assert.deepEqual(workingOn(working, "b"), { page: "b", selected: [] });
  assert.deepEqual(workingOn(workingOn(working, "b"), "a"), { page: "a", selected: [] });
});

test("もう選んであるペンを押しても、描いている途中のままにする。ほかのツールに替えると、描くのを終える", () => {
  const start = { x: 10, y: 10, smooth: false };
  const working = { page: "a", selected: ["path"], chosen: "pen", pen: { drawing: { id: "path", start } } } as const;
  assert.deepEqual(withTool(working, "pen"), working);
  assert.deepEqual(withTool(working, "select"), { ...working, chosen: "select", pen: undefined });
});

test("取り込んだ画像を選び、ツールを初めのものに戻す。待つ間にページが替わるか、選択が外れていたら、選択もツールも変えない", () => {
  const before = ["button"];
  const working = { page: "a", selected: before, chosen: "ellipse" } as const;
  assert.deepEqual(placedOn(working, { page: "a" }, ["photo"], before), { page: "a", selected: ["photo"] });
  assert.equal(placedOn(working, { page: "b" }, ["photo"], before), working);
  const cleared = { ...working, selected: [] };
  assert.equal(placedOn(cleared, { page: "a" }, ["photo"], before), cleared);
  assert.deepEqual(placedOn(cleared, { page: "a" }, ["photo"], cleared.selected), { page: "a", selected: ["photo"] }, "初めから何も選んでいない");
  assert.deepEqual(placedOn({ ...working, selected: ["photo"] }, { page: "a" }, ["photo 2"], before), { page: "a", selected: ["photo 2"] }, "続けて置いた");
});

test("動かせない理由を出しているときに、ツールかページを替えると、理由を消す", () => {
  const working: Working = { page: "a", selected: ["row"], stuck: { ids: ["row"] } };
  assert.equal(workingOn(working, "a").stuck, working.stuck);
  assert.equal(workingOn(working, "b").stuck, undefined);
  assert.equal(withTool(working, "rectangle").stuck, undefined);
});

test("ドラッグの途中で出しているページが替わるか、モーダルに覆われてページを渡されないと、ドラッグをやめる。文書だけが変わったら続ける", () => {
  const press = { page: "a", from: { x: 10, y: 20 }, to: { x: 110, y: 120 } };
  assert.equal(pressOn(press, "a"), press);
  assert.equal(pressOn(press, "b"), undefined);
  assert.equal(pressOn(press, undefined), undefined);
});
