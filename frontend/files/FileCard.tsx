import { useState } from "react";
import { FolderIcon, MoreIcon } from "./icons.tsx";
import { type File, type Folder, savedLabel } from "./library.ts";
import { Menu } from "./Menu.tsx";
import { Thumbnail } from "./Thumbnail.tsx";

type FileActions = {
  onOpen: () => void;
  onRename: () => void;
  onSaveAs: () => void;
  onReveal: () => void;
  onMove: (to: Folder) => void;
  onDelete: () => void;
};

type FileCardProps = FileActions & { file: File; destinations: Folder[] };

export function FileCard({ file, destinations, onOpen, ...actions }: FileCardProps) {
  const [menu, setMenu] = useState(false);
  return (
    <li className="card">
      <button type="button" className="art" aria-label={`${file.name}を開く`} onClick={onOpen}>
        <Thumbnail fileId={file.id} revision={file.revision} />
      </button>
      <div className="caption">
        <div>
          <h2>{file.name}</h2>
          <p>{savedLabel(file.savedAt, new Date())}</p>
        </div>
        <button type="button" className="icon" aria-label={`${file.name}の操作`} aria-expanded={menu} onClick={() => setMenu(true)}>
          <MoreIcon />
        </button>
        {menu && <FileMenu destinations={destinations} {...actions} onClose={() => setMenu(false)} />}
      </div>
    </li>
  );
}

type FileMenuProps = Omit<FileActions, "onOpen"> & { destinations: Folder[]; onClose: () => void };

function FileMenu({ destinations, onRename, onSaveAs, onReveal, onMove, onDelete, onClose }: FileMenuProps) {
  return (
    <Menu onClose={onClose}>
      <button type="button" className="row" onClick={onRename}>
        名前を変える
      </button>
      <button type="button" className="row" onClick={onSaveAs}>
        別名で保存
      </button>
      <button type="button" className="row" onClick={onReveal}>
        Finderで表示
      </button>
      {destinations.length > 0 && (
        <>
          <hr />
          <span className="menu-title">ほかのフォルダに移す</span>
          {destinations.map((folder) => (
            <button key={folder.id} type="button" className="row" style={{ paddingLeft: 12 + folder.depth * 18 }} onClick={() => onMove(folder)}>
              <FolderIcon />
              {folder.name}
            </button>
          ))}
        </>
      )}
      <hr />
      <button type="button" className="row" onClick={onDelete}>
        削除
      </button>
    </Menu>
  );
}
