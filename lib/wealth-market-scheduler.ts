export type MarketRegion = "CN" | "HK" | "US" | "JP" | "UK" | "EU" | "SG";

export type MarketSchedule = {
  region: MarketRegion;
  label: string;
  timezone: string;
  currency: string;
  equityRefresh: string;
  fundPolls: readonly string[];
  equityHours: string;
  provider: string;
};

export const MARKET_SCHEDULES: readonly MarketSchedule[] = [
  { region: "CN", label: "中国内地", timezone: "Asia/Shanghai", currency: "CNY", equityRefresh: "15:20", fundPolls: ["20:30", "22:30"], equityHours: "09:30–11:30 / 13:00–15:00", provider: "东方财富" },
  { region: "HK", label: "中国香港", timezone: "Asia/Hong_Kong", currency: "HKD", equityRefresh: "16:20", fundPolls: ["19:30", "22:00"], equityHours: "09:30–12:00 / 13:00–16:10", provider: "Yahoo Finance" },
  { region: "JP", label: "日本", timezone: "Asia/Tokyo", currency: "JPY", equityRefresh: "15:45", fundPolls: ["18:30", "21:00"], equityHours: "09:00–11:30 / 12:30–15:30", provider: "Yahoo Finance" },
  { region: "SG", label: "新加坡", timezone: "Asia/Singapore", currency: "SGD", equityRefresh: "17:20", fundPolls: ["19:30", "21:30"], equityHours: "09:00–12:00 / 13:00–17:00", provider: "Yahoo Finance" },
  { region: "UK", label: "英国", timezone: "Europe/London", currency: "GBP", equityRefresh: "16:45", fundPolls: ["19:00", "21:00"], equityHours: "08:00–16:30", provider: "Yahoo Finance" },
  { region: "EU", label: "欧洲（Xetra参考）", timezone: "Europe/Berlin", currency: "EUR", equityRefresh: "17:45", fundPolls: ["19:30", "21:30"], equityHours: "09:00–17:30（Xetra收盘竞价）", provider: "Yahoo Finance" },
  { region: "US", label: "美国", timezone: "America/New_York", currency: "USD", equityRefresh: "16:20", fundPolls: ["18:30", "21:30"], equityHours: "09:30–16:00（核心交易时段）", provider: "Yahoo Finance" }
] as const;

const REGION_SET = new Set<string>(MARKET_SCHEDULES.map(item => item.region));

export function isMarketRegion(value: unknown): value is MarketRegion {
  return typeof value === "string" && REGION_SET.has(value);
}

/** Currency is only a default suggestion. Users can override the market/NAV publication region. */
export function inferMarketRegionFromCurrency(currency: string): MarketRegion {
  switch (currency.toUpperCase()) {
    case "HKD": return "HK";
    case "USD": return "US";
    case "JPY": return "JP";
    case "GBP": return "UK";
    case "EUR": return "EU";
    case "SGD": return "SG";
    default: return "CN";
  }
}

export function getMarketSchedule(region: MarketRegion): MarketSchedule {
  return MARKET_SCHEDULES.find(item => item.region === region) ?? MARKET_SCHEDULES[0];
}

export function marketLocalDate(timestamp: string | number | Date, region: MarketRegion): string {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid market timestamp");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: getMarketSchedule(region).timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

const MARKET_SESSIONS: Record<MarketRegion, readonly (readonly [number, number])[]> = {
  CN: [[570, 690], [780, 900]],
  HK: [[570, 720], [780, 970]],
  JP: [[540, 690], [750, 930]],
  SG: [[540, 720], [780, 1020]],
  UK: [[480, 990]],
  EU: [[540, 1050]],
  US: [[570, 960]]
};

export function isMarketTradingNow(region: MarketRegion, timestamp: string | number | Date = new Date()): boolean {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return false;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: getMarketSchedule(region).timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  const weekday = part("weekday");
  if (weekday === "Sat" || weekday === "Sun") return false;
  const minute = Number(part("hour")) * 60 + Number(part("minute"));
  return MARKET_SESSIONS[region].some(([start, end]) => minute >= start && minute < end);
}

export function getOpenMarketRegions(timestamp: string | number | Date = new Date()): MarketRegion[] {
  return MARKET_SCHEDULES.filter(item => isMarketTradingNow(item.region, timestamp)).map(item => item.region);
}

export function formatMarketTime(timestamp: string | null, region: MarketRegion): string {
  if (!timestamp) return "尚无报价";
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "时间无效";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: getMarketSchedule(region).timezone,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(date);
}
