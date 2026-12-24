type Files = {
  openFile: (id: string) => Promise<unknown>;
  closeOthers: (id: string) => Promise<unknown>;
  createFile: (folderId: string, name: string) => Promise<string>;
  saveAs: (id: string, name: string) => Promise<string>;
  recover: (copyId: string) => Promise<string>;
};

const ignore = () => {};

export function switching({ openFile, closeOthers, createFile, saveAs, recover }: Files, show: (id: string) => void) {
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
    await closeOthers(id).then(() => show(id), ignore);
  };
  return {
    open: (id: string) => alone(() => change(id)),
    create: (folderId: string, name: string) => alone(async () => change(await createFile(folderId, name))),
    recover: (copyId: string) => alone(async () => change(await recover(copyId))),
    saveAs: async (id: string, name: string) => {
      const copy = await saveAs(id, name);
      await closeOthers(copy).catch(ignore);
      show(copy);
    },
  };
}
