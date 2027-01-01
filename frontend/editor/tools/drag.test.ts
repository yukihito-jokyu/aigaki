import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { dragHandlers } from "./drag.ts";

const frontend = join(import.meta.dirname, "../..");

const NOT_DRAGS: { [source: string]: string } = {
  "editor/canvas/zooming.ts": "拡大の中心にするために、カーソルの位置を覚える",
  "editor/tools/Unmovable.tsx": "カーソルが動いたら、理由の表示を消すまでの時間を数え直す",
  "preview/ScreenStack.tsx": "ポインターの下の部品を替えるために、位置を覚える。文書は変えない",
};

const DISCARDS: { [source: string]: RegExp[] } = {
  "editor/canvas/Canvas.tsx": [/\bcancel = \(\) => \{[^}]*\bsetHeld\(undefined\);/, /\bonMouseDown=\{[^]*?\bsetHeld\(\(now\) => now && \{ \.\.\.now,/],
  "editor/canvas/usePen.ts": [/\bcancel: \(\) => setHeld\(undefined\)/],
  "editor/canvas/usePencil.ts": [/\bcancel = \(\) => \{[^]*?\n {4}hold\(undefined\);\n {2}\};/],
  "editor/canvas/useTyping.ts": [/\brelease\(\): boolean \{[^}]*\bdragging\.current = false;/],
  "editor/panels/ColorPicker.tsx": [/\bonLostPointerCapture=\{onEnd\}/],
  "editor/panels/ComponentList.tsx": [/\bcancel: \(\) => setPressed\(undefined\)/],
  "editor/panels/LayerList.tsx": [/\bcancel = \(\) => \{[^}]*\btakePressedOn\(\);/, /\bcancel = \(\) => \{[^}]*\bsetPressed\(undefined\);/],
  "editor/panels/PageList.tsx": [/\bcancel: \(\) => setPressed\(undefined\)/],
};

const LANDS: { [source: string]: RegExp } = {
  "editor/canvas/Canvas.tsx": /\bfinish = \([^)]*\) => \{\n +if \(view\) typing\.drag\(pointed\(event, view\)\);/,
  "editor/canvas/usePen.ts": /\bfinish\([^}]*\bstepAt\(held && pulledTo\(held, cursor\)\)/,
  "editor/canvas/usePencil.ts": /\bfinish\([^)]*\)[^{]*\{\n +drag\(cursor\);/,
  "editor/panels/ColorPicker.tsx": /\bfinish: follow\b/,
  "editor/panels/PageList.tsx": /\bfinish = \([^)]*\) => \{\n +cursor\.current = event\.clientY;/,
};

const read = (source: string) => readFileSync(join(frontend, source), "utf8");
const sourcesWith = (pattern: RegExp) =>
  globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", { cwd: frontend, exclude: ["node_modules/**", "dist/**", "bindings/**", "**/*.test.ts"] })
    .filter((source) => source !== "editor/tools/drag.ts" && pattern.test(read(source)))
    .sort();

const LOST = "離した通知が届かないと、ボタンを押していないのにドラッグが続き、次に押した所で文書が変わる。直し方: ";

function dragging() {
  const calls: string[] = [];
  let captured = false;
  const note = (name: string) => ({ clientX }: { clientX: number }) => void calls.push(`${name} ${clientX}`);
  const currentTarget = {
    hasPointerCapture: () => captured,
    releasePointerCapture() {
      if (captured) calls.push("カーソルを放す");
      captured = false;
    },
  };
  // 部品は、描き直すたびに dragHandlers を呼ぶ。
  const on = () =>
    dragHandlers({
      start(event) {
        note("始める")(event);
        captured = event.button === 0;
      },
      move: note("動かす"),
      finish: note("終える"),
      cancel: () => void calls.push("やめる"),
      hover: note("重ねる"),
    });
  const send = (type: "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel", button = -1, buttons = 0, clientX = 0) => {
    on()[type]({ currentTarget, pointerId: 1, button, buttons, clientX } as never);
    return calls.splice(0).join("、");
  };
  const moved = (button: number, buttons: number, which: number, clientX: number) => {
    const before = send("onPointerMove", button, buttons, clientX);
    on().onMouseMove({ nativeEvent: { which, buttons } } as never);
    return [before, ...calls.splice(0)].filter(Boolean).join("、");
  };
  send("onPointerCancel");
  return { send, moved };
}

function pulled() {
  const on = dragging();
  assert.deepEqual([on.send("onPointerDown", 0, 1, 10), on.moved(-1, 1, 1, 20)], ["始める 10", "動かす 20"]);
  return on;
}

test("どのボタンも押していない動きが届いたら、最後に押していた所で離したことにする。右のボタンも一緒に押していても続ける", () => {
  const cases: [name: string, button: number, buttons: number, which: number, want: string][] = [
    ["左を押したまま動く", -1, 1, 1, "動かす 30"],
    ["左と右を押したまま動く", -1, 3, 1, "動かす 30"],
    ["左を押したまま、右を押す", 2, 3, 3, "動かす 30"],
    ["左を押したまま、右を離す", 2, 1, 3, "動かす 30"],
    ["which がいつも 0 の環境で、左を押したまま動く", -1, 1, 0, "動かす 30"],
    ["どのボタンも押さずに動く", -1, 0, 0, "終える 20、カーソルを放す、やめる"],
    ["右だけを押して動く", -1, 2, 3, ""],
    ["右を押したまま、左を離す", 0, 2, 1, "終える 30、カーソルを放す、やめる、重ねる 30"],
    ["離した通知が抜けた後に、右を押す", 2, 2, 3, "終える 20、カーソルを放す、やめる、重ねる 30"],
    ["離した通知が抜けた後に、中央を押す", 1, 4, 2, "終える 20、カーソルを放す、やめる、重ねる 30"],
  ];
  const fix = `${LOST}frontend/editor/tools/drag.ts の dragHandlers で、どのボタンも押していない動き（mousemove の which が 0）が届いたら、最後に押していた所で finish を呼び、releasePointerCapture でカーソルを放す`;
  for (const [name, button, buttons, which, want] of cases) assert.equal(pulled().moved(button, buttons, which, 30), want, `${name}。${fix}`);
  assert.equal(dragging().moved(-1, 0, 0, 30), "やめる、重ねる 30", "ドラッグしていないのに、離したことにした");
});

test("離す直前の動きが、離した後に届いても、離した所で 1 回だけ終える", () => {
  const { send, moved } = pulled();
  assert.deepEqual([moved(-1, 0, 1, 30), moved(-1, 0, 1, 35), send("onPointerUp", 0, 0, 40), send("onPointerUp", 0, 0, 50)], ["", "", "終える 40", ""]);
});

test("離した通知が届かなかった後に押すと、前のドラッグを最後の所で終え、その次から新しく押したことにする", () => {
  const presses = [
    ["左", "onPointerDown", 0, 1],
    ["右", "onPointerDown", 2, 2],
    ["中央", "onPointerDown", 1, 4],
    ["左（WebKit）", "onPointerMove", 0, 1],
  ] as const;
  for (const [name, type, button, buttons] of presses) {
    const { send } = pulled();
    assert.equal(send(type, button, buttons, 30), "終える 20、カーソルを放す、やめる", `${name}: 前に押した要素に届いた押す通知`);
    assert.equal(send(type, button, buttons, 40), "始める 40", `${name}: カーソルの下の要素に届いた押す通知`);
  }
  assert.equal(dragging().send("onPointerMove", 0, 3, 30), "動かす 30", "右を押したまま、左を押す");
  const on = dragging();
  assert.deepEqual([on.send("onPointerDown", 2, 2, 5), on.send("onPointerMove", 0, 1, 10)], ["始める 5", "始める 10"], "右を離した通知が抜けた後に、動かさずに左を押す（WebKit）");
});

test("引いている途中で、ほかのボタンを押して離しても、ドラッグを続ける", () => {
  const { send } = pulled();
  const moves = ([[1, 5], [1, 1], [0, 1], [-1, 1]] as const).map(([button, buttons]) => send("onPointerMove", button, buttons, 30));
  assert.deepEqual([...moves, send("onPointerUp", 0, 0, 40)], ["動かす 30", "動かす 30", "動かす 30", "動かす 30", "終える 40"]);
});

test("ボタンを離したらドラッグを終え、macOS が操作を取り上げたらやめる", () => {
  assert.equal(pulled().send("onPointerUp", 0, 0, 40), "終える 40");
  const { send } = pulled();
  assert.deepEqual([send("onPointerCancel"), send("onPointerUp", 0, 0, 40)], ["やめる", ""]);
});

test("文字、ペン、鉛筆、ページ、色は、最後の動きの所ではなく、離した所で確定する", () => {
  assert.deepEqual(
    Object.entries(LANDS).filter(([source, lands]) => !lands.test(read(source))).map(([source]) => source),
    [],
    "画面の処理が止まると、最後の動きが届く前に、離した通知が届く。直し方: 挙がったファイルの finish で、離した通知の位置まで動かしてから確定する。書き方だけを変えたなら、frontend/editor/tools/drag.test.ts の LANDS を直す",
  );
});

test("キャンバスは、ボタンを押していない動きで、カーソルの形を決め直す", () => {
  assert.match(read("editor/canvas/Canvas.tsx"), /\bdragHandlers\(\{[^}]*\bhover\b/);
});

test("モーダルが出たら、鉛筆で描いている途中の線も、文字の範囲もやめる", () => {
  assert.match(read("editor/canvas/Canvas.tsx"), /\buseLayoutEffect\(\(\) => \{\n +if \(covered\) cancel\(\);\n +\}, \[covered\]\);/);
});

test("ドラッグは、どれも drag.ts の dragHandlers を通す", () => {
  assert.deepEqual(
    sourcesWith(/(?:pointer|mouse|touch)move(?:capture)?\b|pointerrawupdate/i).filter((source) => !NOT_DRAGS[source]),
    [],
    `カーソルの動きを、直接受け取っているファイルがある。${LOST}` +
      "ドラッグなら、押す、動く、離す、やめるの処理を frontend/editor/tools/drag.ts の dragHandlers に渡し、返った処理を要素に付ける。" +
      "ボタンを押しているかは dragHandlers が決めるので、渡す処理では調べない。" +
      "ドラッグでなければ（例: カーソルの位置を覚える、重ねた所の色を変える）、frontend/editor/tools/drag.test.ts の NOT_DRAGS に、理由と一緒に足す",
  );
});

test("どのドラッグも、やめたら途中の状態を捨てる", () => {
  assert.deepEqual(
    sourcesWith(/\bdragHandlers\(|^ +(?:const )?drag(?:\(| = )/m),
    Object.keys(DISCARDS),
    "ドラッグの処理を持つファイルが、DISCARDS と合わない。直し方: frontend/editor/tools/drag.test.ts の DISCARDS に、そのファイルが途中の状態を捨てる書き方を足す。ドラッグをなくしたなら消す",
  );
  const kept = Object.entries(DISCARDS).flatMap(([source, discards]) => {
    const code = read(source);
    const parts = [...code.matchAll(/\b(\w+)\.drag\(/g)].map(([, part]) => new RegExp(`\\bcancel = \\(\\) => \\{[^}]*\\b${part}\\.(?:cancel|release)\\(\\);`));
    return [...parts, ...discards].filter((discard) => !discard.test(code)).map((discard) => `${source}: ${discard.source}`);
  });
  assert.deepEqual(
    kept,
    [],
    "ドラッグをやめても、途中の状態が残る。残ると、前のドラッグの続きが、次の操作に混ざる。" +
      "直し方: 挙がったファイルで、やめたときに途中の状態を捨てる。Canvas.tsx の move が部品の drag を呼ぶなら、cancel で同じ部品の cancel か release を呼ぶ。捨て方の書き方だけを変えたなら、frontend/editor/tools/drag.test.ts の DISCARDS を直す",
  );
});
