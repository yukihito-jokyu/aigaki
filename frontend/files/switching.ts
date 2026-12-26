import { unconfirmed } from "./library.ts";

type Files = {
  openFile: (id: string) => Promise<unknown>;
  closeOthers: (id: string) => Promise<unknown>;
  createFile: (folderId: string, name: string) => Promise<string>;
  saveAs: (id: string, name: string) => Promise<string>;
  recover: (copyId: string) => Promise<string>;
};

const ignore = () => {};

const nothingHeld = async () => {};

export function leaving<Screen>(show: (screen: Screen) => void) {
  let confirm = nothingHeld;
  let last = 0;
  const choose = () => {
    const mine = ++last;
    return async (screen: Screen) => {
      await confirm();
      if (mine !== last) throw new Error("後から押した画面を残しました");
      show(screen);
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
    leaveFor: (screen: Screen) => choose()(screen),
  };
}

type Returning = { keepEditing: () => Promise<unknown>; show: (id: string) => Promise<unknown> };

export async function returnTo(id: string, { keepEditing, show }: Returning, edit: (id: string) => Promise<void>) {
  keepEditing().catch(ignore);
  await edit(id);
  await show(id);
}

type Show = (id: string) => void;

type Run = (show: Show) => Promise<void>;

export function switching({ openFile, closeOthers, createFile, saveAs, recover }: Files, choose: () => Show) {
  let running: Promise<void> | undefined;
  const start = (run: Run) => {
    const started = run(choose()).finally(() => {
      running = undefined;
    });
    running = started.catch(ignore);
    return started;
  };
  const alone = async (run: Run) => {
    if (!running) await start(run);
  };
  const afterOthers = async (run: Run) => {
    while (running) await running;
    await start(run);
  };
  const change = async (id: string, show: Show) => {
    await openFile(id);
    await closeOthers(id).then(
      () => show(id),
      (error: Error) => {
        if (unconfirmed(error)) throw error;
      },
    );
  };
  return {
    open: (id: string) => alone((show) => change(id, show)),
    create: (folderId: string, name: string) => alone(async (show) => change(await createFile(folderId, name), show)),
    recover: (copyId: string) => afterOthers(async (show) => change(await recover(copyId), show)),
    saveAs: (id: string, name: string) =>
      afterOthers(async (show) => {
        const copy = await saveAs(id, name);
        await closeOthers(copy).catch(ignore);
        show(copy);
      }),
  };
}
