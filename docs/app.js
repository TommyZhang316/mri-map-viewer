import { indexValue, loadSurveyHistory, loadSurveyMap, monthLabel, readCopaCsv } from "./data.mjs";

const periodSelect = document.querySelector("#map-period");
const mapCoverage = document.querySelector("#map-coverage");
const retryButton = document.querySelector("#map-retry");
const chart = document.querySelector("#monthly-chart");
const chartTitle = document.querySelector("#monthly-title");
const chartDescription = document.querySelector("#chart-description");
const chartSummary = document.querySelector("#chart-summary");
const chartNote = document.querySelector("#chart-note");
const estateFilter = document.querySelector("#estate-filter");
const estateSelect = document.querySelector("#estate");
const fileInput = document.querySelector("#copa-file");
const importStatus = document.querySelector("#import-status");
const resetButton = document.querySelector("#reset-chart");
const numberFormat = new Intl.NumberFormat("zh-HK");
const compactFormat = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const surveyColors = ["#8abfa4", "#e8be53", "#d76645", "#8e519e"];

let surveyHistory = [];
let selectedPeriod;
let surveyLayer;
let mapRequest = 0;
let copaData;
let selectedCopaPeriod;
let fileRequest = 0;

const leaflet = window.L;
const map = leaflet?.map("map", {
  center: [22.35, 114.15], zoom: 11, minZoom: 9, maxZoom: 19, zoomSnap: 0.25,
});

if (map) {
  leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    minZoom: 9,
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  new ResizeObserver(() => map.invalidateSize({ pan: false }))
    .observe(document.querySelector(".map-frame"));
}

function surveyStyle({ properties }) {
  const index = indexValue(properties.AGI);
  const level = index === null ? -1 : [5, 20, 40, 101].findIndex((limit) => index < limit);
  return {
    color: "#304338",
    weight: 1,
    fillColor: surveyColors[level] ?? "#aeb9b2",
    fillOpacity: level < 0 ? 0.3 : 0.7,
  };
}

function surveyPopup({ properties }) {
  const content = document.createElement("div");
  const area = document.createElement("strong");
  const details = document.createElement("p");
  const index = indexValue(properties.AGI);
  const density = properties.ADI;
  area.textContent = properties.LOCATION_C || properties.LOCATION || "監察地區";
  const densityLabel = typeof density === "number" && density >= 0 ? density.toFixed(1) : "無數據";
  details.textContent = `誘蚊產卵器指數 ${index === null ? "無數據" : `${index}%`} · 密度指數 ${densityLabel}`;
  content.append(area, details);
  return content;
}

async function selectSurveyPeriod(month) {
  const period = surveyHistory.find((item) => item.month === month && item.reported);
  if (!period) return;

  const request = ++mapRequest;
  const firstView = !surveyLayer;
  selectedPeriod = month;
  periodSelect.value = month;
  retryButton.hidden = true;
  if (!copaData) renderChart();

  if (!map) {
    mapCoverage.textContent = "地圖未能載入。每月數據仍可查看。";
    return;
  }
  surveyLayer?.remove();
  mapCoverage.textContent = `正在讀取 ${monthLabel(month)} 地圖…`;

  try {
    const data = await loadSurveyMap(month);
    if (request !== mapRequest) return;
    surveyLayer = leaflet.geoJSON(data, {
      style: surveyStyle,
      onEachFeature: (feature, layer) => layer.bindPopup(surveyPopup(feature)),
    }).addTo(map);
    const bounds = surveyLayer.getBounds();
    if (firstView && bounds.isValid()) map.fitBounds(bounds, { padding: [18, 18], maxZoom: 12 });
    mapCoverage.textContent = `${monthLabel(month)} · ${period.reported} 個已公布監察地區`;
  } catch (error) {
    if (request !== mapRequest) return;
    console.warn(error);
    mapCoverage.textContent = `${monthLabel(month)}地圖暫時未能載入。`;
    retryButton.hidden = false;
  }
}

