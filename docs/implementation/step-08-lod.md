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

表裏と Standard 鏡像は同じ `Texture` を参照し、解像度変更は `image` 差し替えで同期する。破棄済み・古い非同期ロードは generation で捨てる。表示中の LOD と同じでも、進行中の要求が別なら generation を進めて古い原本を捨てる。失敗した段は 2000ms 待ってから再要求する。最後に成功した画像は維持する。3D ZOOM は表示中 LOD ではなく原本 URL を使う。

キャッシュは decoded RGBA バイトを記録する。GPU 概算（RGBA8 mip）とは別。表示中の画像は残し、未使用分を LRU で件数 36 と 96MiB の試作上限まで落とす。trim は remember だけでなく apply と disposeSlot のあとにも行う。表示中だけで件数または 96MiB を超える場合は、live を捨てずに上限超過のままにする。adaptive の配分は現在 LOD と pending の大きい方を予約し、選択中の原本を優先する。72MiB を下回っても、上げ差分が収まる板だけ hold を外す。未登録画像は派生を使わず原本を読み、寸法が分かるまで概算 0、分かったあとは実寸で推計する。

## 計測

debug の「30秒計測」または `window.__galleryDebug.measure(30000)`。前景 30 秒以上。除外するのは hidden 区間と復帰直後 750ms だけ。hidden は rAF の `document.hidden` に加え `visibilitychange` でも切る。rAF が止まったタブでも、復帰時の巨大 delta を可視 stall にしない。可視中の 1 秒以上の stall は母数、前景時間、p95 に含める。計測中の各 frame では snapshot の sort をしない。記録するのは平均 FPS、中央 FPS、p95 フレーム時間、draw calls、`renderer.info.memory.textures`（個数）、前景時間、wall time、stall 件数、hidden/resume 除外件数。停止・画面離脱・連続 start は計測 promise を失敗として settle する。画像容量は RGBA8 mip 概算であり GPU 実測ではない。画面上の 0.5 秒 live FPS は非正式。

再現: `scripts/step8-verify.mjs`（スクショと LOD snapshot）、`scripts/step8-measure.mjs`（条件別 30 秒）、`scripts/step8-followup.mjs`（切替前後・細線・DPR 上限・17/30・ZOOM・2 条件計測）。どれも `puppeteer-core` とローカル Chrome が必要。

## この環境で取れた結果

環境: HeadlessChrome 157、DPR 1、SwiftShader。物理 PC / スマホではない。PC 55FPS・スマホ 30FPS の達成は主張しない。実機性能は未確認。

単体テスト 142/142、`ng build` 成功。製品入口では debug UI なし、画像リクエスト 13。可視 1.2 秒 stall を含めること、連続 start / cancel で promise が残らないこと、フォーカス解除後の原本キャンセル、512 固定切替後の遅延原本、dispose 後の cache 非復元、失敗 backoff、未使用 cache の byte 上限は単体テストで確認した。

概算容量（13板、ポスター含む）:

- baseline 探索: ~159.23 MiB、全枚原本
- adaptive 探索: ~11.02 MiB、全枚 512
- adaptive フォーカス作品01: ~29.77 MiB、対象のみ原本

PC 1265×720 Standard の投影長辺は、入口の手前作品で約 250px、フォーカスで約 340px。この条件では 512 が投影寸法を上回る。拡大スクショでも 512 と原本の差は小さかった。DPR 1.5 やより大きい投影では再確認が必要。

以前取得した 30 秒計測（修正前の meter。可視 stall を除外していた）:

| 条件 | 平均FPS | 中央FPS | p95 ms | draws | textures | frames | 前景 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PC High baseline 探索 | 1.76 | 1.43 | 950 | 128 | 15 | 53 | 30182 |
| PC High baseline フォーカス | 1.61 | 1.30 | 983 | 116 | 15 | 49 | 30399 |

修正後の meter で取れた 30 秒計測は 2 件。どちらも `failed: false`。クラウドが遅いのでこの 2 条件で止めた。

| 条件 | 平均FPS | 中央FPS | p95 ms | stall | 前景 ms | wall ms | draws | textures | 概算 MiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PC Standard adaptive 探索 | 3.44 | 3.53 | 617 | 2 / 2100ms | 30199 | 30199 | 115 | 14 | 11.02 |
| スマホ幅 390×844 Standard adaptive 作品07 | 5.29 | 5.71 | 383 | 0 | 30249 | 30249 | 61 | 10 | 17.85 |

この 2 件では hidden / resume 除外は 0。PC 探索の p95 617ms は stall 2 件を含む。スマホ計測の viewport は 390×844、deviceScaleFactor 1。画質確認のスマホは deviceScaleFactor 2 で、実装上限により DPR 1.5。

## 画質と切替

PC 1265×720 Standard adaptive。切替前は全枚 512、概算 ~11.02 MiB。作品01フォーカス後は対象のみ原本、周辺 512、概算 ~29.77 MiB。Standard 鏡像は表面と同じ絵。

ポップイン: フォーカス直後はカメラが寄っても 512 のまま。原本到着後に ~29.77 MiB へ上がる。到着前の拡大では線が少し柔らかい。到着後は原本に近い。急な切替フラッシュは、この静止画比較では目立たなかった。連続フレームのポップイン動画は未取得。

細線作品03、投影長辺約 381px。512 固定と原本固定を拡大比較した。512 は髪と輪郭がわずかに柔らかい。色と構図は保たれる。DPR 1 のこの投影では差は小さい。

スマホ 390×844、deviceScaleFactor 2、実装 DPR 1.5。作品07フォーカスは原本、投影約 509px、概算 ~17.85 MiB。顔と衣装の線は読める。鏡像も同期。

512 固定でフォーカスした 3D ZOOM の `src` は `/img/rin01.jpg`。表示は原本。

作品数 17: 17 板すべて 512、cache 13 件 / 8.27 MiB、GPU 概算 ~14.94 MiB、pending 0。作品数 30: 30 板すべて 512、cache 13 件、GPU 概算 ~25.96 MiB、pending 0。30 板でフォーカス→解除→NEXT を繰り返したあと pending 0。フォーカス中だけ対象が原本。解除後は 512 に戻り、往復の振動は見なかった。72MiB 概算上限には届いていない。

UI 確認では、adaptive のフォーカス、NEXT、PREV、解除、ツアー開始、baseline / 512 / adaptive の切替で作品面が残った。ABOUT から現行 2D ギャラリーへ移り、作品一覧と既存ライトボックスの開閉も確認した。動画は再生していない。

## 判定

計測の stall 除外と、表示 LOD と同じでも pending が違う場合の原本適用は直した。画質は前回レビューと同じ方向で、今回の切替前後・細線・DPR 1.5・鏡像でも採用検討を続けられる。製品既定は baseline のまま。adaptive の採否、ヒステリシス、72MiB / cache 上限は未決。

## 未確認

- 物理 PC / スマホでの 30 秒計測と暫定 55 / 30 FPS
- High/Standard/Low × 探索/フォーカス × PC/スマホ幅 × baseline/adaptive の残り計測
- 連続 NEXT/PREV 中の失敗ロード、dispose race の実ブラウザ再現（単体テストでは確認）
- ポップインの連続フレーム記録
- 72MiB を超える負荷での budgetHold 実画面（単体テストでは人工 fixture で往復しないことを確認）
- 採用する LOD 規則とメモリ上限
- 実機 FPS。統合後に確認する
