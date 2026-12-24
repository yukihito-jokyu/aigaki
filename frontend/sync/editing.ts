export function editing() {
  let revision = 0;
  let before = Promise.resolve();
  const learn = (known: number) => {
    revision = Math.max(revision, known);
  };
  return {
    shown: learn,
    edit(send: (revision: number) => Promise<number>): Promise<void> {
      const sent = before.then(() => send(revision)).then(learn);
      before = sent.catch(() => {});
      return sent;
    },
  };
}
