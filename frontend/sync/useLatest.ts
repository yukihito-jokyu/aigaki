import { useEffect, useState } from "react";
import { follow, type Latest, type Source } from "./follow.ts";

export function useLatest<T>(source: Source<T>): Latest<T> {
  const [latest, setLatest] = useState<Latest<T>>({ status: "loading" });
  useEffect(() => follow(source, setLatest), [source]);
  return latest;
}
