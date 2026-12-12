# TEXFORGE

**[TEXFORGE をブラウザで開く](https://sinshu.github.io/texture-maker-astra63/)**

DOS 時代の FPS をイメージした壁面テクスチャの自動生成ツールです。[index.html](index.html) をブラウザで開くと 12 枚生成します。ビルド、外部ライブラリ、画像素材、通信は不要です。

- **ランダム生成** または **R** で全件を更新します。「さらに12枚生成」で現在の結果に追加できます。
- 初期サイズは 64×128 px です。64×64、128×128 のほか、幅・高さをそれぞれ 32〜512 px の整数で指定できます。サイズ変更時はシードを維持し、縦横比に合わせて部品を配置します。
- タイル表示は単体、2×2、3×3 の切り替えです。PNG は常に原寸の 1 枚です。
- しおりマークは現在のブラウザのローカルストレージに命令列を保存します。別の環境で再現するときは画像をクリックして「命令列 JSON」を保存し、同じバージョンの「使い方」から開けます。ブラウザの読み込み対象は書き出したままのファイルです。

## 自動生成に組み込む

[engine.js](engine.js) はブラウザの描画機能に依存しません。ブラウザでは通常の script タグで読み込むと `TexForge` を使えます。Node.js では次のように使います。

```js
const TexForge = require('./engine.js');
const program = TexForge.recipe(12000);
const json = JSON.stringify(program);
const rgba = TexForge.render(JSON.parse(json));
// rgba は上の行から左→右に並ぶ 64 × 128 × 4 バイトの Uint8ClampedArray
```

`recipe(seed, width, height, kind)` のシードは符号なし 32 ビット整数です。画面の SEED は 16 進表記なので `parseInt('00002EE0', 16)` のように変換します。第 4 引数を省くとシードから種類を決めます。明示的に選ぶ場合は `TexForge.kinds` の値を渡してください。たとえば `'prison'` で格子窓、`'turbine'` で発光する炉心を生成します。

命令列の `steps` は下地のノイズ、石積みや鋼板、窓・配管などを描く命令の配列です。各命令は乱数の初期値と描画パラメータを持ちます。`render` は `version`、`width`、`height`、`steps` だけで描き直せます。直接呼び出すときは信頼できる命令列を使ってください。

ノイズの格子点と描画先の座標を上下左右に折り返し、レンガの段数と配管の継ぎ手の数を周期に合わせます。境界をまたぐ部品も反対側に続きます。

## テスト

Node.js で `node --test engine.test.js` を実行します。JSON 復元時の画素一致、各サイズでの塗り残し、部品を 1 周期移動したときの画素一致を検証します。
