import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import CanvasKitInit from "canvaskit-wasm";
import { createFonts, FALLBACK, type Read } from "./fonts.ts";

const CK = await CanvasKitInit();
const bundled = new Uint8Array(readFileSync(join(import.meta.dirname, "../fonts/NotoSansJP-Regular.otf"))).buffer;
const EMOJI = "AppleColorEmoji";

const startingWith = (head: number) => {
  const data = bundled.slice(0);
  new DataView(data).setUint32(0, head);
  return data;
};
const open = (read: Read, most?: number) => createFonts(CK, bundled, read, most);
const fontsOf = async (read: Read, font = "Sample", most?: number) => {
  const fonts = open(read, most);
  await fonts.prepare([{ text: "文字", font }]);
  return fonts.runsOf({ text: "文字", font })[0]!.fonts;
};

test("Mac の書体は、読み込むまでは同梱の書体で、読み込んだ後はその書体で描く", async () => {
  const fonts = open(async () => bundled);
  const drawn = () => fonts.runsOf({ text: "文字", font: "Sample" });
  assert.deepEqual(drawn(), [{ text: "文字", fonts: [FALLBACK] }]);
  assert.equal(await fonts.prepare([{ text: "文字", font: "Sample" }]), true, "届いたことを知らせる");
  assert.deepEqual(drawn(), [{ text: "文字", fonts: ["Sample", FALLBACK] }]);
  assert.equal(await fonts.prepare([{ text: "文字", font: "Sample" }]), false, "2 回目は新しく届かない");
});

test("OpenType と TrueType だけを CanvasKit に渡し、WOFF と WOFF2、短いデータは渡さない", async () => {
  const passed: number[] = [];
  const spy = {
    TypefaceFontProvider: { Make: () => ({ registerFont() {} }) },
    Typeface: {
      MakeTypefaceFromData(data: ArrayBuffer) {
        passed.push(new DataView(data).getUint32(0));
        return { delete() {} };
      },
    },
  } as unknown as typeof CK;
  const fonts = createFonts(spy, bundled, async (name) => (name === "短い" ? bundled.slice(0, 3) : startingWith(Number(name))));
  const kinds = { TrueType: 0x00010000, OpenType: 0x4f54544f, true: 0x74727565, WOFF: 0x774f4646, WOFF2: 0x774f4632, 集まり: 0x74746366 };
  await fonts.prepare([...Object.values(kinds).map(String), "短い"].map((font) => ({ text: "", font })));
  assert.deepEqual(passed.slice(1), [kinds.TrueType, kinds.OpenType, kinds.true]);
});

test("ない書体、読み込めない書体、壊れた書体の文字は、同梱の書体で描く", async () => {
  const broken: Record<string, Read> = {
    ない: async () => undefined,
    読み込めない: async () => Promise.reject(new Error("読み込めない")),
    壊れた: async () => bundled.slice(0, 64),
  };
  for (const [kind, read] of Object.entries(broken)) assert.deepEqual(await fontsOf(read), [FALLBACK], kind);
});

test("読み込んだ書体の合計が上限を超えるなら、同梱の書体で描く", async () => {
  assert.deepEqual(await fontsOf(async () => bundled, "Sample", bundled.byteLength * 2), ["Sample", FALLBACK]);
  assert.deepEqual(await fontsOf(async () => bundled, "Sample", bundled.byteLength * 2 - 1), [FALLBACK]);
});

test("読み込みに失敗した書体は、次に使うときに読み直す", async () => {
  let fails = true;
  const fonts = open(async () => (fails ? Promise.reject(new Error("読み込めない")) : bundled));
  await fonts.prepare([{ text: "文字", font: "Sample" }]);
  assert.deepEqual([fonts.has("Sample"), fonts.has("")], [false, true]);
  fails = false;
  await fonts.prepare([{ text: "文字", font: "Sample" }]);
  assert.equal(fonts.has("Sample"), true);
});

test("Mac にない書体と、上限を超えた書体は、読み直さない", async () => {
  const read: string[] = [];
  const fonts = open(async (name) => {
    read.push(name);
    return name === "Missing" ? undefined : bundled;
  }, bundled.byteLength);
  for (let i = 0; i < 2; i++) await fonts.prepare(["Missing", "Large"].map((font) => ({ text: "文字", font })));
  assert.deepEqual(read, ["Missing", "Large"]);
});

