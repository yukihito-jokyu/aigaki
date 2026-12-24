import assert from "node:assert/strict";
import { test } from "node:test";
import { fileAccess, levelLabel, type Permission } from "./access.ts";

const permission = (source: string, fileId: string, level: string): Permission => ({
  source,
  product: source,
  file: { id: fileId, name: "注文画面" },
  level,
});

const label = (...decided: Permission[]) => fileAccess({ questions: null, decided, sequence: 0 }, "a");

test("編集画面には、開いているファイルを使える AI の件数と、できることを出す", () => {
  assert.equal(label(permission("codex", "a", "editable"), permission("claude", "b", "editable")), "AI 1件が編集可");
  assert.equal(label(permission("codex", "a", "editable"), permission("claude", "a", "editable")), "AI 2件が編集可");
  assert.equal(label(permission("codex", "a", "readOnly")), "AI 1件が閲覧のみ");
  assert.equal(label(permission("codex", "a", "readOnly"), permission("claude", "a", "editable")), "AI 1件が編集可、1件が閲覧のみ");
  assert.equal(label(permission("codex", "a", "denied"), permission("claude", "b", "editable")), undefined);
  assert.equal(fileAccess({ questions: null, decided: null, sequence: 0 }, "a"), undefined);
});

test("できることは、3 つの言葉のどれかで出す", () => {
  const labels = ["editable", "readOnly", "denied"].map((level) => levelLabel(permission("codex", "a", level)));
  assert.deepEqual(labels, ["編集可", "閲覧のみ", "許可しない"]);
});
