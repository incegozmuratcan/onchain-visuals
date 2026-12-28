import { Fragment, type Ref } from "react";
import { formatShareUpdated } from "@/lib/formatters";
import { chainRevenueInter } from "./chainRevenueFont";

export type AltcoinRow = {
  id: string;
  name: string;
  flow: number;
  formattedFlow: string;
  formattedAum: string;
  bar: number;
  topIn: boolean;
  topOut: boolean;
  logo: string;
  logoPlain: boolean;
};

export type AltcoinBoard = {
  periodLabel: string;
  net: number;
  formattedNet: string;
  metricLabel: string;
  formattedIn: string;
  formattedOut: string;
  inflows: number;
  outflows: number;
  inflowCount: number;
  outflowCount: number;
  prior: { value: number | null; formattedValue: string; hint: string | null };
  rows: AltcoinRow[];
  issuers?: string[];
};

const CSS = `
.altcoin-root{position:relative;width:1200px;background:#f3f4f7;font-feature-settings:"ss01" 1,"cv01" 1,"tnum" 1;color:#020617}
.altcoin-root *{box-sizing:border-box}
.altcoin-root .card{position:absolute;left:28px;top:28px;right:28px;bottom:28px;background:#fff;border-radius:28px;box-shadow:0 8px 30px rgba(0,0,0,.08);padding:34px 44px 26px}
.altcoin-root .top{display:flex;justify-content:space-between;align-items:flex-start}
.altcoin-root .eyebrow{font-size:15px;font-weight:700;letter-spacing:3.5px;color:#8a8f99;text-transform:uppercase}
.altcoin-root .pill{font-size:18px;font-weight:800;color:#111;border:1.5px solid #e3e5ea;border-radius:999px;padding:8px 18px}
.altcoin-root .title-row{display:flex;align-items:center;gap:16px;margin-top:8px}
.altcoin-root .title{font-size:46px;font-weight:900;letter-spacing:-0.055em;line-height:1.1}
.altcoin-root .sub{margin-top:7px;font-size:19px;color:#7b808a}
.altcoin-root .region-tag{display:inline-flex;align-items:center;gap:10px;height:44px;padding:0 16px 0 7px;border-radius:999px;background:#f4f5f8;border:1.5px solid #dfe2e8;box-shadow:0 1px 2px rgba(15,23,42,.05),0 3px 8px rgba(15,23,42,.06);flex:none}
.altcoin-root .region-tag .fl{display:block;width:45px;height:30px;border-radius:6px;overflow:hidden;box-shadow:0 0 0 1px rgba(15,23,42,.10)}
.altcoin-root .region-tag .fl img{display:block;width:100%;height:100%;object-fit:cover}
.altcoin-root .region-tag .code{font-size:21px;font-weight:800;letter-spacing:1.5px;color:#111827;line-height:1}
.altcoin-root .hero{margin-top:22px;display:flex;justify-content:space-between;align-items:center}
.altcoin-root .plabel{font-size:22px;font-weight:800;line-height:1.1;color:#111;letter-spacing:-0.005em}
.altcoin-root .metric{margin-top:4px;font-size:12px;font-weight:700;letter-spacing:2.4px;text-transform:uppercase;color:#9aa0a8}
.altcoin-root .total{display:flex;align-items:center;gap:12px;margin-top:8px;font-size:64px;font-weight:900;letter-spacing:-1.2px;line-height:1.05;font-variant-numeric:tabular-nums}
.altcoin-root .total .dn{width:34px;height:34px;flex:none;margin-top:4px}
.altcoin-root .posv{color:#127a45}.altcoin-root .negv{color:#b0153f}
.altcoin-root .stat{width:270px;background:#e8eaee;border-radius:12px;padding:16px 20px 17px}
.altcoin-root .stat .k{font-size:12.5px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;color:#6b7079}
.altcoin-root .stat .v{margin-top:5px;font-size:26px;font-weight:900;letter-spacing:-0.03em;color:#6b7079;line-height:1.1}
.altcoin-root .hint{margin-top:5px;font-size:12.5px;font-weight:700;color:#4b5563}
.altcoin-root .split{margin-top:12px;width:330px}
.altcoin-root .splitbar{display:flex;gap:3px;height:8px}
.altcoin-root .splitbar i{display:block;height:8px;border-radius:4px}
.altcoin-root .splitbar .g{background:#1b8f58}.altcoin-root .splitbar .r{background:#c8203f}
.altcoin-root .splitlbl{display:flex;justify-content:space-between;margin-top:6px;font-size:13px;font-weight:800;letter-spacing:-0.01em;font-variant-numeric:tabular-nums}
.altcoin-root .breadth{margin-top:7px;font-size:14px;font-weight:600;color:#7b808a}
.altcoin-root .breadth b{font-weight:800}
.altcoin-root .breadth .dot{color:#b8bec8;margin:0 3px}
.altcoin-root .panel{position:relative;overflow:hidden;margin-top:22px;background:#f5f6f8;border:1.5px solid #cfd4dc;border-radius:22px;padding:14px 16px}
.altcoin-root .wm{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:375px;opacity:.08;pointer-events:none;z-index:5}
.altcoin-root .rows{position:relative;display:flex;flex-direction:column;gap:7px;z-index:2}
.altcoin-root .row{display:grid;grid-template-columns:230px minmax(0,1fr) 132px;column-gap:8px;align-items:center;height:60px;border-radius:12px;background:#e8eaee;padding:0 20px}
.altcoin-root .nm{display:flex;align-items:center;gap:13px;font-size:23px;font-weight:800;line-height:1.2;color:#111;letter-spacing:-0.01em}
.altcoin-root .nm .tx{display:flex;flex-direction:column;justify-content:center;gap:1px;line-height:1}
.altcoin-root .nm .cn{line-height:1.2}
.altcoin-root .nm .aum{font-size:15.5px;font-weight:400;color:#434956;letter-spacing:0;line-height:1.1;white-space:nowrap;font-variant-numeric:tabular-nums}
.altcoin-root .nm .aum b{font-weight:600}
.altcoin-root .lg{width:36px;height:36px;border-radius:50%;object-fit:contain;flex:none}
.altcoin-root .lg.plain{background:#fff;padding:6px;border:1px solid #e3e6eb}
.altcoin-root .lg.fallback{display:flex;align-items:center;justify-content:center;background:#fff;border:1px solid #e3e6eb;font-size:16px;font-weight:800}
.altcoin-root .track{position:relative;height:36px}
.altcoin-root .zero{position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;border-radius:1px;background:#020617;z-index:2}
.altcoin-root .bar{position:absolute;top:50%;height:10px;margin-top:-5px;border-radius:5px;min-width:10px;z-index:1}
.altcoin-root .bar.pos{background:#127a45}
.altcoin-root .bar.neg{background:#b0153f}
.altcoin-root .val{text-align:right;white-space:nowrap;font-size:24.5px;font-weight:900;letter-spacing:-0.03em;font-variant-numeric:tabular-nums}
.altcoin-root .row.topin{background:#e3efe7;box-shadow:inset 3px 0 0 rgba(27,143,88,.55)}
.altcoin-root .row.topout{background:#f4e6ea;box-shadow:inset 3px 0 0 rgba(200,32,63,.5)}
.altcoin-root .foot{position:absolute;left:44px;right:44px;bottom:22px;display:flex;justify-content:space-between;align-items:center;height:30px}
.altcoin-root .issuers{display:flex;align-items:center;height:30px}
.altcoin-root .issuers .lbl{display:flex;align-items:center;height:30px;font-size:13px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:#8a8f99;margin-right:14px;line-height:1}
.altcoin-root .issuers .sep{width:1px;height:20px;background:#d9dce2;margin:0 12px;align-self:center}
.altcoin-root .issuers .il{display:block;flex:none;position:relative}
.altcoin-root .issuers .i21{width:112.48px;height:21.48px;top:0.24px}
.altcoin-root .issuers .ics{width:145.38px;height:21.54px;top:-0.13px}
.altcoin-root .issuers .ibw{width:98.24px;height:21.24px;top:0.12px}
.altcoin-root .issuers .ive{width:97.44px;height:23.04px;top:-0.42px}
.altcoin-root .issuers .iwt{width:183.38px;height:21.3px;top:0.08px}
.altcoin-root .upd{display:flex;align-items:center;height:30px;gap:5px;font-size:14px;color:#9aa0a8;line-height:1}
.altcoin-root .upd b{color:#111;font-weight:700}
`;

