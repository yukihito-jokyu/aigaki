import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { reachesCanvas } from "./pointer.ts";

test("ダブルクリックは、canvas に届いても、カーソルを捕まえた外側の要素に届いても受け付け、上に重ねたボタンの分は受け付けない", () => {
  const element = (tag: string) => Object.assign(new EventTarget(), { matches: (selector: string) => selector === tag });
  const outer = element("div");
  const reached = (target: EventTarget) => reachesCanvas({ target, currentTarget: outer });
  assert.deepEqual({ canvas: reached(element("canvas")), outer: reached(outer), button: reached(element("button")) }, { canvas: true, outer: true, button: false });
});

test("Canvas.tsx のダブルクリックの処理は、受け付けるかを reachesCanvas で決める", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  const [, handler] = source.match(/onDoubleClick=\{(\w+)\}/) ?? [];
  const [, guard] = source.match(new RegExp(`const ${handler} = \\(event: MouseEvent\\) => \\{\\n(.*)\\n`)) ?? [];
  assert.match(
    guard ?? "",
    /\|\| !reachesCanvas\(event\)\) return;$/,
    "canvas に届いた分だけを受け付けると、新しい WebKit で文字の書き直しが始まらない。直し方: onDoubleClick に渡す関数の 1 行目で、!reachesCanvas(event) なら return する",
  );
});
