import assert from "node:assert/strict";
import { test } from "node:test";
import { grab } from "./grab.ts";

test("つかんだ行の複製は、行の幅のまま、つかんだ所をカーソルの下に保って動く", () => {
  const carry = grab({ left: 12, top: 100, width: 208 }, { clientX: 50, clientY: 110 });

  assert.deepEqual(carry({ clientX: 50, clientY: 110 }), { left: 12, top: 100, width: 208 });
  assert.deepEqual(carry({ clientX: 80, clientY: 60 }), { left: 42, top: 50, width: 208 });
  assert.deepEqual(carry({ clientX: -40, clientY: 1000 }), { left: -78, top: 990, width: 208 });
});
