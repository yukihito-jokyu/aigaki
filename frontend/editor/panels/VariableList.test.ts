import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { deletion } from "../../files/library.ts";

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

const { VariableList } = await vite.ssrLoadModule("/editor/panels/VariableList.tsx");
const { VariableFields } = await vite.ssrLoadModule("/editor/panels/VariableFields.tsx");
const { ColorField, Field } = await vite.ssrLoadModule("/editor/panels/Field.tsx");
const { ConfirmDialog } = await vite.ssrLoadModule("/files/Dialogs.tsx");
const words = (markup: string) => markup.replace(/<[^>]*>/g, "|").split("|").filter(Boolean);
const [dark, pale] = [{ r: 0, g: 0, b: 128, a: 255 }, { r: 128, g: 192, b: 255, a: 255 }];
const navy = { id: "navy", name: "紺", value: dark, light: dark, dark: pale };
const gap = { id: "gap", name: "余白", value: 16, light: 16, dark: 24 };

test("変数の一覧は、色と数値の見出しに分け、色の丸と名前、名前と数を出し、右の欄に出した変数に印を付ける。1 つもなければ、作り方を書く", () => {
  const listed = (more: object) => renderToStaticMarkup(createElement(VariableList, { colors: [navy], numbers: [gap], ...more }));
  const markup = listed({ shown: "gap" });
  assert.deepEqual(words(markup), ["色", "紺", "数値", "余白", "16"]);
  assert.match(markup, /class="swatch" style="background:#000080"/);
  assert.deepEqual([...markup.matchAll(/aria-current="(\w+)"/g)].map(([, current]) => current), ["false", "true"]);
  assert.deepEqual([...markup.matchAll(/aria-label="([^"]*)"/g)].map(([, label]) => label), ["変数", "色の変数を追加", "数値の変数を追加"]);
  assert.match(words(listed({ colors: [], numbers: [] })).at(-1)!, /「＋」を押すと/);
});

test("変数の右の欄は、名前、ライトの値、ダークの値、使っている場所の合計と、ページごとの数を出す。なければ「未使用」と出す", () => {
  const shown = (variable: object, places: object[]) => renderToStaticMarkup(createElement(VariableFields, { variable, places, edits: { draft: () => ({}) } }));
  const places = [{ page: { id: "a", name: "一覧" }, ids: ["x", "y"] }, { page: { id: "b", name: "詳細" }, ids: ["z"] }];
  const color = shown(navy, places);
  assert.deepEqual(words(color), ["変数", "名前", "ライトの色", "#000080", "ダークの色", "#80C0FF", "使っている場所", "3か所", "一覧", "2か所", "詳細", "1か所", "押すと、使っている要素を選びます。", "変数を削除"]);
  assert.match(color, /value="紺"/);
  const number = shown(gap, []);
  assert.deepEqual(words(number), ["変数", "名前", "ライトの数値", "ダークの数値", "使っている場所", "未使用", "変数を削除"]);
  assert.deepEqual([...number.matchAll(/value="(\d+)"/g)].map(([, value]) => value), ["16", "24"]);
});

test("変数の右の欄の「変数を削除」を押すと、その変数を消すかを聞く", () => {
  let deleted = 0;
  during(
    (type, { children, onClick }) => type === "button" && children === "変数を削除" && onClick(),
    () => renderToStaticMarkup(createElement(VariableFields, { variable: gap, places: [], edits: { draft: () => ({}) }, onDelete: () => deleted++ })),
  );
  assert.equal(deleted, 1);
});

test("変数を消す前に聞く窓は、「変数を削除」でだけ消し、「やめる」では何も送らずに閉じ、「使っている場所を見る」では消さずに移る", () => {
  const pressed = (name: string) => {
    const did: string[] = [];
    during(
      (type, { children, onClick }) => type === "button" && children === name && did.length === 0 && onClick(),
      () => renderToStaticMarkup(createElement(ConfirmDialog, { ...deletion("変数", "紺"), run: async () => did.push("消す"), other: { name: "使っている場所を見る", run: () => did.push("見る") }, onClose: () => did.push("閉じる") })),
    );
    return did;
  };
  assert.deepEqual([pressed("やめる"), pressed("使っている場所を見る"), pressed("変数を削除")], [["閉じる"], ["見る"], ["消す"]]);
});

test("変数の一覧の作り方は、色も数値も 1 つもないときだけ出す", () => {
  const listed = (colors: object[], numbers: object[]) => renderToStaticMarkup(createElement(VariableList, { colors, numbers }));
  assert.deepEqual([listed([navy], []), listed([], [gap]), listed([], [])].map((markup) => markup.includes("を押すと")), [false, false, true]);
});

test("変数の値は、変えたモードの値だけを送る。色の不透明度は、そのモードの値を残す", () => {
  const sentBy = (variable: object, wanted: string, value: unknown) => {
    const sent: object[] = [];
    during(
      (type, { label, onSave }) => (type === Field || type === ColorField) && label === wanted && onSave(value),
      () => renderToStaticMarkup(createElement(VariableFields, { variable, places: [], edits: { draft: () => ({}) }, onChange: (to: object) => sent.push(to) })),
    );
    return sent;
  };
  const faint = { ...navy, light: { ...dark, a: 128 }, dark: { ...pale, a: 64 } };
  assert.deepEqual(sentBy(faint, "ライトの色", "#102030"), [{ color: { light: { r: 16, g: 32, b: 48, a: 128 } } }]);
  assert.deepEqual(sentBy(faint, "ダークの色", "#102030"), [{ color: { dark: { r: 16, g: 32, b: 48, a: 64 } } }]);
  assert.deepEqual(sentBy(gap, "ライトの数値", 12), [{ number: { light: 12 } }]);
  assert.deepEqual(sentBy(gap, "ダークの数値", 0), [{ number: { dark: 0 } }]);
});
