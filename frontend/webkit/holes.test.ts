import assert from "node:assert/strict";
import { test } from "./harness.ts";

function holesIn(willReadFrequently: boolean): number {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 400;
  const context = canvas.getContext("2d", { willReadFrequently })!;
  context.scale(5, 5);
  context.lineWidth = 30;
  context.beginPath();
  context.ellipse(40, 40, 10, 2, 0, 0, 2 * Math.PI);
  context.stroke();
  const { data } = context.getImageData(150, 190, 100, 20);
  return data.filter((value, i) => i % 4 === 3 && value < 128).length;
}

test("楕円の高さより太い線を描いても、GPU のキャンバスでは、真ん中に穴があかない", (t) => {
  const [holes, onCPU] = [holesIn(false), holesIn(true)];
  t.diagnostic(`楕円 20×4、線 30 の穴: ふつうのキャンバス ${holes} 画素、CPU で描くキャンバス ${onCPU} 画素`);
  assert.equal(holes, 0, `ふつうのキャンバスに穴がある。CPU で描くキャンバスの穴は ${onCPU} 画素。同じ数なら、GPU で描いていない`);
});
