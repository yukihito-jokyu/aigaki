type Context = { diagnostic: (note: string) => void };
type Body = (t: Context) => unknown;
export type Result = { name: string; notes: string[]; error?: string };

const tests: [string, Body][] = [];
export const test = (name: string, body: Body) => void tests.push([name, body]);

const textOf = (error: unknown) => (error instanceof Error ? `${error}\n${error.stack}` : `投げられた値「${error}」`);
const unawaitedErrors = () => fetch("/");
const tell = (path: string, body: string) => fetch(path, { method: "POST", body });

export async function run(file: string) {
  try {
    await import(file);
  } catch (error) {
    return tell("/done", `${file} を読み込めない: ${textOf(error)}`);
  }
  for (const [name, body] of tests) {
    const result: Result = { name, notes: [] };
    const fail = (error: unknown) => (result.error ??= textOf(error));
    window.onerror = (message, _file, _line, _column, error) => fail(error ?? message);
    window.onunhandledrejection = ({ reason }) => fail(reason);
    try {
      await body({ diagnostic: (note) => result.notes.push(note) });
    } catch (error) {
      fail(error);
    }
    await unawaitedErrors();
    await tell("/result", JSON.stringify(result));
  }
  await tell("/done", "");
}
