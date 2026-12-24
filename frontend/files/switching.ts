type Files = {
  openFile: (id: string) => Promise<unknown>;
  closeOthers: (id: string) => Promise<unknown>;
  createFile: (folderId: string, name: string) => Promise<string>;
  saveAs: (id: string, name: string) => Promise<string>;
  recover: (copyId: string) => Promise<string>;
};

const ignore = () => {};

export function switching({ openFile, closeOthers, createFile, saveAs, recover }: Files, show: (id: string) => void) {
  let running: Promise<void> | undefined;
  const start = (run: () => Promise<void>) => {
    const started = run().finally(() => {
      running = undefined;
    });
    running = started.catch(ignore);
    return started;
  };
  const alone = async (run: () => Promise<void>) => {
    if (!running) await start(run);
  };
  const afterOthers = async (run: () => Promise<void>) => {
    while (running) await running;
    await start(run);
  };
  const change = async (id: string) => {
    await openFile(id);
    await closeOthers(id).then(() => show(id), ignore);
  };
  return {
    open: (id: string) => alone(() => change(id)),
    create: (folderId: string, name: string) => alone(async () => change(await createFile(folderId, name))),
    recover: (copyId: string) => afterOthers(async () => change(await recover(copyId))),
    saveAs: (id: string, name: string) =>
      afterOthers(async () => {
        const copy = await saveAs(id, name);
        await closeOthers(copy).catch(ignore);
        show(copy);
      }),
  };
}
