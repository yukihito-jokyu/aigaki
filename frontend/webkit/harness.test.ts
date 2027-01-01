import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

const open = (limit: number) =>
  spawn("node", [join(import.meta.dirname, "stuck.ts"), String(limit)], { detached: true, stdio: ["ignore", "pipe", "pipe"], timeout: 40_000, killSignal: "SIGKILL" });
const hosts = (group: number) => spawnSync("pgrep", ["-g", String(group), "osascript"], { encoding: "utf8" }).stdout;

async function closes(group: number) {
  for (let i = 0; i < 50 && hosts(group); i++) await setTimeout(100);
  return !hosts(group);
}

function sweep(group: number) {
  try {
    process.kill(-group, "SIGKILL");
  } catch {}
}

test("WebKit の中で終わらない試験は、決めた時間で止め、その名前と、先に届いた結果を出す", async () => {
  const run = open(10_000);
  const [reported, said] = await Promise.all([text(run.stdout), text(run.stderr)]);
  const left = hosts(run.pid!);
  sweep(run.pid!);
  assert.match(said, /試験「終わらない」の結果が、WebKit から届かない（待つのは 10 秒まで）/);
  assert.doesNotMatch(reported, /終わらない/, "ファイルごと止めずに、その試験の失敗にした");
  assert.match(said, /「落ちる」: Error: 落ちた理由/);
  assert.match(said, /「空の文字を投げる」: 投げられた値「」/);
  assert.match(said, /「待っていない処理が落ちる」: Error: 後で落ちた理由/);
  assert.match(said, /「待っていない Promise が落ちる」: Error: Promise が落ちた理由/);
  assert.match(said, /「通る」: 通った/);
  assert.equal(left, "", "WebKit を開いたプロセスが残った");
});

test("試験のプロセスが強制終了されても、WebKit を開いたプロセスを残さない", async () => {
  const run = open(60_000);
  for await (const part of run.stdout) if (String(part).includes("WebKit ")) break;
  assert.notEqual(hosts(run.pid!), "", "WebKit を開いていない");
  run.kill("SIGKILL");
  await once(run, "exit");
  const closed = await closes(run.pid!);
  sweep(run.pid!);
  assert.ok(closed, "WebKit を開いたプロセスが残った");
});
