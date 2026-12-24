import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { renderToString } from "react-dom/server";
import { transformSync } from "rolldown/utils";
import type { Snapshot } from "../../render/document.ts";
import type { Editing } from "../../sync/editing.ts";
import { drawnFrame, fallbacks, framesOf, isEmpty, nextName, toolOf } from "./frames.ts";
import { areaOf, draggedRects, dragTo, handleAt, layered, type Press, pressAt, release, withRects } from "./gestures.ts";
import { element, file, rectangle } from "./sample.ts";
import { chosenOf, elementAt, enclosed, outermost, outlinesOf, piecesAt, piecesOf, resizable, targetsOf } from "./selection.ts";

registerHooks({
  resolve: (name, context, next) => (name.endsWith("?url") ? { url: "data:text/javascript,export default ''", shortCircuit: true } : next(name, context)),
  load: (url, context, next) =>
    url.endsWith(".tsx")
      ? { format: "module", source: transformSync(url, readFileSync(new URL(url), "utf8")).code, shortCircuit: true }
      : next(url, context),
});

const everyState = Object.assign([], { x: 0, y: 0, width: 10, height: 10, zoom: 1 });
const React = createRequire(import.meta.url)("react");
React.useState = (initial?: any) => [initial === undefined ? everyState : initial instanceof Function ? initial() : initial, () => {}];
globalThis.HTMLCanvasElement = class {} as typeof HTMLCanvasElement;
const { Canvas } = await import("../canvas/Canvas.tsx");
const { Frames } = await import("./Frames.tsx");

const READERS = [
  "includes", "indexOf", "lastIndexOf", "find", "findIndex", "findLast", "findLastIndex", "some", "every",
  "filter", "map", "flatMap", "forEach", "reduce", "reduceRight", "sort", "toSorted", Symbol.iterator,
];

function readsIn(run: () => unknown): number {
  let reads = 0;
  const original = Object.fromEntries(READERS.map((name) => [name, (Array.prototype as any)[name]]));
  const counting = READERS.map((name) => [
    name,
    function (this: unknown[], ...given: unknown[]) {
      reads += this.length;
      return original[name as string].apply(this, given);
    },
  ]);
  Object.assign(Array.prototype, Object.fromEntries(counting));
  try {
    run();
  } finally {
    Object.assign(Array.prototype, original);
  }
  return reads;
}

function everythingSelected(screens: number) {
  const numbers = Array.from({ length: screens }, (_, number) => number);
  const elements = numbers.flatMap((number) => [
    [`screen${number}`, element(number * 200, 0, 100, 100, { frame: { mode: "" }, children: [`shape${number}`] })],
    [`shape${number}`, element(30, 30, 40, 40, rectangle())],
    [`item${number}`, element(number, 0, 1, 1, rectangle())],
  ]);
  const list = element(0, 200, screens, 100, { frame: { mode: "" }, children: numbers.map((number) => `item${number}`) });
  const document = file({ ...Object.fromEntries(elements), list }, ["list", ...numbers.map((number) => `screen${number}`)]);
  const page = document.pages![0]!;
  const pieces = piecesOf(document, page);
  const selected = [...Object.keys(document.elements!), ...numbers.map((number) => `gone${number}`)];
  const at = { x: (screens - 1) * 200 + 50, y: 50 };
  const drag = { from: { x: -1, y: -1 }, to: { x: screens * 100, y: 200 }, moved: true };
  const presses: Press[] = [
    { ...drag, kind: "place" },
    { ...drag, kind: "area", kept: selected },
    { ...drag, kind: "move", ids: selected, clicked: selected },
    { ...drag, kind: "resize", id: "list", corner: "se" },
  ];
  const rects = Object.fromEntries(selected.map((id) => [id, { x: 1, y: 1 }]));
  return { document, page, pieces, selected, at, presses, rects, outlines: outlinesOf(document, pieces, selected, true) };
}

type Sample = ReturnType<typeof everythingSelected>;

function useCanvas({ document, selected, at }: Sample, press: Press) {
  Object.assign(everyState, press);
  const edits = { draft: () => ({ hold() {}, confirm() {} }) } as unknown as Editing;
  const [onSelect, onChange] = [() => {}, async () => {}];
  const canvas = Canvas({ snapshot: { document } as Snapshot, tool: "select", selected, edits, onPlace: onChange, onSelect, onMove: onChange, onChange });
  canvas.props.ref.current = { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {} };
  const event = { button: 0, target: new HTMLCanvasElement(), clientX: at.x, clientY: at.y };
  for (const on of ["onPointerDown", "onPointerMove", "onPointerUp"]) canvas.props[on](event);
  return canvas;
}

const calls: { [name: string]: (sample: Sample) => unknown } = {
  Canvas: (sample) => sample.presses.map((press) => renderToString(React.createElement(() => useCanvas(sample, press)))),
  Frames: (sample) => renderToString(React.createElement(Frames, { ...sample, view: { x: 0, y: 0, zoom: 1 } })),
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
    const [before, after] = [once, twice].map((sample) => readsIn(() => call(sample)));
    return after! <= before! * 2.5 ? [] : [`${name} は ${before} 回から ${after} 回に増えた`];
  });
  assert.deepEqual(
    multiplied,
    [],
    `要素と選んだ要素の数を 2 倍にすると、要素の一覧を読む回数が 2.5 倍を超える: ${multiplied.join("、")}。` +
      "選んだ要素ごとに、全要素の一覧（pieces、outlines、document.elements、page.children と、その写しなど）を探している。" +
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
