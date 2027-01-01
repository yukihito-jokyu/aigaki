import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import type { Element } from "../../render/document.ts";
import { element, everyKind, file } from "../tools/sample.ts";
import { layersOf } from "./layers.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { LayerList } = await vite.ssrLoadModule("/editor/panels/LayerList.tsx");
const { ToolBar } = await vite.ssrLoadModule("/editor/tools/ToolBar.tsx");

const shown = (part: ComponentType<object>, props: object) => renderToStaticMarkup(createElement(part, props));
const pictureIn = (markup: string) => markup.match(/<svg[^>]*>(.*?)<\/svg>/)![1]!;

const rowOf = ({ hidden: _hidden, ...one }: Element, children: string[] = []) => {
  const inside = Object.fromEntries(children.map((id) => [id, element(0, 0, 5, 5)]));
  const document = file({ one: element(0, 0, 10, 10, { ...one, children }), ...inside }, ["one"]);
  return pictureIn(shown(LayerList, { layers: layersOf(document, document.pages![0]), selected: [] }));
};
const buttonOf = (tool: string) => pictureIn(shown(ToolBar, { tool }).split("<button").find((button) => button.includes('aria-pressed="true"'))!);

test("一覧の行の先頭に、種類ごとのしるしを出す。フレーム、図形、文字は、上の道具と同じ絵にする", () => {
  const { screen, shape, circle, falling, star, label, drop, ring, photo, button, group } = everyKind().elements!;
  const drawn = { frame: screen!, rectangle: shape!, ellipse: circle!, line: falling!, polygon: star!, text: label! };
  for (const [tool, one] of Object.entries(drawn)) assert.equal(rowOf(one), buttonOf(tool), tool);
  const every = [...Object.values(drawn), drop!, photo!, button!, group!].map((one) => rowOf(one));
  assert.equal(new Set(every).size, every.length, "同じ絵になった種類がある");
  assert.equal(rowOf(ring!), rowOf(drop!), "合わせた形");
  const [closed, ...others] = [screen!, shape!, circle!, star!, group!].map((one) => rowOf(one, ["inside"]));
  assert.ok(!every.includes(closed!), "中に要素がある行に、開け閉めの矢印がない");
  for (const other of others) assert.equal(other, closed, "中に要素がある行の矢印が、種類で違う");
});

test("中身を空にした原本の行には、置いた部品のひし形ではなく、グループのしるしを出す", () => {
  const { components, elements } = everyKind();
  const document = file({ root: { ...elements!.root!, children: [] }, button: elements!.button!, group: { ...elements!.group!, children: [] } }, ["root", "button", "group"], { components });
  const markup = shown(LayerList, { layers: layersOf(document, document.pages![0]), selected: [] });
  const pictures = Object.fromEntries(markup.split('data-id="').slice(1).map((row) => [row.split('"')[0], pictureIn(row)]));
  assert.equal(pictures.root, pictures.group);
  assert.notEqual(pictures.root, pictures.button);
});

test("一覧の行は、組み合わせのある原本を「ボタン（無効）」のように呼ぶ。開け閉めと、表示とロックの印の説明も、同じ呼び名にする", () => {
  const { components, elements } = everyKind();
  const root = { ...elements!.root!, name: "ボタン", hidden: true, locked: true };
  const [[component, variants]] = Object.entries(components!) as [[string, { root: string }[]]];
  const document = file({ ...elements, root }, ["root"], { axes: { [component]: ["状態"] }, components: { [component]: [{ ...variants[0]!, choice: ["無効"] }] } });
  const markup = shown(LayerList, { layers: layersOf(document, document.pages![0]), selected: [] });
  const [row] = markup.split('data-id="').slice(1).filter((row) => row.startsWith('root"'));
  assert.equal(row!.match(/class="name">([^<]*)/)![1], "ボタン（無効）");
  assert.deepEqual([...row!.matchAll(/aria-label="([^"]*)"/g)].map(([, label]) => label), ["ボタン（無効）の中", "ボタン（無効）を表示する", "ボタン（無効）のロックを解除"]);
});

test("ロック中か非表示の原本だけを選ぶと、一覧の行に印を付ける。ほかの要素と一緒に選ぶか、原本でなければ、付けない", () => {
  const { components, elements } = everyKind();
  const markedIn = (more: { [id: string]: Element }, ...selected: string[]) => {
    const document = file({ ...elements, ...more }, ["screen", "front", "root"], { components });
    const markup = shown(LayerList, { layers: layersOf(document, document.pages![0]), selected });
    return markup.split('data-id="').slice(1).filter((row) => row.includes('class="row" aria-current="true"')).map((row) => row.split('"')[0]);
  };
  for (const state of [{ locked: true }, { hidden: true }]) {
    const root = { ...elements!.root!, ...state };
    assert.deepEqual([markedIn({ root }, "root"), markedIn({ root }, "root", "front")], [["root"], ["front"]], JSON.stringify(state));
    assert.deepEqual(markedIn({ front: { ...elements!.front!, ...state } }, "front"), [], JSON.stringify(state));
  }
  assert.deepEqual([markedIn({}, "root", "front").sort(), markedIn({}, "screen")], [["front", "root"], ["screen"]]);
});

test("一覧の名前は、原本と置いた部品だけを紫にする。選んでも同じ色で、非表示かロック中の親の中にある行は、灰色にする", () => {
  const { components, ...kind } = everyKind();
  const elements = kind.elements as { [id: string]: Element };
  const classesOf = (more: { [id: string]: Element }, children: string[], selected: string[] = []) => {
    const document = file({ ...elements, ...more }, children, { components });
    const markup = shown(LayerList, { layers: layersOf(document, document.pages![0]), selected });
    return Object.fromEntries([...markup.matchAll(/<div class="([^"]*)" data-id="([^"]*)"/g)].map(([, classes, id]) => [id, classes]));
  };
  const rows = ["shape", "group", "button", "root"];
  const colored = { root: "layer part", button: "layer part", group: "layer", shape: "layer" };
  assert.deepEqual(classesOf({}, rows), colored);
  assert.deepEqual(classesOf({}, rows, ["root", "button"]), colored, "選んだ行");
  assert.deepEqual(classesOf({ root: { ...elements.root!, hidden: true }, button: { ...elements.button!, locked: true } }, rows), colored, "自分が非表示かロック中の行");
  assert.deepEqual(classesOf({ root: { ...elements.root!, children: [] } }, ["root"]), { root: "layer part" }, "中身が空の原本");
  for (const state of [{ hidden: true }, { locked: true }]) {
    const pack = element(0, 0, 0, 0, { group: {}, children: ["root", "button", "shape"], ...state });
    assert.deepEqual(classesOf({ pack }, ["pack"], ["root"]), { pack: "layer", shape: "layer covered", button: "layer covered", root: "layer covered" }, JSON.stringify(state));
  }
  const css = readFileSync(join(import.meta.dirname, "../../app.css"), "utf8");
  assert.ok(css.includes(".layer.part .name,\n.layer.part:not(:has(.toggle)) .row svg {\n  color: var(--component);\n}"));
  assert.match(readFileSync(join(import.meta.dirname, "../../theme.css"), "utf8"), /--component: #7e22ce;/);
});
