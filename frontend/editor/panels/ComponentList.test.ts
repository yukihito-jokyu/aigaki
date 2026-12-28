import assert from "node:assert/strict";
import { join } from "node:path";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { laidOut } from "../../render/layout.ts";
import { everyKind } from "../tools/sample.ts";
import { chosenOf, piecesOf } from "../tools/selection.ts";

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { ComponentList } = await vite.ssrLoadModule("/editor/panels/ComponentList.tsx");
const { DesignPanel } = await vite.ssrLoadModule("/editor/panels/DesignPanel.tsx");
const words = (markup: string) => markup.replace(/<[^>]*>/g, "|").split("|").filter(Boolean);

test("部品の一覧には、名前と使っている数を出し、置き方を書く。部品がなければ、登録の仕方を書く", () => {
  const listed = (components: object[]) => words(renderToStaticMarkup(createElement(ComponentList, { components })));
  assert.deepEqual(listed([{ id: "a", name: "ボタン", places: 8 }, { id: "b", name: "バッジ", places: 0 }]), ["共通部品", "ボタン", "8か所", "バッジ", "未使用", "ドラッグすると、画面に置けます。"]);
  assert.deepEqual(listed([]), ["共通部品", "グループを右クリックして、「共通部品に登録」を選ぶと、ここに並びます。"]);
});

test("「連動を解除」は、置いた部品だけを選んだときに出し、解除するとどうなるかを書く", () => {
  const document = laidOut(everyKind());
  document.elements!.front = { ...document.elements!.button!, x: 400 };
  const [page] = document.pages!;
  const edits = { draft: () => ({}) };
  const shown = (...ids: string[]) => {
    const chosen = chosenOf(document, page, piecesOf(document, page), ids);
    assert.equal(chosen.length, ids.length);
    return words(renderToStaticMarkup(createElement(DesignPanel, { chosen, units: ids.length, edits }))).filter((text) => text.includes("解除"));
  };
  const both = ["連動を解除", "解除すると、原本を変えても変わりません。"];
  assert.deepEqual([shown("button"), shown("button", "front"), shown("button", "shape"), shown("group")], [both, both, [], []]);
});
