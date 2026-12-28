import { Fragment, type Ref } from "react";
import { dayBarPercent, issuerBarPercent } from "@/lib/onchain/btcEthEtfWeek";
import { formatShareUpdated } from "@/lib/formatters";
import { BitcoinMedallion, EthereumMedallion } from "./AssetMedallions";
import { chainRevenueInter } from "./chainRevenueFont";

export type EuEtpDay = {
  date: string;
  label: string;
  value: number | null;
  formattedValue: string;
};

export type EuEtpFund = {
  ticker: string;
  name: string;
  value: number;
  formattedValue: string;
};

export type EuEtpPanel = {
  asset: "BTC" | "ETH";
  periodLabel: string;
  metricLabel: string;
  netFlow: number;
  formattedNet: string;
  priorWeek: { value: number | null; formattedValue: string };
  formattedAum: string;
  days: EuEtpDay[];
  funds: Array<EuEtpFund & { flow?: number }>;
};

export type EuEtpBoard = {
  panels: EuEtpPanel[];
  issuers?: string[];
};

const CSS = `
.eu-etp{position:relative;width:1536px;height:1134px;background:#f3f4f7;color:#020617;line-height:normal}
.eu-etp,.eu-etp *{box-sizing:border-box;margin:0;padding:0}
.eu-etp .card{position:absolute;left:36px;top:36px;right:36px;bottom:36px;background:#fff;border-radius:28px;box-shadow:0 8px 30px rgba(0,0,0,.08);padding:44px 48px 27px;display:flex;flex-direction:column;overflow:hidden}
.eu-etp .pill{position:absolute;right:48px;top:44px;border-radius:999px;border:1.5px solid #e3e5ea;background:#fff;padding:12px 24px;font-size:20px;font-weight:800;color:#111}
.eu-etp .eyebrow{font-size:17px;font-weight:700;text-transform:uppercase;letter-spacing:4px;color:#8a8f99}
.eu-etp .title-row{margin-top:10px;display:flex;align-items:center;gap:16px}
.eu-etp .region{display:inline-flex;height:56.32px;align-items:center;gap:12.8px;border-radius:999px;border:1.92px solid #dfe2e8;background:#f4f5f8;padding:0 20.48px 0 8.96px;box-shadow:0 1px 2px rgba(15,23,42,.05),0 3px 8px rgba(15,23,42,.06)}
.eu-etp .region .fl{display:block;height:38.4px;width:57.6px;overflow:hidden;border-radius:7.68px;box-shadow:0 0 0 1px rgba(15,23,42,.10)}
.eu-etp .region .fl img{display:block;width:100%;height:100%;object-fit:cover}
.eu-etp .region .code{font-size:26.88px;font-weight:800;line-height:1;letter-spacing:1.92px;color:#111827}
.eu-etp h1{font-size:48px;font-weight:900;line-height:1.2;letter-spacing:-0.055em;color:#020617}
.eu-etp .sub{margin-top:10px;font-size:22px;color:#7b808a}
.eu-etp .main{position:relative;margin-top:26px;flex:1;min-height:0;display:flex;flex-direction:column}
.eu-etp .panels{position:relative;z-index:1;flex:1;min-height:0;display:grid;grid-template-columns:1fr 1fr;gap:28px}
.eu-etp .wm{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:480px;max-width:none;height:auto;opacity:.08;z-index:10;pointer-events:none}
.eu-etp .panel{position:relative;display:flex;flex-direction:column;overflow:hidden;border-radius:22px;border:1.5px solid #cfd4dc;background:#f5f6f8;padding:36px 32px 30px}
.eu-etp .plabel{font-size:27px;font-weight:800;line-height:1.1;color:#111}
.eu-etp .metric{margin-top:4px;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:#9aa0a8}
.eu-etp .hero{margin-top:10px;font-size:64px;font-weight:900;line-height:1.1;letter-spacing:-1.5px;font-variant-numeric:tabular-nums}
.eu-etp .pos{color:#127a45}
.eu-etp .neg{color:#b0153f}
.eu-etp .medal{position:absolute;right:32px;top:30px;width:84px;height:84px}
.eu-etp .chips{margin-top:26px;display:flex;gap:16px}
.eu-etp .chip{flex:1;min-width:0;border-radius:14px;background:#e8eaee;padding:16px 22px}
.eu-etp .chip .k{font-size:15px;font-weight:800;text-transform:uppercase;letter-spacing:2px;color:#6b7079}
.eu-etp .chip .v{margin-top:6px;font-size:28px;font-weight:900;letter-spacing:-0.03em;color:#6b7079;white-space:nowrap;font-variant-numeric:tabular-nums}
.eu-etp .days{margin-top:26px;display:flex;flex-direction:column;gap:8px;list-style:none}
.eu-etp .days li{display:grid;grid-template-columns:54px minmax(0,1fr) 118px;column-gap:8px;align-items:center;height:54px;border-radius:14px;background:#e8eaee;padding:0 20px}
.eu-etp .days .d{font-size:21px;font-weight:900;letter-spacing:-0.02em;color:#111}
.eu-etp .track{position:relative;height:36px}
.eu-etp .zero{position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;border-radius:1px;background:#020617;z-index:2}
.eu-etp .bar{position:absolute;top:50%;margin-top:-6px;height:12px;border-radius:6px;min-width:12px}
.eu-etp .bar.p{background:#1b8f58;left:50%;right:auto}
.eu-etp .bar.n{background:#b0153f;right:50%;left:auto}
.eu-etp .days .v{text-align:right;white-space:nowrap;font-size:22px;font-weight:900;letter-spacing:-0.03em;font-variant-numeric:tabular-nums}
.eu-etp .days .v.na{color:#6b7079}
.eu-etp .iss{margin-top:11px;border-top:1px solid #eef0f3;padding-top:6px;list-style:none}
.eu-etp .iss li{padding-top:8px}
.eu-etp .irow{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.eu-etp .iname{display:grid;flex:1;min-width:0;grid-template-columns:max-content minmax(0,1fr);column-gap:12px;align-items:baseline}
.eu-etp .iname .t{white-space:nowrap;font-size:20px;font-weight:900;letter-spacing:-0.03em;color:#111;line-height:1.2}
.eu-etp .iname .n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:18px;font-weight:500;color:#7b808a;line-height:1.2}
.eu-etp .irow .v{font-size:22px;font-weight:900;letter-spacing:-0.03em;font-variant-numeric:tabular-nums}
.eu-etp .uline{margin-top:7px;height:3px;border-radius:3px;background:#e8eaee}
.eu-etp .uline span{display:block;height:3px;border-radius:3px}
.eu-etp .foot{margin-top:27px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0}
.eu-etp .issuers{display:flex;align-items:center;height:38.4px}
.eu-etp .issuers .lbl{display:flex;align-items:center;height:38.4px;font-size:16.64px;font-weight:700;letter-spacing:3.84px;text-transform:uppercase;color:#8a8f99;margin-right:25.6px;line-height:1}
.eu-etp .issuers .sep{width:1.28px;height:25.6px;background:#d9dce2;margin:0 25.6px}
.eu-etp .issuers img{display:block;position:relative;flex:none}
.eu-etp .issuers .i21{width:143.97px;height:27.49px;top:0.31px}
.eu-etp .issuers .ics{width:186.09px;height:27.57px;top:-0.17px}
.eu-etp .issuers .ibw{width:125.75px;height:27.19px;top:0.15px}
.eu-etp .issuers .ive{width:124.72px;height:29.49px;top:-0.54px}
.eu-etp .issuers .iwt{width:234.15px;height:27.2px;top:0.1px}
.eu-etp .upd{display:inline-flex;align-items:center;gap:6px;font-size:18px;color:#9aa0a8}
.eu-etp .upd b{font-weight:700;color:#111}
.eu-etp .chip .v.aum{color:#111}
`;

