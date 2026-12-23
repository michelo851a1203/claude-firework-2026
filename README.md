# 台北 101 跨年煙火

用 three.js 製作的第一人稱 3D 場景。站在信義區，重看 2005 年（第一場）與 2022 到 2026 年的台北 101 跨年煙火，最後一個選項是原創的 Claude 特別版，以立體的 Clawd 煙火收尾。

非官方作品，與台北 101 及 Anthropic 無關。

## 操作

| 動作 | 電腦 | 手機 |
| --- | --- | --- |
| 移動 | WASD，按住 Shift 奔跑 | 左下搖桿 |
| 轉動視角 | 滑鼠、拖曳或觸控板 | 拖曳畫面 |
| 縮放 | 觸控板雙指開合 | 雙指縮放 |
| 跳躍 | 空白鍵 | 「跳」按鈕 |
| 切換視角地點 | 數字鍵 1 到 9 | 「視角」選單 |
| 自由飛行 | F（空白鍵上升、C 下降） | 無 |
| 切換年份 | 右上角按鈕，或 [ 和 ] | 上方按鈕 |
| 其他 | Enter 開始倒數、P 暫停、R 回到倒數前、M 靜音、H 隱藏介面 | 下方按鈕 |

網址參數可直接跳到特定畫面，例如 `?show=claude&view=lake&t=165&auto`。`show` 可用 2005、2022 到 2026、claude；`view` 可用 plaza、lake、street、west、south、hill、base、xinyi、air。

進場或切換年份後會停在倒數前，可以先選觀看地點或四處走動，按「開始倒數」才會開始。

## 開發

```sh
bun install
bun run dev
bun run build
```

## 部署到 GitHub Pages

1. 把這個資料夾的內容放在 repo 根目錄（`.github` 必須在最上層）。
2. 到 repo 的 Settings → Pages，把 Source 設成 GitHub Actions。
3. 推送到 `main` 或 `master`，`.github/workflows/deploy.yml` 會自動建置並發布。

資源使用相對路徑，repo 名稱不需要另外設定。

## 哪些有依據，哪些是推定

每一年的「考據」面板會分開列出。大致如下：

- **有紀錄**：施放秒數、章節名稱、公布的發數、招牌造型、是否使用 T-Pad 燈網與雷射。
- **歷史氣象資料**：當晚零時的風速、風向與氣溫，來自 ERA5 再分析資料。煙霧和火星依此飄移。
- **推定**：每一拍的施放位置、多數配色、燈光細節。公開資料沒有完整的施放腳本。
- **原創**：配樂是程式即時合成的，沒有使用當年的歌曲。

## 資料來源

- 建物、道路、綠地與水域：© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL 授權。`public/data/city.json` 由 `scripts/build-city.mjs` 轉換而來，同樣適用 ODbL。
- 氣象與高程：[Open-Meteo](https://open-meteo.com/)（ERA5、Copernicus DEM）。
- 各年煙火的新聞來源列在「考據」面板。
