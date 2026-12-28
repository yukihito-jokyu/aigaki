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

const { DetachField, InstanceTexts } = await vite.ssrLoadModule("/editor/panels/InstanceFields.tsx");
const { OriginalBar } = await vite.ssrLoadModule("/editor/panels/OriginalBar.tsx");

test("部品の一覧には、名前と使っている数、置き方、原本の編集の仕方を出し、編集中の原本に印を付ける。部品がなければ、登録の仕方を書く", () => {
  const listed = (components: object[]) => renderToStaticMarkup(createElement(ComponentList, { components, shown: "root" }));
  const markup = listed([{ id: "a", original: "root", name: "ボタン", places: 8 }, { id: "b", original: "other", name: "バッジ", places: 0 }]);
  assert.deepEqual(words(markup), ["共通部品", "ボタン", "8か所", "バッジ", "未使用", "ドラッグすると、画面に置けます。押すと原本を編集します。"]);
  assert.deepEqual([...markup.matchAll(/<button[^>]*aria-current="(\w+)"/g)].map(([, current]) => current), ["true", "false"]);
  assert.deepEqual(words(listed([])), ["共通部品", "グループを右クリックして、「共通部品に登録」を選ぶと、ここに並びます。"]);
});

test("原本の編集中は、部品の名前、変わる所の数、終えるボタンを出す", () => {
  const shown = (places: number) => words(renderToStaticMarkup(createElement(OriginalBar, { name: "ボタン", places })));
  assert.deepEqual(shown(8), ["原本を編集中：ボタン", "変えると、使っている8か所に反映されます", "原本の編集を終える"]);
  assert.deepEqual(shown(0), ["原本を編集中：ボタン", "まだ、どこにも置いていません", "原本の編集を終える"]);
});

test("右の欄は、置いた部品を選ぶと「原本を編集」と「連動を解除」を出し、解除するとどうなるかを書く", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["button"]);
  const shown = (props: object) => words(renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, edits: { draft: () => ({}) }, ...props })));
  const linked = shown({ original: { name: "ボタンの部品", onEdit() {} }, onDetach() {} });
  assert.deepEqual([linked.slice(1, 4), linked.slice(-2)], [["名前", "ボタンの部品", "原本を編集"], ["連動を解除", "解除すると、原本を変えても変わりません。"]]);
  assert.deepEqual(shown({}).filter((text) => linked.slice(2, 4).includes(text) || linked.slice(-2).includes(text)), []);
  assert.deepEqual(shown({ chosen: [], original: { name: "ボタンの部品", onEdit() {} }, onDetach() {} }), ["デザイン", "ボタンの部品", "原本を編集", "連動を解除", "解除すると、原本を変えても変わりません。"], "中身が見えない部品だけを選んだとき");
  assert.deepEqual(shown({ chosen: [], onDetach() {}, ownTexts: { id: "button", texts: [{ id: "a", role: "a", name: "題", text: "見えない", own: true, hidden: true }] } }).slice(1, 4), ["文字", "見えない", "空にすると、原本の文字に戻ります。"], "中身が見えない部品の個別の文字");
  assert.deepEqual(shown({ chosen: [] }), ["デザイン", "画面や要素を選ぶと、ここに設定が出ます。"]);
});

test("右の欄は、原本を出している間、何を選んでいても、一番下に「原本を削除」を出す", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["text"]);
  const markup = (props: object) => renderToStaticMarkup(createElement(DesignPanel, { units: 1, edits: { draft: () => ({}) }, ...props }));
  const last = (props: object) => words(markup(props)).at(-1);
  assert.deepEqual([last({ chosen, onRemove() {} }), last({ chosen: [], onRemove() {} })], ["原本を削除", "原本を削除"]);
  assert.ok(![last({ chosen }), last({ chosen: [] })].includes("原本を削除"));
  assert.match(markup({ chosen, onRemove() {} }), /<div class="settings"><button[^>]*>原本を削除/, "欄が並ぶ箱に入れないと、低いウィンドウでボタンがつぶれる");
});

test("右の欄は、置いた部品の文字の欄を「原本を編集」のすぐ下に出す。1 つなら「文字」、2 つ以上なら要素の名前を付ける。個別の文字のそばにだけ戻し方を書き、ほかの欄でも、その行の場所は空けておく。個別の文字のない非表示の文字は出さない", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["button"]);
  const text = (name: string, own: boolean, hidden = false) => ({ id: name, role: name, name, text: `${name}の\n文字`, own, hidden });
  const shown = (...texts: object[]) => {
    const markup = renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, edits: { draft: () => ({}) }, original: { name: "部品", onEdit() {} }, ownTexts: { id: "button", texts }, onDetach() {} }));
    const all = words(markup.replaceAll('<p style="visibility:hidden">空にすると、原本の文字に戻ります。', "<p>（空き）"));
    return [...all.slice(all.indexOf("原本を編集") + 1, all.indexOf("位置")), ...[...markup.matchAll(/<textarea[^>]*aria-label="([^"]*)"/g)].map(([, label]) => label)];
  };
  assert.deepEqual(shown(text("題", false)), ["文字", "題の\n文字", "（空き）", "文字の内容"]);
  assert.deepEqual(shown(text("題", true), text("説明", false)), ["題", "題の\n文字", "空にすると、原本の文字に戻ります。", "説明", "説明の\n文字", "（空き）", "題の内容", "説明の内容"]);
  assert.deepEqual(shown(text("題", false), text("隠した", false, true)), ["文字", "題の\n文字", "（空き）", "文字の内容"]);
  assert.deepEqual(shown(text("題", false), text("隠した", true, true)), ["題", "題の\n文字", "（空き）", "隠した", "隠したの\n文字", "空にすると、原本の文字に戻ります。", "題の内容", "隠したの内容"]);
  assert.deepEqual(shown(), []);
});

test("文字の欄は、空にした文字も、役割と一緒に送り、送り終わるまでの約束を返す", () => {
  const sent: string[][] = [];
  const done = Promise.resolve();
  const texts = [{ id: "a", role: "label", name: "題", text: "保存", own: true, hidden: false }];
  const [section] = InstanceTexts({ id: "button", texts, edits: {}, onText: (...one: string[]) => (sent.push(one), done) });
  const field = section.props.children.find((child: { props: { onSave?: unknown } }) => child.props.onSave);
  assert.equal(field.props.onSave(""), done);
  assert.deepEqual(sent, [["label", ""]]);
});

test("「連動を解除」を押し始めても、文字の欄から離れない。欄の行が増減してボタンが動いても、1 回で解除できる", () => {
  const did: string[] = [];
  const [button] = DetachField({ onDetach: () => did.push("解除") }).props.children;
  button.props.onMouseDown({ preventDefault: () => did.push("離れない") });
  button.props.onClick();
  assert.deepEqual(did, ["離れない", "解除"]);
});
