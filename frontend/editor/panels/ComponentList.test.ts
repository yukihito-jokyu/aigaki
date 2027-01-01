import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

const { AxisFields, DetachField, InstanceTexts, VariantField } = await vite.ssrLoadModule("/editor/panels/InstanceFields.tsx");

test("部品の一覧には、名前と使っている数、置き方、原本の見方を出し、選んだ原本に印を付ける。部品がなければ、登録の仕方を書く", () => {
  const listed = (components: object[]) => renderToStaticMarkup(createElement(ComponentList, { components, selected: ["root"] }));
  const markup = listed([{ id: "a", name: "ボタン", places: 8, originals: [{ root: "first" }, { root: "root" }] }, { id: "b", name: "バッジ", places: 0, originals: [{ root: "other" }] }]);
  assert.deepEqual(words(markup), ["共通部品", "ボタン", "8か所", "バッジ", "未使用", "ドラッグすると、画面に置けます。押すと、原本を表示します。"]);
  assert.deepEqual([...markup.matchAll(/<button[^>]*aria-current="(\w+)"/g)].map(([, current]) => current), ["true", "false"]);
  assert.deepEqual(words(listed([])), ["共通部品", "グループを右クリックして、「共通部品に登録」を選ぶと、ここに並びます。"]);
});

test("右の欄は、原本か、その中を選ぶと、一番上に、部品の名前と、変わる所の数を出す", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["shape"]);
  const shown = (edited?: object) => words(renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, edited }))).slice(2, 5);
  assert.deepEqual(shown({ name: "ボタン", places: 8 }), ["ボタンの原本", "変えると、使っている8か所に反映されます。", "名前"]);
  assert.deepEqual(shown({ name: "ボタン", places: 0 }), ["ボタンの原本", "まだ、どこにも置いていません。", "名前"]);
  assert.equal(shown()[0], "名前");
});

test("右の欄は、ロック中か非表示の原本を選ぶと、部品の名前と、変わる所の数だけを出す", () => {
  const markup = renderToStaticMarkup(createElement(DesignPanel, { chosen: [], units: 0, edits: { draft: () => ({}) }, edited: { name: "ボタン", places: 8 } }));
  assert.deepEqual(words(markup), ["デザイン", "プロトタイプ", "ボタンの原本", "変えると、使っている8か所に反映されます。"]);
  assert.doesNotMatch(markup.slice(markup.indexOf("</div>")), /<(?:input|button|textarea|select)/);
});

test("右の欄は、置いた部品を選ぶと「原本を見る」と「連動を解除」を出し、解除するとどうなるかを書く", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["button"]);
  const shown = (props: object) => words(renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, ...props })));
  const linked = shown({ original: { name: "ボタンの部品", onShow() {} }, onDetach() {} });
  assert.deepEqual([linked.slice(2, 5), linked.slice(-2)], [["名前", "ボタンの部品", "原本を見る"], ["連動を解除", "解除すると、原本を変えても変わりません。"]]);
  assert.deepEqual(shown({}).filter((text) => linked.slice(3, 5).includes(text) || linked.slice(-2).includes(text)), []);
  assert.deepEqual(shown({ chosen: [], original: { name: "ボタンの部品", onShow() {} }, onDetach() {} }), ["デザイン", "プロトタイプ", "ボタンの部品", "原本を見る", "連動を解除", "解除すると、原本を変えても変わりません。"], "中身が見えない部品だけを選んだとき");
  assert.deepEqual(shown({ chosen: [], onDetach() {}, ownTexts: { id: "button", texts: [{ id: "a", role: "a", name: "題", text: "見えない", own: true, hidden: true }] } }).slice(2, 5), ["文字", "見えない", "空にすると、原本の文字に戻ります。"], "中身が見えない部品の個別の文字");
  assert.deepEqual(shown({ chosen: [] }), ["デザイン", "プロトタイプ", "画面や要素を選ぶと、ここに設定が出ます。"]);
});

test("右の欄は、置いた部品の文字の欄を「原本を見る」のすぐ下に出す。1 つなら「文字」、2 つ以上なら要素の名前を付ける。個別の文字のそばにだけ戻し方を書き、ほかの欄でも、その行の場所は空けておく。個別の文字のない非表示の文字は出さない", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["button"]);
  const text = (name: string, own: boolean, hidden = false) => ({ id: name, role: name, name, text: `${name}の\n文字`, own, hidden });
  const shown = (...texts: object[]) => {
    const markup = renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, original: { name: "部品", onShow() {} }, ownTexts: { id: "button", texts }, onDetach() {} }));
    const all = words(markup.replaceAll('<p style="visibility:hidden">空にすると、原本の文字に戻ります。', "<p>（空き）"));
    return [...all.slice(all.indexOf("原本を見る") + 1, all.indexOf("位置")), ...[...markup.matchAll(/<textarea[^>]*aria-label="([^"]*)"/g)].map(([, label]) => label)];
  };
  assert.deepEqual(shown(text("題", false)), ["文字", "題の\n文字", "（空き）", "文字の内容"]);
  assert.deepEqual(shown(text("題", true), text("説明", false)), ["題", "題の\n文字", "空にすると、原本の文字に戻ります。", "説明", "説明の\n文字", "（空き）", "題の内容", "説明の内容"]);
  assert.deepEqual(shown(text("題", false), text("隠した", false, true)), ["文字", "題の\n文字", "（空き）", "文字の内容"]);
  assert.deepEqual(shown(text("題", false), text("隠した", true, true)), ["題", "題の\n文字", "（空き）", "隠した", "隠したの\n文字", "空にすると、原本の文字に戻ります。", "題の内容", "隠したの内容"]);
  assert.deepEqual(shown(), []);
});

