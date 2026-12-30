import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { placesOf } from "../tools/missing.ts";
import { color, element, file } from "../tools/sample.ts";
import { Unfit } from "../tools/texts.ts";
import type { Face } from "./faces.ts";
import { type Answer, answering, dialogOf, inFamily, replaceable, rowsOf, UNANSWERED } from "./notice.ts";

test("知らせには、使えない書体の名前、代わりの書体の名前、使っている場所の数を出す", () => {
  assert.deepEqual(rowsOf({ font: "Gone-Bold", places: 2, locked: 1 }), [
    ["使えない書体", "Gone-Bold"],
    ["代わりの書体", "Noto Sans JP（同梱）"],
    ["使っている場所", "2か所"],
  ]);
});

const open = () => {
  let answer: Answer = UNANSWERED;
  let closed = 0;
  const { leave, ...rest } = answering((next) => (answer = next));
  return { ...rest, now: () => answer, closed: () => closed, leave: () => leave(() => closed++) };
};

test("ほかのダイアログを待つ間は、どちらのダイアログも出さない。待ち終わったら、途中から続ける", async () => {
  const { now, begin, replace } = open();
  const dialogs = () => [dialogOf(now(), true), dialogOf(now(), false)];
  assert.deepEqual(dialogs(), [undefined, "telling"]);
  begin();
  assert.deepEqual(dialogs(), [undefined, "choosing"]);
  await replace(async () => {});
  assert.deepEqual(dialogs(), [undefined, "choosing"]);
});

test("選んだ書体は、知らせに戻っても、変えられなくても残る。変えられなければ、理由を出す", async () => {
  const { now, begin, choose, leave, replace } = open();
  begin();
  choose("Gone", "HiraginoSans-W3");
  choose("Other", "");
  const fonts = { Gone: "HiraginoSans-W3", Other: "" };
  leave();
  assert.deepEqual(now(), { ...UNANSWERED, fonts, failed: undefined });
  begin();
  assert.deepEqual([now().step, now().fonts], ["choosing", fonts]);

  const sent: unknown[] = [];
  const refuse = (error: Error) => replace(async (fonts) => (sent.push(fonts), Promise.reject(error)));
  await refuse(new Unfit("書体を読み込めませんでした。"));
  assert.deepEqual(now(), { step: "choosing", fonts, failed: "書体を読み込めませんでした。" });
  await refuse(new Error("読み込めない", { cause: "draft" }));
  assert.match(now().failed!, /^書体を変えられませんでした。いまの変更を、まだファイルに入れています。/);
  assert.deepEqual([now().step, now().fonts, sent], ["choosing", fonts, [fonts, fonts]]);
  leave();
  assert.equal(now().failed, undefined, "戻ったら、前の理由を出さない");
});

test("選んだ書体は、書体ごとに 1 つだけ持つ。元の書体に戻したら、変えない", () => {
  const { now, choose } = open();
  choose("Gone", "HiraginoSans-W3");
  choose("Gone", "HiraginoSans-W6");
  assert.deepEqual(now().fonts, { Gone: "HiraginoSans-W6" });
  choose("Gone", "Gone");
  assert.deepEqual(now().fonts, {});
});

test("選んだ書体の文字が消えるか、すべてロック中になったら、変えられない", () => {
  const left = { font: "Left", places: 1, locked: 0 };
  const gone = (places: number, locked: number) => ({ font: "Gone", places, locked });
  const able = (fonts: Answer["fonts"], ...missing: (typeof left)[]) => replaceable(missing, fonts);
  assert.deepEqual([able({}, gone(2, 1), left), able({ Gone: "" }, gone(2, 1), left)], [false, true], "まだ選んでいない、選んだ");
  assert.deepEqual([able({ Gone: "" }, left), able({ Gone: "" }, gone(2, 2), left)], [false, false], "消えた、すべてロック中");
});

