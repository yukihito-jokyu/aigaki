import assert from "node:assert/strict";
import { test } from "node:test";
import { followCursor, zoomToRun } from "./zooming.ts";

test("拡大、縮小、等倍だけを受け、保存失敗の画面か名前の入力が覆っている間は受けない", () => {
  const commands = ["zoomIn", "zoomOut", "actualSize", "save", "undo"];
  assert.deepEqual(
    commands.map((command) => zoomToRun(command, false)),
    ["zoomIn", "zoomOut", "actualSize", undefined, undefined],
  );
  assert.deepEqual(
    commands.map((command) => zoomToRun(command, true)),
    [undefined, undefined, undefined, undefined, undefined],
  );
});

test("カーソルは最後に動いた場所にあり、ウィンドウを出たら、どこにもない", () => {
  const page = new EventTarget();
  const cursor = followCursor(page);
  const move = (clientX: number, clientY: number) => page.dispatchEvent(Object.assign(new Event("mousemove"), { clientX, clientY }));
  const at = () => cursor() && [cursor()!.clientX, cursor()!.clientY];
  assert.equal(at(), undefined);

  move(10, 20);
  move(30, 40);
  assert.deepEqual(at(), [30, 40]);

  page.dispatchEvent(new Event("mouseleave"));
  assert.equal(at(), undefined);
});
