import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contents } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { combinationOf } from "./combining.ts";
import { color, element, file, layout, rectangle } from "./sample.ts";
import { Unfit } from "./texts.ts";

const combine = (document: Contents, ids: string[], how: Parameters<typeof combinationOf>[3]) => combinationOf(laidOut(document), document.pages![0], ids, how);
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

test("前後は、選んだ順ではなく、描く順で決める。背面から前面を引く", () => {
  const document = file({ back: element(0, 0, 100, 100, rectangle()), front: element(50, 0, 100, 100, rectangle()) }, ["back", "front"]);
  for (const ids of [["back", "front"], ["front", "back"]]) {
    const { back, front, at } = combine(document, ids, "subtract");
    assert.deepEqual([back, front, at], ["back", "front", box(0, 0, 50, 100)], ids.join());
  }
});

test("親と、モードの違う 2 つも、ページの上で見えている位置と形で合わせる", () => {
  const look = { rectangle: { fill: { direct: color(1) }, opacity: 100, cornerRadius: { variable: "radius" } } };
  const document = file(
    {
      light: element(100, 100, 50, 50, { frame: { mode: "light" }, children: ["square"] }),
      square: element(0, 0, 50, 50, look),
      dark: element(200, 0, 300, 300, { frame: { mode: "dark", layout: layout("vertical", [100, 0, 0, 10], 0) }, children: ["round"] }),
      round: element(0, 0, 50, 50, look),
    },
    ["light", "dark"],
    { numbers: { radius: { name: "角", light: 0, dark: 25 } } },
  );
  const { at, outline } = combine(document, ["square", "round"], "unite");
  assert.deepEqual([at, outline.map((points) => points.length)], [box(100, 100, 160, 50), [4, 4]]);
  assert.deepEqual(outline.map((points) => points.some(({ before, after }) => before || after)), [false, true], "角丸は、入っているフレームのモードの値になる");
});

test("残る形がなければ、理由を付けて断る。どちらかがもうなければ、計算しない", () => {
  const document = file({ a: element(0, 0, 10, 10, rectangle()), b: element(20, 0, 10, 10, rectangle()) }, ["a", "b"]);
  assert.throws(() => combine(document, ["a", "b"], "intersect"), (error) => error instanceof Unfit && error.message === "残る形がありません。");
  assert.throws(() => combine(document, ["a", "gone"], "unite"), (error) => !(error instanceof Unfit));
});