test("選び直しで書体を替えると、いまの傾きと太さに一番近いものになる。元の書体を選んだら、元に戻る", () => {
  const face = (name: string, family: string, weight: number, italic = false): Face => ({ name, family, style: name, weight, italic });
  const faces = [
    face("HiraginoSans-W3", "ヒラギノ角ゴシック", 0),
    face("HiraginoSans-W6", "ヒラギノ角ゴシック", 0.3),
    face("Helvetica", "Helvetica", 0),
    face("Helvetica-Bold", "Helvetica", 0.4),
    face("Helvetica-BoldOblique", "Helvetica", 0.4, true),
    face("Arial-BoldItalicMT", "Arial", 0.4, true),
  ];
  const to = (family: string, now: string) => inFamily(faces, family, { font: "Gone", now });
  assert.deepEqual([to("Helvetica", "HiraginoSans-W6"), to("Helvetica", "Arial-BoldItalicMT")], ["Helvetica-Bold", "Helvetica-BoldOblique"]);
  assert.equal(to("ヒラギノ角ゴシック", "Gone"), "HiraginoSans-W3", "まだ選んでいなければ、太さが分からない");
  assert.equal(to("", "HiraginoSans-W6"), "Gone");
});

test("左のボタンと Escape は、知らせを閉じ、選び直しでは知らせに戻り、変えている間は何もしない", async () => {
  const { now, closed, begin, leave, replace } = open();
  begin();
  leave();
  assert.deepEqual([now().step, closed()], ["telling", 0]);
  leave();
  assert.deepEqual([now().step, closed()], ["telling", 1]);
  begin();
  await replace(async () => leave());
  assert.deepEqual([now().step, closed()], ["saving", 1]);
});

const linesOf = (path: string, wanted: RegExp) =>
  readFileSync(join(import.meta.dirname, path), "utf8")
    .split("\n")
    .filter((line) => wanted.test(line) && !line.startsWith("import "))
    .map((line) => line.trim());

test("ない書体のダイアログは、Escape でも左のボタンと同じに動く。変えている間は、ボタンと Escape を受けない", () => {
  assert.deepEqual(linesOf("MissingFonts.tsx", /busy=|onCancel=|<button/), [
    "busy={saving}",
    "onCancel={onLeave}",
    '<button type="button" className="button quiet" tabIndex={0} onClick={onLeave}>',
    '<button type="button" className="button" tabIndex={0} disabled={action.disabled} onClick={action.run}>',
  ]);
});

