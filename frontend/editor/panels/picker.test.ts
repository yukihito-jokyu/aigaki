import assert from "node:assert/strict";
import { test } from "node:test";
import { editing } from "../../sync/editing.ts";
import { nudged, placeBeside, pressing, spotAt } from "./picker.ts";

const box = { left: 100, top: 200, width: 224, height: 128 };

test("つかんだまま外へ出ても、一番近い端を選ぶ", () => {
  assert.deepEqual(spotAt(156, 296, box), { x: 0.25, y: 0.75 });
  assert.deepEqual(spotAt(-50, 900, box), { x: 0, y: 1 });
  assert.deepEqual(spotAt(900, -50, box), { x: 1, y: 0 });
});

test("矢印キーは、向きのとおりに少しずつ動かし、端で止まる", () => {
  const middle = { x: 0.5, y: 0.5 };
  assert.deepEqual(nudged(middle, "ArrowLeft", 0.25), { x: 0.25, y: 0.5 });
  assert.deepEqual(nudged(middle, "ArrowRight", 0.25), { x: 0.75, y: 0.5 });
  assert.deepEqual(nudged(middle, "ArrowUp", 0.25), { x: 0.5, y: 0.25 });
  assert.deepEqual(nudged(middle, "ArrowDown", 0.25), { x: 0.5, y: 0.75 });
  assert.deepEqual(nudged({ x: 0.9, y: 0.1 }, "ArrowRight", 0.25), { x: 1, y: 0.1 });
  assert.deepEqual(nudged({ x: 0.9, y: 0.1 }, "ArrowUp", 0.25), { x: 0.9, y: 0 });
});

function drag() {
  const saved: string[] = [];
  const edits = editing(async () => {});
  const { hold, confirm } = edits.draft();
  const { start, pick } = pressing();
  const move = (color: string) =>
    pick((onSent) =>
      hold(
        () => {
          onSent();
          saved.push(color);
          return Promise.resolve();
        },
        () => {},
      ),
    );
  return { saved, edits, start, move, release: confirm };
}

test("1 回のドラッグは、離したときに、最後の色だけを確定する", () => {
  const { saved, start, move, release } = drag();
  move("押す前");
  start();
  for (const color of ["赤", "緑", "青"]) move(color);
  assert.deepEqual(saved, []);
  release();
  assert.deepEqual(saved, ["青"]);
  move("離した後");
  release();
  assert.deepEqual(saved, ["青"]);
  start();
  move("白");
  release();
  assert.deepEqual(saved, ["青", "白"]);
});

test("ドラッグの途中で取り消したら、つかんだままの色を後から書かない", async () => {
  const { saved, edits, start, move, release } = drag();
  start();
  move("赤");
  await edits.step(async () => saved.push("取り消し"));
  move("つかんだままの色");
  release();
  assert.deepEqual(saved, ["赤", "取り消し"]);
});

test("選ぶ画面は、欄のすぐ下に開き、ウィンドウの端では切れない所に開く", () => {
  const picker = { width: 256, height: 236 };
  const screen = { width: 1440, height: 900 };
  const field = { left: 1168, top: 300, width: 256, height: 32 };
  assert.deepEqual(placeBeside(field, picker, screen), { left: 1168, top: 340 });
  assert.deepEqual(placeBeside({ ...field, left: 1300, width: 124 }, picker, screen), { left: 1176, top: 340 }, "右の端");
  assert.deepEqual(placeBeside({ ...field, left: -40 }, picker, screen), { left: 8, top: 340 }, "左の端");
  assert.deepEqual(placeBeside({ ...field, top: 616 }, picker, screen), { left: 1168, top: 656 }, "下にちょうど入る");
  assert.deepEqual(placeBeside({ ...field, top: 617 }, picker, screen), { left: 1168, top: 373 }, "下に入らなければ、欄の上");
  assert.deepEqual(placeBeside({ ...field, top: 200 }, picker, { width: 1440, height: 400 }), { left: 1168, top: 8 }, "上にも入らない");
  assert.deepEqual(placeBeside({ ...field, top: 330 }, picker, { width: 1440, height: 300 }), { left: 1168, top: 56 }, "欄がウィンドウの下に隠れている");
  assert.deepEqual(placeBeside({ ...field, top: -90 }, picker, screen), { left: 1168, top: 8 }, "欄がウィンドウの上に隠れている");
});
