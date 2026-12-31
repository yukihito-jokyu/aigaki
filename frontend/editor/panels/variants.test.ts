import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { element, file, words } from "../tools/sample.ts";
import { Unfit } from "../tools/texts.ts";
import { componentsOf, editedIn, Loses, lossesOf, originalInUse, textInUse, textsOf } from "./components.ts";
import { layersOf } from "./layers.ts";
import { MIXED } from "./values.ts";
import { axesOf, choicesOf, chosenFor, hoveredFor, hoversOf, newChoice, withAxis, withAxisNamed, withOptionNamed } from "./variants.ts";

const placed = (component: string, choice: string[] | null = null, texts: { [role: string]: string } | null = null) => element(0, 0, 0, 0, { name: "置いた部品", instance: { component, choice, texts } });
const original = (name: string, children: string[] = []) => element(0, 0, 0, 0, { name, group: {}, children });

const SIZED = { axes: { button: ["状態", "大きさ"] }, components: { button: [{ choice: ["通常", "中"], root: "on" }, { choice: ["無効", "中"], root: "off" }, { choice: ["無効", "小"], root: "small" }], badge: [{ choice: null, root: "mark" }] } };

const states = (more: { [id: string]: Element } = {}, rest: Partial<Contents> = {}) =>
  file(
    {
      first: placed("button", ["通常"]),
      second: placed("button", ["無効"], { title: "ログイン", note: "在庫なし" }),
      away: { ...placed("button", ["通常"], { title: "保存", note: "見えない文字" }), hidden: true },
      tag: placed("badge"),
      on: original("ボタン", ["title"]),
      title: words("題"),
      off: original("ボタン", ["flow", "note"]),
      flow: element(0, 0, 9, 9, { frame: { mode: "" }, children: ["title2"] }),
      title2: words("題", "title"),
      note: words("理由"),
      mark: original("印"),
      ...more,
    },
    [],
    {
      pages: [
        { id: "one", name: "一覧", mode: "", children: ["first", "second", "tag"] },
        { id: "two", name: "詳細", mode: "", children: ["away"] },
        { id: "parts", name: "部品", mode: "", children: ["on", "off", "mark"] },
      ],
      axes: { button: ["状態"], badge: null },
      components: { button: [{ choice: ["通常"], root: "on" }, { choice: ["無効"], root: "off" }], badge: [{ choice: null, root: "mark" }] },
      ...rest,
    },
  );

const sized = () => states({ small: original("ボタン"), first: placed("button", ["通常", "中"]), second: placed("button", ["無効", "小"]), away: placed("button", ["無効", "中"]) }, SIZED);

const refused = (run: () => unknown) => {
  try {
    return run();
  } catch (error) {
    assert.ok(error instanceof Unfit, `${error}`);
    return error.message;
  }
};

const MOVED = "この項目は、いま変わったところです。もう一度試してください。";

test("項目を足すと、部品のすべての原本が、その項目の「選択肢1」を持つ。項目の名前は、まだない一番小さい番号にする", () => {
  assert.deepEqual(withAxis(states(), "mark"), { component: "badge", axes: ["項目1"], choices: { mark: ["選択肢1"] } });
  assert.deepEqual(withAxis(states(), "off"), { component: "button", axes: ["状態", "項目1"], choices: { on: ["通常", "選択肢1"], off: ["無効", "選択肢1"] } });
  assert.deepEqual(withAxis(states({}, { axes: { button: ["項目1"] } }), "on").axes, ["項目1", "項目2"]);
});

