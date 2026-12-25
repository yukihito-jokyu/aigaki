import assert from "node:assert/strict";
import { test } from "node:test";
import { BUNDLED, type Face, faceOf, familiesOf, nearest, stylesOf } from "./faces.ts";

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

test("ファミリーを変えると、傾きが同じで、太さが最も近い書体になる", () => {
  const to = (family: string, now?: Face) => nearest(faces, family, now)?.name;
  assert.equal(to("Helvetica", face("", "", 0.3)), "Helvetica-Bold");
  assert.equal(to("Helvetica", face("", "", 0.1)), "Helvetica-Regular");
  assert.equal(to("Helvetica", face("", "", 0.4, true)), "Helvetica-Bold Oblique");
  assert.equal(to("Zapfino", face("", "", 0.4, true)), "Zapfino-Regular", "近い書体がない");
  assert.equal(to("Helvetica"), "Helvetica-Regular", "混在");
  assert.equal(to(BUNDLED.family, face("", "", 0.4)), "");
});