test("書体の欄は、一覧が届くまで読み込んでいると伝え、届くか読めなければ、受け取ったものに替える", () => {
  assert.deepEqual(linesOf("TextFields.tsx", /useFaces\(|setFaces|loading=/), [
    "export function useFaces() {",
    'const [faces, setFaces] = useState<{ found?: Face[]; loading?: string }>({ loading: "ほかの書体を読み込んでいます…" });',
    "useEffect(() => listenFonts(setFaces), []);",
    "const { found, loading } = useFaces();",
    "loading={loading}",
  ]);
  assert.deepEqual(linesOf("MissingFonts.tsx", /useFaces\(|loading=/), ["const { found: faces = [], loading } = useFaces();", "loading={loading}"]);
});

test("編集画面は、開いた文書の書体を調べ、使えない書体を知らせる。続けたら閉じるだけで、選び直したら変えてから閉じる", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /onMissing\(|checkingOnce\(|check\(file|<MissingFonts|unusable|saveReplaced\(/), [
    "const [check] = useState(() => checkingOnce(missingFonts, onMissing));",
    "const unusable = file && missing.length > 0 ? placesOf(file.document, missing) : [];",
    "await edits.edit(async (revision) => saveReplaced(await loadEngine(), queuedLoad(source.load, revision), fonts, sendChanges));",
    "onMissing([]);",
    "useEffect(() => check(file?.document, missing), [check, file, missing]);",
    "{unusable.length > 0 && (",
    "<MissingFonts missing={unusable} waiting={waiting || !!refused} onContinue={() => onMissing([])} onReplace={replaceFonts} />",
  ]);
  assert.deepEqual(linesOf("../../render/load.ts", /missingFonts/), [
    "export const missingFonts = async (names: string[]): Promise<string[]> => (await loadEngine()).fonts.missing(names, findFonts);",
  ]);
});

test("編集画面に、使えない書体と、ほかのダイアログが出ていることを渡す。別名で保存して移った画面では、知らせの最初から始める", () => {
  assert.deepEqual(linesOf("../../App.tsx", /noticeOf\(| (?:key=\{screen|covered=|missing=|waiting=)/), [
    "const { missing, waiting, covered } = noticeOf(screen, { naming, copying, asking, failure, unsaved: unsaved[0] });",
    "key={screen.fileId}",
    "covered={covered}",
    "missing={missing}",
    "waiting={waiting}",
  ]);
});

const vite = await createServer({ root: join(import.meta.dirname, "../.."), configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const { MissingFonts, ReplaceFonts } = await vite.ssrLoadModule("/editor/panels/MissingFonts.tsx");

test("見出しに、使えない書体の種類の数を出す。何か所で使っていても 1 種類、太さか傾きが違えば別の種類と数え、下に並べる行の数と同じにする", () => {
  const letters = (font: string) => element(0, 0, 40, 24, { text: { text: "文字", role: "", color: { direct: color(1) }, fontSize: { direct: 16 }, font, align: "", autoWidth: true } });
  const told = (...used: string[]) => {
    const document = file(Object.fromEntries(used.map((font, at) => [`text${at}`, letters(font)])), used.map((_, at) => `text${at}`));
    const missing = placesOf(document, ["Gone-Regular", "Gone-Bold", "Gone-Italic"]);
    const shown = renderToStaticMarkup(createElement(MissingFonts, { missing, waiting: false }));
    return [shown.match(/<h2[^>]*>(.*?)<\/h2>/)?.[1], shown.match(/使えない書体<\/dt>/g)?.length];
  };
  assert.deepEqual(told("Gone-Bold", "Gone-Bold"), ["使えない書体が 1 種類あります", 1]);
  assert.deepEqual(told("Gone-Regular", "Gone-Bold", "Gone-Regular", "Gone-Italic"), ["使えない書体が 3 種類あります", 3]);
});

test("選び直しでは、すべてロック中の書体に選ぶ欄を出さない。ロック中の数、元の書体の名前、変えられない理由を出し、変えている間は操作を受けない", () => {
  const missing = [{ font: "Gone", places: 2, locked: 1 }, { font: "Held", places: 1, locked: 1 }];
  const shown = (part: ComponentType<object>, props: object) => renderToStaticMarkup(createElement(part, { missing, ...props }));
  const choosing = (answer: Partial<Answer>) => shown(ReplaceFonts, { answer: { step: "choosing", fonts: {}, ...answer } });
  const wordsIn = (answer: Partial<Answer>) => choosing(answer).split("<fieldset").slice(1).map((part) => part.replace(/^[^>]*>|<[^>]+>/g, ""));
  assert.match(wordsIn({})[0]!, /^Gone（2か所）書体Gone.*太さ.*1か所は変わりません/);
  assert.match(wordsIn({})[1]!, /^Held（1か所）ロック中の1か所は変わりません/);
  assert.match(wordsIn({ fonts: { Gone: "" } })[0]!, /太さRegular/);
  assert.match(choosing({ failed: "理由" }), /<p role="alert".*>理由</);
  assert.equal(choosing({ step: "saving" }).match(/<fieldset disabled/g)?.length, 2);
  assert.match(shown(MissingFonts, { waiting: false }), /使えない書体<\/dt><dd>Gone</);
  assert.equal(shown(MissingFonts, { waiting: true }), "");
  const source = readFileSync(join(import.meta.dirname, "MissingFonts.tsx"), "utf8");
  for (const wiring of ["leave(onContinue)", "onChoose={choose}", "replace(onReplace)", "onChoose(font, inFamily(faces, family,", "onChoose(font, name)", 'closing="戻る" saving={saving}', "disabled: !replaceable(missing, fonts)"]) assert.ok(source.includes(wiring), wiring);
});
