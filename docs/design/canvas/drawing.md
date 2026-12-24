# キャンバスの描画

文書をキャンバスに描き、表示の移動と拡大縮小をする処理の設計書である。プレビューと書き出しも、同じ描き方を使う。

## 処理の流れ

```mermaid
sequenceDiagram
    participant 利用者
    participant 編集画面 as 編集画面<br>frontend/editor
    participant 描画 as 描画<br>frontend/render
    participant 窓口 as Goの窓口

    Note over 編集画面,窓口: 開く、文書が変わる
    編集画面->>描画: 1. CanvasKit と書体を読み込む（初回だけ）
    編集画面->>窓口: 2. 文書を取得する
    窓口-->>編集画面: 3. 描画に使う中身と変更番号
    編集画面->>描画: 4. 描く要素の一覧を作る
    編集画面->>描画: 5. 変わった文字だけ並べ直し、描く範囲を求める
    編集画面->>編集画面: 6. ページの倍率と位置を記録から戻す。なければ全体表示にする
    描画->>描画: 7. 画面に入る要素を、背面から前面へ描く

    Note over 利用者,描画: 移動、ピンチ、等倍、全体
    利用者->>編集画面: 8. 操作する
    編集画面->>編集画面: 9. 倍率と位置を変え、Mac に記録する
    編集画面->>描画: 10. 次の画面の更新で 7 を行う
```

| ステップ | ファイル |
|---|---|
| 1 | `frontend/render/load.ts` |
| 2 | `frontend/sync/documents.ts` |
| 3 | `internal/adapter/screen/contents.go`。画面で受け取る型は `frontend/render/document.ts` |
| 4 | `frontend/render/scene.ts` |
| 5、7 | `frontend/render/painter.ts`。WebGL の描画先は `frontend/render/webgl.ts` |
| 6、9 | `frontend/editor/canvas/viewer.ts`。計算は `frontend/editor/canvas/view.ts`、記録は `frontend/editor/canvas/remembered.ts` |
| 8、10 | `frontend/editor/canvas/stage.ts`。ボタンは `frontend/editor/canvas/Canvas.tsx` |

7 は、台紙、フレームの層、中の要素の順に描く。SVG を除く書き出しは、台紙を省き、フレーム 1 枚だけを透明な面に描く。SVG は [export.md](../output/export.md) に書く。

## 決めたこと

### 描き方と操作

