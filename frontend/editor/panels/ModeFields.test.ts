import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import type { Element } from "../../render/document.ts";
import { element, file, rectangle } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const jsx = createRequire(import.meta.url)("react/jsx-dev-runtime");
const { jsxDEV } = jsx;
let made: (type: any, props: any) => void = () => {};
jsx.jsxDEV = (type: unknown, props: any, ...rest: unknown[]) => {
  made(type, props);
  return jsxDEV(type, props, ...rest);
};

const { DesignPanel } = await vite.ssrLoadModule("/editor/panels/DesignPanel.tsx");

const framed = (mode: string, children: string[] = []) => element(0, 0, 9, 9, { frame: { mode }, children });
const elements = {
  base: framed("", ["inner", "rest"]),
  light: framed("light"),
  dark: framed("dark"),
  dark2: framed("dark"),
  inner: framed("light"),
  rest: framed(""),
  shape: element(0, 0, 9, 9, rectangle()),
};
const document = file(elements, ["base", "light", "dark", "dark2", "shape"]);
const choose = (...ids: string[]) => chosenOf(document, document.pages![0], piecesOf(document, document.pages![0]), ids);

function shown(ids: string[], more: object = {}) {
  const sent: unknown[] = [];
  const send = (what: string) => (value: unknown) => (sent.push([what, value]), Promise.resolve(1));
  const groups = new Map<string, { [name: string]: () => void }>();
  made = (_, props) => {
    if (props.className === "segments") groups.set(props["aria-label"], Object.fromEntries(props.children.map(({ props }: any) => [props.children, props.onClick])));
  };
  const modes = { file: "light", page: "", onFile: send("ファイル"), onPage: send("ページ") };
  const given = { chosen: choose(...ids), units: ids.length, edits: { draft: () => ({}) }, variables: { colors: [], numbers: [] }, modes, onChange: send("要素"), ...more };
  const markup = renderToStaticMarkup(createElement(DesignPanel, given));
  made = () => {};
  const rows = [...markup.matchAll(/class="segments" role="group" aria-label="(?!設定の種類)([^"]*)">(.*?)<\/div>/g)].map(([, label, inside]) =>
    [label, ...[...inside!.matchAll(/aria-pressed="(\w+)">([^<]*)</g)].map(([, on, name]) => (on === "true" ? `［${name}］` : name))].join(" "),
  );
  return { markup, rows, sent, press: (label: string, name: string) => groups.get(label)![name]!() };
}

const FILE = "ファイル全体 ［ライト］ ダーク";
const PAGE = "このページ（いまはライト） ［全体に合わせる］ ライト ダーク";

test("画面を選ぶと、ファイル全体、このページ、この画面のモードを出す。何も選んでいなければ、ファイル全体とこのページだけを出す", () => {
  const cases: [string[], string[]][] = [
    [[], []],
    [["base"], ["この画面（いまはライト） ［ページに合わせる］ ライト ダーク"]],
    [["light"], ["この画面 ページに合わせる ［ライト］ ダーク"]],
    [["dark"], ["この画面 ページに合わせる ライト ［ダーク］"]],
    [["dark", "dark2"], ["この画面 ページに合わせる ライト ［ダーク］"]],
    [["light", "dark"], ["この画面、値がそろっていません ページに合わせる ライト ダーク"]],
    [["inner"], ["このフレーム 外側に合わせる ［ライト］ ダーク"]],
    [["rest"], ["このフレーム（いまはライト） ［外側に合わせる］ ライト ダーク"]],
    [["light", "inner"], ["このフレーム 外側に合わせる ［ライト］ ダーク"]],
  ];
  for (const [ids, rows] of cases) assert.deepEqual(shown(ids).rows, [FILE, PAGE, ...rows], ids.join());
  const modes = { onFile: () => {}, onPage: () => {} };
  assert.deepEqual(shown([], { modes: { ...modes, file: "dark", page: "light" } }).rows, ["ファイル全体 ライト ［ダーク］", "このページ 全体に合わせる ［ライト］ ダーク"]);
  assert.deepEqual(shown([], { modes: { ...modes, file: "dark", page: "dark" } }).rows, ["ファイル全体 ライト ［ダーク］", "このページ 全体に合わせる ライト ［ダーク］"]);
});

