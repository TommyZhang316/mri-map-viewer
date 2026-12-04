const MRI_API = "/api/mri";
const MAP_CENTER = [22.35, 114.15];
const MAP_ZOOM = 11;

const fields = {
  MRI: "目前 MRI",
  MRIP1: "預測 1 天後",
  MRIP2: "預測 2 天後",
  MRIP3: "預測 3 天後",
};

const riskColors = {
  1: "#d9efc2",
  2: "#addd9c",
  3: "#72c28b",
  4: "#f1d567",
  5: "#eea75f",
  6: "#df7456",
  7: "#c7494e",
  8: "#852f47",
};

let activeField = "MRI";
let geoJsonLayer = null;
let geoJsonData = null;

const loadState = document.querySelector("#load-state");
const loadTitle = document.querySelector("#load-title");
const loadDetail = document.querySelector("#load-detail");
const retryButton = document.querySelector("#retry-button");
const lastUpdated = document.querySelector("#last-updated");

const map = L.map("map", {
  center: MAP_CENTER,
  zoom: MAP_ZOOM,
  minZoom: 9,
  maxZoom: 19,
  zoomControl: false,
  preferCanvas: true,
});

const mapResizeObserver = new ResizeObserver(() => {
  map.invalidateSize({ pan: false });
});
mapResizeObserver.observe(document.querySelector(".map-shell"));

map.createPane("labels");
map.getPane("labels").style.zIndex = 420;
map.getPane("labels").style.pointerEvents = "none";

L.tileLayer(
  "https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png",
  {
    minZoom: 9,
    maxZoom: 19,
    attribution: "Hong Kong Lands Department",
  },
).addTo(map);

L.tileLayer(
  "https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/label/hk/en/WGS84/{z}/{x}/{y}.png",
  {
    minZoom: 9,
    maxZoom: 19,
    pane: "labels",
    attribution: "Hong Kong Lands Department",
  },
).addTo(map);

L.control.zoom({ position: "bottomright" }).addTo(map);

function normalizeRisk(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return null;
  return Math.max(1, Math.min(8, Math.round(numericValue)));
}

function getFeatureRisk(feature) {
  return normalizeRisk(feature?.properties?.[activeField]);
}

function getStyle(feature) {
  const risk = getFeatureRisk(feature);
  return {
    color: "rgba(45, 58, 52, 0.55)",
    weight: 0.65,
    fillColor: riskColors[risk] || "#b6c1bb",
    fillOpacity: risk ? 0.72 : 0.25,
  };
}

function getAreaName(properties = {}) {
  return properties.name_tc || properties.name || properties.name_sc || "未命名區域";
}

function getTooltip(feature) {
  const properties = feature.properties || {};
  const value = properties[activeField];
  const displayValue = Number.isFinite(Number(value)) ? value : "沒有資料";
  return `
    <div class="mri-tooltip">
      <strong>${escapeHtml(getAreaName(properties))}</strong>
      <span>${fields[activeField]}：${escapeHtml(String(displayValue))}</span>
    </div>
  `;
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };
    return entities[character];
  });
}

function bindFeature(feature, layer) {
  layer.bindTooltip(() => getTooltip(feature), {
    sticky: true,
    direction: "top",
    opacity: 0.96,
  });

  layer.on({
    mouseover: () => {
      layer.setStyle({ color: "#17211d", weight: 1.8, fillOpacity: 0.84 });
      layer.bringToFront();
    },
    mouseout: () => {
      geoJsonLayer.resetStyle(layer);
    },
    click: () => {
      if (layer.getBounds) {
        map.fitBounds(layer.getBounds(), { maxZoom: 15, padding: [30, 30] });
      }
    },
  });
}

function renderLayer() {
  if (!geoJsonData) return;

  if (geoJsonLayer) {
    geoJsonLayer.remove();
  }

  geoJsonLayer = L.geoJSON(geoJsonData, {
    style: getStyle,
    onEachFeature: bindFeature,
    renderer: L.canvas({ padding: 0.25 }),
  }).addTo(map);

  const bounds = geoJsonLayer.getBounds();
  if (bounds.isValid()) {
    map.fitBounds(bounds, { padding: [18, 18], maxZoom: 12 });
  }
}

function selectField(field) {
  if (!fields[field] || field === activeField) return;
  activeField = field;
  document.querySelectorAll(".period-button").forEach((button) => {
    const isActive = button.dataset.field === field;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });

  if (geoJsonLayer) {
    geoJsonLayer.eachLayer((layer) => {
      layer.setStyle(getStyle(layer.feature));
      if (layer.getTooltip()) {
        layer.setTooltipContent(getTooltip(layer.feature));
      }
    });
  }
}

function formatTimestamp(timestamp) {
  const date = new Date(Number(timestamp));
  if (Number.isNaN(date.getTime())) return "更新時間未知";
  return `資料更新：${new Intl.DateTimeFormat("zh-HK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Hong_Kong",
  }).format(date)}`;
}

function showLoading() {
  loadState.classList.remove("is-hidden");
  loadTitle.textContent = "正在載入 MRI GIS 資料";
  loadDetail.textContent = "首次讀取約 3 MB，請稍候";
  retryButton.hidden = true;
}

function showError(error) {
  loadState.classList.remove("is-hidden");
  loadTitle.textContent = "暫時無法取得 MRI 資料";
  loadDetail.textContent = error.message || "請檢查網絡連線後重試";
  retryButton.hidden = false;
}

function hideLoading() {
  loadState.classList.add("is-hidden");
}

async function loadMri() {
  showLoading();
  try {
    const response = await fetch(MRI_API, { headers: { Accept: "application/geo+json" } });
    if (!response.ok) {
      throw new Error(`API 回傳 ${response.status}`);
    }

    const data = await response.json();
    if (data.type !== "FeatureCollection" || !Array.isArray(data.features)) {
      throw new Error("API 沒有回傳有效的 GeoJSON FeatureCollection");
    }

    geoJsonData = data;
    renderLayer();
    lastUpdated.textContent = `${formatTimestamp(data.config?.lastUpdate)}，${data.features.length.toLocaleString("zh-HK")} 個區域`;
    hideLoading();
  } catch (error) {
    showError(error);
  }
}

function buildLegend() {
  const container = document.querySelector("#legend-items");
  container.replaceChildren(
    ...Object.entries(riskColors).map(([level, color]) => {
      const item = document.createElement("div");
      item.className = "legend-item";

      const swatch = document.createElement("span");
      swatch.className = "legend-swatch";
      swatch.style.backgroundColor = color;

      const label = document.createElement("span");
      label.textContent = level;

      item.append(swatch, label);
      return item;
    }),
  );
}

document.querySelectorAll(".period-button").forEach((button) => {
  button.setAttribute("aria-pressed", String(button.dataset.field === activeField));
  button.addEventListener("click", () => selectField(button.dataset.field));
});

retryButton.addEventListener("click", loadMri);

buildLegend();
loadMri();
