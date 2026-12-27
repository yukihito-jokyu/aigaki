import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { dragHandlers } from "./drag.ts";

const frontend = join(import.meta.dirname, "../..");

const LOST = "離した通知が届かないと、ボタンを押していないのにドラッグが続き、次に押した所で文書が変わる。直し方: ";

function dragging(captured = true) {
  const calls: string[] = [];
  const note = (name: string) => () => void calls.push(name);
  const currentTarget = {
    hasPointerCapture: () => captured,
    releasePointerCapture() {
      if (captured) calls.push("カーソルを放す");
      captured = false;
    },
  };
  const on = dragHandlers({ start: note("始める"), move: note("動かす"), finish: note("終える"), cancel: note("やめる"), hover: note("重ねる") });
  return (type: keyof typeof on, button = -1, buttons = 0) => {
    on[type]({ currentTarget, pointerId: 1, button, buttons } as never);
    return calls.splice(0).join("、");
  };
}

test("左のボタンを押していない動きが届いたら、カーソルを放して、ドラッグをやめる。右のボタンも一緒に押していても続ける", () => {
  const cases: [string, number, number, string][] = [
    ["左を押したまま動く", -1, 1, "動かす"],
    ["左と右を押したまま動く", -1, 3, "動かす"],
    ["左を押したまま、右を押す", 2, 3, "動かす"],
    ["左を押したまま、右を離す", 2, 1, "動かす"],
    ["どのボタンも押さずに動く", -1, 0, "カーソルを放す、やめる、重ねる"],
    ["右だけを押して動く", -1, 2, "カーソルを放す、やめる、重ねる"],
    ["右を押したまま、左を離す", 0, 2, "カーソルを放す、やめる、重ねる"],
  ];
  const fix = `${LOST}frontend/editor/tools/drag.ts の dragHandlers で、左のボタンを押していない動きが届いたら、releasePointerCapture でカーソルを放し、cancel を呼ぶ`;
  for (const [name, button, buttons, want] of cases) assert.equal(dragging()("onPointerMove", button, buttons), want, `${name}。${fix}`);
});

test("離した通知が届かなかった後に押すと、前のドラッグをやめ、新しく押したことにする", () => {
  for (const [name, button, buttons] of [["左", 0, 1], ["右", 2, 2], ["中央", 1, 4]] as const) {
    for (const type of ["onPointerDown", "onPointerMove"] as const) {
      const send = dragging();
      assert.equal(send(type, button, buttons), "カーソルを放す、やめる", `${name}: 前に押した要素に届いた押す通知`);
      assert.equal(send(type, button, buttons), "始める", `${name}: カーソルの下の要素に届いた押す通知`);
    }
  }
  assert.equal(dragging(false)("onPointerMove", 0, 3), "動かす", "右を押したまま、左を押す");
});

test("ボタンを離したらドラッグを終え、macOS が操作を取り上げたらやめる", () => {
  assert.deepEqual([dragging()("onPointerUp", 0, 0), dragging()("onPointerCancel")], ["終える", "やめる"]);
});

test("カーソルの動きを受け取るのは、どのドラッグも通る drag.ts と、拡大の中心を決める zooming.ts だけ", () => {
  const files = globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", { cwd: frontend, exclude: ["node_modules/**", "dist/**", "bindings/**", "**/*.test.ts"] });
  const following = files.filter((file) => /(?:pointer|mouse|touch)move|pointerrawupdate/i.test(readFileSync(join(frontend, file), "utf8")));
  assert.deepEqual(
    following.sort(),
    ["editor/canvas/zooming.ts", "editor/tools/drag.ts"],
    `カーソルの動きを受け取っているファイル: ${following.join("、") || "なし"}。${LOST}` +
      "ドラッグは、押す、動く、離す、やめるの処理を frontend/editor/tools/drag.ts の dragHandlers に渡し、返った処理を要素に付ける。" +
      "ボタンを押しているかは dragHandlers が決めるので、渡す処理では調べない",
  );
});
