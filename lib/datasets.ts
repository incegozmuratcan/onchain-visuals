export type DatasetStatus = "active" | "coming_soon";

export type QueryDefinition = {
  id: string;
  label: string;
  prompt: string;
  status: DatasetStatus;
  source: string;
  chip: string;
};

export type MetricDefinition = {
  id: string;
  label: string;
  status: DatasetStatus;
  queries: QueryDefinition[];
};

export type DatasetGroup = {
  id: string;
  name: string;
  description: string;
  metrics: MetricDefinition[];
};

export const datasetGroups: DatasetGroup[] = [
  {
    id: "capital_flows",
    name: "Capital Flows",
    description: "Institutional capital movement visuals ready for public cards.",
    metrics: [
      {
        id: "btc_etf",
        label: "BTC ETF",
        status: "active",
        queries: [
          { id: "btc_etf_daily_flowboard", label: "BTC ETF Daily Flowboard", prompt: "BTC ETF Daily Flowboard", status: "active", source: "Farside", chip: "Daily" },
          { id: "btc_etf_weekly_flowboard", label: "BTC ETF Weekly Flowboard", prompt: "BTC ETF Weekly Flowboard", status: "active", source: "Farside", chip: "Weekly" },
          { id: "btc_etf_monthly_flow_report", label: "BTC ETF Monthly Flow Report", prompt: "BTC ETF Monthly Flow Report", status: "active", source: "Farside", chip: "Monthly" },
        ],
      },
      {
        id: "eth_etf",
        label: "ETH ETF",
        status: "active",
        queries: [
          { id: "eth_etf_daily_flowboard", label: "ETH ETF Daily Flowboard", prompt: "ETH ETF Daily Flowboard", status: "active", source: "Farside", chip: "Daily" },
          { id: "eth_etf_weekly_flowboard", label: "ETH ETF Weekly Flowboard", prompt: "ETH ETF Weekly Flowboard", status: "active", source: "Farside", chip: "Weekly" },
          { id: "eth_etf_monthly_flow_report", label: "ETH ETF Monthly Flow Report", prompt: "ETH ETF Monthly Flow Report", status: "active", source: "Farside", chip: "Monthly" },
        ],
      },
      {
        id: "btc_eth_etf",
        label: "BTC + ETH",
        status: "active",
        queries: [
          { id: "btc_eth_etf_daily_flowboard", label: "ETF Daily Flowboard", prompt: "ETF Daily Flowboard", status: "active", source: "Farside", chip: "Daily" },
          { id: "altcoin_etp_flowboard", label: "Altcoin ETP Flowboard", prompt: "Altcoin ETP Flowboard", status: "active", source: "Issuers", chip: "Weekly" },
        ],
      },
    ],
  },
  {
    id: "chains",
    name: "Chains",
    description: "Network-level metrics for chain comparisons.",
    metrics: [
      {
        id: "chain_revenue",
        label: "Revenue",
        status: "active",
        queries: [
          { id: "chain_revenue_24h", label: "Chain revenue · 24H", prompt: "Top 10 chains by 24H revenue", status: "active", source: "DefiLlama", chip: "24H" },
          { id: "chain_revenue_7d", label: "Chain revenue · 7D", prompt: "Top 10 chains by 7D revenue", status: "active", source: "DefiLlama", chip: "7D" },
          { id: "chain_revenue_30d", label: "Chain revenue · 30D", prompt: "Top 10 chains by 30D revenue", status: "active", source: "DefiLlama", chip: "30D" },
        ],
      },
      {
        id: "chain_stablecoin_supply",
        label: "Stablecoins",
        status: "active",
        queries: [
          { id: "stablecoin_supply", label: "Stablecoin supply by chain", prompt: "Top 10 chains by stablecoin supply", status: "active", source: "DefiLlama", chip: "Supply" },
        ],
      },
      {
        id: "chain_tvl",
        label: "TVL",
        status: "active",
        queries: [
          { id: "chain_tvl_current", label: "DeFi TVL by chain", prompt: "Top 10 chains by DeFi TVL", status: "active", source: "DefiLlama", chip: "TVL" },
        ],
      },
      {
        id: "chain_net_flows",
        label: "Net Flows",
        status: "coming_soon",
        queries: [
          { id: "chain_net_flows_1d", label: "Net flows by chain", prompt: "Top 10 chains by 1D net inflow", status: "coming_soon", source: "Artemis", chip: "Soon" },
        ],
      },
    ],
  },
  {
    id: "protocols",
    name: "Protocols",
    description: "Protocol-level revenue, fees, TVL and efficiency views.",
    metrics: [
      {
        id: "depin_revenue",
        label: "DePIN",
        status: "active",
        queries: [
          { id: "depin_revenue_30d", label: "DePIN · 30D annualized", prompt: "Top 10 DePIN projects by 30D annualized revenue", status: "active", source: "DePIN Pulse", chip: "30D" },
          { id: "depin_revenue_24h", label: "DePIN · 24H", prompt: "Top 10 DePIN projects by 24H revenue", status: "active", source: "DePIN Pulse", chip: "24H" },
        ],
      },
      { id: "protocol_revenue", label: "Revenue", status: "coming_soon", queries: [{ id: "protocol_revenue_30d", label: "Protocol revenue", prompt: "Top 10 protocols by 30D revenue", status: "coming_soon", source: "DefiLlama", chip: "Soon" }] },
      { id: "protocol_fees", label: "Fees", status: "coming_soon", queries: [{ id: "protocol_fees_30d", label: "Protocol fees", prompt: "Top 10 protocols by 30D fees", status: "coming_soon", source: "DefiLlama", chip: "Soon" }] },
    ],
  },
  {
    id: "assets",
    name: "Assets",
    description: "Tokenized assets and RWA-style market views.",
    metrics: [
      { id: "buidl_network_value", label: "Build", status: "active", queries: [{ id: "buidl_network_value", label: "BUIDL onchain marketcap by chain", prompt: "Top 10 chains by BUIDL onchain marketcap", status: "active", source: "DefiLlama", chip: "Build" }] },
      { id: "benji_network_value", label: "BENJI", status: "active", queries: [{ id: "benji_network_value", label: "BENJI onchain marketcap by chain", prompt: "Top 10 chains by BENJI onchain marketcap", status: "active", source: "DefiLlama", chip: "BENJI" }] },
      { id: "rwa_assets", label: "RWA AUM", status: "coming_soon", queries: [{ id: "rwa_aum", label: "RWA assets by AUM", prompt: "Top tokenized treasury products by AUM", status: "coming_soon", source: "RWA.xyz", chip: "Soon" }] },
    ],
  },
  {
    id: "infrastructure",
    name: "Infrastructure",
    description: "Network performance, cost, builder activity and throughput.",
    metrics: [
      { id: "chain_realtime_tps", label: "TPS", status: "active", queries: [{ id: "chain_realtime_tps", label: "Real-time TPS by chain", prompt: "Top 10 chains by real-time TPS", status: "active", source: "Chainspect", chip: "TPS" }] },
      { id: "chain_block_time", label: "Block Time", status: "active", queries: [{ id: "chain_block_time", label: "Block time by chain", prompt: "Top 10 chains by block time", status: "active", source: "Chainspect", chip: "Block" }] },
      { id: "chain_avg_tx_fee", label: "Tx Fee", status: "active", queries: [{ id: "chain_avg_tx_fee", label: "Avg tx fee by chain", prompt: "Top 10 chains by avg tx fee", status: "active", source: "Chainspect", chip: "Fee" }] },
      { id: "chain_developers", label: "Developers", status: "active", queries: [{ id: "chain_developers", label: "Developers by chain", prompt: "Top 10 chains by developers", status: "active", source: "Chainspect", chip: "Devs" }] },
      { id: "network_fundamentals", label: "Network fundamentals", status: "coming_soon", queries: [{ id: "network_fundamentals_compare", label: "Compare chain fundamentals", prompt: "Compare chains by TPS and finality", status: "coming_soon", source: "Chainspect", chip: "Soon" }] },
    ],
  },
];

export const activeQueries = datasetGroups.flatMap((group) =>
  group.metrics.flatMap((metric) => metric.queries.filter((query) => query.status === "active"))
);

export const activeDataset = {
  id: "market_metrics",
  name: "Market Metrics",
  examplePrompts: activeQueries.map((query) => query.prompt),
};
