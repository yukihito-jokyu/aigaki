export type Folder = { id: string; name: string; depth: number };
export type Project = { id: string; name: string; folders: Folder[] | null };
export type File = { id: string; name: string; folder: string; revision: number; savedAt: number };
export type Library = { projects: Project[] | null; files: File[] | null };

export function destinations({ projects }: Library, { folder: current }: File): Folder[] {
  const folders = projects?.find(({ folders }) => folders?.some(({ id }) => id === current))?.folders ?? [];
  return folders.filter(({ id }) => id !== current);
}

export function savedLabel(savedAt: number, now: Date): string {
  const at = new Date(savedAt);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (at.toDateString() === now.toDateString()) return `今日 ${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  if (at.toDateString() === yesterday.toDateString()) return "昨日";
  const date = `${at.getMonth() + 1}月${at.getDate()}日`;
  return at.getFullYear() === now.getFullYear() ? date : `${at.getFullYear()}年${date}`;
}
