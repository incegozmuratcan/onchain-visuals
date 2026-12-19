"use client";
import { ChartShell, DisabledState, SourceConfigRequiredState, SourceErrorState } from "./ChartShell";
import { LeaderboardBarChart } from "./templates/LeaderboardBarChart";
import { EtfFlowboard } from "./templates/EtfFlowboard";
import { SplitFlowboard } from "./templates/SplitFlowboard";
import { WeeklyFlowboard } from "./templates/WeeklyFlowboard";
import { MonthlyFlowboard } from "./templates/MonthlyFlowboard";
import { ChainRevenueDaily } from "./templates/ChainRevenueDaily";
import { StablecoinSupply } from "./templates/StablecoinSupply";
import { ProtocolRevenue } from "./templates/ProtocolRevenue";
import { YearlyFlowboard } from "./templates/YearlyFlowboard";
import { AltcoinFlowboard } from "./templates/AltcoinFlowboard";
import { EuBtcEthEtpFlowboard } from "./templates/EuBtcEthEtpFlowboard";
import type { ShareCardBrand } from "@/components/share/ShareCardFrame";
import { BtcEthEtfComparison } from "./templates/BtcEthEtfComparison";
import { HolderConcentration, LiquidationPulse, StablecoinFlowBoard, UnlockCalendar, WhaleTransferCards } from "./templates/SpecialBoards";

export default function DatasetChartClient({ data, capture = false, brand }: { data: any; capture?: boolean; brand?: ShareCardBrand }) {
  const template = data?.metadata?.chartType || data?.series?.metadata?.chartType;
  const slug = data?.datasetSlug;
  const hasRenderableData = Boolean((data?.series?.bars||[]).length || (data?.series?.lines||[]).length || (data?.series?.cards||[]).length || (data?.series?.tables||[]).length || (data?.series?.calendar||[]).length);
  const render = () => {
    if (data.status === 'source_error' || data?.freshness?.status === 'source_error') return <SourceErrorState data={data}/>;
    if (data.status === 'disabled') return <DisabledState data={data}/>;
    if (data.status === 'source_config_required' || data?.freshness?.status === 'source_config_required') return <SourceConfigRequiredState missingConfig={data.freshness?.missingConfig||[]} message={data.freshness?.message}/>;
    if (!hasRenderableData) return <SourceErrorState data={{...data, freshness:{...data.freshness, message:'No usable series is available for this dataset. Empty chart panels are suppressed until a real snapshot exists.'}}}/>;
    if (template === 'chain_revenue_daily' || data?.metadata?.layout === 'chain-revenue-daily' || data?.metadata?.layout === 'chain-revenue-weekly' || data?.metadata?.layout === 'chain-revenue-monthly' || data?.metadata?.layout === 'chain-revenue-yearly') return <ChainRevenueDaily data={data} capture={capture} brand={brand}/>;
    if (template === 'stablecoin_supply_card' || data?.metadata?.layout === 'stablecoin-supply-weekly' || data?.metadata?.layout === 'stablecoin-supply-monthly' || data?.metadata?.layout === 'stablecoin-supply-yearly') return <StablecoinSupply data={data} capture={capture} brand={brand}/>;
    if (template === 'protocol_revenue_card' || String(data?.metadata?.layout || '').startsWith('protocol-revenue-')) return <ProtocolRevenue data={data} capture={capture} brand={brand}/>;
    if (template === 'yearly_flowboard' || data?.metadata?.layout === 'btc-eth-yearly-split') return <YearlyFlowboard data={data} capture={capture} brand={brand}/>;
    if (template === 'monthly_flowboard' || data?.metadata?.layout === 'btc-eth-monthly-split') return <MonthlyFlowboard data={data} capture={capture} brand={brand}/>;
    if (template === 'weekly_flowboard' || data?.metadata?.layout === 'btc-eth-weekly-split') return <WeeklyFlowboard data={data} capture={capture} brand={brand}/>;
    if (template === 'split_flowboard' || data?.metadata?.layout === 'btc-eth-split') return <SplitFlowboard data={data} capture={capture} brand={brand}/>;
    if (template === 'altcoin_etp_flowboard' || data?.metadata?.layout === 'altcoin-etp-weekly') return <AltcoinFlowboard data={data} capture={capture}/>;
    if (template === 'eu_btc_eth_etp_weekly' || data?.metadata?.layout === 'eu-btc-eth-etp-weekly') return <EuBtcEthEtpFlowboard data={data} capture={capture}/>;
    if (template === 'etf_flowboard') return <EtfFlowboard data={data}/>;
    if (template === 'btc_eth_comparison') return <BtcEthEtfComparison data={data}/>;
    if (template === 'stablecoin_flow_board' || slug === 'chain-stablecoin-supply' || slug === 'stablecoin-net-transfers-by-chain') return <StablecoinFlowBoard data={data}/>;
    if (template === 'unlock_calendar') return <UnlockCalendar data={data}/>;
    if (template === 'liquidation_pulse') return <LiquidationPulse data={data}/>;
    if (template === 'holder_concentration') return <HolderConcentration data={data}/>;
    if (template === 'whale_transfer_cards') return <WhaleTransferCards data={data}/>;
    return <LeaderboardBarChart data={data}/>;
  };
  const body = render();
  const splitReady =
    (template === "split_flowboard" ||
      data?.metadata?.layout === "btc-eth-split" ||
      template === "weekly_flowboard" ||
      data?.metadata?.layout === "btc-eth-weekly-split" ||
      template === "monthly_flowboard" ||
      data?.metadata?.layout === "btc-eth-monthly-split" ||
      template === "chain_revenue_daily" ||
      data?.metadata?.layout === "chain-revenue-daily" ||
      data?.metadata?.layout === "chain-revenue-weekly" ||
      data?.metadata?.layout === "chain-revenue-monthly" ||
      data?.metadata?.layout === "chain-revenue-yearly" ||
      data?.metadata?.layout === "protocol-revenue-weekly" ||
      data?.metadata?.layout === "protocol-revenue-monthly" ||
      data?.metadata?.layout === "protocol-revenue-yearly" ||
      data?.metadata?.layout === "btc-eth-yearly-split" ||
      template === "stablecoin_supply_card" ||
      template === "altcoin_etp_flowboard" ||
      data?.metadata?.layout === "altcoin-etp-weekly" ||
      template === "eu_btc_eth_etp_weekly" ||
      data?.metadata?.layout === "eu-btc-eth-etp-weekly" ||
      data?.metadata?.layout === "stablecoin-supply-weekly" ||
      data?.metadata?.layout === "stablecoin-supply-monthly" ||
      data?.metadata?.layout === "stablecoin-supply-yearly") &&
    data.status !== "source_error" &&
    data?.freshness?.status !== "source_error" &&
    data.status !== "disabled" &&
    data.status !== "source_config_required" &&
    data?.freshness?.status !== "source_config_required" &&
    hasRenderableData;
  if (splitReady) return body;
  return <ChartShell data={data} capture={capture}>{body}</ChartShell>;
}
