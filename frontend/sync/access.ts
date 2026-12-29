export type Permission = {
  source: string;
  product: string;
  file: { id: string; name: string };
  place: string[] | null;
  level: string;
};

export type Permissions = { questions: Permission[] | null; decided: Permission[] | null; sequence: number };

export const granted: Record<string, string> = { editable: "編集可", readOnly: "閲覧のみ" };

export const levelLabel = ({ level }: Permission): string => granted[level] ?? "許可しない";

export const placeNames = ({ place }: Permission): string[] => place ?? ["置き場所のわからないファイルです。"];

export const fileLabel = (permission: Permission): string => `「${permission.file.name}」（${placeNames(permission).join("、")}）`;

export const firstPress = ({ detail }: { detail: number }): boolean => detail < 2;

export const heldPress = ({ key, code, ctrlKey, repeat }: { key: string; code: string; ctrlKey: boolean; repeat: boolean }): boolean =>
  repeat && (key === "Enter" || code === "Space" || ctrlKey);

export const allowedNow = ({ decided }: Permissions, answered?: Permission): Permission | undefined =>
  decided?.find((permission) => permission.source === answered?.source && permission.file.id === answered.file.id && permission.level in granted);

export const questionKey = ({ source, file }: Permission): string => `${source} ${file.id}`;

export const questionToShow = (questions: Permission[], stowed: string[]): Permission | undefined =>
  questions.find((question) => !stowed.includes(questionKey(question)));

export const stowAll = (questions: Permission[]): string[] => questions.map(questionKey);

export type Levels = { [question: string]: string };

export const chosenLevel = (levels: Levels, question: Permission): string => levels[questionKey(question)] ?? "editable";

export const withLevel = (levels: Levels, question: Permission, level: string): Levels => ({ ...levels, [questionKey(question)]: level });

export type AnswerState = "appeared" | "ready" | "saving" | "failed";

export const isOpen = (state: AnswerState): boolean => state === "ready" || state === "failed";

export const stowsQuestion = (open: boolean, pressed: Pick<Element, "closest">): boolean =>
  open && !pressed.closest(".notice, .bell, .titlebar, dialog");

export function whenAnswerable(ready: () => void, typed?: EventTarget): () => void {
  const waiting = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      waiting.abort();
      ready();
    }, 500);
  };
  typed?.addEventListener("keydown", wait, { capture: true, signal: waiting.signal });
  wait();
  return () => {
    waiting.abort();
    clearTimeout(timer);
  };
}

export function fileAccess({ decided }: Permissions, fileId: string): string | undefined {
  const counts = Object.entries(granted).flatMap(([level, label]) => {
    const count = decided?.filter((permission) => permission.file.id === fileId && permission.level === level).length;
    return count ? `${count}件が${label}` : [];
  });
  return counts.length > 0 ? `AI ${counts.join("、")}` : undefined;
}