test("項目の名前を変えても、選択肢は変わらない。ほかの項目と同じ名前も付けられる。空か空白だけにすると、その項目と選択肢をなくす。なくすと同じ組み合わせになるか、打っている間に項目が変わっていたら、断る", () => {
  const { on, off, small } = { on: ["通常", "中"], off: ["無効", "中"], small: ["無効", "小"] };
  const named = (at: number, before: string, name: string) => withAxisNamed(sized(), "off", at, before, name);
  assert.deepEqual([named(0, "状態", "見た目"), named(1, "大きさ", "サイズ"), named(1, "大きさ", "状態")], [["見た目", "大きさ"], ["状態", "サイズ"], ["状態", "状態"]].map((axes) => ({ component: "button", axes, choices: { on, off, small } })));
  for (const blank of ["", " 　"]) assert.deepEqual(withAxisNamed(states({}, { axes: { button: ["状態", "大きさ"] }, components: { button: [{ choice: on, root: "on" }, { choice: ["無効", "小"], root: "off" }] } }), "on", 0, "状態", blank), { component: "button", axes: ["大きさ"], choices: { on: ["中"], off: ["小"] } });
  assert.deepEqual(withAxisNamed(states({}, { axes: { badge: ["色"] }, components: { badge: [{ choice: ["赤"], root: "mark" }] } }), "mark", 0, "色", ""), { component: "badge", axes: [], choices: { mark: [] } });
  assert.equal(refused(() => withAxisNamed(sized(), "on", 0, "状態", "")), "この項目をなくすと、同じ組み合わせが2つになります。先に、要らない原本を消してください。");
  assert.equal(refused(() => withAxisNamed(sized(), "on", 0, "見た目", "種類")), MOVED);
  assert.equal(refused(() => withAxisNamed(states(), "on", 1, "大きさ", "")), MOVED);
});

test("選択肢の名前は、選んでいる原本だけを変え、ほかの接続が変えた名前は残す。同じ組み合わせになるか、項目が変わっていたら、断る", () => {
  assert.deepEqual(withOptionNamed(sized(), "off", 0, "状態", "停止"), { component: "button", axes: ["状態", "大きさ"], choices: { on: ["通常", "中"], off: ["停止", "中"], small: ["無効", "小"] } });
  assert.deepEqual(withOptionNamed(sized(), "small", 1, "大きさ", "中央"), { component: "button", axes: ["状態", "大きさ"], choices: { on: ["通常", "中"], off: ["無効", "中"], small: ["無効", "中央"] } });
  assert.equal(refused(() => withOptionNamed(sized(), "off", 0, "状態", "通常")), "同じ組み合わせが2つになります。別の名前にしてください。");
  assert.equal(refused(() => withOptionNamed(sized(), "off", 0, "大きさ", "停止")), MOVED);
});

test("選択肢を足すと、選んでいる原本の組み合わせのうち、その項目だけを、まだない一番小さい番号の名前にする", () => {
  assert.deepEqual([newChoice(sized(), "small", 0), newChoice(sized(), "small", 1)], [["選択肢1", "小"], ["無効", "選択肢1"]]);
  const numbered = states({}, { components: { button: [{ choice: ["選択肢1"], root: "on" }, { choice: ["選択肢3"], root: "off" }] } });
  assert.deepEqual(newChoice(numbered, "off", 0), ["選択肢2"]);
});

test("原本の項目と選択肢を、項目の順に並べる。項目がなければ、何も並べない", () => {
  assert.deepEqual([axesOf(sized(), "small"), axesOf(states(), "mark")], [[{ name: "状態", option: "無効" }, { name: "大きさ", option: "小" }], []]);
});

test("置いた部品の一覧には、登録した組み合わせだけを、足した順に並べる。違う組み合わせを一緒に選ぶと「-」にする。1 つしかないか、違う部品を選ぶと、出さない", () => {
  assert.deepEqual(choicesOf(sized(), ["second"]), { label: "状態・大きさ", value: "small", options: [{ value: "on", name: "通常・中" }, { value: "off", name: "無効・中" }, { value: "small", name: "無効・小" }] });
  assert.deepEqual([choicesOf(sized(), ["first", "second"])?.value, choicesOf(states(), ["first", "away"])?.value], [MIXED, "on"]);
  assert.deepEqual([choicesOf(states(), ["tag"]), choicesOf(states(), ["first", "tag"]), choicesOf(states(), [])], [undefined, undefined, undefined]);
});

