import { failureReason } from "../sync/saves.ts";

export type Folder = { id: string; name: string };
export type Project = { id: string; name: string; folders: Folder[] | null };
export type File = { id: string; name: string; folder: string; revision: number; savedAt: number };
export type Library = { projects: Project[] | null; files: File[] | null };

export function destinations({ projects }: Library, { folder: current }: File): Folder[] {
  const folders = projects?.find(({ folders }) => folders?.some(({ id }) => id === current))?.folders ?? [];
  return folders.filter(({ id }) => id !== current);
}

export const opened = (closed: string[], projectId: string): string[] => closed.filter((id) => id !== projectId);

export const toggled = (closed: string[], projectId: string): string[] =>
  closed.includes(projectId) ? opened(closed, projectId) : [...closed, projectId];

export function selectedAfterDeleting({ folders }: Project, deletedId: string): string | undefined {
  const all = folders ?? [];
  const at = all.findIndex(({ id }) => id === deletedId);
  return (all[at - 1] ?? all[at + 1])?.id;
}

export function savedLabel(savedAt: number, now: Date): string {
  const at = new Date(savedAt);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (at.toDateString() === now.toDateString()) return `今日 ${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  if (at.toDateString() === yesterday.toDateString()) return "昨日";
  const date = `${at.getMonth() + 1}月${at.getDate()}日`;
  return at.getFullYear() === now.getFullYear() ? date : `${at.getFullYear()}年${date}`;
}

const BROKEN = "ファイルが壊れているか、対応していない形式です。";

export const unconfirmed = ({ cause }: Error): string =>
  cause === "draft" ? "いまの変更を、まだファイルに入れています。少し待ってから、もう一度試してください。" : "";

export const openFailure = (error: Error): string =>
  unconfirmed(error) || (error.cause === "permission" ? "ファイルを読む権限がありません。" : BROKEN);

export function importFailure({ cause }: Error): string {
  if (cause === "permission") return "ファイルを読む権限か、保存先を使う権限がありません。";
  return cause === "space" ? failureReason({ reason: cause }) : BROKEN;
}

const DELETIONS = {
  ファイル: "Macのゴミ箱に移します。",
  フォルダ: "空のフォルダだけを削除できます。削除すると元に戻せません。",
  プロジェクト: "フォルダのないプロジェクトだけを削除できます。削除すると元に戻せません。",
  ページ: "中の要素も消えます。⌘Zで元に戻せます。",
  原本: "使っている場所はありません。⌘Zで元に戻せます。",
};

export const deletion = (kind: keyof typeof DELETIONS, name: string) => ({
  title: `「${name}」を削除しますか？`,
  text: DELETIONS[kind],
  action: `${kind}を削除`,
});

export function deleteFailure(kind: keyof typeof DELETIONS, { cause }: Error): string | undefined {
  if (cause === "unsaved") return undefined;
  if (cause === "notEmpty") {
    return kind === "フォルダ"
      ? "中にファイルがあります。ファイルを移すか削除してから、もう一度試してください。"
      : "中にフォルダがあります。フォルダを削除してから、もう一度試してください。";
  }
  return failureReason({ reason: String(cause) });
}