test("右の欄は、原本を 1 つ選ぶと「選べる項目」を出し、項目ごとに、項目の名前、その原本の選択肢、「＋」を並べる。項目がなければ、見出しと「＋」だけを出す", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["shape"]);
  const shown = (axes?: object[]) => {
    const markup = renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, edited: { name: "ボタン（無効・小）", places: 1 }, axes: axes && { axes } }));
    const section = markup.slice(markup.indexOf("反映されます。"), markup.indexOf("<span>名前</span>"));
    return [...section.matchAll(/<h2>([^<]*)|<span>([^<]*)<\/span><input[^>]*value="([^"]*)"|<button[^>]*aria-label="([^"]*)"/g)].map(([, ...found]) => found.filter((one) => one !== undefined).join("="));
  };
  assert.deepEqual(shown([{ name: "状態", option: "無効" }, { name: "大きさ", option: "小" }]), ["選べる項目", "項目を足す", "項目=状態", "選択肢=無効", "状態の選択肢を足す", "項目=大きさ", "選択肢=小", "大きさの選択肢を足す"]);
  assert.deepEqual([shown([]), shown()], [["選べる項目", "項目を足す"], []]);
});

test("項目の欄は、空にしても送り、選択肢の欄は、空にすると送らない。どちらも、何番目の項目かを付け、送り終わるまでの約束を返す", () => {
  const sent: unknown[][] = [];
  const done = Promise.resolve();
  const add = (what: string) => (...one: unknown[]) => (sent.push([what, ...one]), done);
  const section = AxisFields({ axes: [{ name: "状態", option: "無効" }, { name: "大きさ", option: "小" }], edits: {}, onAxis: add("足す"), onAxisName: add("項目"), onOption: add("選択肢"), onAdd: add("＋") });
  const [axis, option, button] = section.props.children[1][1].props.children;
  assert.deepEqual([axis.props.read(""), option.props.read(" 　"), option.props.read("大")], ["", undefined, "大"]);
  assert.deepEqual([axis.props.onSave(""), option.props.onSave("大")], [done, done]);
  button.props.onClick();
  section.props.children[0].props.children[1].props.onClick();
  assert.deepEqual(sent, [["項目", 1, ""], ["選択肢", 1, "大"], ["＋", 1], ["足す"]]);
});

test("項目の数が変わると、項目と選択肢の欄を作り直し、打っていた欄を、別の項目の欄に替えない。名前が変わっただけなら、作り直さない", () => {
  const keysOf = (...names: string[]) => AxisFields({ axes: names.map((name) => ({ name, option: "中" })), edits: {} }).props.children[1].map(({ key }: { key: string }) => key);
  const both = keysOf("状態", "大きさ");
  assert.equal(both.includes(keysOf("大きさ")[0]), false);
  assert.deepEqual(keysOf("見た目", "大きさ"), both);
});

test("組み合わせの欄は、入りきらなければ、見出しから先に縮める。カーソルを重ねると、見出しも、選んだ組み合わせも、全部を出す", () => {
  const options = [{ value: "on", name: "主役・通常" }, { value: "off", name: "控えめ・無効" }];
  const titleOf = (value: string) => renderToStaticMarkup(createElement(VariantField, { label: "種類・状態", value, options, onChoose() {} })).match(/^<section class="variant"><button[^>]*title="([^"]*)"/)?.[1];
  assert.deepEqual([titleOf("on"), titleOf("off")], ["種類・状態\n主役・通常", "種類・状態\n控えめ・無効"]);
  const css = readFileSync(join(import.meta.dirname, "../../app.css"), "utf8");
  assert.ok(css.includes(".variant .field > span:first-child {\n  flex: 0 99999 auto;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.variant .field .chosen {\n  flex: 1 1 auto;\n}"));
});

test("右の欄は、組み合わせの一覧を「原本を見る」のすぐ下、文字の欄の上に出す。中身が見えない部品を選んだときも出す", () => {
  const document = laidOut(everyKind());
  const [page] = document.pages!;
  const chosen = chosenOf(document, page, piecesOf(document, page), ["button"]);
  const variants = { label: "状態", value: "off", options: [{ value: "on", name: "通常" }, { value: "off", name: "無効" }], onChoose() {} };
  const ownTexts = { id: "button", texts: [{ id: "a", role: "a", name: "題", text: "保存", own: true, hidden: false }] };
  const shown = (props: object) => {
    const all = words(renderToStaticMarkup(createElement(DesignPanel, { chosen, units: 1, variables: { colors: [], numbers: [] }, edits: { draft: () => ({}) }, original: { name: "部品", onShow() {} }, ownTexts, onDetach() {}, ...props })));
    return all.slice(all.indexOf("部品"), all.indexOf("保存") + 1);
  };
  const [with2, without] = [["部品", "原本を見る", "状態", "無効", "文字", "保存"], ["部品", "原本を見る", "文字", "保存"]];
  assert.deepEqual([shown({ variants }), shown({ variants, chosen: [] }), shown({})], [with2, with2, without]);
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
