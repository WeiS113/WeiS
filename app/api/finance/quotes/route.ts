import { NextRequest, NextResponse } from "next/server";
import { GET as getSingleQuote } from "../quote/route";

export const dynamic = "force-dynamic";

type QuoteResult = {
  code: string;
  name?: string;
  kind?: "fund";
  price: number | null;
  change: number | null;
  time: string | null;
  source: string;
  error?: string;
};

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("codes") ?? "";
  const codes = [...new Set(raw.split(",").map(value => value.trim()).filter(value => /^\\d{6}$/.test(value)))].slice(0, 50);
  if (!codes.length) {
    return NextResponse.json({ error: "请提供有效的基金代码列表" }, { status: 400 });
  }

  const quotes = await mapLimit(codes, 5, async code => {
    try {
      const url = new URL("https://weis.internal/api/finance/quote");
      url.searchParams.set("kind", "fund");
      url.searchParams.set("code", code);
      const response = await getSingleQuote(new NextRequest(url));
      const payload = await response.json() as QuoteResult;
      return response.ok ? payload : {
        code, price: null, change: null, time: null,
        source: "暂无可靠净值", error: payload.error || "行情暂不可用",
      } satisfies QuoteResult;
    } catch {
      return {
        code, price: null, change: null, time: null,
        source: "暂无可靠净值", error: "行情请求失败",
      } satisfies QuoteResult;
    }
  });

  return NextResponse.json(
    { quotes, count: quotes.length, refreshedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=60" } }
  );
}