test("上に合わせているときは、欄の名前の右に、いまのモードを出す。いくつも選んでいて、モードがそろっていなければ出さない", () => {
  const nested = (screen: string, inner = "") => ({ screen: framed(screen, ["inner"]), inner: framed(inner, ["deep"]), deep: framed(""), other: framed("") });
  const [here, inside] = ["ページに合わせる", "外側に合わせる"];
  const cases: [string, string, { [id: string]: Element }, string[], string, string][] = [
    ["light", "", nested("dark"), ["inner"], "このページ（いまはライト）", `このフレーム（いまはダーク） ［${inside}］`],
    ["dark", "", nested("light"), ["inner"], "このページ（いまはダーク）", `このフレーム（いまはライト） ［${inside}］`],
    ["light", "light", nested("dark"), ["inner"], "このページ", `このフレーム（いまはダーク） ［${inside}］`],
    ["light", "light", nested("dark", "light"), ["deep"], "このページ", `このフレーム（いまはライト） ［${inside}］`],
    ["light", "dark", nested(""), ["inner"], "このページ", `このフレーム（いまはダーク） ［${inside}］`],
    ["light", "dark", nested(""), ["screen"], "このページ", `この画面（いまはダーク） ［${here}］`],
    ["dark", "", nested(""), ["screen", "other"], "このページ（いまはダーク）", `この画面（いまはダーク） ［${here}］`],
    ["light", "", nested("dark"), ["inner", "other"], "このページ（いまはライト）", `このフレーム ［${inside}］`],
  ];
  for (const [base, page, elements, ids, pageName, frameRow] of cases) {
    const document = { ...file(elements, ["screen", "other"]), mode: base };
    document.pages![0]!.mode = page;
    const chosen = chosenOf(document, document.pages![0], piecesOf(document, document.pages![0]), ids);
    const { rows } = shown([], { chosen, units: ids.length, modes: { file: base, page, onFile: () => {}, onPage: () => {} } });
    assert.deepEqual([rows[1]!.split(" ")[0], rows[2]], [pageName, `${frameRow} ライト ダーク`], [base, page, ...ids].join());
  }
});

test("フレームでない要素を選んだときと、変数を出しているときは、モードの欄を出さない", () => {
  for (const ids of [["shape"], ["base", "shape"]]) assert.equal(shown(ids).markup.includes("ライトとダーク"), false, ids.join());
  assert.equal(shown([], { variable: createElement("p", {}, "変数") }).markup.includes("ライトとダーク"), false);
});

test("モードの欄を押すと、押した段だけを、押したモードにする。画面の段は、選んだすべてのフレームを変える", () => {
  const { press, sent } = shown(["base", "light", "dark"]);
  const frames = "この画面、値がそろっていません";
  for (const name of ["ライト", "ダーク"]) press("ファイル全体", name);
  for (const name of ["全体に合わせる", "ライト", "ダーク"]) press("このページ（いまはライト）", name);
  for (const name of ["ページに合わせる", "ライト", "ダーク"]) press(frames, name);
  assert.deepEqual(sent, [
    ...["light", "dark"].map((mode) => ["ファイル", mode]),
    ...["", "light", "dark"].map((mode) => ["ページ", mode]),
    ...["", "light", "dark"].map((mode) => ["要素", { base: { mode }, light: { mode }, dark: { mode } }]),
  ]);
});

test("編集画面は、出しているページのモードと、ファイルの基本モードを、右の欄に渡して送る", () => {
  const lines = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim());
  const from = lines.indexOf("modes={");
  assert.deepEqual(lines.slice(from + 1, from + 8), [
    "file &&",
    "page && {",
    "file: file.document.mode,",
    "page: page.mode,",
    "onFile: (mode) => changePages((revision) => changeFileMode(fileId, revision, mode)),",
    "onPage: (mode) => changePages((revision) => changePageMode(fileId, revision, page.id, mode)),",
    "}",
  ]);
});
