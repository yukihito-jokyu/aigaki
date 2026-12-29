import assert from "node:assert/strict";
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
  const { screen, shape, circle, falling, star, label, drop, photo, button, group } = everyKind().elements!;
  const drawn = { frame: screen!, rectangle: shape!, ellipse: circle!, line: falling!, polygon: star!, text: label! };
  for (const [tool, one] of Object.entries(drawn)) assert.equal(rowOf(one), buttonOf(tool), tool);
  const every = [...Object.values(drawn), drop!, photo!, button!, group!].map((one) => rowOf(one));
  assert.equal(new Set(every).size, every.length, "同じ絵になった種類がある");
  const [closed, ...others] = [screen!, shape!, circle!, star!, group!].map((one) => rowOf(one, ["inside"]));
  assert.ok(!every.includes(closed!), "中に要素がある行に、開け閉めの矢印がない");
  for (const other of others) assert.equal(other, closed, "中に要素がある行の矢印が、種類で違う");
});
