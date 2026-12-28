import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";
import { dragHandlers } from "./drag.ts";

const frontend = join(import.meta.dirname, "../..");

const NOT_DRAGS: { [source: string]: string } = {
  "editor/canvas/zooming.ts": "拡大の中心にするために、カーソルの位置を覚える",
};

const DISCARDS: { [source: string]: RegExp[] } = {
  "editor/canvas/Canvas.tsx": [/\bcancel = \(\) => \{[^}]*\bsetHeld\(undefined\);/, /\bonMouseDown=\{[^]*?\bsetHeld\(\(now\) => now && \{ \.\.\.now,/],
  "editor/canvas/usePen.ts": [/\bcancel: \(\) => setHeld\(undefined\)/],
  "editor/canvas/useTyping.ts": [/\brelease\(\): boolean \{[^}]*\bdragging\.current = false;/],
  "editor/panels/ColorPicker.tsx": [/\bonLostPointerCapture=\{onEnd\}/],
  "editor/panels/LayerList.tsx": [/\bcancel = \(\) => \{[^}]*\btakePressedOn\(\);/, /\bcancel = \(\) => \{[^}]*\bsetPressed\(undefined\);/],
  "editor/panels/PageList.tsx": [/\bcancel: \(\) => setPressed\(undefined\)/],
};

const read = (source: string) => readFileSync(join(frontend, source), "utf8");
const sourcesWith = (pattern: RegExp) =>
  globSync("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}", { cwd: frontend, exclude: ["node_modules/**", "dist/**", "bindings/**", "**/*.test.ts"] })
    .filter((source) => source !== "editor/tools/drag.ts" && pattern.test(read(source)))
    .sort();

const LOST = "離した通知が届かないと、ボタンを押していないのにドラッグが続き、次に押した所で文書が変わる。直し方: ";

let now = 0;
mock.method(performance, "now", () => now);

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
  const on = dragHandlers({
    start(event) {
      note("始める")(event);
      captured = event.button === 0;
    },
    move: note("動かす"),
    finish: note("終える"),
    cancel: () => void calls.push("やめる"),
    hover: note("重ねる"),
  });
  const send = (type: keyof typeof on, button = -1, buttons = 0, clientX = 0, at = 0) => {
    now = at;
    on[type]({ currentTarget, pointerId: 1, button, buttons, clientX } as never);
    return calls.splice(0).join("、");
  };
  send("onPointerCancel");
  return send;
}

function pulled() {
  const send = dragging();
  assert.deepEqual([send("onPointerDown", 0, 1, 10), send("onPointerMove", -1, 1, 20)], ["始める 10", "動かす 20"]);
  return send;
}

test("左のボタンを押していない動きが 100 ミリ秒続いたら、最後に押していた所で離したことにする。右のボタンも一緒に押していても続ける", () => {
  const ended = "終える 20、カーソルを放す、やめる、重ねる 30";
  const cases: [name: string, moves: [button: number, buttons: number, at?: number][], want: string][] = [
    ["左を押したまま動く", [[-1, 1]], "動かす 30"],
    ["左と右を押したまま動く", [[-1, 3]], "動かす 30"],
    ["左を押したまま、右を押す", [[2, 3]], "動かす 30"],
    ["左を押したまま、右を離す", [[2, 1]], "動かす 30"],
    ["止まっていた後に、どのボタンも押さずに動く", [[-1, 0, 5000]], ""],
    ["どのボタンも押さずに、99 ミリ秒動く", [[-1, 0, 5000], [-1, 0, 5050], [-1, 0, 5099]], ""],
    ["どのボタンも押さずに、100 ミリ秒動く", [[-1, 0, 5000], [-1, 0, 5050], [-1, 0, 5100]], ended],
    ["右だけを押して、100 ミリ秒動く", [[-1, 2, 5000], [-1, 2, 5100]], ended],
    ["右を押したまま、左を離す", [[0, 2]], ended],
    ["押していない動きの間に、押している動きが届く", [[-1, 0, 5000], [-1, 1, 5050], [-1, 0, 5100]], "動かす 30"],
    ["離した通知が抜けた後に、右を押す", [[2, 2]], ended],
    ["離した通知が抜けた後に、中央を押す", [[1, 4]], ended],
  ];
  const fix = `${LOST}frontend/editor/tools/drag.ts の dragHandlers で、左のボタンを押していない動きが 100 ミリ秒続いたら、最後に押していた所で finish を呼び、releasePointerCapture でカーソルを放す`;
  for (const [name, moves, want] of cases) {
    const send = pulled();
    assert.equal(moves.map(([button, buttons, at]) => send("onPointerMove", button, buttons, 30, at)).join(""), want, `${name}。${fix}`);
  }
  assert.equal(dragging()("onPointerMove", -1, 0, 30), "やめる、重ねる 30", "ドラッグしていないのに、離したことにした");
});

test("離す直前の動きが、離した後に届いても、離した所で 1 回だけ終える", () => {
  const soon = pulled();
  assert.deepEqual([soon("onPointerMove", -1, 0, 30, 0), soon("onPointerMove", -1, 0, 35, 20), soon("onPointerUp", 0, 0, 40, 30)], ["", "", "終える 40"]);
  const next = dragging();
  assert.deepEqual([next("onPointerDown", 0, 1, 10, 5000), next("onPointerMove", -1, 0, 30, 5000)], ["始める 10", ""], "前のドラッグから、待つ時間を数えた");
  const late = pulled();
  for (const at of [0, 100]) late("onPointerMove", -1, 0, 30, at);
  assert.equal(late("onPointerUp", 0, 0, 40, 110), "", "離したことにした後に、離した通知が届いた");
});

test("離した通知が届かなかった後に押すと、前のドラッグを最後の所で終え、その次から新しく押したことにする", () => {
  const presses = [
    ["左", "onPointerDown", 0, 1],
    ["右", "onPointerDown", 2, 2],
    ["中央", "onPointerDown", 1, 4],
    ["左（WebKit）", "onPointerMove", 0, 1],
  ] as const;
  for (const [name, type, button, buttons] of presses) {
    const send = pulled();
    assert.equal(send(type, button, buttons, 30), "終える 20、カーソルを放す、やめる", `${name}: 前に押した要素に届いた押す通知`);
    assert.equal(send(type, button, buttons, 40), "始める 40", `${name}: カーソルの下の要素に届いた押す通知`);
  }
  assert.equal(dragging()("onPointerMove", 0, 3, 30), "動かす 30", "右を押したまま、左を押す");
});

test("引いている途中で、ほかのボタンを押して離しても、ドラッグを続ける", () => {
  const send = pulled();
  const moves = ([[1, 5], [1, 1], [0, 1], [-1, 1]] as const).map(([button, buttons]) => send("onPointerMove", button, buttons, 30));
  assert.deepEqual([...moves, send("onPointerUp", 0, 0, 40)], ["動かす 30", "動かす 30", "動かす 30", "動かす 30", "終える 40"]);
});

test("ボタンを離したらドラッグを終え、macOS が操作を取り上げたらやめる", () => {
  assert.equal(pulled()("onPointerUp", 0, 0, 40), "終える 40");
  const send = pulled();
  assert.deepEqual([send("onPointerCancel"), send("onPointerUp", 0, 0, 40)], ["やめる", ""]);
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
