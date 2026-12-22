export type Change = { fileId: string; revision: number };

export type Source<T> = {
  subscribe: (onChange: (change: Change) => void) => () => void;
  load: () => Promise<T>;
  revisionOf: (value: T, fileId: string) => number | undefined;
};

export type Latest<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "failed"; value?: T; retry: () => void };

export function follow<T>(source: Source<T>, show: (latest: Latest<T>) => void): () => void {
  let value: T | undefined;
  let closed = false;
  let loading = false;
  let arrivedWhileLoading: Change[] = [];

  const isNews = ({ fileId, revision }: Change) => {
    if (value === undefined) return true;
    const shown = source.revisionOf(value, fileId);
    return shown !== undefined && revision > shown;
  };

  const refresh = async () => {
    if (loading || closed) return;
    loading = true;
    do {
      arrivedWhileLoading = [];
      try {
        const loaded = await source.load();
        if (closed) return;
        value = loaded;
        show({ status: "ready", value });
      } catch {
        if (closed) return;
        show({ status: "failed", value, retry: refresh });
      }
    } while (arrivedWhileLoading.some(isNews));
    loading = false;
  };

  const unsubscribe = source.subscribe((change) => {
    if (loading) arrivedWhileLoading.push(change);
    else if (isNews(change)) void refresh();
  });
  void refresh();

  return () => {
    closed = true;
    unsubscribe();
  };
}
