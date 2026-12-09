# DeepAAonWeb
DeepAA front-end on Web

# Model Data

[OsciiArt/DeepAA: make Ascii Art by Deep Learing (MIT License)](https://github.com/OsciiArt/DeepAA)

## Dependency
### Library

+ [Bootstrap v3 (MIT License)](http://getbootstrap.com/)
+ [transcranial/keras-js (MIT License)](https://github.com/transcranial/keras-js)
+ [scijs/ndarray (MIT LIcense)](https://github.com/scijs/ndarray)
+ [scijs/ndarray-ops (MIT License)](https://github.com/scijs/ndarray-ops)
+ [vuejs/vue (MIT License)](https://github.com/vuejs/vue)
+ [clipboard.js (MIT License)](https://clipboardjs.com/)

### Fonts

+ [keage/Saitamaar (MIT License)](https://github.com/keage/Saitamaar)

# DP + GPU 高速化版について (this fork)

推論とデコードを作り替えて高速化した版です。

- **推論**: keras-js を廃止し、ONNX Runtime Web に移行。モデルは元の
  `model_v2.bin` から重みを抽出して ONNX 化した `docs/model/model.onnx`
  （動的バッチ対応）。実行プロバイダは WebGPU 優先、失敗時は WASM に自動
  フォールバック（起動時にウォームアップ推論で実動確認してから切り替える）。
- **バッチ推論**: 1行分の全パッチ位置（最大で画像幅ぶん）をまとめて
  1 回の推論で処理し、全位置×全文字の確率マップを得る。
- **DP デコード**: 確率マップに対して行ごとに動的計画法で最適な文字の
  並びを決める（遷移 = 文字幅、スペース連続禁止・行頭スペース禁止の
  ルールは元の貪欲版と同一）。左から貪欲より行全体の尤度が高くなる。
- keras-js 版との数値一致は変換時に検証済み（確率の最大誤差 7.8e-07）。

## 再ビルド

```
npm install
npx webpack --mode production
# ONNX ランタイムの wasm を配置
cp node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.* docs/ort/
```

## モデル変換ツール (tools/)

- `extract_weights.js`: keras-js モデルから重みを `weights.json` に抽出
- `build_onnx.py`: `weights.json` から `docs/model/model.onnx` を生成
- `ref_outputs.js`: 検証用の keras-js 参照出力を `ref_io.json` に保存

## 追加の高速化（2026-12-07）と実測結果

- **全行一括推論**: 行単位ループをやめ、全行×全横位置を1つの通し
  インデックス空間にしてチャンク単位でストリーミング推論。バッチ
  バッファと確率マップは事前確保して再利用（確保し直しなし）。
- **DP**: Float64Array → Float32Array 化、スクラッチ配列は変換ごとに
  1回だけ確保して全行で再利用。出力は変更前とバイト単位で一致。
- **WebGPU**: `onnxruntime-web/all` バンドルに切り替え、WebGPU 単独で
  セッション作成＋ウォームアップが通った場合のみ WebGPU を使用し、
  実際に使われたプロバイダを `activeProvider` として記録するようにした。

実測（サンプル画像、このVMのヘッドレス Chrome、WASM 実行時）:

| バッチ | 推論 | パッチ生成+log変換 | DP | 合計 |
|---|---|---|---|---|
| 256 | 46.4s | 0.27s | 0.35s | 47.6s |
| 512 | 46.6s | 0.28s | 0.23s | 47.4s |
| 1024 | 46.9s | 0.29s | 0.23s | 47.8s |
| 2048 | 48.1s | 0.32s | 0.21s | 49.0s |

- 推論が全体の約98%。WASM（CPU）ではバッチサイズの影響は誤差範囲で、
  既定値は 1024（GPU でのディスパッチ償却とメモリのバランス）。
- DP は全体の 0.5% 程度しかなく、Web Worker 並列化は転送コスト
  （確率マップ約35MB）が利益を上回るため見送り。
- どのバッチサイズでも出力は完全に同一（md5 一致）。

## PNG連番の一括変換

ブラウザ版には、PNGフォルダ内の画像を連番TXTへ変換する一括変換欄を追加しています。

1. 「PNGフォルダを選択」で連番PNGが入ったフォルダを選択します（フォルダ直下のみを対象にします）。
2. 「TXT出力フォルダを選択」で出力先を選びます。
3. 「全画像共通 Output Width」を指定して一括変換を開始します。

ファイル名は自然順（例: `frame1.png`, `frame2.png`, `frame10.png`）で処理し、拡張子を `.txt` に置き換えて保存します。全画像に同じ Output Width を適用します。既存TXTのスキップ、中止、失敗ファイルの表示に対応しています。

フォルダの読み書きには File System Access API を使用するため、HTTPSで配信されたページをChromeまたはEdgeで開いてください。ファイルはブラウザ内で処理し、画像を外部サーバーへアップロードしません。
