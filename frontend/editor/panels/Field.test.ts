import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { laidOut } from "../../render/layout.ts";
import { color, element, file, rectangle } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";
import { MIXED } from "./values.ts";
import { variablesOf } from "./variables.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { Field } = await vite.ssrLoadModule("/editor/panels/Field.tsx");
const { DesignPanel } = await vite.ssrLoadModule("/editor/panels/DesignPanel.tsx");

const by = (variable: string) => ({ variable });
const text = { text: "あ", role: "", color: { direct: color(1) }, fontSize: by("size"), font: "", lineHeight: { direct: 24 }, align: "", autoWidth: true };
const arranged = (direction: string, sides: string[]) => ({ frame: { mode: "", layout: { direction, columns: direction === "grid" ? 2 : 0, gap: by("gap"), rowGap: by("row"), padding: Object.fromEntries(["top", "right", "bottom", "left"].map((side, at) => [side, by(sides[at]!)])) } } });
const NUMBERS = Object.fromEntries(["size", "gap", "row", "radius", "top", "right", "bottom", "left"].map((id, at) => [id, { name: id, light: 10 + at, dark: 10 + at }]));

test("数の欄は、数値の変数があるときだけ、それぞれの項目に割り当てた変数の名前を持つボタンを出す", () => {
  const buttons = (look: object, numbers: object = NUMBERS) => {
    const document = laidOut(file({ user: element(0, 0, 99, 99, look) }, ["user"], { numbers: NUMBERS }));
    const chosen = chosenOf(document, document.pages![0], piecesOf(document, document.pages![0]), ["user"]);
    const markup = renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, variables: variablesOf(file({}, [], { numbers })), edits: { draft: () => ({}) } }));
    return [...markup.matchAll(/<button[^>]*aria-label="([^"]*の変数[^"]*)"[^>]*>変数<\/button>/g)].map(([, label]) => label);
  };
  const round = { rectangle: { ...rectangle().rectangle, cornerRadius: by("radius") } };
  assert.deepEqual(buttons(round), ["角丸の変数、radius"]);
  assert.deepEqual(buttons(rectangle()), ["角丸の変数"]);
  assert.deepEqual(buttons({ text }), ["大きさの変数、size"]);
  assert.deepEqual(buttons(arranged("vertical", ["top", "top", "top", "top"])), ["間隔の変数、gap", "余白の変数、top"]);
  assert.deepEqual(buttons(arranged("grid", ["top", "right", "bottom", "left"])).toSorted(), ["余白の変数", "上の変数、top", "下の変数、bottom", "列間の変数、gap", "左の変数、left", "右の変数、right", "行間の変数、row"].toSorted());
  assert.deepEqual(buttons(round, {}), []);
});

test("変数のボタンは、割り当てているときだけ塗りつぶし、カーソルを重ねると変数の名前を出す。使える変数がなければ、押せなくし、理由を出す", () => {
  const options = [{ value: "a", name: "余白", note: "8" }, { value: "b", name: "負", note: "-3は使えません", disabled: true }];
  const button = (bound: unknown, rows = options) => renderToStaticMarkup(createElement(Field, { label: "間隔", value: 8, edits: { draft: () => ({}) }, read: Number, binding: { options: rows, bound } })).match(/<button[^>]*>/)![0];
  const shown = (markup: string) => [/class="([^"]*)"/, /title="([^"]*)"/, /disabled=""/].map((part) => markup.match(part)?.at(-1));
  assert.deepEqual(shown(button("a")), ["bind bound", "余白", undefined]);
  assert.deepEqual(shown(button(undefined)), ["bind", "変数から選ぶ", undefined]);
  assert.deepEqual(shown(button(MIXED)), ["bind bound", "変数から選ぶ", undefined]);
  assert.deepEqual(shown(button(undefined, options.slice(1))), ["bind", "使える数値の変数がありません", 'disabled=""']);
});

test("数の欄の変数のボタンは、割り当てていなければ枠だけにし、割り当てていれば塗りつぶす。欄に入らない数は「…」で略す", () => {
  const styles = readFileSync(join(import.meta.dirname, "../../app.css"), "utf8");
  const declared = (selector: string) => styles.split(`\n${selector} {\n`)[1]!.split("}")[0]!.split("\n").map((line) => line.trim());
  assert.ok(["border: 1px solid;", "background: transparent;"].every((line) => declared(".field .bind").includes(line)));
  assert.ok(["background: var(--accent);", "color: var(--on-accent);"].every((line) => declared(".field .bind.bound").includes(line)));
  assert.ok(declared(".field:has(.bind) input").includes("text-overflow: ellipsis;"));
});

test("右の欄は、変数を出している間、「デザイン」のタブを出さない", () => {
  const shown = (variable?: string) => renderToStaticMarkup(createElement(DesignPanel, { chosen: [], units: 0, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, variable }));
  assert.deepEqual([shown("変数の欄"), shown()].map((markup) => [markup.includes("デザイン"), markup.includes("変数の欄")]), [[false, true], [true, false]]);
});