test("組み合わせを選ぶと、その原本の、最新の名前を送る。もうなければ、断る", () => {
  assert.deepEqual(chosenFor(states(), ["first", "away"], "off"), { first: { choice: ["無効"] }, away: { choice: ["無効"] } });
  assert.deepEqual(chosenFor(states({}, { components: { button: [{ choice: ["通常"], root: "on" }, { choice: ["停止"], root: "off" }] } }), ["first"], "off"), { first: { choice: ["停止"] } });
  assert.equal(refused(() => chosenFor(states({}, { components: { button: [{ choice: ["通常"], root: "on" }] } }), ["first"], "off")), "この組み合わせは、もうありません。");
});

const hovering = (hover: string[] | null, component = "button", choice: string[] | null = ["通常"]) => element(0, 0, 0, 0, { name: "置いた部品", instance: { component, choice, texts: null, hover } });

test("ポインターを重ねたときの一覧には、先頭に「変えない」を足し、いまの組み合わせを選んでおく。違う組み合わせを一緒に選ぶと「-」にする。1 つしかないか、違う部品を選ぶと、出さない", () => {
  const document = states({ first: hovering(["無効"]), second: hovering(null), away: hovering(["無効"], "button", ["無効"]) });
  const hovers = (...ids: string[]) => hoversOf(document, ids);
  assert.deepEqual(hovers("first"), { label: "状態", value: "off", options: [{ value: "", name: "変えない" }, { value: "on", name: "通常" }, { value: "off", name: "無効" }] });
  assert.deepEqual([hovers("second")?.value, hovers("first", "away")?.value, hovers("first", "second")?.value], ["", "off", MIXED]);
  assert.deepEqual([hovers("tag"), hovers("first", "tag"), hovers()], [undefined, undefined, undefined]);
});

test("ポインターを重ねたときの組み合わせを選ぶと、その原本の、最新の名前を送り、「変えない」を選ぶと外す。もうなければ、断る", () => {
  assert.deepEqual(hoveredFor(states(), ["first", "away"], "off"), { first: { hover: ["無効"] }, away: { hover: ["無効"] } });
  assert.deepEqual(hoveredFor(states(), ["first", "away"], ""), { first: { noHover: true }, away: { noHover: true } });
  assert.equal(refused(() => hoveredFor(states({}, { components: { button: [{ choice: ["通常"], root: "on" }] } }), ["first"], "off")), "この組み合わせは、もうありません。");
});

test("使っている数と使用中の知らせに、ポインターを重ねたときだけ使う所も数える。同じ部品は 2 回数えない。直し方に、重ねたときの組み合わせを替えることを書く", () => {
  const document = states({ first: hovering(["無効"]), second: hovering(["通常"]), away: hovering(null) });
  const [button] = componentsOf(document);
  assert.deepEqual([button!.places, button!.originals.map(({ places }) => places)], [3, [3, 1]]);
  const found = (...ids: string[]) => {
    const { title, reason, rows, places } = originalInUse(document, ids) ?? {};
    return [title?.split("は使用中")[0], reason, rows, places?.flatMap(({ ids }) => ids)];
  };
  const hover = "「プロトタイプ」のタブで、ポインターを重ねたときの組み合わせを替えるか、";
  assert.deepEqual(found("off"), ["「ボタン（無効）」", `先に、使っている場所を消すか、${hover}連動を解除してください。`, [["一覧", "1か所"]], ["first"]]);
  assert.deepEqual(found("on"), ["「ボタン（通常）」", `先に、使っている場所を消すか、ほかの組み合わせに替えるか、${hover}連動を解除してください。`, [["一覧", "2か所"], ["詳細", "1か所"]], ["first", "second", "away"]]);
  assert.deepEqual(found("on", "off"), ["「ボタン（通常）」「ボタン（無効）」", `先に、使っている場所を消すか、${hover}連動を解除してください。`, [["一覧", "2か所"], ["詳細", "1か所"]], ["first", "second", "away"]]);
  assert.deepEqual(found("off", "first"), Array(4).fill(undefined));
});

