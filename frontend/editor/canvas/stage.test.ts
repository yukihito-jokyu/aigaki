import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit, { type Image, type Surface } from "canvaskit-wasm";
import type { Element, Snapshot } from "../../render/document.ts";
import type { Decode } from "../../render/images.ts";
import { createEngine } from "../../render/painter.ts";
import type { ImageNode } from "../../render/scene.ts";
import { openSurface } from "../../render/surface.ts";
import { openStage } from "./stage.ts";
import type { View } from "./view.ts";

const frames: (() => void)[] = [];
let canvas: EventTarget;
let pointed: EventTarget;
let remembered: { x: number; y: number; zoom: number };
const fakes = {
  document: {
    createElement: () => (canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 10, top: 78 }), remove() {}, getContext: () => null })),
    elementFromPoint: () => pointed,
  },
  getComputedStyle: () => ({ getPropertyValue: () => "#ffffff" }),
  matchMedia: () => new EventTarget(),
  ResizeObserver: class {
    constructor(resized: () => void) {
      this.observe = resized;
    }
    observe() {}
    disconnect() {}
  },
  localStorage: { getItem: () => null, setItem: (_: string, view: string) => (remembered = JSON.parse(view)) },
  devicePixelRatio: 2,
  requestAnimationFrame: (draw: () => void) => frames.push(draw),
  cancelAnimationFrame() {},
};
for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value });
const font = readFileSync(join(import.meta.dirname, "../../fonts/NotoSansJP-Regular.otf"));
const engine = createEngine(await CanvasKitInit(), new Uint8Array(font).buffer, async () => undefined);
const { CK } = engine;

const host = Object.assign(new EventTarget(), { prepend() {}, clientWidth: 200, clientHeight: 100 }) as unknown as HTMLElement;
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

test("キーでの拡大縮小は、カーソルの下を動かさない。カーソルがキャンバスになければ、中央を動かさない", () => {
  const stage = openStage(host, engine, { onView() {}, onFailure() {} });
  stage.show(snapshot, pages[0]);
  const still = (x: number, y: number) => [remembered.x + x / remembered.zoom, remembered.y + y / remembered.zoom].map(Math.round);
  const cursor = { clientX: 60, clientY: 98 };
  const outside = [
    ["ボタンの上", new EventTarget(), cursor],
    ["ウィンドウの外", canvas, undefined],
  ] as const;

  stage.actualSize();
  const pointedAt = still(50, 20);
  pointed = canvas;
  stage.zoomStep("zoomIn", cursor);
  assert.deepEqual([remembered.zoom, still(50, 20)], [1.5, pointedAt]);

  for (const [where, element, cursor] of outside) {
    stage.actualSize();
    const middle = still(100, 50);
    pointed = element;
    stage.zoomStep("zoomIn", cursor);
    assert.deepEqual([remembered.zoom, still(100, 50)], [1.5, middle], where);
  }
});

test("⌘ を押しながらホイールを回すと、カーソルの下を動かさずに拡大縮小する。押さなければ、表示を動かす", () => {
  const stage = openStage(host, engine, { onView() {}, onFailure() {} });
  stage.show(snapshot, pages[0]);
  let now = 0;
  const turn = (deltaY: number, metaKey: boolean, after = 201) => {
    const event = Object.assign(new Event("wheel"), { deltaX: 0, deltaY, metaKey, clientX: 60, clientY: 98 });
    host.dispatchEvent(Object.defineProperty(event, "timeStamp", { value: (now += after) }));
  };
  const under = () => [remembered.x + 50 / remembered.zoom, remembered.y + 20 / remembered.zoom].map((at) => Math.round(at * 1000) / 1000);
  const zoomed = (deltaY: number) => {
    stage.actualSize();
    const before = under();
    turn(deltaY, true);
    assert.deepEqual(under(), before, `${deltaY}`);
    return Math.round(remembered.zoom * 100);
  };

  assert.deepEqual([-10, -30, -4000, 10, 30, 4000].map(zoomed), [111, 135, 135, 90, 74, 74]);

  stage.actualSize();
  const { x, y } = remembered;
  turn(10, false);
  assert.deepEqual(remembered, { x, y: y + 10, zoom: 1 });

  const fix = "通知が続く間は、通知ごとの metaKey ではなく、始めの通知の metaKey を使う";
  for (let i = 0; i < 3; i++) turn(10, true, 200);
  assert.deepEqual(remembered, { x, y: y + 40, zoom: 1 }, `動かしている途中で ⌘ を押すと、拡大縮小に変わった。${fix}`);

  turn(-10, true);
  turn(-10, false, 200);
  assert.equal(Math.round(remembered.zoom * 100), 122, `拡大している途中で ⌘ を離すと、移動に変わった。${fix}`);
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

test("閉じると、倍率と位置を返し、次に開いた描画先で使う", () => {
  const first = openStage(host, engine, { onView() {}, onFailure() {} });
  first.show(snapshot, pages[0]);
  first.zoomStep("in");
  const kept = first.close()!;
  const second = openStage(host, engine, { kept: { ...kept, view: { x: 1, y: 2, zoom: 3 } }, onView() {}, onFailure() {} });
  second.show(snapshot, pages[0]);
  assert.deepEqual([kept.view, second.close()?.view], [remembered, { x: 1, y: 2, zoom: 3 }]);
});

test("描画先を閉じたら、GPU のコンテキストを手放す。まだ作っていないか、失っていたら、作らない", () => {
  const engine = withWebGL({ MakeOnScreenGLSurface: (_: unknown, width: number, height: number) => CK.MakeSurface(width, height), deleteContext() {} });
  const released = (act: (surface: ReturnType<typeof openSurface>) => void) => {
    const surface = openSurface(host, engine, { view: () => ({ x: 0, y: 0, zoom: 1 }), onFailure() {} });
    let count = 0;
    Object.assign(surface.canvas, { getContext: (kind: string) => (kind === "webgl2" ? { getExtension: (name: string) => name === "WEBGL_lose_context" && { loseContext: () => count++ } } : null) });
    act(surface);
    const before = count;
    surface.close();
    return [before, count];
  };
  const lost = ({ draw, canvas }: ReturnType<typeof openSurface>) => {
    draw();
    canvas.dispatchEvent(new Event("webglcontextlost"));
  };
  assert.deepEqual([released(({ draw }) => draw()), released(() => {}), released(lost)], [[0, 1], [0, 0], [0, 0]]);
});

function watched(decode: Decode) {
  let broken = false;
  let draws = 0;
  const made = withWebGL({ MakeOnScreenGLSurface: (_: unknown, width: number, height: number) => (broken ? null : CK.MakeSurface(width, height)), deleteContext() {} });
  const ready: string[] = [];
  const view = () => (draws++, { x: 0, y: 0, zoom: 1 });
  const surface = openSurface(host, { ...made, decode }, { view, onFailure() {}, onReady: (nodes) => ready.push(...nodes.map(({ id }) => id)) });
  const box = { x: 0, y: 0, width: 50, height: 50, locked: false };
  const show = (id: string, sources: string[] = [], soon: string[] = []) => {
    const [children, coming] = [sources, soon].map((all) => all.map((source): ImageNode => ({ ...box, id: source, type: "image", picture: { source, width: 50, height: 50 } })));
    surface.show([{ ...box, id, type: "frame", children: children! }], coming);
  };
  const later = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      await new Promise(setImmediate);
      nextFrame();
    }
  };
  return { surface, ready, show, later, draws: () => draws, lose: () => (broken = true) };
}

