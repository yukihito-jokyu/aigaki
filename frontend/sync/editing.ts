export type DraftState = "none" | "held" | "refused";

declare const queuedWithoutWaiting: unique symbol;

export type Sent = Promise<void> & { [queuedWithoutWaiting]: true };

export const onRefused = (sent: Sent, run: () => void) =>
  sent.catch((error) => {
    run();
    throw error;
  }) as Sent;

export type Editing = ReturnType<typeof editing>;

export const whenUnchanged = (send: (revision: number) => Promise<number>, act: () => void) => async (revision: number) => {
  const next = await send(revision);
  if (next === revision) act();
  return next;
};

export const onLatest = <T>(load: () => Promise<T>, send: (now: T) => Promise<number>) => async () => send(await load());

export function editing(report: (state: DraftState) => Promise<void>) {
  let revision = 0;
  let displayed = 0;
  let before = Promise.resolve();
  let reported: DraftState = "none";
  let reporting = Promise.resolve();
  let refused = false;
  let unseen: { at: number; drop: () => void }[] = [];
  const waiting = new Set<() => void>();
  const sending = new Set<Promise<void>>();
  const unanswered = new Set<Promise<void>>();

  const learn = (known: number) => {
    revision = Math.max(revision, known);
  };
  const tell = () => {
    const held = waiting.size + sending.size > 0;
    if (held && reported !== "held") refused = false;
    const state = held ? "held" : refused ? "refused" : "none";
    if (state === reported) return;
    reported = state;
    reporting = reporting.then(() => report(state)).catch(() => {});
  };
  const dropSeen = () => {
    const seen = unseen.filter(({ at }) => at <= displayed);
    unseen = unseen.filter(({ at }) => at > displayed);
    for (const { drop } of seen) drop();
  };

  const edit = (send: (revision: number) => Promise<number>): Sent => {
    const sent = before.then(() => send(revision)).then(learn);
    unanswered.add(sent);
    before = sent.catch(() => {}).then(() => void unanswered.delete(sent));
    return sent as Sent;
  };
  const confirmAll = () => {
    for (const confirmOne of [...waiting]) confirmOne();
  };
  const confirm = async () => {
    confirmAll();
    await Promise.all(sending);
  };

  return {
    edit,
    confirm,
    shown(known: number) {
      learn(known);
      displayed = known;
      dropSeen();
    },
    confirmThenEdit(send: (revision: number) => Promise<number>) {
      confirm().catch(() => {});
      return edit(send);
    },
    step(send: (revision: number) => Promise<number>) {
      const confirmed = confirm();
      confirmed.catch(() => {});
      return edit(async (revision) => {
        await confirmed;
        return send(revision);
      });
    },
    async finish() {
      confirmAll();
      await Promise.all(unanswered);
    },
    async save(write: () => Promise<void>) {
      await confirm().catch(() => {});
      await write();
    },
    draft() {
      let held: { save: () => Sent | undefined; drop: () => void } | undefined;
      const confirm = () => {
        if (!held) return;
        const { save, drop } = held;
        held = undefined;
        waiting.delete(confirm);
        const sent = save();
        if (sent) {
          sending.add(sent);
          sent
            .then(
              () => {
                unseen.push({ at: revision, drop });
                dropSeen();
              },
              () => {
                refused = true;
                drop();
              },
            )
            .then(() => {
              sending.delete(sent);
              tell();
            });
        } else drop();
        tell();
      };
      return {
        confirm,
        hold(save: () => Sent | undefined, drop: () => void) {
          held = { save, drop };
          waiting.add(confirm);
          tell();
        },
      };
    },
  };
}
