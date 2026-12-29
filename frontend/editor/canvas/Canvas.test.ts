import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("部品をキャンバスの外で離したら、置かない", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  assert.match(
    source,
    /if \(page && view && host\.current!\.contains\(window\.document\.elementFromPoint\(at\.clientX, at\.clientY\)\)\) placeNew\(droppedInstance\(/,
    "部品の行がカーソルを捕まえているので、離した所がキャンバスの外でも、行に離した知らせが届く。直し方: 離した所にある要素が、キャンバスの中のときだけ、droppedInstance の結果を置く",
  );
});

test("Canvas.tsx のダブルクリックの処理は、カーソルの下が canvas のときだけ受け付ける", () => {
  const source = readFileSync(join(import.meta.dirname, "Canvas.tsx"), "utf8");
  const [, handler] = source.match(/onDoubleClick=\{(\w+)\}/) ?? [];
  const [, guard] = source.match(new RegExp(`const ${handler} = \\(event: MouseEvent\\) => \\{\\n(.*)\\n`)) ?? [];
  assert.match(
    guard ?? "",
    /\|\| !\(window\.document\.elementFromPoint\(event\.clientX, event\.clientY\) instanceof HTMLCanvasElement\)\) return;$/,
    "カーソルを外側の要素が捕まえるので、dblclick の届く要素は WebKit の版で変わる。届いた要素で決めると、文字の書き直しが始まらないか、キャンバスの外で離しても始まる。直し方: onDoubleClick に渡す関数の 1 行目で、カーソルの下が canvas でなければ return する",
  );
});