test("部品の一覧は 1 行にまとめ、名前は最初の組み合わせの原本の名前、数は全部の合計にする。原本ごとにも、組み合わせを添えた名前と数を持ち、選んだ原本のものだけを求める", () => {
  const document = states({ off: original("使えないボタン", ["flow", "note"]) });
  const components = componentsOf(document);
  assert.deepEqual(components.map(({ id, name, places }) => [id, name, places]), [["button", "ボタン", 3], ["badge", "印", 1]]);
  assert.deepEqual(components[0]!.originals, [{ root: "on", name: "ボタン（通常）", places: 2 }, { root: "off", name: "使えないボタン（無効）", places: 1 }]);
  const edited = (...ids: string[]) => editedIn(components, layersOf(document, document.pages![2]), ids)?.name;
  assert.deepEqual([edited("on"), edited("off"), edited("title2", "note"), edited("mark")], ["ボタン（通常）", "使えないボタン（無効）", "使えないボタン（無効）", "印"]);
  assert.deepEqual([edited("on", "off"), edited("title", "note")], [undefined, undefined], "同じ部品でも、2 つの原本にまたがるとき");
});

test("レイヤーの一覧では、組み合わせのある原本の名前に、選択肢を「・」でつないで添える。置いた部品と、項目のない原本には添えない", () => {
  const named = (document: Contents, page: number) => [...layersOf(document, document.pages![page]).values()].map(({ id, name }) => [id, name]).filter(([id]) => document.elements![id!]!.instance || document.elements![id!]!.group);
  const document = sized();
  document.pages![2]!.children!.push("small");
  assert.deepEqual(named(document, 2), [["small", "ボタン（無効・小）"], ["mark", "印"], ["off", "ボタン（無効・中）"], ["on", "ボタン（通常・中）"]]);
  assert.deepEqual(named(document, 0).map(([, name]) => name), ["置いた部品", "置いた部品", "置いた部品"]);
});

test("使用中の知らせは、消す原本の組み合わせを使う所だけを数えて選び、組み合わせを添えた名前で呼ぶ。ほかの組み合わせが残るなら、替えることも勧める", () => {
  const found = (...ids: string[]) => {
    const { title, reason, places } = originalInUse(states(), ids) ?? {};
    return [title?.split("は使用中")[0], reason, places?.flatMap(({ ids }) => ids)];
  };
  const [change, only] = ["先に、使っている場所を消すか、ほかの組み合わせに替えるか、連動を解除してください。", "先に、使っている場所を消すか、連動を解除してください。"];
  assert.deepEqual(found("off"), ["「ボタン（無効）」", change, ["second"]]);
  assert.deepEqual(found("on"), ["「ボタン（通常）」", change, ["first", "away"]]);
  assert.deepEqual(found("on", "off"), ["「ボタン（通常）」「ボタン（無効）」", only, ["first", "second", "away"]]);
  assert.deepEqual(found("mark"), ["「印」", only, ["tag"]]);
  assert.deepEqual(found("off", "second"), [undefined, undefined, undefined]);
});

test("原本の文字を消す前に、同じ役割の文字がほかの組み合わせに残るなら確かめず、残らないなら、いまの組み合わせで見えていない個別の文字も数える", () => {
  const asked = (document: Contents, ...ids: string[]) => {
    try {
      lossesOf(document, ids);
      return false;
    } catch (error) {
      assert.ok(error instanceof Loses);
      return error.losses.texts;
    }
  };
  assert.deepEqual([asked(states(), "title"), asked(states(), "title2"), asked(states(), "flow")], [false, false, false]);
  assert.deepEqual(asked(states(), "title", "flow"), [["消える文字", "「ログイン」「保存」"], ["一覧", "1か所"], ["詳細", "1か所"]]);
  assert.deepEqual(asked(states(), "note"), [["消える文字", "「在庫なし」「見えない文字」"], ["一覧", "1か所"], ["詳細", "1か所"]]);
  const unused = states({ second: placed("button", ["通常"]) });
  assert.deepEqual(asked(unused, "off"), [["消える文字", "「見えない文字」"], ["詳細", "1か所"]]);
});