function Arrow({ up }: { up: boolean }) {
  const color = up ? "#127a45" : "#b0153f";
  const path = up
    ? "M12 20V5M5.5 11.5 12 5l6.5 6.5"
    : "M12 4v15M5.5 12.5 12 19l6.5-6.5";
  return (
    <svg className="dn" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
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
          <img className={`il ${logo.className}`} src={logo.src} alt={logo.alt} />
        </Fragment>
      ))}
    </>
  );
}

function RowLogo({ row }: { row: AltcoinRow }) {
  const initial = row.name.slice(0, 1);
  return (
    <img
      className={row.logoPlain ? "lg plain" : "lg"}
      src={row.logo}
      alt=""
      onError={(event) => {
        const img = event.currentTarget;
        const fallback = document.createElement("span");
        fallback.className = "lg fallback";
        fallback.textContent = initial;
        img.replaceWith(fallback);
      }}
    />
  );
}

export function AltcoinFlowboardCard({
  board,
  updatedAt,
  cardRef,
}: {
  board: AltcoinBoard;
  updatedAt?: string | null;
  cardRef?: Ref<HTMLDivElement>;
}) {
  const height = 1216;
  const outflow = board.net < 0;
  const magnitude = Math.abs(board.inflows) + Math.abs(board.outflows);
  const green = magnitude > 0 ? (Math.abs(board.inflows) / magnitude) * 100 : 0;
  const red = magnitude > 0 ? (Math.abs(board.outflows) / magnitude) * 100 : 0;
  const priorNegative = (board.prior.value || 0) < 0;
  return (
    <div
      ref={cardRef}
      className={`altcoin-root ${chainRevenueInter.className}`}
      style={{ height }}
    >
      <style>{CSS}</style>
      <div className="card">
        <div className="top">
          <div>
            <div className="eyebrow">European Crypto ETPs · Weekly</div>
            <div className="title-row">
              <span className="region-tag">
                <span className="fl">
                  <img src="/logos/flags/eu.svg" alt="EU flag" />
                </span>
                <span className="code">EU</span>
              </span>
              <div className="title">Altcoin ETP Flowboard</div>
            </div>
            <div className="sub">Weekly capital movement across European altcoin ETPs.</div>
          </div>
          <div className="pill">Onchain Visuals</div>
        </div>
        <div className="hero">
          <div>
            <div className="plabel">{board.periodLabel}</div>
            <div className="metric">{board.metricLabel}</div>
            <div className={`total ${outflow ? "negv" : "posv"}`}>
              <span>{board.formattedNet}</span>
              <Arrow up={!outflow} />
            </div>
            <div className="split">
              <div className="splitbar">
                <i className="g" style={{ width: `${green}%` }} />
                <i className="r" style={{ width: `${red}%` }} />
              </div>
              <div className="splitlbl">
                <span className="posv">{board.formattedIn} in</span>
                <span className="negv">{board.formattedOut} out</span>
              </div>
            </div>
            <div className="breadth">
              <b className="posv">{board.inflowCount}</b> inflow <span className="dot">·</span>{" "}
              <b className="negv">{board.outflowCount}</b> outflow
            </div>
          </div>
          <div className="stat">
            <div className="k">Prior week</div>
            <div className={`v${board.prior.value != null && priorNegative ? " negv" : ""}${board.prior.value != null && !priorNegative ? " posv" : ""}`}>
              {board.prior.formattedValue}
            </div>
            {board.prior.hint ? <div className="hint">{board.prior.hint}</div> : null}
          </div>
        </div>
        <div className="panel">
          <div className="rows">
            {board.rows.map((row) => {
              const positive = row.flow >= 0;
              const tone = row.topIn ? " topin" : row.topOut ? " topout" : "";
              return (
                <div className={`row${tone}`} key={row.id}>
                  <div className="nm">
                    <RowLogo row={row} />
                    <span className="tx">
                      <span className="cn">{row.name}</span>
                      <span className="aum">
                        AUM <b>{row.formattedAum}</b>
                      </span>
                    </span>
                  </div>
                  <div className="track">
                    <div
                      className={positive ? "bar pos" : "bar neg"}
                      style={
                        positive
                          ? { left: "50%", width: `${row.bar * 41.459}%` }
                          : { right: "50%", width: `${row.bar * 41.459}%` }
                      }
                    />
                    <div className="zero" />
                  </div>
                  <div className={`val ${positive ? "posv" : "negv"}`}>{row.formattedFlow}</div>
                </div>
              );
            })}
          </div>
          <img className="wm" src="/logos/ov-watermark.png" alt="" />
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
