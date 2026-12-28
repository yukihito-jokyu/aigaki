export type DraftState = "none" | "held" | "refused";

declare const queuedWithoutWaiting: unique symbol;

export type Sent = Promise<void> & { [queuedWithoutWaiting]: true };

export const onRefused = (sent: Sent, run: (error: Error) => void) =>
  sent.catch((error) => {
    run(error);
    throw error;
  }) as Sent;

export type Editing = ReturnType<typeof editing>;

declare const useRevisionGivenByEditOrStep: unique symbol;

export type QueuedRevision = number & { [useRevisionGivenByEditOrStep]: true };

export type Send = (revision: QueuedRevision) => Promise<number>;

export type Queued<T> = T & { revision: QueuedRevision };

export const queuedLoad = <T>(load: () => Promise<T>, _revision: QueuedRevision) => load as () => Promise<Queued<T>>;

export const whenUnchanged = (send: Send, act: () => void): Send => async (revision) => {
  const next = await send(revision);
  if (next === revision) act();
  return next;
};

export const onLatest = <T>(load: () => Promise<T>, send: (now: Queued<T>) => Promise<number>): Send => async (revision) => send(await queuedLoad(load, revision)());

export function editing(report: (state: DraftState) => Promise<void>) {
  let revision = 0;
  let displayed = 0;
  let before = Promise.resolve();
  let reported: DraftState = "none";
  let reporting = Promise.resolve();
  let refused = false;
  let unseen: { at: number; act: () => void }[] = [];
  const waiting = new Set<() => void>();
  const sending = new Set<Promise<void>>();
  const unanswered = new Set<Promise<void>>();
  let refusalNoticed = false;

  const learn = (known: number) => {
    revision = Math.max(revision, known);
  };
  const tell = () => {
    const held = waiting.size + unanswered.size > 0;
    if (held && reported !== "held") refused = false;
    const state = held ? "held" : refused ? "refused" : "none";
    if (state === reported) return;
    reported = state;
    reporting = reporting.then(() => report(state)).catch(() => {});
  };
  const actOnSeen = () => {
    const seen = unseen.filter(({ at }) => at <= displayed);
    unseen = unseen.filter(({ at }) => at > displayed);
    for (const { act } of seen) act();
  };
  const whenShown = (at: number, act: () => void) => {
    unseen.push({ at, act });
    actOnSeen();
  };

  const edit = (send: Send): Sent => {
    confirmAll();
    const sent = before.then(() => send(revision as QueuedRevision)).then(learn);
    unanswered.add(sent);
    tell();
    before = sent
      .catch(() => {
        refused = true;
      })
      .then(() => {
        unanswered.delete(sent);
        tell();
      });
    return sent as Sent;
  };
  const confirmAll = () => {
    // edit は、残りの値を先に確定する。後から入力した値から始めると、入力した順に並ぶ。
    for (const confirmOne of [...waiting].reverse()) confirmOne();
  };
  const confirm = async () => {
    confirmAll();
    await Promise.all(sending);
  };
  const finish = async (): Promise<void> => {
    confirmAll();
    const last = before;
    await Promise.all(unanswered);
    if (waiting.size > 0 || before !== last) await finish();
  };
  const unlessNoticed = (settle: () => Promise<void>) => async () => {
    if (refusalNoticed) throw new Error("断られた知らせを、まだ閉じていません");
    await settle();
  };

  return {
    edit,
    confirm,
    whenShown,
    shown(known: number) {
      learn(known);
      displayed = known;
      actOnSeen();
    },
    step(send: Send) {
      const confirmed = confirm();
      confirmed.catch(() => {});
      return edit(async (revision) => {
        await confirmed;
        return send(revision);
      });
    },
    turnPage: unlessNoticed(confirm),
    finish: unlessNoticed(finish),
    noticing(refusal: boolean) {
      refusalNoticed = refusal;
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
            .then(() => whenShown(revision, drop), drop)
            .then(() => void sending.delete(sent));
        } else drop();
        tell();
      };
      return {
        confirm: () => held && confirmAll(),
        hold(save: () => Sent | undefined, drop: () => void) {
          held = { save, drop };
          waiting.add(confirm);
          tell();
        },
      };
    },
  };
}
