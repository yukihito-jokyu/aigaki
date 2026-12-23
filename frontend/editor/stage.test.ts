import assert from "node:assert/strict";
import { test } from "node:test";
import CanvasKitInit, { type Surface } from "canvaskit-wasm";
import type { Element } from "../render/document.ts";
import { createEngine } from "../render/painter.ts";
import { openStage } from "./stage.ts";

const fakes = {
  document: { createElement: () => new EventTarget() },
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
  requestAnimationFrame: (draw: () => void) => {
    draw();
    return 0;
  },
  cancelAnimationFrame() {},
};
for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value });
const engine = createEngine(await CanvasKitInit(), new ArrayBuffer(0));

test("等倍では、画面の倍率に合わせた数の画素で描く", () => {
  const { CK } = engine;
  let surface!: Surface;
  const screenless = Object.assign(Object.create(CK), {
    GetWebGLContext: () => 1,
    MakeWebGLContext: () => ({}),
    MakeOnScreenGLSurface: (_: unknown, width: number, height: number) => (surface = CK.MakeSurface(width, height)!),
  });
  const host = { prepend() {}, clientWidth: 200, clientHeight: 100 } as unknown as HTMLElement;
  const stage = openStage(host, { ...engine, CK: screenless }, { onZoom() {}, onFailure() {} });
  const red = { r: 255, g: 0, b: 0, a: 255 };
  const square = { x: 0, y: 0, width: 50, height: 50, hidden: false, children: null, rectangle: { fill: { direct: red }, cornerRadius: { direct: 0 } } };
  const pages = [{ id: "page", mode: "", children: ["square"] }];

  stage.show({ revision: 1, document: { id: "a", name: "", mode: "light", pages, elements: { square }, components: {}, colors: {}, numbers: {} } });
  stage.actualSize();

  const info = { width: 400, height: 1, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
  const middle = surface.makeImageSnapshot().readPixels(0, 100, info) as Uint8Array;
  const reds = Array.from({ length: 400 }, (_, x) => x).filter((x) => middle[x * 4 + 1] === 0);
  assert.deepEqual([surface.width(), surface.height(), reds.length], [400, 200, 100]);
});

test("描く要素の一覧を作る途中で例外が出たら、例外を漏らさずに失敗を伝える", () => {
  const failures: boolean[] = [];
  const host = { prepend() {} } as unknown as HTMLElement;
  const stage = openStage(host, engine, { onZoom() {}, onFailure: (failed) => failures.push(failed) });
  const depth = 100_000;
  const group = { x: 0, y: 0, width: 0, height: 0, hidden: false };
  const elements = Object.fromEntries(
    Array.from({ length: depth }, (_, i): [string, Element] => [i, { ...group, children: i + 1 < depth ? [`${i + 1}`] : null }]),
  );
  const pages = [{ id: "page", mode: "", children: ["0"] }];

  stage.show({ revision: 1, document: { id: "a", name: "", mode: "light", pages, elements, components: {}, colors: {}, numbers: {} } });

  assert.deepEqual(failures, [true]);
});
