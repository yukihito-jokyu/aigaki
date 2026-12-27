import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const frontend = join(import.meta.dirname, "..");

test("同じセレクターの見た目の指定は、1 か所だけに書く", () => {
  const files = globSync("**/*.css", { cwd: frontend, exclude: ["node_modules/**", "dist/**"] });
  const styles = files.map((file) => readFileSync(join(frontend, file), "utf8")).join("\n");
  const enclosing: string[] = [];
  const selectors: string[] = [];
  for (const [, opened] of styles.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]*)\{|\}/g)) {
    if (opened === undefined) {
      enclosing.pop();
      continue;
    }
    enclosing.push(opened.trim().replace(/\s+/g, " "));
    if (!enclosing.at(-1)!.startsWith("@")) selectors.push(enclosing.join(" "));
  }

  assert.deepEqual(
    enclosing,
    [],
    `閉じかっこのない見た目の指定: ${enclosing.join("、")}。後に続く指定がその中に入って効かなくなり、セレクターの重なりも調べられない。直し方: 指定の終わりに } を足す`,
  );

  const repeated = selectors.filter((selector, i) => selectors.indexOf(selector) !== i);
  assert.deepEqual(
    repeated,
    [],
    `見た目の指定が 2 か所以上にあるセレクター: ${repeated.join("、")}。` +
      "frontend の CSS は全部の部品に効くので、別の部品が同じクラス名を付けると、両方の指定が互いに効く。" +
      "直し方: 別の部品の指定なら、片方のクラス名を、CSS と className の両方で、部品がわかる名前に変える（例: フォルダの行の .tools を .row-tools にする）。同じ見た目を使うなら、指定を 1 か所にまとめる",
  );
});
