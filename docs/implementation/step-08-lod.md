# Step 8 試作: 作品画像の解像度切替と前景計測

採用未決の独立試作。基点は PR #14 `acb445220772ac82f24e4ea3e54816bd1f21ca6b`。水面・配置・HUD・製品既定は変えていない。製品既定の画像読み込みは現行どおり全枚原本。

## 比較方法

`?debug=1` のときだけ `lod` を選べる。`debug` なしの `lod=adaptive` は現行のまま。

| 値 | 内容 |
| --- | --- |
| `baseline` | 現行。全枚原本 |
| `adaptive` | 試作。投影長辺 × DPR で 512 / 1024 / 原本を切替。フォーカス中は原本 |
| `512` / `1024` / `original` | 固定比較 |

ヒステリシス試作値: 上げ 1.08、下げ 0.82、下げ待ち 420ms。フォーカスは待たずに原本へ上げる。上位画像の到着まで下位を表示する。

低解像度は原本を変更せず `scripts/generate-lod-assets.mjs` で生成する。縦横比、sRGB、原本 SHA-256、手順は `img/lod/manifest.json`。作品追加時は同じスクリプトを再実行する。動画は既存の `mqdefault` ポスターのみ。

表裏と Standard 鏡像は同じ `Texture` を参照し、解像度変更は `image` 差し替えで同期する。破棄済み・古い非同期ロードは generation で捨てる。

## 計測

debug の「30秒計測」または `window.__galleryDebug.measure(30000)`。前景 30 秒以上、`document.hidden` と復帰直後 750ms を除外。平均 FPS、中央 FPS、p95 フレーム時間、draw calls、`renderer.info.memory.textures`（個数）。画像容量は RGBA8 mip 概算であり GPU 実測ではない。画面上の 0.5 秒 live FPS は非正式。

再現: `scripts/step8-verify.mjs`（スクショと LOD snapshot）、`scripts/step8-measure.mjs`（条件別 30 秒）。どちらも `puppeteer-core` とローカル Chrome が必要。

## この環境で取れた結果

環境: HeadlessChrome 157、DPR 1、SwiftShader。物理 PC / スマホではない。PC 55FPS・スマホ 30FPS の達成は主張しない。実機性能は未確認。

単体テスト 132/132、`ng build` 成功。製品入口では debug UI なし、画像リクエスト 13。

概算容量（13板、ポスター含む）:

- baseline 探索: ~159.23 MiB、全枚原本
- adaptive 探索: ~11.02 MiB、全枚 512
- adaptive フォーカス作品01: ~29.77 MiB、対象のみ原本

PC 1265×720 Standard の投影長辺は、入口の手前作品で約 250px、フォーカスで約 340px。この条件では 512 が投影寸法を上回る。拡大スクショでも 512 と原本の差は小さかった。DPR 1.5 やより大きい投影では再確認が必要。

取得できた 30 秒計測は 2 件だけ。

| 条件 | 平均FPS | 中央FPS | p95 ms | draws | textures | frames | 前景 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PC High baseline 探索 | 1.76 | 1.43 | 950 | 128 | 15 | 53 | 30182 |
| PC High baseline フォーカス | 1.61 | 1.30 | 983 | 116 | 15 | 49 | 30399 |

3 件目以降は Puppeteer の protocol timeout で中断。High/Standard/Low、adaptive、スマホ幅の 30 秒値は未取得。

UI 確認では、adaptive のフォーカス、NEXT、PREV、解除、ツアー開始、baseline / 512 / adaptive の切替で作品面が残った。ABOUT から現行 2D ギャラリーへ移り、作品一覧と既存ライトボックスの開閉も確認した。動画は再生していない。3D の ZOOM 原本表示は未確認。

## 未確認

- 物理 PC / スマホでの 30 秒計測と暫定 FPS 目標
- High/Standard/Low × 探索/フォーカス × PC/スマホ幅 × baseline/adaptive の残り計測
- 連続 NEXT/PREV 中の失敗ロード、dispose race の実ブラウザ再現（単体テストでは確認）
- 3D フォーカス中の ZOOM 原本表示
- 作品数 17/30 でのキャッシュ上限
- 採用する LOD 規則とメモリ上限
