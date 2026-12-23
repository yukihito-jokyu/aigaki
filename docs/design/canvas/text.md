# 文字の入力と書体

キャンバスの上で日本語を編集する方法と、Mac の書体を読み込んで使う方法の設計書である。まだ作っていない（#26、#27 で作る）。

## 処理の流れ

```mermaid
sequenceDiagram
    participant 人
    participant 入力欄 as 見えない textarea
    participant 画面 as 画面の処理
    participant キャンバス as CanvasKit
    participant Go as Go（Core Text）

    Note over 人,Go: 書体を選ぶ
    人->>画面: 1. 一覧から書体を選ぶ
    画面->>Go: 2. その書体のデータを求める
    Go-->>画面: 3. 全部の表を、単独の書体ファイルに組み直して返す
    画面->>キャンバス: 4. MakeTypefaceFromData で読めるかを確かめる
    alt 読める
        画面->>キャンバス: 5. 書体ごとの名前で登録する
    else 読めない
        画面->>画面: 6. 同梱の Noto Sans JP で描く。元の指定は残す
    end

    Note over 人,Go: 文字を編集する
    人->>入力欄: 7. キーを打つ
    入力欄->>画面: 8. キーと文字の変化
    alt 変換中のキー
        画面->>画面: 9. 編集の操作をしない
    else 変換中ではないキー
        画面->>画面: 10. 編集の終了やカーソルの移動を行う
    end
    画面->>キャンバス: 11. textarea の値から Paragraph を作り、文字、下線、選択範囲、カーソルを描く
    画面->>入力欄: 12. 描いた文字の位置に合わせて textarea をずらす
```

## 決めたこと

