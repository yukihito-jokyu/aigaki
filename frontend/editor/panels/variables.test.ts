import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { color, element, file, layout, rectangle } from "../tools/sample.ts";
import { newVariable, pressedIn, usesOf, variablesOf } from "./variables.ts";

const tone = (name: string, light: number, dark = light) => ({ name, light: color(light), dark: color(dark) });
const amount = (name: string, light: number, dark = light) => ({ name, light, dark });
const by = (variable: string) => ({ variable });
const text = (more: object = {}) => ({ text: { text: "あ", role: "", color: { direct: color(1) }, fontSize: { direct: 16 }, font: "", lineHeight: { direct: 24 }, align: "", autoWidth: true, ...more } });

test("変数を、色と数値に分け、名前の順に並べ、同じ名前なら識別子の順にする。値は、ファイルのモードの値にする", () => {
  const more = { colors: { c: tone("い", 3, 9), b: tone("あ", 2), a: tone("い", 1) }, numbers: { n: amount("余白", 8, 4) } };
  const { colors, numbers } = variablesOf(file({}, [], more));
  assert.deepEqual(colors.map(({ id, value }) => [id, value.r]), [["b", 2], ["a", 1], ["c", 3]]);
  assert.deepEqual(numbers.map(({ id, name, value }) => [id, name, value]), [["n", "余白", 8]]);
  const dark = variablesOf({ ...file({}, [], more), mode: "dark" });
  assert.deepEqual([dark.colors[2]!.value.r, dark.numbers[0]!.value], [9, 4]);
  assert.deepEqual(variablesOf(file({}, [], { colors: null, numbers: null })), { colors: [], numbers: [] });
});

test("新しい変数は、種類ごとに空いている最も小さい番号の名前にし、色は灰色、数値は 16 から始める", () => {
  const document = file({}, [], { colors: { a: tone("色1", 1), b: tone("色3", 1) }, numbers: { n: amount("色2", 1) } });
  assert.deepEqual(newVariable(document, "x", "colors"), { id: "x", name: "色2", color: { r: 217, g: 217, b: 217, a: 255 } });
  assert.deepEqual(newVariable(document, "x", "numbers"), { id: "x", name: "数値1", number: 16 });
});

test("最後に押した変数は、要素を選んでいる間と、なくなった後は出さない", () => {
  const variables = variablesOf(file({}, [], { colors: { a: tone("紺", 1) }, numbers: { n: amount("余白", 8) } }));
  assert.deepEqual([pressedIn(variables, "a", [])?.name, pressedIn(variables, "n", [])?.name], ["紺", "余白"]);
  assert.deepEqual([pressedIn(variables, "a", ["shape"]), pressedIn(variables, "gone", []), pressedIn(variables, undefined, [])], [undefined, undefined, undefined]);
});

const flowing = (more: object): Partial<Element> => ({ frame: { mode: "", layout: { ...layout("vertical", [0, 0, 0, 0], 0), ...more } } });
const paddings = (side: string) => flowing({ padding: { ...layout("vertical", [0, 0, 0, 0], 0).padding, [side]: by("v") } });
const look = (more: object) => ({ opacity: 100, ...more });
const inked = { stroke: { color: by("v"), width: 1 } };
const shape = { points: [], closed: true };

const USES: { [item: string]: Partial<Element> } = {
  "フレームの塗り": { frame: { mode: "", fill: by("v") } },
  "長方形の塗り": { rectangle: { ...rectangle().rectangle, fill: by("v") } },
  "楕円の塗り": { ellipse: look({ fill: by("v") }) },
  "多角形の塗り": { polygon: { ...look({ fill: by("v") }), sides: 3 } },
  "パスの塗り": { path: { ...look({ fill: by("v") }), ...shape } },
  "長方形の線": { rectangle: { ...rectangle().rectangle, ...inked } },
  "楕円の線": { ellipse: look(inked) },
  "多角形の線": { polygon: { ...look(inked), sides: 3 } },
  "パスの線": { path: { ...look(inked), ...shape } },
  "直線の線": { line: { ...look(inked), ...inked, rising: false } },
  "文字の色": text({ color: by("v") }),
  "角丸": { rectangle: { ...rectangle().rectangle, cornerRadius: by("v") } },
  "文字の大きさ": text({ fontSize: by("v") }),
  "文字の行間": text({ lineHeight: by("v") }),
  "間隔": flowing({ gap: by("v") }),
  "グリッドの行間": flowing({ rowGap: by("v") }),
  "上の余白": paddings("top"),
  "右の余白": paddings("right"),
  "下の余白": paddings("bottom"),
  "左の余白": paddings("left"),
};

