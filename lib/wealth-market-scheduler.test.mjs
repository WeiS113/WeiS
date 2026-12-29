import test from "node:test";
import assert from "node:assert/strict";
import { formatMarketTime, getMarketSchedule, getOpenMarketRegions, inferMarketRegionFromCurrency, isMarketRegion, isMarketTradingNow, marketLocalDate, MARKET_SCHEDULES } from "./wealth-market-scheduler.ts";

test("currency defaults map to a regional quote calendar but remain overridable", () => {
  assert.equal(inferMarketRegionFromCurrency("CNY"), "CN");
  assert.equal(inferMarketRegionFromCurrency("HKD"), "HK");
  assert.equal(inferMarketRegionFromCurrency("USD"), "US");
  assert.equal(inferMarketRegionFromCurrency("JPY"), "JP");
  assert.equal(inferMarketRegionFromCurrency("GBP"), "UK");
  assert.equal(inferMarketRegionFromCurrency("EUR"), "EU");
  assert.equal(inferMarketRegionFromCurrency("SGD"), "SG");
});

test("each supported region has its own timezone, close refresh and NAV polling windows", () => {
  assert.equal(MARKET_SCHEDULES.length, 7);
  for (const market of MARKET_SCHEDULES) {
    assert.ok(market.timezone);
    assert.match(market.equityRefresh, /^\d{2}:\d{2}$/);
    assert.equal(market.fundPolls.length, 2);
    assert.ok(market.fundPolls.every(time => /^\d{2}:\d{2}$/.test(time)));
  }
  assert.equal(getMarketSchedule("US").timezone, "America/New_York");
  assert.equal(getMarketSchedule("JP").equityRefresh, "15:45");
});

test("regional timestamps are converted using IANA timezones and DST", () => {
  assert.equal(marketLocalDate("2026-07-06T20:30:00.000Z", "US"), "2026-07-06");
  assert.equal(marketLocalDate("2026-01-06T21:30:00.000Z", "US"), "2026-01-06");
  assert.match(formatMarketTime("2026-07-06T20:30:00.000Z", "US"), /07\/06/);
});

test("market region validation rejects unknown regions", () => {
  assert.equal(isMarketRegion("HK"), true);
  assert.equal(isMarketRegion("US"), true);
  assert.equal(isMarketRegion("CA"), false);
  assert.equal(isMarketRegion(null), false);
});

test("intraday session detection respects local exchange time, lunch breaks and weekends", () => {
  assert.equal(isMarketTradingNow("CN", "2026-12-29T02:00:00.000Z"), true); // 10:00 Shanghai
  assert.equal(isMarketTradingNow("CN", "2026-12-29T04:00:00.000Z"), false); // 12:00 lunch
  assert.equal(isMarketTradingNow("JP", "2026-12-29T02:00:00.000Z"), true); // 11:00 Tokyo
  assert.equal(isMarketTradingNow("JP", "2026-12-29T03:00:00.000Z"), false); // 12:00 lunch
  assert.equal(isMarketTradingNow("US", "2026-12-29T15:00:00.000Z"), true); // 10:00 New York (EST)
  assert.equal(isMarketTradingNow("US", "2026-12-27T15:00:00.000Z"), false); // Sunday
  assert.deepEqual(getOpenMarketRegions("2026-12-29T02:00:00.000Z"), ["CN","HK","JP","SG"]);
});
