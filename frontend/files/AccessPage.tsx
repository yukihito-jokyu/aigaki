import { useState } from "react";
import { fileLabel, firstPress, granted, levelLabel, type Permission, type Permissions } from "../sync/access.ts";
import { revokeAccess, setAccess } from "../sync/documents.ts";
import type { Latest } from "../sync/follow.ts";
import { RefreshFailed } from "../sync/RefreshFailed.tsx";
import { Place } from "./AccessQuestion.tsx";
import { FailureDialog } from "./Dialogs.tsx";
import { Empty } from "./FilesScreen.tsx";
import { DownIcon } from "./icons.tsx";
import { Menu } from "./Menu.tsx";

export function AccessPage({ latest }: { latest: Latest<Permissions> }) {
  const [failed, setFailed] = useState(false);
  const permissions = latest.status === "loading" ? undefined : latest.value;
  const change = (changing: Promise<void>) => changing.catch(() => setFailed(true));
  return (
    <main className="page">
      <header>
        <h1>AI接続</h1>
        <p>許可したファイルだけを、AIが読み書きできます。新しいファイルと解除したファイルは、AIが使おうとしたときに右上で確認します。</p>
      </header>
      {latest.status === "failed" && <RefreshFailed message="許可の一覧を読み込めませんでした。" onRetry={latest.retry} />}
      <div className="list">
        {permissions &&
          (permissions.decided ? (
            <table className="permissions">
              <thead>
                <tr>
                  <th scope="col">接続先</th>
                  <th scope="col">ファイル</th>
                  <th scope="col">できること</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {permissions.decided.map((permission) => (
                  <PermissionRow
                    key={`${permission.source} ${permission.file.id}`}
                    permission={permission}
                    onChange={(level) => change(setAccess(permission.source, permission.file.id, level))}
                    onRevoke={() => change(revokeAccess(permission.source, permission.file.id))}
                  />
                ))}
              </tbody>
            </table>
          ) : (
            <Empty title="許可したファイルがありません">AIがファイルを使おうとしたときに、右上に確認が出ます。</Empty>
          ))}
      </div>
      {failed && (
        <FailureDialog title="許可を変えられませんでした" reason="もう一度試してください。" onClose={() => setFailed(false)} />
      )}
    </main>
  );
}

type PermissionRowProps = { permission: Permission; onChange: (level: string) => void; onRevoke: () => void };

export function PermissionRow({ permission, onChange, onRevoke }: PermissionRowProps) {
  const [menu, setMenu] = useState(false);
  const { product, file, level } = permission;
  const label = fileLabel(permission);
  return (
    <tr>
      <th scope="row">{product}</th>
      <td>
        <bdi>{file.name}</bdi>
        <Place permission={permission} />
      </td>
      <td>
        <div className="level">
          <button
            type="button"
            className="button quiet"
            aria-label={`${product}が${label}でできること: ${levelLabel(permission)}`}
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            {levelLabel(permission)}
            <DownIcon />
          </button>
          {menu && (
            <Menu onClose={() => setMenu(false)}>
              {Object.entries(granted).map(([choice, label]) => (
                <button key={choice} type="button" className="row" aria-current={choice === level} onClick={(press) => firstPress(press) && onChange(choice)}>
                  {label}
                </button>
              ))}
            </Menu>
          )}
        </div>
      </td>
      <td>
        {level in granted && (
          <button type="button" className="button revoke" aria-label={`${product}の${label}を解除`} onClick={(press) => firstPress(press) && onRevoke()}>
            解除
          </button>
        )}
      </td>
    </tr>
  );
}
