import { unconfirmed } from "./library.ts";

type Files = {
  openFile: (id: string) => Promise<unknown>;
  closeOthers: (id: string) => Promise<unknown>;
  createFile: (folderId: string, name: string) => Promise<string>;
  saveAs: (id: string, name: string) => Promise<string>;
};

const ignore = () => {};

const nothingHeld = async () => {};

export function leaving<Screen>(show: (screen: Screen) => void) {
  let confirm = nothingHeld;
  return {
    whenLeaving(confirmHere: () => Promise<void>) {
      confirm = confirmHere;
      return () => {
        confirm = nothingHeld;
      };
    },
    async leaveFor(screen: Screen) {
      await confirm();
      show(screen);
    },
  };
}

export function switching({ openFile, closeOthers, createFile, saveAs }: Files, show: (id: string) => void) {
  let busy = false;
  const alone = async (run: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    try {
      await run();
    } finally {
      busy = false;
    }
  };
  const change = async (id: string) => {
    await openFile(id);
    await closeOthers(id).then(
      () => show(id),
      (error: Error) => {
        if (unconfirmed(error)) throw error;
      },
    );
  };
  return {
    open: (id: string) => alone(() => change(id)),
    create: (folderId: string, name: string) => alone(async () => change(await createFile(folderId, name))),
    saveAs: async (id: string, name: string) => {
      const copy = await saveAs(id, name);
      await closeOthers(copy).catch(ignore);
      show(copy);
    },
  };
}
