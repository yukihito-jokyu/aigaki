export type DraftState = "none" | "held" | "refused";

declare const queuedWithoutWaiting: unique symbol;

export type Sent = Promise<void> & { [queuedWithoutWaiting]: true };

export const onRefused = (sent: Sent, run: (error: Error) => void) =>
  sent.catch((error) => {
    run(error);
    throw error;
  }) as Sent;

export type Editing = ReturnType<typeof editing>;

export type QueuedRevision = number & { 直し方: "sync/editing.ts の edit か step に渡した処理が受け取る番号を使う。文書を読み直すなら queuedLoad を通す" };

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
  const waiting = new Set<(stay: boolean) => void>();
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
  const confirmAll = (stay = false) => {
    // edit は、残りの値を先に確定する。後から入力した値から始めると、入力した順に並ぶ。
    for (const confirmOne of [...waiting].reverse()) confirmOne(stay);
  };
  const confirm = async (stay = false) => {
    confirmAll(stay);
    await Promise.all(sending);
  };
  const settle = async (): Promise<void> => {
    confirmAll(true);
    await before;
    if (waiting.size > 0) await settle();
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

  const step = (send: Send) => {
    const confirmed = confirm();
    confirmed.catch(() => {});
    return edit(async (revision) => {
      await confirmed;
      return send(revision);
    });
  };

  return {
    edit,
    confirm,
    settle,
    whenShown,
    step,
    whenSettled: (act: () => void) =>
      step(async (revision) => {
        whenShown(revision, act);
        return revision;
      }),
    shown(known: number) {
      learn(known);
      displayed = known;
      actOnSeen();
    },
    turnPage: unlessNoticed(confirm),
    finish: unlessNoticed(finish),
    noticing(refusal: boolean) {
      refusalNoticed = refusal;
    },
    async save(write: () => Promise<void>) {
      await confirm(true).catch(() => {});
      await write();
    },
    draft() {
      let held: { save: (stay: boolean) => Sent | undefined; drop: (refusal?: Error) => void } | undefined;
      const confirm = (stay: boolean) => {
        if (!held) return;
        const { save, drop } = held;
        held = undefined;
        waiting.delete(confirm);
        const sent = save(stay);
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
        hold(save: (stay: boolean) => Sent | undefined, drop: (refusal?: Error) => void) {
          held = { save, drop };
          waiting.add(confirm);
          tell();
        },
      };
    },
  };
}
