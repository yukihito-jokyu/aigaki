import type { Contents } from "../../render/document.ts";

export const originalsIn = ({ components }: Contents): Map<string, string> =>
  new Map(Object.entries(components ?? {}).flatMap(([component, variants]) => (variants ?? []).map(({ root }) => [root, component] as const)));

export const joined = (choice: string[] | null | undefined): string => (choice ?? []).join("・");

export function calledIn({ elements, components }: Contents): Map<string, string> {
  const variants = Object.values(components ?? {}).flatMap((variants) => variants ?? []);
  return new Map(variants.map(({ root, choice }) => [root, `${elements![root]!.name}${choice?.length ? `（${joined(choice)}）` : ""}`]));
}

export function holdsComponent(document: Contents, originals: ReadonlyMap<string, string>, id: string): boolean {
  const { instance, children } = document.elements![id]!;
  return !!instance || originals.has(id) || !!children?.some((child) => holdsComponent(document, originals, child));
}

export const isInOriginal = (originals: ReadonlyMap<string, string>, within: string[]): boolean => within.some((id) => originals.has(id));
