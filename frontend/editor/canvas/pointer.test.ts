import assert from "node:assert/strict";
import { test } from "node:test";
import { reachesCanvas } from "./pointer.ts";

test("ダブルクリックは、canvas に届いても、カーソルを捕まえた外側の要素に届いても受け付け、上に重ねたボタンの分は受け付けない", () => {
  const element = (tag: string) => Object.assign(new EventTarget(), { matches: (selector: string) => selector === tag });
  const outer = element("div");
  const reached = (target: EventTarget) => reachesCanvas({ target, currentTarget: outer });
  assert.deepEqual({ canvas: reached(element("canvas")), outer: reached(outer), button: reached(element("button")) }, { canvas: true, outer: true, button: false });
});
