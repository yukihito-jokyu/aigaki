import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import type { Contents, Element } from "../render/document.ts";
import { createEngine } from "../render/painter.ts";
import { designed } from "./design.ts";

const font = readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"));
const CK = await CanvasKitInit();
const engineWith = (read: Parameters<typeof createEngine>[2]) => createEngine(CK, new Uint8Array(font).buffer, read);
const engine = engineWith(async () => undefined);

const px = (direct: number) => ({ direct });
const black = { direct: { r: 0, g: 0, b: 0, a: 255 } };
const go = (frame: string) => ({ frame, effect: "fade", seconds: 0.2 });
const element = (more: Partial<Element>, [x, y, width, height] = [0, 0, 0, 0]): Element => ({ name: "", x, y, width, height, hidden: false, locked: false, children: null, ...more });
const box = (width: number) => element({ rectangle: { opacity: 100, cornerRadius: px(0) } }, [0, 0, width, 50]);
const words = () => element({ text: { text: "あ", role: "label", color: black, fontSize: px(16), font: "", lineHeight: px(24), align: "", autoWidth: true } }, [0, 0, 16, 24]);
const instance = (hover: string[] | undefined, more: Partial<Element> = {}, texts = {}) => element({ instance: { component: "button", choice: ["通常"], hover, texts }, ...more });

const file = (elements: { [id: string]: Element }, roots: { [id: string]: Partial<Element> } = {}): Contents => ({
  id: "file",
  name: "",
  mode: "light",
  pages: [{ id: "page", name: "", mode: "", children: ["screen"] }],
  elements: {
    screen: element({ frame: { mode: "", layout: { direction: "horizontal", gap: px(10), rowGap: px(0), padding: { top: px(0), right: px(0), bottom: px(0), left: px(0) } } }, children: [...Object.keys(elements), "calm"] }, [0, 0, 500, 100]),
    ...elements,
    calm: element({ group: {}, children: ["plain", "said"], ...roots.calm }),
    plain: box(80),
    said: words(),
    lit: element({ group: {}, children: ["wide", "told"], ...roots.lit }),
    wide: box(200),
    told: words(),
  },
  components: { button: [{ choice: ["通常"], root: "calm" }, { choice: ["重ねた"], root: "lit" }] },
  colors: {},
  numbers: {},
});

test("ポインターを重ねた部品だけを、設定した組み合わせに替え、並んだ要素の位置も決め直す。個別の文字は、替えた組み合わせでも使う。設定のない部品と、画面の中に置いた原本は替えない", async () => {
  const { document, hovers, allHovered } = await designed(engine, file({ one: instance(["重ねた"], {}, { label: "いろは" }), two: instance(["重ねた"]), three: instance(undefined), four: instance([]) }));
  const seen = ({ elements }: Contents) => ["one", "two", "three"].map((id) => [elements![id]!.x, elements![id]!.children]);
  const [calm, lit] = [(id: string) => [`${id}/plain`, `${id}/said`], (id: string) => [`${id}/wide`, `${id}/told`]];
  assert.deepEqual([...hovers.keys()], ["one", "two"]);
  assert.deepEqual(seen(document), [[0, calm("one")], [90, calm("two")], [180, calm("three")]]);
  assert.deepEqual(seen(hovers.get("one")!()), [[0, lit("one")], [210, calm("two")], [300, calm("three")]]);
  assert.deepEqual(seen(hovers.get("two")!()), [[0, calm("one")], [90, lit("two")], [300, calm("three")]]);
  assert.deepEqual(seen(allHovered), [[0, lit("one")], [210, lit("two")], [420, calm("three")]]);
  assert.deepEqual([document, allHovered, hovers.get("one")!()].map(({ elements }) => elements!.calm!.children), Array(3).fill(["plain", "said"]));
  assert.deepEqual([hovers.get("one")!().elements!["one/told"]!.text!.text, hovers.get("two")!().elements!["two/told"]!.text!.text], ["いろは", "あ"]);
});

test("替えた部品そのものの動作は、置いた部品、替えた組み合わせの原本、ふだんの組み合わせの原本の順に、先に見つかったものを使う", async () => {
  const used = async (own: Partial<Element>, lit: Partial<Element>, calm: Partial<Element>) => {
    const { document, hovers } = await designed(engine, file({ one: instance(["重ねた"], own) }, { lit, calm }));
    return [document, hovers.get("one")!()].map(({ elements }) => elements!.one!.click?.frame);
  };
  const [own, lit, calm] = [{ click: go("own") }, { click: go("lit") }, { click: go("calm") }];
  assert.deepEqual([await used(own, lit, calm), await used({}, lit, calm), await used({}, {}, calm), await used({}, lit, {}), await used({}, {}, {})], [["own", "own"], ["calm", "lit"], ["calm", "calm"], [undefined, "lit"], [undefined, undefined]]);
});

test("替えた組み合わせだけが使う個別の文字の書体も、始める前に読み込む", async () => {
  const asked: string[] = [];
  const reading = engineWith(async (name) => {
    asked.push(name);
    return undefined;
  });
  const contents = file({ one: instance(["重ねた"], {}, { more: "😀" }) });
  contents.elements!.told!.text!.role = "more";
  await designed(reading, contents);
  assert.ok(asked.includes("AppleColorEmoji"));
});
