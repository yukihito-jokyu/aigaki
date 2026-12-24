export type Permission = {
  source: string;
  product: string;
  file: { id: string; name: string };
  level: string;
};

export type Permissions = { questions: Permission[] | null; decided: Permission[] | null; sequence: number };

export const granted: Record<string, string> = { editable: "編集可", readOnly: "閲覧のみ" };

export const levelLabel = ({ level }: Permission): string => granted[level] ?? "許可しない";

export function whenAnswerable(ready: () => void): () => void {
  const timer = setTimeout(ready, 500);
  return () => clearTimeout(timer);
}

export function fileAccess({ decided }: Permissions, fileId: string): string | undefined {
  const counts = Object.entries(granted).flatMap(([level, label]) => {
    const count = decided?.filter((permission) => permission.file.id === fileId && permission.level === level).length;
    return count ? `${count}件が${label}` : [];
  });
  return counts.length > 0 ? `AI ${counts.join("、")}` : undefined;
}
