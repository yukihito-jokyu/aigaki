import type { Contents } from "../../render/document.ts";
import { hoverOf, originalOf } from "../../render/scene.ts";
import { numbered } from "../tools/frames.ts";
import { joined } from "../tools/originals.ts";
import { type Changes, Unfit } from "../tools/texts.ts";
import type { Option } from "./choosing.ts";
import { common, type ElementChange, type Mixed } from "./values.ts";

export type Names = { component: string; axes: string[]; choices: { [original: string]: string[] } };

const variantOf = ({ components }: Contents, original: string) =>
  Object.entries(components ?? {}).flatMap(([component, variants]) => (variants ?? []).filter(({ root }) => root === original).map((variant) => ({ ...variant, component, variants: variants! })))[0];

export function axesOf(document: Contents, original: string): { name: string; option: string }[] {
  const { component, choice } = variantOf(document, original)!;
  return (document.axes?.[component] ?? []).map((name, at) => ({ name, option: choice![at]! }));
}

function namesOf(document: Contents, original: string): Names {
  const { component, variants } = variantOf(document, original)!;
  return { component, axes: document.axes?.[component] ?? [], choices: Object.fromEntries(variants.map(({ root, choice }) => [root, choice ?? []])) };
}

const replaced = (list: string[], at: number, name: string) => list.map((now, index) => (index === at ? name : now));

const everyChoice = (names: Names, change: (choice: string[]) => string[]) => Object.fromEntries(Object.entries(names.choices).map(([root, choice]) => [root, change(choice)]));

function distinct(names: Names, reason: string): Names {
  const choices = Object.values(names.choices).map((choice) => JSON.stringify(choice));
  if (new Set(choices).size < choices.length) throw new Unfit(reason);
  return names;
}

export function withAxis(document: Contents, original: string): Names {
  const names = namesOf(document, original);
  return { ...names, axes: [...names.axes, numbered("項目", names.axes)], choices: everyChoice(names, (choice) => [...choice, "選択肢1"]) };
}

const stillAt = ({ axes }: Names, at: number, name: string) => {
  if (axes[at] !== name) throw new Unfit("この項目は、いま変わったところです。もう一度試してください。");
};

export function withAxisNamed(document: Contents, original: string, at: number, before: string, name: string): Names {
  const names = namesOf(document, original);
  stillAt(names, at, before);
  if (name.trim()) return { ...names, axes: replaced(names.axes, at, name) };
  const without = (list: string[]) => list.filter((_, index) => index !== at);
  return distinct({ ...names, axes: without(names.axes), choices: everyChoice(names, without) }, "この項目をなくすと、同じ組み合わせが2つになります。先に、要らない原本を消してください。");
}

export function withOptionNamed(document: Contents, original: string, at: number, axis: string, option: string): Names {
  const names = namesOf(document, original);
  stillAt(names, at, axis);
  return distinct({ ...names, choices: { ...names.choices, [original]: replaced(names.choices[original]!, at, option) } }, "同じ組み合わせが2つになります。別の名前にしてください。");
}

export function newChoice(document: Contents, original: string, at: number): string[] {
  const { choices } = namesOf(document, original);
  return replaced(choices[original]!, at, numbered("選択肢", Object.values(choices).map((choice) => choice[at]!)));
}

export function choicesOf(document: Contents, instances: string[]): { label: string; value: string | Mixed; options: Option[] } | undefined {
  const placed = instances.map((id) => document.elements![id]!.instance!);
  const [component, ...others] = new Set(placed.map(({ component }) => component));
  const variants = document.components?.[component ?? ""] ?? [];
  if (others.length > 0 || variants.length < 2) return undefined;
  return {
    label: joined(document.axes?.[component!]),
    value: common(placed.map((instance) => originalOf(document, instance))),
    options: variants.map(({ choice, root }) => ({ value: root, name: joined(choice) })),
  };
}

const NO_HOVER = "";

export function hoversOf(document: Contents, instances: string[]): ReturnType<typeof choicesOf> {
  const choices = choicesOf(document, instances);
  return (
    choices && {
      ...choices,
      value: common(instances.map((id) => hoverOf(document, document.elements![id]!.instance!) ?? NO_HOVER)),
      options: [{ value: NO_HOVER, name: "変えない" }, ...choices.options],
    }
  );
}

function choiceIn(document: Contents, original: string): string[] | null {
  const variant = variantOf(document, original);
  if (!variant) throw new Unfit("この組み合わせは、もうありません。");
  return variant.choice;
}

const setAll = (instances: string[], change: ElementChange): Changes => Object.fromEntries(instances.map((id) => [id, change]));

export const chosenFor = (document: Contents, instances: string[], original: string) => setAll(instances, { choice: choiceIn(document, original) });

export const hoveredFor = (document: Contents, instances: string[], original: string) =>
  setAll(instances, original === NO_HOVER ? { noHover: true } : { hover: choiceIn(document, original) });
