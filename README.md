# MRI GIS API 與全螢幕地圖

這個小專案提供兩項功能：

1. 一個只顯示地圖的 MRI 網頁。
2. 一個可供其他程式呼叫的 GeoJSON API：`/api/mri`。

## 網頁與每月統計

在 iPad 或其他裝置的瀏覽器開啟 [香港蚊患風險地圖](https://tommyzhang316.github.io/mri-map-viewer/)。網頁顯示食物環境衞生署的分區誘蚊產卵器指數，圖表按月點算指數達第 3 或第 4 級（≥20%）的已公布監察地區。點選月份會切換地圖。食環署由[空間數據共享平台](https://data.gov.hk/tc-data/dataset/hk-fehd-fehddengue-fehd-dengue-surveillance)提供資料，每月已公布的地區數可能不同。

嶺南大學的[實時風險指數與三天預測](https://geoaimq.ln.edu.hk/tc/mosquito-risk-map)由嶺南大學網站提供。GitHub Pages 以 `docs/` 發布靜態網頁。下方的 Node.js 啟動方式提供原有 MRI 檢視器及 API。

如有 COPA 屋邨的每月捕蚊總數，可在網頁選擇 UTF-8 CSV 檔案。欄位為 `month,estate,count`，月份使用 `YYYY-MM`，每個屋邨每月一列，數量為零或正整數。網頁在裝置上讀取檔案，關閉或重新整理後清除資料。

## 啟動

電腦需要 Node.js 18 或更新版本。在這個資料夾開啟終端機後執行：

```powershell
node server.mjs
```

然後開啟：

- 地圖：<http://127.0.0.1:4173>
- GeoJSON：<http://127.0.0.1:4173/api/mri>
- 健康檢查：<http://127.0.0.1:4173/api/health>

也可以在 Windows 中按兩下 `start.bat`。

## GIS 資料欄位

API 回傳標準 GeoJSON `FeatureCollection`，主要欄位如下：

- `MRI`：目前蚊患風險指數。
- `MRIP1`：預測 1 天後。
- `MRIP2`：預測 2 天後。
- `MRIP3`：預測 3 天後。
- `name`、`name_tc`、`name_sc`：地區名稱。
- `config.lastUpdate`：Unix 毫秒格式的更新時間。

原始資料地址：<https://geoaimq.ln.edu.hk/data/mri.geojson>

## 為甚麼需要代理

原始 GeoJSON 地址目前可以直接下載，但伺服器沒有回傳 `Access-Control-Allow-Origin`。桌面 GIS、後端程式及命令列通常可以直接讀取；另一個網站中的瀏覽器 JavaScript 會受到跨網域限制。

`server.mjs` 會代為讀取原始資料、快取 5 分鐘，並透過同源 `/api/mri` 提供給地圖。API 也回傳 `Access-Control-Allow-Origin: *`，方便其他前端呼叫。

## QGIS

啟動服務後，在 QGIS 使用：

1. 圖層 > 加入圖層 > 加入向量圖層。
2. 來源類型選擇「協定」。
3. 類型選擇 `GeoJSON`。
4. URI 輸入 `http://127.0.0.1:4173/api/mri`。

如不需要瀏覽器網頁，也可以嘗試直接輸入原始資料地址。

## 部署

把整個資料夾部署到支援 Node.js 18 或更新版本的平台，啟動指令設為：

```text
node server.mjs
```

平台一般會自動設定 `PORT`；伺服器已經支援這個環境變數。

## 使用提醒

這不是嶺南大學公布的正式 API，原始檔案地址、欄位或更新安排將來可能改變。正式使用時應保留快取、錯誤處理及來源說明，並先確認資料使用條款。
