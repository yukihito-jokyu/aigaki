import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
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
  assert.equal(to("Gone", "HiraginoSans-W6"), "Gone");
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

test("ない書体のダイアログは、出てから 0.5 秒は、ボタンと Escape を受けない。その後は、Escape でも左のボタンと同じに動き、Tab でボタンに移れる。何も選んでいない Enter では答えない", () => {
  assert.deepEqual(linesOf("MissingFonts.tsx", /useEffect\(|const closed|<Modal|<button/), [
    "useEffect(() => whenAnswerable(() => setAnswerable(true)), []);",
    "const closed = !answerable || saving;",
    "<Modal onCancel={closed ? undefined : onLeave}>",
    '<button type="button" className="button quiet" tabIndex={0} disabled={closed} onClick={onLeave}>',
    '<button type="button" className="button" tabIndex={0} disabled={closed || action.disabled} onClick={action.run}>',
  ]);
});

test("編集画面は、開いた文書の書体を調べ、使えない書体を知らせる。続けたら閉じるだけで、選び直したら変えてから閉じる", () => {
  assert.deepEqual(linesOf("../EditorScreen.tsx", /onMissing\(|checkingOnce\(|check\(loaded|<MissingFonts|unusable|saveReplaced\(/), [
    "const [check] = useState(() => checkingOnce(missingFonts, onMissing));",
    "const unusable = file && missing.length > 0 ? placesOf(file.document, missing) : [];",
    "await edits.confirmThenEdit(async () => saveReplaced(await loadEngine(), source.load, fonts, sendChanges));",
    "onMissing([]);",
    "useEffect(() => check(loaded?.document, missing), [check, loaded, missing]);",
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

test("選び直しでは、すべてロック中の書体に選ぶ欄を出さない。ロック中の数、元の書体の名前、変えられない理由を出し、変えている間は操作を受けない", () => {
  assert.deepEqual(linesOf("MissingFonts.tsx", /leave\(onContinue|dialogOf\(|!dialog|dialog ===|rowsOf\(|saving=|\{saving\}|choosable\(|loading=|options=|locked > 0|failed &&/), [
    "const onLeave = () => leave(onContinue);",
    "const dialog = dialogOf(answer, waiting);",
    "if (!dialog) return null;",
    'if (dialog === "choosing") return <ReplaceFonts missing={missing} answer={answer} onLeave={onLeave} onChoose={choose} onReplace={() => replace(onReplace)} />;',
    "<Times key={one.font} rows={rowsOf(one)} />",
    '<Asking closing="戻る" saving={saving} onLeave={onLeave} action={{ name: "変える", disabled: !replaceable(missing, fonts), run: onReplace }}>',
    "<fieldset key={font} disabled={saving}>",
    "{choosable(one) && (",
    'loading={found ? undefined : "ほかの書体を読み込んでいます…"}',
    "options={[font, ...familiesOf(faces)].map((family) => ({ value: family, name: family }))}",
    '<Choice label="太さ" value={now} options={styleOptions(stylesOf(faces, family))} onChoose={(name) => onChoose(font, name)} />',
    '{locked > 0 && <p className="soft">{`ロック中の${locked}か所は変わりません。`}</p>}',
    '{failed && <p role="alert">{failed}</p>}',
  ]);
});
