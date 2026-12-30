import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { color } from "../tools/sample.ts";
import { MIXED } from "./values.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const jsx = createRequire(import.meta.url)("react/jsx-dev-runtime");
const { jsxDEV } = jsx;
let made: (type: any, props: any) => void = () => {};
jsx.jsxDEV = (type: unknown, props: any, ...rest: unknown[]) => {
  made(type, props);
  return jsxDEV(type, props, ...rest);
};
const during = (seen: typeof made, show: () => string) => {
  made = seen;
  try {
    return show();
  } finally {
    made = () => {};
  }
};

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

test("色の変数の行を押すと割り当て、いまの変数の行を押しても、何も送らない", () => {
  const sent: string[] = [];
  during(
    (_, { className, onClick }) => className === "row variable" && onClick(),
    () => renderToStaticMarkup(createElement(VariableRows, { variables, bound: "navy", onAssign: (id: string) => sent.push(id) })),
  );
  assert.deepEqual(sent, ["paper"]);
});

test("変数から外しても、「変数から選ぶ」のままにする。続けて押した 2 回目が、同じ位置に出た色の四角に当たらない", () => {
  let freed = 0;
  const markup = during(
    (type, { onFree }) => type === VariableRows && onFree(),
    () => renderToStaticMarkup(createElement(ColorPicker, { hex: "#000000", binding: { variables, bound: "navy", onFree: () => freed++ } })),
  );
  assert.equal(freed, 1);
  assert.doesNotMatch(markup, /role="slider"/);
  during(
    (_, { className, onClick }) => className === "row free" && onClick(),
    () => renderToStaticMarkup(createElement(VariableRows, { variables, bound: "navy", onFree: () => freed++ })),
  );
  assert.equal(freed, 2);
});

test("変数から選べる色の画面は、切り替えても、割り当てても、外しても、高さを変えない", () => {
  const css = readFileSync(join(import.meta.dirname, "../../app.css"), "utf8");
  assert.match(css, /\n\.picker:has\(> \.segments\) \{\n  height: 326px;\n\}/, "小さい窓では、色の画面を欄の上に出す。高さが変わると中身が上下に動き、続けて押した 2 回目が、別の行か色の四角に当たる。直し方: frontend/app.css で、中身の一番高いときに合わせた高さに決める");
});

test("「この色を変数にする」を押すと、入れた色を確定し、色を選ぶ画面を閉じてから、名前を聞く", (t) => {
  const did: string[] = [];
  const { document } = globalThis as { document?: unknown };
  Object.assign(globalThis, { document: { querySelector: () => null } });
  t.after(() => Object.assign(globalThis, { document }));
  let [opened, named] = [false, false];
  const markup = during(
    (type, props) => {
      if (props.className === "color-field") props.ref.current = { querySelector: () => ({ focus: () => did.push("欄に戻る") }) };
      if (props["aria-haspopup"] === "dialog" && !opened) {
        opened = true;
        props.onClick();
      }
      if (type === ColorPicker && !named) {
        named = true;
        props.onName();
      }
    },
    () => renderToStaticMarkup(createElement(ColorField, { label: "色", value: "#0a0b0c", edits: { draft: () => ({ confirm: () => did.push("確定") }) }, binding: { variables }, onName: (hex: string) => did.push(hex) })),
  );
  assert.deepEqual([opened, named, did], [true, true, ["欄に戻る", "確定", "#0a0b0c"]]);
  assert.match(markup, /aria-expanded="false"/);
  assert.doesNotMatch(markup, /role="dialog"/);
});
