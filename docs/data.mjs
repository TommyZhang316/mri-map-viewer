const SURVEY_API = "https://portal.csdi.gov.hk/server/rest/services/common/fehd_rcd_1629966670823_4638/FeatureServer/0/query";
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

async function querySurvey(parameters, { allowTruncation = false } = {}) {
  const url = new URL(SURVEY_API);
  url.search = new URLSearchParams(parameters);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`FEHD request returned ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.features) || data.error || (data.exceededTransferLimit && !allowTruncation)) {
      throw new Error("Incomplete FEHD response");
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export function monthLabel(month) {
  const [year, number] = month.split("-");
  return `${year}年${Number(number)}月`;
}

export function indexValue(value) {
  return typeof value === "number" && value >= 0 && value <= 100
    ? Math.round(value * 100) / 100
    : null;
}

function recentMonths(latest) {
  const [year, month] = latest.split("-").map(Number);
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 12 + index, 1));
    return date.toISOString().slice(0, 7);
  });
}

export async function loadSurveyHistory() {
  const latestData = await querySurvey({
    where: "1=1",
    outFields: "PERIOD",
    returnGeometry: "false",
    orderByFields: "PERIOD DESC",
    resultRecordCount: "1",
    f: "json",
  }, { allowTruncation: true });
  const latest = latestData.features[0]?.attributes?.PERIOD;
  if (!MONTH.test(latest)) throw new Error("No FEHD reporting month available");

  const months = recentMonths(latest);
  const records = await querySurvey({
    where: `PERIOD >= '${months[0]}' AND PERIOD <= '${latest}'`,
    outFields: "PERIOD,LOCATION,AGI",
    returnGeometry: "false",
    f: "json",
  });
  const byMonth = new Map(months.map((month) => [month, new Map()]));
  for (const { attributes } of records.features) {
    const value = indexValue(attributes.AGI);
    if (value === null || !attributes.LOCATION) continue;
    byMonth.get(attributes.PERIOD)?.set(attributes.LOCATION, value);
  }

  return months.map((month) => {
    const values = [...byMonth.get(month).values()];
    return {
      month,
      reported: values.length,
      count: values.length ? values.filter((value) => value >= 20).length : null,
    };
  });
}

export async function loadSurveyMap(month) {
  if (!MONTH.test(month)) throw new Error("Invalid reporting month");
  const data = await querySurvey({
    where: `PERIOD = '${month}'`,
    outFields: "LOCATION,LOCATION_C,DISTRICT_C,AGI,ADI",
    outSR: "4326",
    geometryPrecision: "5",
    returnGeometry: "true",
    f: "geojson",
  });
  if (data.type !== "FeatureCollection" || !data.features.length) {
    throw new Error("No FEHD map features available");
  }
  return data;
}

function csvRow(line) {
  const cell = ' *("(?:[^"]|"")*"|[^",]*) *';
  const fields = line.match(new RegExp(`^${cell},${cell},${cell}$`));
  if (!fields) throw new Error("欄位格式錯誤。請使用 month,estate,count。");
  return fields.slice(1).map((field) => {
    const value = field.trim();
    return value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"').trim() : value;
  });
}

export function readCopaCsv(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).filter((line) => line.trim());
  if (lines.length < 2 || csvRow(lines[0]).map((field) => field.toLowerCase()).join(",") !== "month,estate,count") {
    throw new Error("需要 month,estate,count 標題及至少一筆資料。");
  }

  const estates = new Map();
  for (const line of lines.slice(1)) {
    const [month, estate, count] = csvRow(line);
    const number = Number(count);
    if (!MONTH.test(month) || !estate || !/^\d+$/.test(count) || !Number.isSafeInteger(number)) {
      throw new Error("請檢查月份、屋邨名稱及數量。數量須為零或正整數。");
    }
    if (!estates.has(estate)) estates.set(estate, new Map());
    const rows = estates.get(estate);
    if (rows.has(month)) throw new Error("同一屋邨每月只可有一筆總數。");
    rows.set(month, { month, count: number });
  }

  return new Map([...estates].map(([estate, rows]) => [
    estate,
    [...rows.values()].sort((a, b) => a.month.localeCompare(b.month)),
  ]));
}
