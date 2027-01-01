import { test } from "./harness.ts";

test("落ちる", () => {
  throw new Error("落ちた理由");
});

test("空の文字を投げる", () => {
  throw "";
});

test("待っていない処理が落ちる", async () => {
  setTimeout(() => {
    throw new Error("後で落ちた理由");
  }, 0);
  await new Promise((done) => setTimeout(done, 50));
});

test("待っていない Promise が落ちる", () => {
  void Promise.reject(new Error("Promise が落ちた理由"));
});

test("通る", () => {});

test("終わらない", () => {
  while (true);
});
