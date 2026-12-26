import assert from "node:assert/strict";
import { test } from "node:test";
import { undoTarget } from "./commands.ts";

const focused = (tag: string) => ({ matches: (selector: string) => selector.split(", ").includes(tag) });

test("取り消しとやり直しは、入力欄に入力中なら入力欄に、それ以外ではファイルに行う", () => {
  for (const command of ["undo", "redo"]) {
    assert.equal(undoTarget(command, focused("input")), "text", command);
    assert.equal(undoTarget(command, focused("button")), "file", command);
    assert.equal(undoTarget(command, null), "file", command);
  }
});

test("保存は、取り消しとして扱わない", () => {
  for (const command of ["save", "saveAs"]) assert.equal(undoTarget(command, focused("input")), undefined, command);
});
