import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { color } from "../tools/sample.ts";
import { MIXED } from "./values.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { ColorPicker, VariableRows } = await vite.ssrLoadModule("/editor/panels/ColorPicker.tsx");
const { ColorField } = await vite.ssrLoadModule("/editor/panels/Field.tsx");
const words = (markup: string) => markup.replace(/<[^>]*>/g, "|").split("|").filter(Boolean);
const variables = [{ id: "navy", name: "紺", value: color(1) }, { id: "paper", name: "背景", value: color(2) }];
const FREE = "変数から外す（今の色を残す）";
const NAME = "この色を変数にする";

test("色を選ぶ画面は、変数を割り当てていれば「変数から選ぶ」、なければ「色を直接選ぶ」で開く。外す行は、割り当てているときだけ出す", () => {
  const opened = (binding?: object, onName?: () => void) => renderToStaticMarkup(createElement(ColorPicker, { hex: "#000000", binding: binding && { variables, ...binding }, onName }));
  const bound = opened({ bound: "paper" });
  assert.deepEqual(words(bound), ["変数から選ぶ", "色を直接選ぶ", "紺", "背景", FREE]);
  assert.deepEqual([...bound.matchAll(/aria-pressed="(\w+)"/g)].map(([, pressed]) => pressed), ["true", "false", "false", "true"]);
  const mixed = opened({ bound: MIXED });
  assert.ok(words(mixed).includes(FREE));
  assert.deepEqual([...mixed.matchAll(/aria-pressed="(\w+)"/g)].map(([, pressed]) => pressed), ["true", "false", "false", "false"]);
  assert.deepEqual(words(opened({ bound: undefined }, () => {})), ["変数から選ぶ", "色を直接選ぶ", NAME]);
  assert.match(opened({ bound: undefined }), /role="slider"/);
  assert.deepEqual(words(renderToStaticMarkup(createElement(VariableRows, { variables }))), ["紺", "背景"]);
  assert.match(words(opened({ bound: "gone", variables: [] })).join(), /色の変数がありません/);
  assert.deepEqual(words(opened()), [], "変数の値を選ぶ画面には、切り替えも、変数にするボタンも出さない");
});

test("変数を割り当てた色の欄は、色の丸と変数の名前を出す。割り当てていないか、そろっていなければ、色の値を出す", () => {
  const shown = (bound: unknown) => renderToStaticMarkup(createElement(ColorField, { label: "色", value: "#0a0b0c", edits: { draft: () => ({}) }, binding: { variables, bound } }));
  assert.deepEqual([words(shown("navy")), words(shown(undefined)), words(shown(MIXED))], [["色", "紺"], ["色", "#0A0B0C"], ["色", "#0A0B0C"]]);
  assert.match(shown("navy"), /background:#0a0b0c/);
});
