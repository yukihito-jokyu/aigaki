export type Option = { value: string; name: string; disabled?: boolean };

const TYPED_TOGETHER = 1000;

export function seeking() {
  let typed = "";
  let last = 0;
  return (options: Option[], at: number, key: string, now: number): number | undefined => {
    const usable = options.flatMap(({ disabled }, index) => (disabled ? [] : [index]));
    if (key === "ArrowDown") return usable.find((index) => index > at) ?? at;
    if (key === "ArrowUp") return usable.filter((index) => index < at).at(-1) ?? at;
    if (typed && now - last >= TYPED_TOGETHER) typed = "";
    if (key === "Enter" || (key === " " && !typed)) return undefined;
    if (key.length > 1) return at;
    typed += key.toLowerCase();
    last = now;
    return usable.find((index) => options[index]!.name.toLowerCase().startsWith(typed)) ?? at;
  };
}
