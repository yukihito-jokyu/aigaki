import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const styles = readFileSync(join(import.meta.dirname, "../app.css"), "utf8");

test("「AI接続」の帯は、左の列を横にスクロールさせずに、左右と下も覆う", () => {
  const style = styles.split("\n.sidebar .access {\n")[1]?.split("}")[0] ?? "";
  assert.notEqual(style, "", "frontend/app.css に .sidebar .access がない。直し方: セレクターを変えたなら、この試験の名前も変える");
  assert.doesNotMatch(
    style,
    /^  margin(: \S+|-right:) (calc\()?-/m,
    "WebKit は、負の余白で右へ広げた帯の外側に、列の右の空きをもう一度足す。その分だけ横にはみ出し、横のスクロールバーが出る。Chrome では出ないので気付けない。直し方: frontend/app.css の .sidebar .access の右の余白を、負にしない",
  );
  assert.match(
    style,
    /^  margin: \S+ \S+ \S+ -12px;\n  padding: \S+ \S+ 16px 12px;$/m,
    "Tab で選んだ行の枠が、「AI接続」の左か下に見える。直し方: frontend/app.css の .sidebar .access の左の余白を -12px、下と左の内側の空きを 16px と 12px にする",
  );
  assert.match(
    style,
    /^  box-shadow: var\(--scrollbar\) 0 var\(--surface\);$/m,
    "Tab で選んだ行の枠が、「AI接続」の右の空きに見える。直し方: frontend/app.css の .sidebar .access に box-shadow: var(--scrollbar) 0 var(--surface); を書く",
  );
});