| 決定 | 理由 |
|---|---|
| WebGL 2 で描く | 1,000 要素がすべて見える[試作](https://github.com/yukihito-jokyu/aigaki/blob/293166428c4c36461eef4b6a2a645b48786704e9/docs/design/2-wails-canvaskit.md#結果)で、目標の平均毎秒 30 フレームに届いた。CPU 描画は 5 回とも届かず、背景ぼかしなどの画素も WebGL と違った |
| `MakeWebGLCanvasSurface`、別名の `MakeCanvasSurface`、CPU で描く `MakeSWCanvasSurface` を使わず、GPU コンテキストを 1 つ保って、大きさが変わったときに描画先だけを作り直す。使っていないことは、`frontend/render/webgl.test.ts` が調べる | `MakeWebGLCanvasSurface` は、呼ぶたびに GPU コンテキストを作り、失敗すると、`Error` ではない例外を投げるか、黙って CPU 描画に替わる |
| 画面には、描画に使う項目だけを専用の形で渡す | 保存の形を変えても、画面に響かない |
| 共通部品、変数、モードは画面側で解決する | プレビューと書き出しも、同じ処理を使う |
| 文書を受け取るたびに一覧を全部作り直し、文字の `Paragraph` は、文字、色、大きさ、幅が同じなら使い回す。使い終わったら `delete()` で wasm のメモリを解放する | 時間がかかるのは文字の並べ直しである。原本や変数の変更も、影響する要素の値が変わるので、参照を逆にたどらずに見つかる |
| `TextBlob` と `SkPicture` は使わない | どちらも fps の差を測れなかった。`TextBlob` は折り返しと行間を自分で組む必要があり、`SkPicture` は編集のたびに記録を作り直す。要素が増えて足りなくなったら、`TextBlob` を最初に見直す |
| フレームごとに `saveLayer` で囲み、はみ出した子を切り取る（#14 で人が承認） | 囲まないと、乗算と端の背景ぼかしが台紙の色と混ざり、書き出した画像と違って見える |
| 背景ぼかしの層は、`saveLayer` に渡す `Paint` のブレンドを `Src` にする | 既定の重ね描きでは、背面が半透明のとき、ぼける前の絵が透けて残る |
| 台紙もキャンバスの中に描く | 透明なキャンバスをページの背景に重ねると、半透明の画素の色が書き出しと違った。WebKit が、画面の色空間で重ねるためと推論する |
| キャンバスの画素の数を、画面の倍率に合わせる | 等倍の画素を引き伸ばすと、見てわかる差が出る |
| 画面外の要素は描かない | 描画の記録が減る |
| 全体表示の範囲には、画面の外の要素を省くときと同じ範囲を使う | 枠からはみ出した文字も収まる。フレームの中は、切り取られた範囲だけを数える |
| 倍率と位置は、ファイルとページの識別子を付けて WebView の `localStorage` に記録する | 文書の変更番号に触れず、Go の窓口も要らない。`catalog.sqlite` に置く形は、画面だけが使う値のために往復が増える。読み書きは `remembered.ts` だけが行うので、移すときもここだけを変える |
| 移動は `wheel`、ピンチは `gesturestart` と `gesturechange` で受ける | WKWebView は、ピンチを `ctrl` 付きの `wheel` では送らない |

### CanvasKit

| 決定 | 理由 |
|---|---|
| canvaskit-wasm 0.42.0 の標準ビルドを使う | 目標の速さに届いた。full ビルドを使わない理由は [export.md](../output/export.md) に書く |
| メモリに描いて画素を受け取る処理は、`frontend/render/pixels.ts` の `drawPixels` だけに置き、面を作ってから片付けるまでをその中で済ませる。描く途中で例外が出ても片付ける。ほかで作っていないことは、`frontend/render/pixels.test.ts` が調べる | `MakeSurface` の面を `delete()` で片付けると、画素のメモリが残る。`dispose()` なら残らない（[測定](https://github.com/yukihito-jokyu/aigaki/issues/103#issuecomment-8018545640)）。GPU の面は `delete()` でも残らないので、対象にしない |
| 取り込む画像は、渡す前に先頭のバイトを調べ、PNG と JPEG だけを通す | `MakeImageFromEncoded` は中身で形式を見分け、WebP、GIF、BMP、ICO も読む。使わない読み込み処理が、外から来たファイルで動く |
| 書体も先頭のバイトを調べ、WOFF と WOFF2 を通さない | 中の Brotli に、範囲外へ書き込む脆弱性がある（[一覧](../../../internal/bundled_libraries_test.go)） |
| 新しい版が出たら、npm の `gitHead` が指す Skia の `DEPS` で中のライブラリの版を調べ、[一覧](../app.md#同梱する-c-のライブラリ)を書き直して上げる | 中の版はアプリの側で上げられない |
| 配布の準備で、CanvasKit の中のライブラリと、同梱した書体の著作権表示もそろえる。libjpeg-turbo は「This software is based in part on the work of the Independent JPEG Group」の文を製品の文書に求める | npm の `LICENSE` には Skia の分しかない。書体の `frontend/fonts/LICENSE` は、ビルドしたアプリに入らない |

### 非表示のウィンドウ

AI の画像要求は、ウィンドウが隠れているときにも届く（#49）。

- `requestAnimationFrame` は止まるので、待たずに描く。文字の計測も描画も、呼べば動く。
- ページの処理全体が、途中で止まることもある。画面をロックした[試作](https://github.com/yukihito-jokyu/aigaki/blob/293166428c4c36461eef4b6a2a645b48786704e9/docs/design/4-composite-export.md#後の-issue-への影響)では、十数秒のうちに `setTimeout` も通信も進まなくなり、`NSProcessInfo` の `beginActivity` でも防げなかった。止まることを前提に、待ち時間の上限を決める。

## 失敗したとき

| 起きること | 動き |
|---|---|
| CanvasKit か書体を読み込めない | 「キャンバスを表示できませんでした。」と「もう一度読み込む」を出す。押すと読み込みからやり直す |
| 描く要素の一覧を作る途中で例外が出る（例: 入れ子が深すぎる） | 同じ文を出す |
| WebGL の描画先を作れないか、作る途中で例外が出る | 同じ文を出す。CPU 描画には替えない |
| WebGL のコンテキストが失われる | 同じ文を出し、戻るまで描かない。失われている間に CanvasKit を呼び続けると、CanvasKit が壊れ、コンテキストが戻っても描けなくなる。WebKit がコンテキストを戻すと、描き直して文を消す。戻らなければ「もう一度読み込む」で作り直す |
| 倍率と位置の記録が壊れている | 記録を使わず、全体を表示する |
| 倍率と位置を記録できない | 動かした画面を描き直す |

## まだ決めていないこと

- 画像は、データを画面に渡す道がまだない。灰色の枠と対角線を代わりに描く（#28）。
- ページを切り替える操作はまだない。先頭のページを表示する（#16）。
- 乗算などの合成方法は、文書の型にまだない（#25）。
- 線を持つ図形の外側の影に、線の太さを含めるか（#24）。含め、塗りのない線には線の形の影を付けることを提案する。その場合は、`makeStroked` と `PathOp.Union` で求めた輪郭を、キャンバスと SVG の両方で使う。
- 非表示のページが止まる条件と、防ぐ方法（#49）。#6 の試作では、画面をロックしたまま、隠して 35 秒放置した後も描けた。ロックを解いた画面では確かめていない。WebView を作る前に `inactiveSchedulingPolicy` を設定する方法は、試していない。
- 影、ぼかし、画像、拡大縮小の速度と、React の画面や Go との通信を伴う編集中の速度は、測っていない。
- トラックパッドの操作感、60 Hz を超えるディスプレイ、倍率が 1 倍の画面、外付けのディスプレイ、広色域（Display P3）の画像と色は、確かめていない。
