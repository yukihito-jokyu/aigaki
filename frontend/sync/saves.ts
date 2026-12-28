export type Save = {
  document: { id: string; name: string };
  revision: number;
  saved: number;
  state: string;
  alert: number;
  reason: string;
  savedAt: number;
  stoppedQuit: boolean;
  copiedAt: number;
  copyFailed: boolean;
};

export function saveLabel({ state, saved, revision }: Save, shown: number): string {
  if (state === "saving") return "保存中";
  if (state === "failed") return "保存失敗";
  return saved === revision && saved === shown ? "保存済み" : "未保存";
}

export const indexWrites = (changes: number, files: Save[]): string =>
  [changes, ...files.map(({ document, saved }) => `${document.id} ${saved}`)].join();

export function failureToShow(files: Save[], seen: number[], chosen?: string): Save | undefined {
  return (
    files.find(({ document, alert }) => document.id === chosen && alert > 0) ??
    files.filter(({ alert }) => alert > 0 && !seen.includes(alert)).sort((a, b) => a.alert - b.alert)[0]
  );
}

const MODALS = ["copying", "naming", "asking", "failure", "unsaved"] as const;

export const modalToShow = (wanted: Record<(typeof MODALS)[number], unknown>) => MODALS.find((modal) => wanted[modal]);

const reasons: Record<string, string> = {
  space: "Macの空き容量が足りません。",
  permission: "保存先を使う権限がありません。",
};

export function failureReason({ reason }: Pick<Save, "reason">): string {
  return reasons[reason] ?? "原因を特定できませんでした。";
}

export function lastSaved({ savedAt }: Pick<Save, "savedAt">, now: Date): string {
  if (!savedAt) return "確かめられません";
  const at = new Date(savedAt);
  const year = at.getFullYear() === now.getFullYear() ? undefined : "numeric";
  const day =
    at.toDateString() === now.toDateString()
      ? "今日"
      : at.toLocaleDateString("ja-JP", { year, month: "long", day: "numeric" });
  return `${day} ${at.toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit" })}`;
}

export function lastCopied({ copiedAt, copyFailed }: Pick<Save, "copiedAt" | "copyFailed">, now: Date): string {
  if (copyFailed) return "作成できません";
  return copiedAt ? lastSaved({ savedAt: copiedAt }, now) : "作成中";
}

type Offered = { name: string; savedAt: number; copiedAt: number };

export function recoveryReason({ name, savedAt, copiedAt }: Offered): { reason: string; newer: "saved" | "copied" } {
  return savedAt > copiedAt
    ? { reason: `「${name}」は、この編集の後にも保存されています。`, newer: "saved" }
    : { reason: `「${name}」は前回、保存が終わる前に閉じられました。`, newer: "copied" };
}

export function lostByQuitting(files: Save[]): Save[] {
  return files.some(({ stoppedQuit }) => stoppedQuit) ? files.filter(({ alert }) => alert > 0) : [];
}
