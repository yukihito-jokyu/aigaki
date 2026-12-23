import { Events } from "@wailsio/runtime";
import { Documents } from "../bindings/aigaki/internal/adapter/screen";
import type { Snapshot } from "../bindings/aigaki/internal/usecase/session";
import { DocumentChanged } from "../bindings/events";
import type { Source } from "./follow.ts";

const subscribe: Source<unknown>["subscribe"] = (onChange) =>
  Events.On(DocumentChanged, (event) => onChange(event.data));

export const allFiles: Source<Snapshot[]> = {
  subscribe,
  load: async () => (await Documents.List()) ?? [],
  revisionOf: (files, fileId) => files.find((file) => file.document.id === fileId)?.revision,
};

export const oneFile = (id: string): Source<Snapshot> => ({
  subscribe,
  load: () => Documents.Get(id),
  revisionOf: (file, fileId) => (fileId === file.document.id ? file.revision : undefined),
});
