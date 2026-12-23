import assert from "node:assert/strict";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Element } from "../render/document.ts";
import { createEngine } from "../render/painter.ts";
import { openStage } from "./stage.ts";

const fakes = {
  document: { createElement: () => new EventTarget() },
  getComputedStyle: () => ({ getPropertyValue: () => "#ffffff" }),
  matchMedia: () => new EventTarget(),
  ResizeObserver: class {
    observe() {}
  },
  localStorage: {},
  devicePixelRatio: 1,
};

test("描く要素の一覧を作る途中で例外が出たら、例外を漏らさずに失敗を伝える", async () => {
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value });
  const engine = createEngine(await CanvasKitInit(), new ArrayBuffer(0));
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
