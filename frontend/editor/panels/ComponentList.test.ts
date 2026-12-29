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

test("右の欄は、解除できるときに「連動を解除」を出し、中身を変えるには解除が要ることを書く", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["button"]);
  const shown = (onDetach?: () => void) =>
    words(renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, edits: { draft: () => ({}) }, onDetach })));
  const offer = ["連動を解除", "中身を変えるには、連動を解除します。", "ふつうのグループに戻ります。"];
  assert.deepEqual([shown(() => {}).slice(-3), shown().filter((text) => offer.includes(text))], [offer, []]);
});
