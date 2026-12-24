import assert from "node:assert/strict";
import { test } from "node:test";
import CanvasKitInit, { type Surface } from "canvaskit-wasm";
import type { Element, Snapshot } from "../../render/document.ts";
import { createEngine } from "../../render/painter.ts";
import { openStage } from "./stage.ts";
import type { View } from "./view.ts";

const frames: (() => void)[] = [];
let canvas: EventTarget;
const fakes = {
  document: { createElement: () => (canvas = new EventTarget()) },
  getComputedStyle: () => ({ getPropertyValue: () => "#ffffff" }),
  matchMedia: () => new EventTarget(),
  ResizeObserver: class {
    constructor(resized: () => void) {
      this.observe = resized;
    }
    observe() {}
  },
  localStorage: { getItem: () => null, setItem() {} },
  devicePixelRatio: 2,
  requestAnimationFrame: (draw: () => void) => frames.push(draw),
  cancelAnimationFrame() {},
};
for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value });
const engine = createEngine(await CanvasKitInit(), new ArrayBuffer(0));
const { CK } = engine;

const host = { prepend() {}, clientWidth: 200, clientHeight: 100 } as unknown as HTMLElement;
const red = { r: 255, g: 0, b: 0, a: 255 };
const square = { x: 0, y: 0, width: 50, height: 50, hidden: false, children: null, rectangle: { fill: { direct: red }, cornerRadius: { direct: 0 } } };
const pages = [{ id: "page", name: "", mode: "", children: ["square"] }];
const snapshot: Snapshot = { revision: 1, document: { id: "a", name: "", mode: "light", pages, elements: { square }, components: {}, colors: {}, numbers: {} } };

const withWebGL = (made: object) => ({
  ...engine,
  CK: Object.assign(Object.create(CK), {
    GetWebGLContext: () => 1,
    MakeWebGLContext: () => ({ releaseResourcesAndAbandonContext() {}, delete() {} }),
    ...made,
  }),
});

function nextFrame() {
  for (const draw of frames.splice(0)) draw();
}

test("等倍では、画面の倍率に合わせた数の画素で描く", () => {
  let surface!: Surface;
  const engine = withWebGL({ MakeOnScreenGLSurface: (_: unknown, width: number, height: number) => (surface = CK.MakeSurface(width, height)!) });
  const stage = openStage(host, engine, { onView() {}, onFailure() {} });

  stage.show(snapshot, pages[0]);
  stage.actualSize();
  nextFrame();

  const info = { width: 400, height: 1, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
  const middle = surface.makeImageSnapshot().readPixels(0, 100, info) as Uint8Array;
  const reds = Array.from({ length: 400 }, (_, x) => x).filter((x) => middle[x * 4 + 1] === 0);
  assert.deepEqual([surface.width(), surface.height(), reds.length], [400, 200, 100]);
});

test("描くたびに、描いた倍率と位置を伝える", () => {
  const views: View[] = [];
  const engine = withWebGL({ MakeOnScreenGLSurface: (_: unknown, width: number, height: number) => CK.MakeSurface(width, height) });
  const stage = openStage(host, engine, { onView: (view) => views.push(view), onFailure() {} });
  stage.show(snapshot, pages[0]);
  nextFrame();

  stage.fit({ x: 0, y: 0, width: 1040, height: 40 });
  assert.equal(views.length, 1);
  nextFrame();

  assert.deepEqual(views[1], { x: -480, y: -480, zoom: 0.1 });
});

const unavailable = {
  "WebGL のコンテキストを取れない": { GetWebGLContext: () => 0 },
  "失われたコンテキストで、例外が出る": {
    MakeWebGLContext: () => {
      throw new TypeError("null is not an object");
    },
  },
  "画面の描画先だけを作れない": { MakeOnScreenGLSurface: () => null },
};

test("描画先を作れなければ、例外を漏らさず、CPU 描画にも替えずに、失敗を伝える", () => {
  for (const [reason, made] of Object.entries(unavailable)) {
    const failures: boolean[] = [];
    const stage = openStage(host, withWebGL(made), { onView() {}, onFailure: (failed) => failures.push(failed) });

    stage.show(snapshot, pages[0]);
    assert.doesNotThrow(nextFrame, reason);

    assert.deepEqual(failures, [true], reason);
  }
});

test("コンテキストが失われている間は CanvasKit を呼ばず、戻ったら描き直す", () => {
  const failures: boolean[] = [];
  let calls = 0;
  const GetWebGLContext = () => ++calls;
  const MakeOnScreenGLSurface = (_: unknown, width: number, height: number) => CK.MakeSurface(width, height);
  const made = withWebGL({ GetWebGLContext, MakeOnScreenGLSurface, deleteContext() {} });
  const stage = openStage(host, made, { onView() {}, onFailure: (failed) => failures.push(failed) });
  stage.show(snapshot, pages[0]);
  nextFrame();

  canvas.dispatchEvent(new Event("webglcontextlost"));
  stage.actualSize();
  nextFrame();
  const whileLost = calls;
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  nextFrame();

  assert.deepEqual([whileLost, calls, failures], [1, 2, [false, true, false]]);
});

test("描く要素の一覧を作る途中で例外が出たら、例外を漏らさずに失敗を伝える", () => {
  const failures: boolean[] = [];
  const stage = openStage(host, engine, { onView() {}, onFailure: (failed) => failures.push(failed) });
  const depth = 100_000;
  const group = { x: 0, y: 0, width: 0, height: 0, hidden: false };
  const elements = Object.fromEntries(
    Array.from({ length: depth }, (_, i): [string, Element] => [i, { ...group, children: i + 1 < depth ? [`${i + 1}`] : null }]),
  );
  const pages = [{ id: "page", name: "", mode: "", children: ["0"] }];

  stage.show({ revision: 1, document: { id: "a", name: "", mode: "light", pages, elements, components: {}, colors: {}, numbers: {} } }, pages[0]);

  assert.deepEqual(failures, [true]);
});
