import assert from "node:assert/strict";
import { test } from "node:test";
import { editing } from "../../sync/editing.ts";
import { nudged, placeBeside, pressing, roomBeside, spotAt } from "./picker.ts";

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
  const { start, pick, release } = pressing();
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
  return { saved, edits, start, move, release: confirm, keyUp: (key: string) => release(key, confirm) };
}

test("1 回のドラッグは、離したときに、最後の色だけを確定する", () => {
  const { saved, start, move, release } = drag();
  move("押す前");
  start("pointer");
  for (const color of ["赤", "緑", "青"]) move(color);
  assert.deepEqual(saved, []);
  release();
  assert.deepEqual(saved, ["青"]);
  move("離した後");
  release();
  assert.deepEqual(saved, ["青"]);
  start("pointer");
  move("白");
  release();
  assert.deepEqual(saved, ["青", "白"]);
});

test("ドラッグの途中で取り消し、保存、終了をしたら、つかんだままの色を後から書かない", async () => {
  const commands = {
    取り消し: ({ edits, saved }: ReturnType<typeof drag>) => edits.step(async () => saved.push("取り消し")),
    保存: ({ edits, saved }: ReturnType<typeof drag>) => edits.save(async () => void saved.push("保存")),
    終了: ({ edits, saved }: ReturnType<typeof drag>) => edits.confirm().then(() => void saved.push("終了")),
  };
  for (const [name, run] of Object.entries(commands)) {
    const dragged = drag();
    const { saved, start, move, release } = dragged;
    start("pointer");
    move("赤");
    await run(dragged);
    move("つかんだままの色");
    release();
    assert.deepEqual(saved, ["赤", name]);
  }
});

test("矢印キーを 2 つ押したら、後から押したキーを離すまで動かし、1 回だけ確定する", () => {
  const { saved, start, move, keyUp } = drag();
  start("ArrowRight");
  move("右");
  start("ArrowDown");
  move("右と下");
  keyUp("ArrowRight");
  assert.deepEqual(saved, []);
  move("右と、さらに下");
  keyUp("ArrowDown");
  assert.deepEqual(saved, ["右と、さらに下"]);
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

test("一覧の高さは、欄の上と下の、広いほうの空きに収める", () => {
  const field = { left: 1168, top: 195, width: 256, height: 32 };
  const fitted = (top: number, height: number) => {
    const screen = { width: 1440, height };
    const list = { width: 256, height: Math.min(332, roomBeside({ ...field, top }, screen)) };
    return { ...placeBeside({ ...field, top }, list, screen), height: list.height };
  };
  assert.deepEqual(fitted(195, 600), { left: 1168, top: 235, height: 332 });
  assert.deepEqual(fitted(195, 560), { left: 1168, top: 235, height: 317 }, "下が広い");
  assert.deepEqual(fitted(195, 400), { left: 1168, top: 8, height: 179 }, "上が広い");
  assert.deepEqual(fitted(-90, 300), { left: 1168, top: 8, height: 284 }, "欄がウィンドウの上に隠れている");
  assert.deepEqual(fitted(400, 300), { left: 1168, top: 8, height: 284 }, "欄がウィンドウの下に隠れている");
});
