import { Application, Events } from "@wailsio/runtime";
import { Access, Documents, type Library, type Saves } from "../bindings/aigaki/internal/adapter/screen";
import { AccessChanged, CommandChosen, DocumentChanged, FilesDropped } from "../bindings/events";
import type * as render from "../render/document.ts";
import type { Permissions } from "./access.ts";
import type { QueuedRevision } from "./editing.ts";
import type { Source } from "./follow.ts";

const subscribe: Source<unknown>["subscribe"] = (onChange) =>
  Events.On(DocumentChanged, (event) => onChange(event.data));

export const library: Source<Library> = {
  subscribe,
  load: Documents.Library,
  revisionOf: ({ files }, fileId) => files?.find(({ id }) => id === fileId)?.revision,
};

export const oneFile = (id: string): Source<render.Snapshot> => ({
  subscribe,
  load: () => Documents.Get(id),
  revisionOf: (file, fileId) => (fileId === file.document.id ? file.revision : undefined),
});

export const allSaves: Source<Saves> = {
  subscribe: (onChange) =>
    Events.On(DocumentChanged, ({ data }) => onChange({ fileId: data.fileId, revision: data.sequence })),
  load: Documents.Saves,
  revisionOf: (saves) => saves.sequence,
};

export const access: Source<Permissions> = {
  subscribe: (onChange) => Events.On(AccessChanged, ({ data }) => onChange({ fileId: "", revision: data })),
  load: Access.Permissions,
  revisionOf: ({ sequence }) => sequence,
};

export const { Set: setAccess, Revoke: revokeAccess } = Access;

export const onCommand = (run: (command: string) => void) => Events.On(CommandChosen, ({ data }) => run(data));

export const onFilesDropped = (run: (drop: { received: string; x: number; y: number }) => void) =>
  Events.On(FilesDropped, ({ data }) => run(data));

export type FromQueue<F extends (...args: never) => unknown> =
  Parameters<F> extends [infer Id, number, ...infer Rest] ? (id: Id, revision: QueuedRevision, ...rest: Rest) => ReturnType<F>
  : number extends Parameters<F>[number] ? { 直し方: "Go の関数の引数を、id、revision の順で始める" }
  : F;

export const {
  Save: save,
  SaveAs: saveAs,
  KeepEditing: keepEditing,
  Show: show,
  SetDraft: setDraft,
  Undo: undo,
  Redo: redo,
  CreateElement: createElement,
  CreateText: createText,
  ChooseImage: chooseImage,
  TakeImages: takeImages,
  PlaceImages: placeImages,
  ReplaceImage: replaceImage,
  ChangeElements: changeElements,
  CreateVariable: createVariable,
  ChangeVariable: changeVariable,
  DeleteVariable: deleteVariable,
  MoveElements: moveElements,
  DuplicateElements: duplicateElements,
  CopyElements: copyElements,
  PasteElements: pasteElements,
  DeleteElements: deleteElements,
  PlaceElements: placeElements,
  StepElements: stepElements,
  GroupElements: groupElements,
  UngroupElements: ungroupElements,
  CombineElements: combineElements,
  SeparateElement: separateElement,
  RegisterComponent: registerComponent,
  NameVariants: nameVariants,
  AddVariant: addVariant,
  DetachInstances: detachInstances,
  HideElements: hideElements,
  LockElements: lockElements,
  CreatePage: createPage,
  RenamePage: renamePage,
  ChangePageMode: changePageMode,
  ChangeFileMode: changeFileMode,
  MovePage: movePage,
  DuplicatePage: duplicatePage,
  DeletePage: deletePage,
  CreateProject: createProject,
  RenameProject: renameProject,
  DeleteProject: deleteProject,
  CreateFolder: createFolder,
  RenameFolder: renameFolder,
  DeleteFolder: deleteFolder,
  CreateFile: createFile,
  RenameFile: renameFile,
  MoveFile: moveFile,
  DeleteFile: deleteFile,
  ReadFile: readFile,
  OpenFile: openFile,
  CloseOthers: closeOthers,
  ChooseFile: chooseFile,
  ImportFile: importFile,
  RevealFile: revealFile,
  Unsaved: unsavedCopies,
  Recover: recover,
} = Documents as { [Name in keyof typeof Documents]: FromQueue<(typeof Documents)[Name]> };

export const quitWithoutSaving = async (lost: string[]) => {
  await Documents.Discard(lost);
  await Application.Quit();
};
