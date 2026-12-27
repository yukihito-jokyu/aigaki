import assert from "node:assert/strict";
import { test } from "node:test";
import { BUNDLED, type Face, faceOf, familiesOf, familyOptions, nearest, styleOptions, stylesOf, weightOptions } from "./faces.ts";

const face = (family: string, style: string, weight: number, italic = false): Face => ({ name: `${family}-${style}`, family, style, weight, italic });
const faces = [
  face("ヒラギノ角ゴ", "W3", 0),
  face("ヒラギノ角ゴ", "W6", 0.3),
  face("Helvetica", "Regular", 0),
  face("Helvetica", "Bold", 0.4),
  face("Helvetica", "Oblique", 0, true),
  face("Helvetica", "Bold Oblique", 0.4, true),
  face("Zapfino", "Regular", 0),
];

test("書体は、同梱の書体を先頭に、ファミリーを 1 回ずつ並べる", () => {
  assert.deepEqual(familiesOf(faces), [BUNDLED.family, "ヒラギノ角ゴ", "Helvetica", "Zapfino"].toSorted((a, b) => (a === BUNDLED.family ? -1 : b === BUNDLED.family ? 1 : a.localeCompare(b, "ja"))));
  assert.deepEqual(familiesOf([]), [BUNDLED.family]);
  assert.equal(faceOf(faces, ""), BUNDLED);
});

test("太さは、そのファミリーにある書体だけを選べる", () => {
  assert.deepEqual(stylesOf(faces, "ヒラギノ角ゴ").map(({ style }) => style), ["W3", "W6"]);
  assert.deepEqual(stylesOf(faces, "Zapfino").map(({ style }) => style), ["Regular"]);
  assert.deepEqual(stylesOf(faces, BUNDLED.family), [BUNDLED]);
});

test("書体がそろっているときだけ、太さを選べる", () => {
  const names = (...families: string[]) => weightOptions(faces, families)?.map(({ name }) => name);
  assert.deepEqual(names("ヒラギノ角ゴ", "ヒラギノ角ゴ"), ["W3", "W6"]);
  assert.equal(names("ヒラギノ角ゴ", "Helvetica"), undefined);
});

test("ファミリーを変えると、傾きが同じで、太さが最も近い書体になる", () => {
  const to = (family: string, now?: Face) => nearest(faces, family, now)?.name;
  assert.equal(to("Helvetica", face("", "", 0.3)), "Helvetica-Bold");
  assert.equal(to("Helvetica", face("", "", 0.1)), "Helvetica-Regular");
  assert.equal(to("Helvetica", face("", "", 0.4, true)), "Helvetica-Bold Oblique");
  assert.equal(to("Zapfino", face("", "", 0.4, true)), "Zapfino-Regular", "近い書体がない");
  assert.equal(to("Helvetica"), "Helvetica-Regular", "前の書体がない");
  assert.equal(to(BUNDLED.family, face("", "", 0.4)), "");
});

test("一覧が届いたら、Mac にない書体の行を選べなくする", () => {
  const gone = (found: Face[] | undefined) => familyOptions(found, ["Gone", "Zapfino"]).filter(({ disabled }) => disabled).map(({ value }) => value);
  assert.deepEqual(gone(faces), ["Gone"]);
  assert.deepEqual(gone(undefined), [], "読み込み中は、まだ分からない");
  assert.deepEqual(familyOptions(undefined, ["Gone"]).map(({ name }) => name), [BUNDLED.family, "Gone"]);
  assert.equal(familyOptions(faces, ["Zapfino"]).filter(({ name }) => name === "Zapfino").length, 1);
});

test("同じ太さの名前が 2 つあれば、書体の名前を添える", () => {
  const named = (...names: string[]) => styleOptions(names.map((name) => ({ ...face("ヒラギノ角ゴ 繁体中文", name.split("-")[1]!, 0), name }))).map(({ name }) => name);
  assert.deepEqual(named("HiraginoSansTC-W3", "HiraginoSansCNS-W3", "HiraginoSansTC-W6"), ["W3（HiraginoSansTC-W3）", "W3（HiraginoSansCNS-W3）", "W6"]);
});