test("画像まで描けたら、最後に描いた画面を知らせる。画像が届くまでは知らせない。描けなかった画面と、閉じた後は知らせない", async () => {
  const waiting: { [source: string]: PromiseWithResolvers<Image> } = {};
  const { surface, ready, show, later, lose } = watched((source) => (waiting[source] = Promise.withResolvers<Image>()).promise);
  const picture = () => CK.MakeSurface(1, 1)!.makeImageSnapshot();
  show("plain");
  surface.draw();
  await later();
  assert.deepEqual(ready.splice(0), ["plain"]);

  show("mixed", ["good", "cut"]);
  surface.draw();
  await later();
  surface.draw();
  await later();
  assert.deepEqual(ready, [], "画像を読んでいる途中で描き直した");
  waiting.good!.resolve(picture());
  await new Promise(setImmediate);
  assert.deepEqual(ready, [], "届いた画像を、まだ描いていない");
  await later(2);
  assert.deepEqual(ready, [], "残りの画像が、まだ届いていない");
  show("next");
  waiting.cut!.reject(new Error("届かない"));
  await later();
  assert.deepEqual(ready.splice(0), ["mixed"], "まだ描いていない画面を知らせた");

  lose();
  Object.assign(surface.canvas, { width: 0 });
  surface.draw();
  await later();
  assert.deepEqual([...new Set(ready.splice(0))], ["mixed"], "描けなかった画面を知らせた");
  surface.close();

  const closed = watched(async () => undefined);
  closed.show("closed");
  closed.surface.draw();
  closed.surface.close();
  await closed.later();
  assert.deepEqual(closed.ready, []);
});

test("まだ描かない画像も、先に渡せば読み込み、読み終わるまで、描けたと知らせない", async () => {
  const waiting: { [source: string]: PromiseWithResolvers<Image> } = {};
  const { surface, ready, show, later } = watched((source) => (waiting[source] = Promise.withResolvers<Image>()).promise);
  show("screen", [], ["hovered"]);
  surface.draw();
  await later(2);
  assert.deepEqual([Object.keys(waiting), ready.splice(0)], [["hovered"], []]);
  waiting.hovered!.resolve(CK.MakeSurface(1, 1)!.makeImageSnapshot());
  await later(2);
  assert.deepEqual([...new Set(ready.splice(0))], ["screen"]);
  show("again", [], ["late"]);
  surface.draw();
  await later();
  show("next");
  surface.draw();
  await later();
  assert.deepEqual([Object.keys(waiting), ready], [["hovered", "late"], ["next"]], "渡さなくなった画像を、待ち続けない");
  surface.close();
});

test("描画先を失っている間は、描けたと知らせない。戻って、描き直してから知らせる", async () => {
  const { promise, reject } = Promise.withResolvers<Image>();
  const { surface, ready, show, later } = watched(() => promise);
  show("screen", ["cut"]);
  surface.draw();
  surface.canvas.dispatchEvent(new Event("webglcontextlost"));
  reject(new Error("届かない"));
  await later();
  const whileLost = [...ready];
  surface.canvas.dispatchEvent(new Event("webglcontextrestored"));
  await later(2);
  surface.close();
  assert.deepEqual([whileLost, ready], [[], ["screen"]]);
});

test("届かない画像が 80 個あり、全部を試すのに 1 秒を超えても、1 度ずつ試してやめ、描き直さない", async (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  let asked = 0;
  const { surface, ready, show, later, draws } = watched(async () => {
    asked++;
    now += 20;
    throw new Error("届かない");
  });
  show("many", Array.from({ length: 80 }, (_, i) => `${i}`));
  surface.draw();
  await later(200);
  assert.deepEqual([asked, draws(), ready], [80, 1, ["many"]]);
  surface.close();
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
