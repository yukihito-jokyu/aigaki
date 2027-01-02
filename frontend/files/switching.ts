import { unconfirmed } from "./library.ts";

type Files = {
  openFile: (id: string) => Promise<unknown>;
  closeOthers: (id: string) => Promise<unknown>;
  createFile: (folderId: string, name: string) => Promise<string>;
  saveAs: (id: string, name: string) => Promise<string>;
  recover: (copyId: string) => Promise<string>;
  show: (id: string) => Promise<unknown>;
};

const ignore = () => {};

const nothingHeld = async () => {};

const PATIENCE = 2000;

const tooLate = () => new Promise<never>((_, refuse) => setTimeout(() => refuse(new Error("確定が済んでいません", { cause: "draft" })), PATIENCE));

export function leaving<Screen>(show: (screen: Screen) => void) {
  let confirm = nothingHeld;
  let last = 0;
  let quits = 0;
  const choose = () => {
    quits++;
    const mine = ++last;
    const chosen = () => mine === last;
    return {
      chosen,
      async show(screen: Screen) {
        await confirm();
        if (!chosen()) throw new Error("後から押した画面を残しました");
        show(screen);
      },
    };
  };
  return {
    whenLeaving(confirmHere: () => Promise<void>) {
      confirm = confirmHere;
      return () => {
        confirm = nothingHeld;
      };
    },
    choose,
    leaveFor: (screen: Screen) => choose().show(screen),
    whenConfirmed:
      <Args extends unknown[], Made>(make: (...args: Args) => Promise<Made>) =>
      async (...args: Args) => {
        await Promise.race([confirm(), tooLate()]);
        return make(...args);
      },
    async unlessRefused(quit: () => Promise<void>) {
      const mine = ++quits;
      await Promise.race([confirm(), new Promise((goOn) => setTimeout(goOn, PATIENCE))]);
      if (mine === quits) await quit();
    },
    dropQuit: async () => void quits++,
    stay: async () => void choose(),
  };
}

export type Screen = { name: "files" } | { name: "access" } | { name: "editor"; fileId: string; missing?: string[]; page?: string };

export const editorOf =
  (fileId: string, copied?: string, page?: string) =>
  (now: Screen): Screen =>
    now.name === "editor" && now.fileId === copied ? { ...now, fileId, page } : { name: "editor", fileId };

export const withMissing =
  (fileId: string, missing: string[]) =>
  (now: Screen): Screen =>
    now.name === "editor" && now.fileId === fileId && (missing.length === 0 || !now.missing) ? { ...now, missing } : now;

type Dialogs = { naming: unknown; copying: unknown; asking: unknown; failure: unknown; unsaved: unknown };

export function noticeOf(screen: Screen, { naming, copying, asking, failure, unsaved }: Dialogs) {
  const waiting = !!(naming || copying || asking || failure || unsaved);
  const missing = (screen.name === "editor" && screen.missing) || [];
  return { missing, waiting, covered: waiting || missing.length > 0 };
}

type Returning = { keepEditing: () => Promise<unknown>; show: (id: string) => Promise<unknown> };

export async function returnTo(id: string, { keepEditing, show }: Returning, edit: (id: string) => Promise<void>) {
  keepEditing().catch(ignore);
  await edit(id);
  await show(id);
}

type Turn = { chosen: () => boolean; show: (id: string, copied?: string) => Promise<void> };

type Run = (turn: Turn) => Promise<void>;

export function switching({ openFile, closeOthers, createFile, saveAs, recover, show }: Files, choose: () => Turn) {
  let running: Promise<void> | undefined;
  let accepted: Turn | undefined;
  const start = (run: Run, turn: Turn) => {
    accepted = turn;
    const started = run(turn).finally(() => {
      running = undefined;
      if (accepted === turn) accepted = undefined;
    });
    running = started.catch(ignore);
    return started;
  };
  const alone = async (run: Run) => {
    if (accepted?.chosen()) return;
    const turn = choose();
    accepted = turn;
    while (running) await running;
    if (turn.chosen()) await start(run, turn);
  };
  const afterOthers = async (run: Run) => {
    while (running) await running;
    await start(run, choose());
  };
  const change = async (id: string, turn: Turn) => {
    await openFile(id);
    if (!turn.chosen()) return;
    await closeOthers(id).then(
      () => turn.show(id).then(() => show(id)).catch(ignore),
      (error: Error) => {
        if (unconfirmed(error)) throw error;
      },
    );
  };
  return {
    open: (id: string) => alone((turn) => change(id, turn)),
    create: (folderId: string, name: string) => alone(async (turn) => change(await createFile(folderId, name), turn)),
    recover: (copyId: string) => afterOthers(async (turn) => change(await recover(copyId), turn)),
    saveAs: (id: string, name: string) =>
      afterOthers(async (turn) => {
        const copy = await saveAs(id, name);
        await closeOthers(copy).catch(ignore);
        await turn.show(copy, id).catch(ignore);
      }),
  };
}
