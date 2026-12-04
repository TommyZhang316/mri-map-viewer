# MRI GIS API 與全螢幕地圖

這個小專案提供兩項功能：

1. 一個只顯示地圖的 MRI 網頁。
2. 一個可供其他程式呼叫的 GeoJSON API：`/api/mri`。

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