function renderChart() {
  const isCopa = Boolean(copaData);
  const rows = isCopa ? copaData.get(estateSelect.value).slice(-12) : surveyHistory;
  const selection = isCopa ? selectedCopaPeriod : selectedPeriod;
  chartTitle.textContent = isCopa ? "每月屋邨捕蚊數量" : "每月監察地區數目";
  chartDescription.textContent = isCopa
    ? `COPA 匯入資料 · ${estateSelect.value}`
    : "誘蚊產卵器指數達第 3 或第 4 級（≥20%）的地區";
  chartNote.textContent = isCopa
    ? "顯示最近最多 12 個有記錄的月份，單位為隻。"
    : "圖表以已公布的監察地區計算。輕點月份可切換地圖。";
  chart.setAttribute("aria-label", chartTitle.textContent);

  const active = rows.find(({ month }) => month === selection);
  if (active) {
    const amount = numberFormat.format(active.count);
    chartSummary.textContent = isCopa
      ? `${monthLabel(active.month)} · ${amount} 隻`
      : `${monthLabel(active.month)} · ${amount} 個達第 3 或第 4 級 / ${active.reported} 個已公布`;
  } else {
    chartSummary.textContent = "暫時未能讀取每月數據。";
  }

  const maximum = Math.max(1, ...rows.map(({ count }) => count ?? 0));
  chart.replaceChildren(...rows.map(({ month, count, reported }) => {
    const button = document.createElement("button");
    const plot = document.createElement("span");
    const bar = document.createElement("span");
    const value = document.createElement("span");
    const label = document.createElement("span");

    button.className = "chart-month";
    button.type = "button";
    button.dataset.month = month;
    button.disabled = count === null;
    button.setAttribute("aria-pressed", String(month === selection));
    const description = count === null ? "無數據" : `${numberFormat.format(count)}${isCopa ? " 隻" : ` / ${reported} 個已公布監察地區`}`;
    button.setAttribute("aria-label", `${monthLabel(month)} ${description}`);
    button.title = `${monthLabel(month)} ${description}`;
    plot.className = "chart-plot";
    bar.className = "chart-bar";
    bar.style.setProperty("--bar-height", `${((count ?? 0) / maximum) * 100}%`);
    value.className = "chart-value";
    value.textContent = count === null ? "–" : compactFormat.format(count);
    label.className = "chart-label";
    const [year, monthNumber] = month.split("-");
    label.textContent = Number(monthNumber);
    if (monthNumber === "01" || month === rows[0].month) {
      const yearLabel = document.createElement("small");
      yearLabel.textContent = `’${year.slice(2)}`;
      label.append(yearLabel);
    }
    bar.append(value);
    plot.append(bar);
    button.append(plot, label);
    return button;
  }));
  chart.hidden = !rows.length;
}

async function startSurvey() {
  retryButton.hidden = true;
  mapCoverage.textContent = "正在讀取食環署監察資料…";
  if (!copaData) chartSummary.textContent = "正在讀取每月數據…";

  try {
    surveyHistory = await loadSurveyHistory();
    const periods = surveyHistory.filter(({ reported }) => reported > 0);
    if (!periods.length) throw new Error("No reported FEHD indices");
    periodSelect.replaceChildren(...periods.slice().reverse().map(({ month }) => new Option(monthLabel(month), month)));
    periodSelect.disabled = false;
    await selectSurveyPeriod(periods.at(-1).month);
  } catch (error) {
    console.warn(error);
    mapCoverage.textContent = "暫時未能讀取食環署監察資料。";
    retryButton.hidden = false;
    if (!copaData) renderChart();
  }
}

periodSelect.addEventListener("change", () => selectSurveyPeriod(periodSelect.value));
retryButton.addEventListener("click", () => {
  if (selectedPeriod) selectSurveyPeriod(selectedPeriod);
  else startSurvey();
});

chart.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-month]");
  if (!button || button.disabled) return;
  const month = button.dataset.month;
  if (copaData) {
    selectedCopaPeriod = month;
    renderChart();
  } else if (month !== selectedPeriod) {
    selectSurveyPeriod(month);
  }
  chart.querySelector(`[data-month="${month}"]`)?.focus({ preventScroll: true });
});

function selectEstate() {
  selectedCopaPeriod = copaData.get(estateSelect.value).at(-1).month;
  renderChart();
}

estateSelect.addEventListener("change", selectEstate);
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  if (!file) return;
  const request = ++fileRequest;
  importStatus.hidden = true;
  fileInput.value = "";
  try {
    const data = readCopaCsv(await file.text());
    if (request !== fileRequest) return;
    copaData = data;
    const estates = [...data.keys()].sort((a, b) => a.localeCompare(b, "zh-HK"));
    estateSelect.replaceChildren(...estates.map((estate) => new Option(estate, estate)));
    estateFilter.hidden = estates.length < 2;
    resetButton.hidden = false;
    selectEstate();
    importStatus.textContent = `已載入 ${estates.length} 個屋邨。`;
  } catch (error) {
    if (request !== fileRequest) return;
    importStatus.textContent = error.message;
  }
  importStatus.hidden = false;
});

resetButton.addEventListener("click", () => {
  fileRequest++;
  copaData = undefined;
  estateSelect.replaceChildren();
  estateFilter.hidden = true;
  importStatus.hidden = true;
  resetButton.hidden = true;
  renderChart();
  document.querySelector("#import-panel summary").focus();
});

startSurvey();