function amountClass(value: number | null) {
  if (value == null) return "na";
  return value < 0 ? "neg" : "pos";
}

function Panel({ panel }: { panel: EuEtpPanel }) {
  const funds = (panel.funds || []).map((row) => ({
    ...row,
    value: Number(row.value ?? row.flow) || 0,
  }));
  const dayMax = Math.max(0, ...panel.days.map((day) => Math.abs(Number(day.value) || 0)));
  const issuerMax = Math.max(0, ...funds.map((row) => Math.abs(row.value)));
  const Medal = panel.asset === "ETH" ? EthereumMedallion : BitcoinMedallion;
  return (
    <section className="panel" data-asset={panel.asset} aria-label={`${panel.asset} ETP flows`}>
      <div className="plabel">{panel.periodLabel}</div>
      <div className="metric">{panel.metricLabel}</div>
      <div className={`hero ${panel.netFlow < 0 ? "neg" : "pos"}`} data-hero-flow={panel.formattedNet}>
        {panel.formattedNet}
      </div>
      <Medal className="medal" />
      <div className="chips">
        <div className="chip">
          <div className="k">Prior week</div>
          <div className="v" data-chip="prior-week">
            {panel.priorWeek?.formattedValue || "—"}
          </div>
        </div>
        <div className="chip">
          <div className="k">AUM</div>
          <div className="v aum" data-chip="aum">
            {panel.formattedAum}
          </div>
        </div>
      </div>
      <ul className="days">
        {panel.days.map((day) => {
          const value = day.value == null ? null : Number(day.value);
          const width = value == null ? 0 : dayBarPercent(value, dayMax);
          return (
            <li key={`${panel.asset}-${day.date}`}>
              <div className="d">{day.label}</div>
              <div className="track">
                {value != null && value !== 0 ? (
                  <div
                    className={value < 0 ? "bar n" : "bar p"}
                    style={
                      value < 0
                        ? { width: `${width}%`, right: "50%", left: "auto" }
                        : { width: `${width}%`, left: "50%", right: "auto" }
                    }
                  />
                ) : null}
                <div className="zero" style={{ left: "50%" }} />
              </div>
              <div className={`v ${amountClass(value)}`} data-day-flow={day.formattedValue}>
                {day.formattedValue}
              </div>
            </li>
          );
        })}
      </ul>
      <ul className="iss">
        {funds.map((row) => {
          const width = issuerBarPercent(row.value, issuerMax);
          return (
            <li key={`${panel.asset}-${row.ticker}`}>
              <div className="irow">
                <div className="iname">
                  <span className="t">{row.ticker}</span>
                  <span className="n">{row.name}</span>
                </div>
                <span className={`v ${row.value < 0 ? "neg" : "pos"}`} data-issuer-flow={row.formattedValue}>
                  {row.formattedValue}
                </span>
              </div>
              <div className="uline">
                <span style={{ width: `${width}%`, background: row.value < 0 ? "#c8203f" : "#1b8f58" }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const ISSUER_LOGOS = [
  { id: "21shares", className: "i21", src: "/logos/issuers/21shares.png", alt: "21Shares" },
  { id: "coinshares", className: "ics", src: "/logos/issuers/coinshares.png", alt: "CoinShares" },
  { id: "bitwise", className: "ibw", src: "/logos/issuers/bitwise.png", alt: "Bitwise" },
  { id: "vaneck", className: "ive", src: "/logos/issuers/vaneck.png", alt: "VanEck" },
  { id: "wisdomtree", className: "iwt", src: "/logos/issuers/wisdomtree.png", alt: "WisdomTree" },
];

function IssuerLogos({ issuers }: { issuers?: string[] }) {
  const shown = (issuers || [])
    .map((id) => ISSUER_LOGOS.find((logo) => logo.id === id))
    .filter((logo): logo is (typeof ISSUER_LOGOS)[number] => Boolean(logo));
  return (
    <>
      {shown.map((logo, index) => (
        <Fragment key={logo.id}>
          {index > 0 ? <div className="sep" /> : null}
          <img className={logo.className} src={logo.src} alt={logo.alt} />
        </Fragment>
      ))}
    </>
  );
}

export function EuBtcEthEtpCard({
  board,
  updatedAt,
  cardRef,
}: {
  board: EuEtpBoard;
  updatedAt?: string | null;
  cardRef?: Ref<HTMLDivElement>;
}) {
  const panels = ["BTC", "ETH"]
    .map((asset) => board.panels.find((panel) => panel.asset === asset))
    .filter((panel): panel is EuEtpPanel => Boolean(panel));
  return (
    <div
      ref={cardRef}
      className={`eu-etp ${chainRevenueInter.className}`}
      id="share-card"
      style={{ fontFeatureSettings: '"ss01" 1, "cv01" 1, "tnum" 1' }}
    >
      <style>{CSS}</style>
      <div className="card">
        <div className="pill">Onchain Visuals</div>
        <div className="eyebrow">European Crypto ETPs · Weekly</div>
        <div className="title-row">
          <span className="region">
            <span className="fl">
              <img src="/logos/flags/eu.svg" alt="EU flag" />
            </span>
            <span className="code">EU</span>
          </span>
          <h1>BTC + ETH ETP Weekly Flowboard</h1>
        </div>
        <div className="sub">Weekly capital movement across tracked European Bitcoin and Ethereum ETPs.</div>
        <div className="main">
          <div className="panels">
            {panels.map((panel) => (
              <Panel key={panel.asset} panel={panel} />
            ))}
          </div>
          <img className="wm" src="/logos/ov-watermark.png" alt="" data-card-watermark="" draggable={false} />
        </div>
        <div className="foot">
          <div className="issuers">
            <span className="lbl">Issuers</span>
            <IssuerLogos issuers={board.issuers} />
          </div>
          <div className="upd">
            <span>Updated:</span>
            <b>{formatShareUpdated(updatedAt)}</b>
          </div>
        </div>
      </div>
    </div>
  );
}