test("原本の文字を外へ動かせなかった理由は、同じ役割の文字がほかの組み合わせに残らないときだけ、個別の文字のためとする", () => {
  const document = states();
  const layers = layersOf(document, document.pages![2]);
  const reason = (...ids: string[]) => textInUse(document, layers, ids)?.reason.split("、動かそうとした")[0];
  assert.deepEqual([reason("note"), reason("title", "flow")], Array(2).fill("「一覧」のページの「置いた部品」と、ほか1か所で"));
  assert.deepEqual([reason("title"), reason("flow")], [undefined, undefined]);
});

test("組み合わせを替えると、同じ役割の文字には個別の文字が残り、ない文字の欄は出ない。元に戻すと、また出る。同じ役割の文字が 1 つの原本に 2 つあれば、両方に出る", () => {
  const document = states();
  const texts = (choice: string[]) => {
    const { instance } = document.elements!.second!;
    document.elements!.second = { ...document.elements!.second!, instance: { ...instance!, choice } };
    return textsOf(document, "second").map(({ role, text, own }) => [role, text, own]);
  };
  const off = [["title", "ログイン", true], ["note", "在庫なし", true]];
  assert.deepEqual([texts(["無効"]), texts(["通常"]), texts(["無効"])], [off, [["title", "ログイン", true]], off]);
  document.elements!.on!.children = ["title", "title2"];
  assert.deepEqual(texts(["通常"]), Array(2).fill(["title", "ログイン", true]));
});

const editorLines = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim());

test("原本の名前を変えるダイアログには、選択肢を添えない、元の名前を出す", () => {
  const at = editorLines.indexOf('case "rename": {');
  assert.deepEqual(editorLines.slice(at + 1, at + 4), [
    "const { id, element } = layers.get(ids[0]!)!;",
    "return onNaming(",
    "renaming(element.name, (name) => edits.edit((revision) => changeElements(fileId, revision, { [id]: { name } }, null))),",
  ]);
});

test("編集画面は、名前も、足す組み合わせも、替える組み合わせも、最新の文書から作って送る。項目の欄は、出していた名前を付けて送る", () => {
  const from = editorLines.indexOf("const nameIn = (namesOf: (document: Contents) => Names) =>");
  assert.deepEqual(editorLines.slice(from + 1, editorLines.indexOf("const act = (action: Action, ids: string[]) => {")), [
    "change(",
    "onLatest(source.load, ({ document, revision }) => {",
    "const { component, axes, choices } = namesOf(document);",
    "return nameVariants(fileId, revision, component, axes, choices);",
    "}),",
    ");",
    "const axesIn = (root: string) => {",
    "const axes = axesOf(file!.document, root);",
    "return {",
    "axes,",
    "onAxis: () => void nameIn((document) => withAxis(document, root)).catch(ignore),",
    "onAxisName: (at: number, name: string) => nameIn((document) => withAxisNamed(document, root, at, axes[at]!.name, name)),",
    "onOption: (at: number, option: string) => nameIn((document) => withOptionNamed(document, root, at, axes[at]!.name, option)),",
    "onAdd: (at: number) => void addVariantOf(root, at),",
    "};",
    "};",
    "const chooseVariant = (changesFor: typeof chosenFor) => (root: string) =>",
    "void change(onLatest(source.load, ({ document, revision }) => sendChanges(revision, changesFor(document, instances, root)))).catch(ignore);",
  ]);
});