test("Mac にない書体は、名前だけで見分ける。読み込みに失敗した書体と、上限を超えた書体は、ないとは言わない", async () => {
  const asked: string[][] = [];
  const read: string[] = [];
  const onMac = ["Fails", "Large", "Unread"];
  const find = async (names: string[]) => {
    asked.push(names);
    return names.filter((name) => onMac.includes(name));
  };
  const fonts = open(async (name) => {
    read.push(name);
    if (name === "Fails") throw new Error("読み込めない");
    return onMac.includes(name) ? bundled : undefined;
  }, bundled.byteLength);
  await fonts.prepare(["Fails", "Large", "Gone"].map((font) => ({ text: "文字", font })));
  assert.deepEqual(await fonts.missing(["Unknown", "Fails", "Large", "Gone", "Unread"], find), ["Unknown", "Gone"]);
  assert.deepEqual(asked, [["Unknown", "Fails", "Large", "Unread"]], "描くときに、ないと分かった書体は尋ねない");
  assert.deepEqual(read, ["Fails", "Large", "Gone"], "知らせるために、書体のデータを読み込まない");
  onMac.push("Unknown", "Gone");
  await fonts.prepare([{ text: "文字", font: "Unknown" }]);
  assert.deepEqual([read.length, await fonts.missing(["Unknown", "Gone"], find)], [3, ["Unknown", "Gone"]], "知らせた書体は、描くときも、ないものとして扱う");
});

test("同梱の書体を名前で指定した文字は、読み込まず、Mac にない書体にも入れない", async () => {
  const read: string[] = [];
  const fonts = open(async (name) => {
    read.push(name);
    return undefined;
  });
  await fonts.prepare([{ text: "文字", font: FALLBACK }]);
  assert.deepEqual([read, await fonts.missing([FALLBACK], async () => [])], [[], []]);
});

test("Mac にない書体を調べられなければ、次に開いたときに調べ直す", async () => {
  const fonts = open(async () => undefined);
  await assert.rejects(fonts.missing(["Gone"], () => Promise.reject(new Error("読み込めない"))));
  assert.deepEqual(await fonts.missing(["Gone"], async () => []), ["Gone"]);
});

test("1 つの書体は 1 回だけ読み込む", async () => {
  const read: string[] = [];
  const fonts = open(async (name) => {
    read.push(name);
    return bundled;
  });
  const texts = [{ text: "一", font: "Sample" }, { text: "二", font: "Sample" }, { text: "三", font: "" }];
  await Promise.all([fonts.prepare(texts), fonts.prepare(texts)]);
  await fonts.prepare(texts);
  assert.deepEqual(read, ["Sample"]);
});

test("絵文字の書体は、絵文字を使った文字があるときだけ読み込む", async () => {
  const read: string[] = [];
  const fonts = open(async (name) => {
    read.push(name);
    return bundled;
  });
  for (const text of ["文字 123 #*", "©", "☎"]) await fonts.prepare([{ text, font: "" }]);
  assert.deepEqual(read, []);
  await fonts.prepare([{ text: "できた🎉", font: "" }]);
  assert.deepEqual(read, [EMOJI]);
});

test("絵文字だけを、絵文字の書体で描く", async () => {
  const fonts = open(async () => bundled);
  const plain = [FALLBACK];
  const colored = [EMOJI, FALLBACK];
  const text = "電話☎️は12時👩‍👧に🇯🇵";
  assert.deepEqual(fonts.runsOf({ text, font: "" }), [{ text, fonts: plain }], "書体が届く前");
  await fonts.prepare([{ text, font: "" }]);
  assert.deepEqual(fonts.runsOf({ text, font: "" }), [
    { text: "電話", fonts: plain },
    { text: "☎️", fonts: colored },
    { text: "は12時", fonts: plain },
    { text: "👩‍👧", fonts: colored },
    { text: "に", fonts: plain },
    { text: "🇯🇵", fonts: colored },
  ]);
});
