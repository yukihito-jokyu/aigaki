export type Save = {
  document: { id: string; name: string };
  revision: number;
  saved: number;
  state: string;
  alert: number;
  stoppedQuit: boolean;
};

export function saveLabel({ state, saved, revision }: Save, shown: number): string {
  if (state === "saving") return "保存中";
  if (state === "failed") return "保存失敗";
  return saved === revision && saved === shown ? "保存済み" : "未保存";
}

export function nextFailure(files: Save[], seen: number): Save | undefined {
  return files.filter(({ alert }) => alert > seen).sort((a, b) => a.alert - b.alert)[0];
}

export function lostByQuitting(files: Save[]): Save[] {
  return files.some(({ stoppedQuit }) => stoppedQuit) ? files.filter(({ alert }) => alert > 0) : [];
}
