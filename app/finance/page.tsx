import MarketRotation from "../../components/MarketRotation";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "行业轮动与资金流向 · WeiS",
  description: "A股与美股行业轮动、资金流向、市场风格及北向资金监控终端",
};

export default function FinancePage() {
  return <MarketRotation />;
}
