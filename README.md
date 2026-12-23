# aigaki

Mac 向けの画面デザインツール。

## 準備

Go 1.27、Node.js 26、Xcode のコマンドラインツール、Wails v3.1.0 が要る。Wails は次のコマンドで入れる。

```sh
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
```

## コマンド

| 目的 | コマンド |
|---|---|
| 起動 | `wails3 task run` |
| テストと型検査 | `wails3 task test` |
| ビルド | `wails3 task build` |

- ビルドすると `bin/aigaki.app` ができる。AI の依頼を受ける補助プログラムは、その中の `Contents/MacOS/designctl` にある。`designctl <操作の名前>` で操作を 1 つ頼み、`designctl mcp` で MCP のサーバーとして動く。
- どのコマンドも、Go から TypeScript の型と関数を先に生成する。
- 起動中のアプリがあると、`wails3 task run` は新しいビルドを起動せず、そのウィンドウを手前に出す。先にアプリを終了する。
