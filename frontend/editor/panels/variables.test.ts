import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import type { Contents, Element } from "../../render/document.ts";
import { laidOut } from "../../render/layout.ts";
import { color, element, file, layout, rectangle } from "../tools/sample.ts";
import { type Chosen, chosenOf, piecesOf } from "../tools/selection.ts";
import { MIXED } from "./values.ts";
import type { QueuedRevision } from "../../sync/editing.ts";
import { assignAll, boundOf, deletingUnused, freeAll, InUse, type Length, nameable, newVariable, numberBindingOf, pressedIn, usesOf, variablesOf } from "./variables.ts";

const tone = (name: string, light: number, dark = light) => ({ name, light: color(light), dark: color(dark) });
const amount = (name: string, light: number, dark = light) => ({ name, light, dark });
const by = (variable: string) => ({ variable });
const text = (more: object = {}) => ({ text: { text: "あ", role: "", color: { direct: color(1) }, fontSize: { direct: 16 }, font: "", lineHeight: { direct: 24 }, align: "", autoWidth: true, ...more } });

test("変数を、色と数値に分け、名前の順に並べ、同じ名前なら識別子の順にする。値は、出しているページか、選んだ要素のある所のモードの値にする", () => {
  const more = { colors: { c: tone("い", 3, 9), b: tone("あ", 2), a: tone("い", 1) }, numbers: { n: amount("余白", 8, 4) } };
  const { colors, numbers } = variablesOf(file({}, [], more));
  assert.deepEqual(colors.map(({ id, value }) => [id, value.r]), [["b", 2], ["a", 1], ["c", 3]]);
  assert.deepEqual(numbers.map(({ id, name, value }) => [id, name, value]), [["n", "余白", 8]]);
  const nested = (base: string, page: string, outer: string, inner: string) => {
    const drawn = { outer: { frame: { mode: outer }, children: ["group"] }, group: { group: {}, children: ["inner"] }, inner: { frame: { mode: inner }, children: ["shape"] }, shape: rectangle() };
    const elements = Object.fromEntries(Object.entries(drawn).map(([id, look]) => [id, element(0, 0, 9, 9, look)]));
    const document = laidOut({ ...file(elements, [], more), mode: base, pages: [{ id: "page", name: "", mode: page, children: ["outer"] }] });
    const pieces = piecesOf(document, document.pages![0]);
    const at = (id?: string) => {
      const { colors, numbers } = variablesOf(document, document.pages![0], pieces.find(({ node }) => node.id === id));
      assert.equal(colors[2]!.value.r === 9, numbers[0]!.value === 4, "色と数値のモードがそろう");
      return numbers[0]!.value === 4 ? "dark" : "light";
    };
    return [at(), at("outer"), at("group"), at("inner"), at("shape")];
  };
  for (const base of ["light", "dark"])
    for (const page of ["", "light", "dark"])
      for (const outer of ["", "light", "dark"])
        for (const inner of ["", "light", "dark"]) {
          const onPage = page || base;
          const inOuter = outer || onPage;
          const inInner = inner || inOuter;
          assert.deepEqual(nested(base, page, outer, inner), [onPage, inOuter, inOuter, inInner, inInner], `ファイル ${base}、ページ ${page}、外 ${outer}、内 ${inner}`);
        }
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

const deletion = async (document: Contents, id = "v") => {
  const removed: number[] = [];
  const remove = async (revision: number) => removed.push(revision) + revision;
  const at = await deletingUnused(async () => ({ document, revision: 7 }), id, remove)(3 as QueuedRevision).catch((error) => error);
  return { removed, at };
};

test("使っていない変数は、確かめずに、最新の番号で 1 回だけ消す。もうない変数は、何も送らず、断りも出さない", async () => {
  const unused = file({ other: element(0, 0, 1, 1, { rectangle: { ...rectangle().rectangle, fill: by("w") } }) }, ["other"], { colors: { v: tone("紺", 1), w: tone("青", 2) }, numbers: { gap: amount("余白", 8) } });
  assert.deepEqual([await deletion(unused), await deletion(unused, "gap"), await deletion(unused, "gone")], [{ removed: [7], at: 8 }, { removed: [7], at: 8 }, { removed: [], at: 7 }]);
});

test("使用中の変数は、1 つも送らずに断り、使っている数をページごとに出す。原本、ほかのページ、非表示、ロック中の要素だけが使っていても同じにする", async () => {
  const inked = { rectangle: { ...rectangle().rectangle, fill: by("v") } };
  const elements = { shown: element(0, 0, 1, 1, inked), hidden: element(0, 0, 1, 1, { ...inked, hidden: true }), locked: element(0, 0, 1, 1, { ...inked, locked: true }), root: element(0, 0, 0, 0, { group: {}, children: ["inside"] }), inside: element(0, 0, 1, 1, inked) };
  const page = (name: string, children: string[]) => ({ id: name, name, mode: "", children });
  const refused = async (...pages: ReturnType<typeof page>[]) => {
    const { removed, at } = await deletion({ ...file(elements, [], { colors: { v: tone("紺", 1) }, components: { card: [{ choice: null, root: "root" }] } }), pages });
    assert.ok(at instanceof InUse && removed.length === 0, pages[1]!.name);
    return at.refusal;
  };
  const [one, many] = [page("一覧", []), page("詳細", ["shown", "hidden"])];
  assert.deepEqual(await refused(one, many, page("部品", ["root"])), {
    title: "「紺」は使用中なので削除できません",
    reason: "先に、使っている場所を消すか、変数から外してください。",
    rows: [["詳細", "2か所"], ["部品", "1か所"]],
    places: [{ page: many, ids: ["shown", "hidden"] }, { page: page("部品", ["root"]), ids: ["inside"] }],
  });
  for (const [name, child] of [["ほかのページ", "shown"], ["非表示", "hidden"], ["ロック中", "locked"], ["原本", "root"]] as const) {
    assert.deepEqual((await refused(one, page(name, [child]))).rows, [[name, "1か所"]]);
  }
});

const chosenIn = (looks: { [id: string]: Partial<Element> }, more: Partial<Contents> = {}, mode = "") => {
  const ids = Object.keys(looks);
  const document = laidOut({ ...file({ screen: element(0, 0, 99, 99, { frame: { mode }, children: ids }), ...Object.fromEntries(ids.map((id) => [id, element(0, 0, 9, 9, looks[id])])) }, ["screen"], more) });
  return chosenOf(document, document.pages![0], piecesOf(document, document.pages![0]), ids);
};

const seeThrough = { colors: { v: { name: "", light: { ...color(7), a: 128 }, dark: { ...color(9), a: 64 } } } };

test("塗りと線の色には、どの種類の要素にも変数を割り当て、外すと、要素のある所のモードの、不透明度も含めた今の色を、直接の値に残す", () => {
  const colored = Object.entries(USES).filter(([item]) => /塗り|線|文字の色/.test(item));
  assert.equal(colored.length, 11);
  for (const [name, look] of colored) {
    const item = /の線$/.test(name) ? "strokeColor" : "fill";
    const chosen = chosenIn({ user: look }, seeThrough);
    assert.equal(boundOf(chosen, [item]), "v", name);
    assert.deepEqual(freeAll(chosen, [item]), { user: { [item]: { direct: { ...color(7), a: 128 } } } }, name);
    assert.deepEqual(freeAll(chosenIn({ user: look }, seeThrough, "dark"), [item]).user![item], { direct: { ...color(9), a: 64 } }, `${name}、ダーク`);
    assert.deepEqual(assignAll(chosen, [item], "w").user![item], by("w"), name);
  }
  assert.ok(assignAll(chosenIn({ plain: { ellipse: look({}) } }), ["strokeColor"], "w").plain!.addStroke, "線のない要素には、線も付ける");
});

test("原本の中の割り当てを外すと、違うモードの所に部品を置いていても、原本のある所のモードの値を残す", () => {
  for (const [home, away, left] of [["light", "dark", 7], ["dark", "light", 9]] as const) {
    const screen = (mode: string, child: string) => element(0, 0, 99, 99, { frame: { mode }, children: [child] });
    const elements = { home: screen(home, "root"), away: screen(away, "placed"), root: element(0, 0, 9, 9, { group: {}, children: ["inside"] }), inside: element(0, 0, 9, 9, { ellipse: look({ fill: by("v") }) }), placed: element(0, 0, 9, 9, { instance: { component: "card" } }) };
    const document = laidOut(file(elements, ["away", "home"], { colors: { v: tone("紺", 7, 9) }, components: { card: [{ choice: null, root: "root" }] } }));
    const page = document.pages![0]!;
    assert.deepEqual(freeAll(chosenOf(document, page, piecesOf(document, page), ["inside"]), ["fill"]), { inside: { fill: { direct: color(left) } } }, home);
  }
});

test("複数を選ぶと、すべてに割り当て、外すときは、それぞれの今の色を残す。割り当てがそろっていなければ、どの変数も選ばれていないと見る", () => {
  const chosen = chosenIn({ one: { ellipse: look({ fill: by("v") }) }, two: { ellipse: look({ fill: { direct: color(3) } }) }, none: { ellipse: look({}) } }, seeThrough);
  assert.equal(boundOf(chosen, ["fill"]), MIXED);
  assert.deepEqual(freeAll(chosen, ["fill"]), { one: { fill: { direct: { ...color(7), a: 128 } } }, two: { fill: { direct: color(3) } }, none: {} });
  assert.deepEqual(assignAll(chosen, ["fill"], "v"), { one: { fill: by("v") }, two: { fill: by("v") }, none: { fill: by("v") } });
  assert.equal(boundOf(chosenIn({ one: { ellipse: look({ fill: { direct: color(1), variable: null } }) }, none: { ellipse: look({}) } }), ["fill"]), undefined);
});

test("変数にできるのは、選んだ要素の色と不透明度がそろい、どれにも変数を割り当てていないときだけにする", () => {
  const filled = (...fills: (object | undefined)[]) => nameable(chosenIn(Object.fromEntries(fills.map((fill, at) => [`e${at}`, { ellipse: look({ fill }) }])), seeThrough), "fill");
  const same = { direct: { ...color(7), a: 128 } };
  assert.deepEqual(filled(same, same), { ...color(7), a: 128 });
  for (const others of [[same, { direct: color(7) }], [same, { direct: { ...color(8), a: 128 } }], [by("v")], [same, by("v")], [same, undefined], [undefined]]) assert.equal(filled(...others), undefined, JSON.stringify(others));
});

const sending = () => {
  const sent: object[] = [];
  return { sent, onChange: async (changes: object) => void sent.push(changes), onLatest: async (changesOf: (now: Chosen[]) => object, now: Chosen[] = latest) => void sent.push(changesOf(now)) };
};
let latest: Chosen[] = [];
const amounts = { numbers: { v: { name: "余白", light: 20, dark: 24 } } };
const spaced = flowing({ gap: by("v"), rowGap: by("v"), padding: { top: by("v"), right: by("v"), bottom: by("v"), left: by("v") } });

test("数値の項目には変数を割り当て、外すと今の値を直接の値に残す。まとめた余白は 4 辺に、分けた欄は 1 辺に入れ、自動配置のない要素は変えない", () => {
  const PADDINGS: Length[] = ["padTop", "padRight", "padBottom", "padLeft"];
  const cases: [Partial<Element>, Length[]][] = [
    [USES["角丸"]!, ["cornerRadius"]],
    [text({ fontSize: by("v") }), ["fontSize"]],
    [spaced, ["gap"]],
    [spaced, ["rowGap"]],
    [spaced, PADDINGS],
    ...PADDINGS.map((side): [Partial<Element>, Length[]] => [spaced, [side]]),
  ];
  const { numbers } = variablesOf(file({}, [], amounts));
  for (const [look, items] of cases) {
    const chosen = chosenIn({ user: look }, amounts);
    latest = chosenIn({ user: look }, amounts, "dark");
    const { sent, ...on } = sending();
    const { bound, onChoose } = numberBindingOf(chosen, items, numbers, on)!;
    onChoose("w");
    onChoose("");
    assert.equal(bound, "v", items.join());
    const all = (value: object) => ({ user: Object.fromEntries(items.map((item) => [item, value])) });
    assert.deepEqual(sent, [all(by("w")), all({ direct: 24 })], items.join());
  }
  const { sent, ...on } = sending();
  numberBindingOf(chosenIn({ user: spaced, bare: { frame: { mode: "" } } }, amounts), ["gap"], numbers, on)!.onChoose("w");
  assert.deepEqual(sent, [{ user: { gap: by("w") } }]);
  assert.equal(numberBindingOf(chosenIn({ user: flowing({ padding: { ...spaced.frame!.layout!.padding, left: { direct: 20 } } }) }, amounts), PADDINGS, numbers, on)!.bound, MIXED);
});

test("値が 0 の変数を外すと、0 を直接の値に残す", () => {
  const none = { v: { name: "", light: 0, dark: 0 } };
  const chosen = chosenIn({ user: spaced, round: USES["角丸"]! }, { numbers: none });
  const PADDINGS: Length[] = ["padTop", "padRight", "padBottom", "padLeft"];
  for (const item of ["gap", "rowGap", ...PADDINGS] as Length[]) assert.deepEqual(freeAll(chosen, [item]), { user: { [item]: { direct: 0 } }, round: {} }, item);
  assert.deepEqual(freeAll(chosen, ["cornerRadius"]), { user: {}, round: { cornerRadius: { direct: 0 } } });
});

test("範囲の外の値になる数値の変数は、理由を添えて選べなくする。外す行は、割り当てているときだけ、一番上に出す", () => {
  const { numbers } = variablesOf(file({}, [], { numbers: { a: amount("1", 8), b: amount("2", 0), c: amount("3", -3), d: amount("4", 5, -1), e: amount("5", -2, 5), f: amount("6", 0.5) } }));
  const of = (look: Partial<Element>, item: Length) => numberBindingOf(chosenIn({ user: look }, { numbers: { v: amount("", 20) } }), [item], numbers, sending())!.options;
  const refused = (look: Partial<Element>, item: Length) => of(look, item).flatMap(({ name, note, disabled }) => (disabled ? [`${name} ${note}`] : []));
  assert.deepEqual(refused(rectangle(), "cornerRadius"), ["3 ライトの-3は使えません", "4 ダークの-1は使えません", "5 ライトの-2は使えません"]);
  assert.deepEqual(refused(spaced, "gap"), ["3 ライトの-3は使えません", "4 ダークの-1は使えません", "5 ライトの-2は使えません"]);
  assert.deepEqual(refused(text(), "fontSize"), ["2 ライトの0は使えません", "3 ライトの-3は使えません", "4 ダークの-1は使えません", "5 ライトの-2は使えません"]);
  assert.deepEqual(of(rectangle(), "cornerRadius").map(({ name }) => name), ["1", "2", "3", "4", "5", "6"]);
  assert.deepEqual(of(rectangle(), "cornerRadius")[0], { value: "a", name: "1", note: "8" });
  assert.deepEqual(of(USES["角丸"]!, "cornerRadius").map(({ name }) => name), ["変数から外す（今の値を残す）", "1", "2", "3", "4", "5", "6"]);
});

const editorLines = (wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8").split("\n").map((line) => line.trim()).filter((line) => wanted.test(line));

test("編集画面は、「変数」のタブに一覧を出し、押すか足した変数を、要素の選択を外して右の欄に出す。文字に使えない数は、送る前に断る", () => {
  assert.deepEqual(editorLines(/[vV]ariable(s|List|Fields)?\b/).filter((line) => !/^(import|createVariable|changeVariable|deleteVariable)\b|assignAll|^name: |^variables=|[dD]eletingVariable/.test(line)), [
    "const NO_VARIABLES: Variables = { colors: [], numbers: [] };",
    'const [listing, setListing] = useState<"layers" | "components" | "variables">("layers");',
    "const [pressedVariable, setPressedVariable] = useState<string>();",
    "const variables = useMemo(() => (file ? variablesOf(file.document, page) : NO_VARIABLES), [file, page]);",
    'const variable = listing === "variables" ? pressedIn(variables, pressedVariable, selected) : undefined;',
    "const showVariable = (id: string) => {",
    "setPressedVariable(id);",
    "const addVariable = (kind: keyof Variables) => {",
    "showVariable(id);",
    "change(onLatest(source.load, ({ document, revision }) => createVariable(fileId, revision, newVariable(document, id, kind), {}))).catch(ignore);",
    "const editVariable = (id: string, to: Parameters<typeof changeVariable>[3]) =>",
    "for (const number of Object.values(to.number ?? {})) await fitVariable(await loadEngine(), document, id, number);",
    "return changeVariable(fileId, revision, id, to);",
    '<button type="button" aria-pressed={listing === "variables"} onClick={() => setListing("variables")}>',
    '{listing === "variables" && file && <VariableList {...variables} shown={variable?.id} onShow={showVariable} onAdd={addVariable} />}',
    "variable={",
    "variable && (",
    "<VariableFields key={variable.id} variable={variable} places={usesOf(file!.document, variable.id)} edits={edits} onChange={(to) => editVariable(variable.id, to)} onSee={showIn} onDelete={() => askDeletion(variable.id)} />",
  ]);
});

test("編集画面は、右の欄で選ぶ変数の値を、選んだ最初の要素のある所のモードで出す", () => {
  assert.deepEqual(editorLines(/\bfirst\b|\boffered\b/), [
    "const first = pieces.find(({ node }) => node.id === chosenElements[0]?.id);",
    "const offered = useMemo(() => (file ? variablesOf(file.document, page, first) : NO_VARIABLES), [file, page, first]);",
    "variables={offered}",
  ]);
});

test("delete では、右の欄に変数が出ていても、その変数を消さない", () => {
  const editor = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  const editSelected = editor.match(/const editSelected = [\s\S]*?\n  };\n/)![0];
  const did: string[] = [];
  const known = {
    file: {}, document: {}, drawnPath: {}, pen: undefined, layers: {}, selected: [], variable: { id: "v" },
    elementCommand: (command: string) => command, commanded: () => undefined, targetsIn: () => [],
    act: () => did.push("要素"), askDeletion: () => did.push("変数"),
  };
  const press = new Function(...Object.keys(known), `${stripTypeScriptTypes(editSelected)} return editSelected;`)(...Object.values(known));
  assert.deepEqual([press("delete"), did], [false, []]);
});

test("編集画面は、「変数を削除」で、使用中かを最新の文書で確かめてから、削除してよいかを聞き、「変数を削除」でもう一度確かめて消す。使用中なら知らせる", () => {
  const editor = readFileSync(join(import.meta.dirname, "../EditorScreen.tsx"), "utf8");
  assert.deepEqual(editorLines(/unlessUsed|askDeletion = |[dD]eletingVariable|instanceof InUse|const asking/), [
    "const deletingVariable = [...variables.colors, ...variables.numbers].find(({ id }) => id === deletingId);",
    "if (deletingId && !deleting && !deletingVariable) setDeleting(undefined);",
    "const refusal = error instanceof InUse ? error.refusal : error instanceof Unfit ? { ...failure, reason: error.message } : failure;",
    "const unlessUsed = (id: string, remove: Send) => change(deletingUnused(source.load, id, remove)).catch(ignore);",
    "const askDeletion = (id: string) =>",
    "unlessUsed(id, async (revision) => {",
    "const asking = !!deletingId || !!refused;",
    "{deletingVariable && (",
    '{...deletion("変数", deletingVariable.name)}',
    "run={() => unlessUsed(deletingVariable.id, (revision) => deleteVariable(fileId, revision, deletingVariable.id))}",
  ]);
  assert.match(editor, /askDeletion = .*\n.*\n      setDeleting\(id\);\n      return revision;\n/);
});

test("編集画面は、変数から外すときと、色を変数にするときに、画面に出ている古い値ではなく、最新の文書の値と、名前を入れる前に選んだ要素を使う", () => {
  const lines = editorLines(/./);
  const from = (start: string, count: number) => lines.slice(lines.indexOf(start), lines.indexOf(start) + count);
  assert.deepEqual(from("const changeLatest = (changesOf: (now: Chosen[]) => Changes) =>", 8), [
    "const changeLatest = (changesOf: (now: Chosen[]) => Changes) =>",
    "change(async (revision) => {",
    "const changesIn = (document: LaidOut) => {",
    "const on = pageOf(document, page?.id);",
    "return changesOf(chosenOf(document, on, piecesOf(document, on), selected));",
    "};",
    "return saveChanges(await loadEngine(), queuedLoad(source.load, revision), changesIn, sendChanges);",
    "});",
  ]);
  assert.deepEqual(from("const nameColor = (item: Bindable, color: Color) =>", 12), [
    "const nameColor = (item: Bindable, color: Color) =>",
    "onNaming({",
    'title: "色を変数にする",',
    'action: "作る",',
    'name: newVariable(file!.document, "", "colors").name,',
    'failed: "変数を作れませんでした。",',
    "save: (name) => {",
    "const id = crypto.randomUUID();",
    "return edits.edit((revision) => createVariable(fileId, revision, { id, name, color }, assignAll(chosenElements, [item], id)));",
    "},",
    "});",
    "const write = (writing: Writing) =>",
  ]);
  assert.deepEqual(editorLines(/^on(Latest|Name)=/), ["onLatest={changeLatest}", "onName={nameColor}"]);
});