根拠の測定と試験は、[試作の記録](https://github.com/yukihito-jokyu/aigaki/blob/293166428c4c36461eef4b6a2a645b48786704e9/docs/design/3-japanese-text.md)にある。

### 入力

| 決定 | 理由 |
|---|---|
| 編集中も確定後も、キャンバスに `Paragraph` で描く。変換中の文字、下線、選択範囲、カーソルも、同じ `Paragraph` から描く | 編集の前後で折り返しが変わらない。WebKit の折り返しは、試したどの設定でも `Paragraph` と一致しなかった |
| 入力欄は `opacity: 0` の `textarea` とし、文字の位置に重ねる。入力と変換だけを受け持たせる | 文字色を透明にするだけでは、WebKit の選択範囲や変換中の下線が、違う位置に出る |
| `isComposing` が真か、`keyCode` が 229 の `keydown` では、編集の操作をしない | 変換を確定する Enter の `keydown` は `compositionend` の後に届き、`isComposing` は false である。`isComposing` だけを見ると、編集が終わる |
| 確定した文字は、`compositionend` の `data` ではなく `textarea` の値から読む | 変換中にほかの場所を押すと、`data` が空になる |
| 同じ CSS の見えない `div` で WebKit での文字の位置を調べ、描いた文字に合うように `textarea` をずらす | macOS は、`textarea` の中の文字の位置に変換の候補を出す |
| 上下の矢印キー、⌘ と左右の矢印キー、マウスでの選択は、`Paragraph` から位置を求める。折り返しの位置は、`getGlyphPositionAtCoordinate` の `affinity` で区別する | `textarea` とは折り返しが違う。前の行の末尾と次の行の先頭は、同じ番号になる |

`Paragraph` は、句読点と閉じかっこの前では、ふつうは行を分けない。ただし、切れない並びが枠より広いときと、空白の直後では、行頭に来ることがある。改行位置を渡す `setLineBreaksUtf16` は、標準ビルドでは効かない。

### 書体

| 決定 | 理由 |
|---|---|
| 一覧は、Go から Core Text の `CTFontCollectionCreateFromAvailableFonts` で作る。データは、選ばれた書体だけを 1 つずつ読み込む | 大きい書体は、データだけで 188 MB ある |
| データは `CTFontCopyTable` で全部の表を読み、単独の書体ファイルの形に組み直す | `.ttc` から切り出す方法では、見つけられない書体があった |
| 1 書体ごとに、PostScript 名とファイルの場所をつないだ名前で登録する。`Paragraph` には `fontFamilies` でその名前だけを渡し、`fontStyle` は指定しない | 同じ PostScript 名の書体がある。太さや傾きで選ばせると、CanvasKit が別の書体を選ぶか、偽の太字や偽の斜体を作る |
| 可変書体は、`kCTFontVariationAttribute` が返す軸の値を、すべてそのまま `fontVariations` に渡す | 渡さないと、どの太さも既定の形になる。軸の範囲は書体ごとに違うので、100〜900 の値に直さない |
| 太さと斜体の変更は、書体の切り替えとして扱う | 登録名だけで書体が決まる |
| 太さの一覧には、スタイル名（`kCTFontStyleNameAttribute`）を並べる。Core Text の太さの値、`usWeightClass`、スタイル名の順に比べて並べる | 太さの値は、違う書体で重なる |
| 代替の書体は、同梱の Noto Sans JP Regular（noto-cjk の Sans2.004、SIL Open Font License 1.1）にする。元の書体の指定は残す | 書体がない Mac でも描ける。代替は自動では太くならず、Bold も Regular の太さになる |
| Core Text では描かない | CanvasKit で読めない書体は、輪郭が `hvgl` 表にある PingFang だけだった。2 つの計算を使い分けると、書体によって改行の規則が変わる。画像で描くと、拡大のたびに作り直しが要る |

## 失敗したとき

CanvasKit は、どの失敗でもエラーを出さず、代替の書体で描く。代替にもない文字は、四角の記号になる。描く前に確かめる。

| 起きること | 確かめ方と動き |
|---|---|
| 文書の書体が Mac にない | 文書を開いたときに、Core Text の一覧と照合する。Core Text は、ない書体を頼むと別の書体を返すので、返った PostScript 名を頼んだ名前と比べる |
| データが壊れている、`hvgl` の書体である | `MakeTypefaceFromData` が `null` を返す。`registerFont` は例外を出さないので、成否を判断できない |
| 書体にも代替にも文字がない | `unresolvedCodepoints()` に出る。`CTFontCreateForString` が選んだ書体を追加で登録すると描ける |

## まだ決めていないこと

人が決めること（#26）

- 変換していない Enter で、編集を終えるか、改行するか。
- 変換していない Escape で、編集を確定するか、編集前に戻すか。
- 小さい仮名と「ー」を行頭に置くことを許すか。いまは枠が広くても行頭に来る。前に U+2060 を入れると、句読点と同じ扱いになる。
- 絵文字を描くために、188 MB の Apple Color Emoji を読み込んでよいか。
- 太字や斜体の書体がないファミリーで、選べないままにするか、偽の太字や斜体を作らせるか。
- `hvgl` の書体を、一覧から除くか、代替の書体で見せるか、`CTFontCreatePathForGlyph` で輪郭を取り出して描くか。

作るときに決めること、確かめること

- 書体の指定として、文書に保存する項目。ファイルの場所は、Mac によって違いうる。
- 書体の埋め込みの可否（`fsType`）の扱い。
- 書体を足し続けると、`registerFont` が `memory access out of bounds` で止まることがある。原因は調べていない。
- 入力欄に焦点を移してから 60 ms 以内にコードで送ったキーは、変換を通らずに英字のまま入ることがあった。人の操作で起きるかは確かめていない。
- 実物のかな漢字変換で、変換中に枠の外を押したときの動きと、候補の窓の位置。ほかの日本語入力ソフト。⌘ と左右の矢印キー、マウスでのドラッグ選択。
- Noto Sans JP 以外での行頭の禁則、WebGL での太さと斜体の画素、縦書き、右から左に書く文字。
