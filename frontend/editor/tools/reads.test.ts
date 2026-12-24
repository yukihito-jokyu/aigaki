import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { drawnFrame, fallbacks, framesOf, isEmpty, nextName, toolOf } from "./frames.ts";
import { areaOf, draggedRects, dragTo, handleAt, layered, type Press, pressAt, release, withRects } from "./gestures.ts";
import { element, file, rectangle } from "./sample.ts";
import { chosenOf, elementAt, enclosed, outermost, outlinesOf, piecesAt, piecesOf, resizable, targetsOf } from "./selection.ts";

type Watch = <T>(value: T) => T;

function readsIn(run: (watch: Watch) => unknown): number {
  let reads = 0;
  const watch: Watch = (value) => {
    if (typeof value !== "object" || value === null) return value;
    return new Proxy(value, {
      get(target, key) {
        if (key === "constructor" && Array.isArray(target)) return { [Symbol.species]: function () { return watch([]); } };
        reads++;
        return watch(Reflect.get(target, key));
      },
      getOwnPropertyDescriptor(target, key) {
        reads++;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
  };
  run(watch);
  return reads;
}

function everythingSelected(screens: number) {
  const numbers = Array.from({ length: screens }, (_, number) => number);
  const elements = numbers.flatMap((number) => [
    [`screen${number}`, element(number * 200, 0, 100, 100, { frame: { mode: "" }, children: [`shape${number}`] })],
    [`shape${number}`, element(30, 30, 40, 40, rectangle())],
  ]);
  const document = file(Object.fromEntries(elements), numbers.map((number) => `screen${number}`));
  const page = document.pages![0]!;
  const pieces = piecesOf(document, page);
  const selected = Object.keys(document.elements!);
  const at = { x: (screens - 1) * 200 + 50, y: 50 };
  const drag = { from: { x: -1, y: -1 }, to: { x: screens * 200, y: 200 }, moved: true };
  const presses: Press[] = [
    { ...drag, kind: "place" },
    { ...drag, kind: "area", kept: selected },
    { ...drag, kind: "move", ids: selected, clicked: selected },
    { ...drag, kind: "resize", id: selected.at(-1)!, corner: "se" },
  ];
  const rects = Object.fromEntries(selected.map((id) => [id, { x: 1, y: 1 }]));
  return { document, page, pieces, selected, at, presses, rects, outlines: outlinesOf(document, pieces, selected, true) };
}

type Sample = ReturnType<typeof everythingSelected>;

const calls: { [name: string]: (sample: Sample) => unknown } = {
  piecesOf: ({ document, page }) => piecesOf(document, page),
  piecesAt: ({ pieces, at }) => piecesAt(pieces, at),
  elementAt: ({ pieces, at }) => elementAt(pieces, at),
  enclosed: ({ pieces, presses }) => enclosed(pieces, areaOf(presses[1]!)),
  outermost: ({ pieces, selected }) => outermost(pieces, selected),
  outlinesOf: ({ document, pieces, selected }) => outlinesOf(document, pieces, selected, true),
  chosenOf: ({ document, page, pieces, selected }) => chosenOf(document, page, pieces, selected),
  targetsOf: ({ document, pieces, selected }) => targetsOf(document, pieces, selected),
  resizable: ({ document, selected }) => resizable(document.elements![selected[0]!]!),
  handleAt: ({ pieces, outlines, at }) => handleAt(pieces, outlines, at, 1),
  pressAt: ({ pieces, selected, at }) => pressAt("select", at, pieces, selected, true),
  dragTo: ({ presses, at }) => presses.map((press) => dragTo(press, at, 1)),
  draggedRects: ({ document, pieces, presses }) => presses.map((press) => draggedRects(press, document, pieces)),
  areaOf: ({ presses }) => presses.map(areaOf),
  release: ({ document, pieces, presses }) => presses.map((press) => release(press, 1, document, pieces)),
  layered: ({ rects }) => layered(rects, rects),
  withRects: ({ document, rects }) => withRects(document, rects),
  drawnFrame: ({ presses }) => drawnFrame(presses[0]!, 1),
  isEmpty: ({ page }) => isEmpty(page),
  framesOf: ({ document, page }) => framesOf(document, page),
  toolOf: ({ page }) => toolOf(undefined, page),
  fallbacks: ({ selected }) => fallbacks()(selected, selected)(selected),
  nextName: ({ document, page }) => nextName(document, page),
};

test("すべてを選んだまま要素を 2 倍にしても、カーソルの処理が読む回数は、およそ 2 倍で済む", () => {
  const [once, twice] = [everythingSelected(100), everythingSelected(200)];
  const multiplied = Object.entries(calls).flatMap(([name, call]) => {
    const [before, after] = [once, twice].map((sample) => readsIn((watch) => call(watch(sample))));
    return after! < before! * 2.5 ? [] : [`${name} は ${before} 回から ${after} 回に増えた`];
  });
  assert.deepEqual(
    multiplied,
    [],
    `選んだ要素を 200 個から 400 個にすると、要素の一覧を読む回数が 2.5 倍以上になる: ${multiplied.join("、")}。` +
      "選んだ要素ごとに、全要素の一覧（pieces、document.elements、page.children など）を探している。" +
      "直し方: 一覧は、選んだ要素の繰り返しの外で 1 回だけ読み、識別子から引ける Map か Set にして、繰り返しの中では get か has で引く。" +
      "例は、frontend/editor/tools/selection.ts の outlinesOf と outermost である",
  );
});

test("frontend/editor/tools の関数は、すべて読む回数の見本に入れる", async () => {
  const sources = globSync("*.ts", { cwd: import.meta.dirname, exclude: ["*.test.ts", "sample.ts"] });
  const modules = await Promise.all(sources.map((source) => import(join(import.meta.dirname, source))));
  const functions = modules.flatMap((module) => Object.keys(module).filter((name) => typeof module[name] === "function"));
  assert.deepEqual(
    functions.filter((name) => !calls[name]),
    [],
    "読む回数を確かめていない関数がある。直し方: frontend/editor/tools/reads.test.ts の calls に、everythingSelected の要素をすべて渡して呼ぶ行を足す",
  );
});

test("Canvas.tsx は、要素の一覧を自分で回さない", () => {
  const source = readFileSync(join(import.meta.dirname, "../canvas/Canvas.tsx"), "utf8");
  const loops = source.match(/^.*(?:\.(?:map|flatMap|filter|find\w*|some|every|forEach|reduce\w*|includes|indexOf)\(|\b(?:for|while) \().*$/gm) ?? [];
  assert.deepEqual(
    loops,
    [],
    "Canvas.tsx の中の繰り返しは、カーソルを動かすたびに走るのに、読む回数を試験で確かめられない。" +
      "直し方: 繰り返しを frontend/editor/tools の関数に移し、選んだ要素の一覧を 1 回の呼び出しで渡す（例: selection.ts の outlinesOf）。" +
      "その関数を、frontend/editor/tools/reads.test.ts の calls に足す",
  );
});