test("使っている場所は、変数を使えるどの項目でも数える", () => {
  for (const [item, look] of Object.entries(USES)) {
    const document = file({ user: element(0, 0, 1, 1, look), other: element(0, 0, 1, 1, rectangle()) }, ["user", "other"]);
    assert.deepEqual(usesOf(document, "v").map(({ ids }) => ids), [["user"]], item);
    assert.deepEqual(usesOf(document, "w"), [], item);
  }
});

test("使っている場所は、ページの順に、要素ごとに 1 回だけ数える。非表示、ロック中、フレームとグループの中、原本の中も数え、置いた部品は数えない", () => {
  const both = { rectangle: { ...rectangle().rectangle, fill: by("v"), ...inked } };
  const elements = {
    screen: element(0, 0, 9, 9, { frame: { mode: "", fill: by("v") }, children: ["deep"] }),
    deep: element(0, 0, 1, 1, both),
    hidden: element(0, 0, 1, 1, { ...both, hidden: true }),
    locked: element(0, 0, 1, 1, { ...both, locked: true }),
    root: element(0, 0, 0, 0, { group: {}, children: ["inside"] }),
    inside: element(0, 0, 1, 1, both),
    placed: element(0, 0, 0, 0, { instance: { component: "card", choice: null, texts: null } }),
  };
  const document: Contents = {
    ...file(elements, [], { components: { card: [{ choice: null, root: "root" }] } }),
    pages: [{ id: "one", name: "一覧", mode: "", children: ["placed"] }, { id: "two", name: "詳細", mode: "", children: ["screen", "hidden", "locked", "placed"] }, { id: "three", name: "原本", mode: "", children: ["root"] }],
  };
  assert.deepEqual(usesOf(document, "v").map(({ page, ids }) => [page.name, ids]), [["詳細", ["screen", "deep", "hidden", "locked"]], ["原本", ["inside"]]]);
});

const editorLines = (wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim()).filter((line) => wanted.test(line));

test("編集画面は、「変数」のタブに一覧を出し、押すか足した変数を、要素の選択を外して右の欄に出す。文字に使えない数は、送る前に断る", () => {
  assert.deepEqual(editorLines(/[vV]ariable(s|List|Fields)?\b/).filter((line) => !/^(import|createVariable|changeVariable)\b/.test(line)), [
    'const [listing, setListing] = useState<"layers" | "components" | "variables">("layers");',
    "const [pressedVariable, setPressedVariable] = useState<string>();",
    "const variables = useMemo(() => (file ? variablesOf(file.document) : { colors: [], numbers: [] }), [file]);",
    'const variable = listing === "variables" ? pressedIn(variables, pressedVariable, selected) : undefined;',
    "const showVariable = (id: string) => {",
    "setPressedVariable(id);",
    "const addVariable = (kind: keyof Variables) => {",
    "showVariable(id);",
    "change(onLatest(source.load, ({ document, revision }) => createVariable(fileId, revision, newVariable(document, id, kind), {}))).catch(ignore);",
    "const editVariable = (id: string, to: Parameters<typeof changeVariable>[3]) =>",
    'if (typeof to.number === "number") await fitVariable(await loadEngine(), document, id, to.number);',
    "return changeVariable(fileId, revision, id, to);",
    '<button type="button" aria-pressed={listing === "variables"} onClick={() => setListing("variables")}>',
    '{listing === "variables" && file && <VariableList {...variables} shown={variable?.id} onShow={showVariable} onAdd={addVariable} />}',
    "variable={",
    "variable && (",
    "<VariableFields key={variable.id} variable={variable} places={usesOf(file!.document, variable.id)} edits={edits} onChange={(to) => editVariable(variable.id, to)} onSee={showIn} />",
  ]);
});
