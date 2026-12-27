import assert from "node:assert/strict";
import { test } from "node:test";
import { fitHeight, scrollStep } from "./scroll.ts";

test("ドラッグ中は、一覧の端に近いほど速く、端の向きへ動かす。離れていれば動かさない", () => {
  const list = { top: 100, bottom: 500 };
  assert.deepEqual(
    [-50, 100, 130, 132, 300, 468, 470, 500, 900].map((y) => scrollStep(list, y)),
    [-8, -8, -1, 0, 0, 0, 1, 8, 8],
  );
});

test("文字の内容の欄の高さを合わせ直しても、右の欄のスクロールは動かず、欄の下に空きも残らない", () => {
  const above = 200;
  const typed = (from: number, to: number) => {
    const style = { height: `${from}px`, marginBottom: "" };
    let scrolled = above + from;
    const layout = () => {
      const height = parseFloat(style.height || "40");
      scrolled = Math.min(scrolled, above + height + parseFloat(style.marginBottom || "0"));
      return height;
    };
    fitHeight({
      style,
      get offsetHeight() {
        return layout();
      },
      get scrollHeight() {
        return Math.max(layout(), to);
      },
    } as HTMLTextAreaElement);
    return { height: layout(), below: style.marginBottom, scrolled };
  };

  assert.deepEqual(
    [typed(120, 120), typed(80, 100), typed(100, 80)],
    [
      { height: 120, below: "", scrolled: 320 },
      { height: 100, below: "", scrolled: 280 },
      { height: 80, below: "", scrolled: 280 },
    ],
  );
});
