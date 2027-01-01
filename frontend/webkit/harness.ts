import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, realpathSync } from "node:fs";
import http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import type { AddressInfo } from "node:net";
import { join, relative } from "node:path";
import { text } from "node:stream/consumers";
import { type TestContext, test as nodeTest } from "node:test";
import type { Result } from "./page.ts";

const [, file, limit = "60000"] = process.argv;
const root = join(import.meta.dirname, "..");
const PAGE = `<!doctype html><meta charset="utf-8"><body>
<script type="importmap">{"imports": {"node:assert/strict": "/webkit/assert.ts", "/webkit/harness.ts": "/webkit/page.ts"}}</script>
<script type="module">import { run } from "/webkit/page.ts"; run("/${relative(root, realpathSync(file!))}");</script>`;

const results = new Map<string, Result>();
let said = "";

const server = http.createServer(async (request, response) => {
  const { pathname: path } = new URL(request.url!, "http://127.0.0.1");
  if (path === "/") return response.setHeader("Content-Type", "text/html").end(PAGE);
  if (request.method === "POST") {
    const body = await text(request);
    response.end();
    if (path === "/done") {
      said += body;
      return host.kill();
    }
    const result: Result = JSON.parse(body);
    return results.set(result.name, result);
  }
  try {
    const source = stripTypeScriptTypes(readFileSync(join(root, path), "utf8"));
    response.setHeader("Content-Type", "text/javascript").end(source);
  } catch (error) {
    said += `${path}: ${error}\n`;
    response.writeHead(404).end();
  }
});
await once(server.listen(0, "127.0.0.1"), "listening");

const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const host = spawn("osascript", ["-l", "JavaScript", join(import.meta.dirname, "host.js"), url], { stdio: ["ignore", "ignore", "pipe"], timeout: Number(limit) });
host.stderr.on("data", (part) => {
  said += part;
  process.stdout.write(part);
});
await once(host, "close");
server.close();

function resultOrStopFile(name: string): Result {
  const result = results.get(name);
  if (result) return result;
  const arrived = [...results.values()].map(({ name, error }) => `「${name}」: ${error ?? "通った"}`);
  throw new Error(`試験「${name}」の結果が、WebKit から届かない（待つのは ${Number(limit) / 1000} 秒まで）\n${said}\n届いた結果:\n${arrived.join("\n")}`);
}

export function test(name: string, _body: (t: Pick<TestContext, "diagnostic">) => unknown) {
  const { notes, error } = resultOrStopFile(name);
  nodeTest(name, (t) => {
    for (const note of notes) t.diagnostic(note);
    if (error !== undefined) throw new Error(error);
  });
}
