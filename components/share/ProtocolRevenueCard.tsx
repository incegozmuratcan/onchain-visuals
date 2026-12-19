"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import type { ChartSnapshot } from "@/lib/onchain/types";
import { allowedChainLogoUrl, chainInitialLetter } from "@/lib/onchain/chainRevenueDaily";
import { ShareCardFrame, type ShareCardBrand } from "./ShareCardFrame";
import { chainRevenueInter } from "./chainRevenueFont";

type RankChange = { kind: "up" | "down" | "new"; places?: number };

type ProtocolRow = {
  rank: number;
  slug: string;
  name: string;
  logo?: string | null;
  value: number;
  formattedValue: string;
  barPercent: number;
  rankChange?: RankChange | null;
};

type IssuerPill = {
  slug: string;
  name: string;
  logo?: string | null;
  formattedValue: string;
};

const LOGO_RING = "0 0 0 1.5px rgba(15,23,42,.07)";
const RING_RADIUS = 22;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const ROW_GRID = "grid grid-cols-[34px_44px_330px_minmax(0,1fr)_196px] items-center gap-x-5";

function ProtocolLogo({ src, name, size }: { src?: string | null; name: string; size: number }) {
  const [failed, setFailed] = useState(!src);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setFailed(!src);
  }, [src]);
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  });
  if (failed || !src) {
    return (
      <span
        data-chain-logo-fallback={name}
        aria-label={name}
        className="flex shrink-0 items-center justify-center rounded-full bg-[#dfe2e7] font-black leading-none text-[#5b616b]"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.44), boxShadow: LOGO_RING }}
      >
        {chainInitialLetter(name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={name}
      width={size}
      height={size}
      data-chain-logo={name}
      onError={() => setFailed(true)}
      className="block shrink-0 rounded-full bg-white object-cover"
      style={{ width: size, height: size, boxShadow: LOGO_RING }}
    />
  );
}

function useFittedNames(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    (async () => {
      await (document as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
      if (cancelled || !ref.current) return;
      for (const el of ref.current.querySelectorAll<HTMLElement>("[data-chain-name]")) {
        el.style.fontSize = "";
        let size = parseFloat(getComputedStyle(el).fontSize);
        const min = 20;
        while (el.scrollWidth > el.clientWidth + 0.5 && size > min) {
          size -= 1;
          el.style.fontSize = `${size}px`;
        }
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ref, ready };
}

function RankChangeBadge({ change }: { change: RankChange }) {
  const up = change.kind === "up";
  const down = change.kind === "down";
  return (
    <span
      data-rank-badge={change.kind}
      className="inline-flex h-[30px] w-fit flex-none items-center justify-center gap-[3px] whitespace-nowrap rounded-full bg-[#d5d9e0] px-[10px] text-[21px] font-bold leading-none"
    >
      {up ? <span style={{ color: "#127a45" }}>▲</span> : null}
      {down ? <span style={{ color: "#b0153f" }}>▼</span> : null}
      <span className="text-[#1f2937]">{change.kind === "new" ? "NEW" : change.places}</span>
    </span>
  );
}

function ShareRing({ share }: { share: number }) {
  const arc = Math.max(0, Math.min(1, Number(share) || 0)) * RING_LENGTH;
  return (
    <svg className="block h-[52px] w-[52px] shrink-0" viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r={RING_RADIUS} fill="none" stroke="#d5d9df" strokeWidth="7" />
      <circle
        cx="26"
        cy="26"
        r={RING_RADIUS}
        fill="none"
        stroke="#111"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${arc.toFixed(2)} ${RING_LENGTH.toFixed(2)}`}
        transform="rotate(-90 26 26)"
      />
    </svg>
  );
}

function IssuerStrip({ tether, circle }: { tether?: IssuerPill | null; circle?: IssuerPill | null }) {
  const pills = [tether, circle].filter((row): row is IssuerPill => Boolean(row));
  return (
    <div
      data-issuer-strip=""
      style={{
        marginTop: 12,
        height: 56,
        flex: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        borderRadius: 14,
        background: "#d5dbe4",
        padding: "0 20px",
        boxShadow: "inset 0 0 0 1px #bfc7d4",
      }}
    >
      <span
        style={{
          whiteSpace: "nowrap",
          fontSize: 15,
          fontWeight: 800,
          textTransform: "uppercase",
          letterSpacing: 2.2,
          color: "#334155",
        }}
      >
        Stablecoin Issuers · Reserve Yield (Unranked)
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginLeft: 24 }}>
        {pills.map((pill) => (
          <span
            key={pill.slug}
            data-issuer-pill={pill.name}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              background: "#ffffff",
              borderRadius: 999,
              padding: "5px 16px 5px 7px",
              height: 40,
              boxSizing: "border-box",
              boxShadow: "inset 0 0 0 1px #bfc7d4, 0 1px 2px rgba(15,23,42,0.04)",
            }}
          >
            <ProtocolLogo src={allowedChainLogoUrl(pill.logo)} name={pill.name} size={28} />
            <span style={{ fontSize: 24, fontWeight: 800, lineHeight: 1.2, letterSpacing: "-0.03em", color: "#0f172a" }}>
              {pill.name}
            </span>
            <span
              style={{
                fontSize: 26,
                fontWeight: 800,
                lineHeight: 1,
                letterSpacing: "-0.03em",
                color: "#0f172a",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {pill.formattedValue}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function ProtocolRevenueCard({
  data,
  brand,
  cardRef,
}: {
  data: ChartSnapshot;
  brand?: ShareCardBrand;
  cardRef?: Ref<HTMLDivElement>;
}) {
  const rows = ((data.series?.bars || []) as ProtocolRow[]).slice(0, 10).map((row) => ({
    ...row,
    name: row.name === "Hyperliquid L1" ? "Hyperliquid" : row.name,
    logo: allowedChainLogoUrl(row.logo),
  }));
  const meta = data.metadata || {};
  const leaderRaw = (meta.leader || null) as { slug?: string; name?: string; logo?: string | null; share?: number; formattedShare?: string } | null;
  const leader = leaderRaw
    ? {
        ...leaderRaw,
        name: leaderRaw.name === "Hyperliquid L1" ? "Hyperliquid" : leaderRaw.name,
        logo: allowedChainLogoUrl(leaderRaw.logo),
      }
    : null;
  const issuers = (meta.issuers || {}) as { tether?: IssuerPill; circle?: IssuerPill };
  const { ref: fitRef, ready } = useFittedNames([
    rows.map((row) => `${row.name}:${row.rankChange?.kind || ""}:${row.rankChange?.places || ""}`).join("|"),
  ]);

  return (
    <div className={`${chainRevenueInter.className} flex h-full min-h-0 w-full min-w-0 flex-1`}>
      <ShareCardFrame
        cardRef={cardRef}
        brand={brand}
        density="weekly"
        eyebrow="Onchain Economy · Top 10 Protocols"
        title={data.title || "Protocol Revenue"}
        titleBadge={String(meta.titleBadge || "7D")}
        spacedFooterMeta
        description={data.subtitle || "Revenue kept by protocols, stablecoin issuers shown separately."}
        source={String(data.sourceLabel || "DefiLlama").replace(/^Source:\s*/i, "")}
        updatedAt={data.freshness?.lastUpdatedAt}
      >
        <section
          ref={fitRef}
          aria-label={`Protocol revenue ${meta.panelDay || ""} ${meta.panelYear || ""}`}
          data-chain-revenue-day={meta.latestCompletedDate || data.date}
          data-name-fit={ready ? "ready" : "pending"}
          className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] border-[1.5px] border-[#cfd4dc] bg-[#f5f6f8] px-8 pb-[34px] pt-9"
        >
          <div className="-mt-[10px] mb-[14px] flex items-baseline gap-[10px]">
            <span className="text-[30px] font-black leading-none tracking-[-0.02em] text-[#020617]">
              {String(meta.panelDay || "—")}
            </span>
            <span className="text-[18px] font-extrabold tracking-[0.02em] text-[#a7acb4]">{String(meta.panelYear || "")}</span>
          </div>

          <div className="flex gap-4">
            <div
              data-chip="total"
              className="flex min-w-0 flex-1 items-center gap-4 rounded-[14px] bg-[#d3ecdd] px-[22px] py-4"
              style={{ boxShadow: "inset 0 0 0 1.5px #a9d8bc" }}
            >
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-extrabold uppercase tracking-[2px] text-[#2f6e4d]">
                  All Protocols · Total Revenue
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-[14px] whitespace-nowrap text-[28px] font-black tabular-nums tracking-[-0.03em] text-[#111]">
                  <span data-total-revenue className="text-[36px] font-black tracking-[-0.03em] text-[#0f6e3d]">
                    {String(meta.formattedTotal || "—")}
                  </span>
                  <span data-chain-count className="text-[22px] font-extrabold tracking-normal text-[#111]">
                    <b className="font-black">{Number(meta.protocolCount || 0).toLocaleString("en-US")}</b> protocols
                  </span>
                </div>
              </div>
            </div>
            <div
              data-chip="leader-share"
              className="flex min-w-0 flex-1 items-center gap-4 rounded-[14px] bg-[#e8eaee] px-[22px] py-4"
              style={{ boxShadow: "inset 0 0 0 1.5px #d3d6dc" }}
            >
              {leader ? <ProtocolLogo src={leader.logo} name={leader.name || ""} size={52} /> : null}
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-extrabold uppercase tracking-[2px] text-[#6b7079]">
                  #1 Share · Of All Protocols
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-[14px] whitespace-nowrap text-[28px] font-black tabular-nums tracking-[-0.03em] text-[#111]">
                  <span data-leader-name className="min-w-0 overflow-hidden">{leader?.name || "—"}</span>
                  <span data-leader-share className="text-[32px] font-black tracking-[-0.03em] text-[#111]">
                    {leader?.formattedShare || "—"}
                  </span>
                </div>
              </div>
              {leader ? <ShareRing share={Number(leader.share) || 0} /> : null}
            </div>
          </div>

          <IssuerStrip tether={issuers.tether} circle={issuers.circle} />

          <ol className="flex flex-auto flex-col justify-between" style={{ marginTop: 12 }}>
            {rows.map((row) => (
              <li key={row.slug} data-chain-row={row.slug} className={ROW_GRID} style={{ height: 46 }}>
                <span className="text-right text-[25px] font-extrabold tabular-nums tracking-[-0.02em] text-[#6b7079]">
                  {row.rank}
                </span>
                <ProtocolLogo src={row.logo} name={row.name} size={44} />
                <span className="flex w-full min-w-0 items-center justify-start gap-[10px]">
                  <span
                    data-chain-name={row.name}
                    className="block min-w-0 shrink overflow-hidden whitespace-nowrap text-[38px] font-extrabold leading-[1.2] tracking-[-0.035em] text-[#111]"
                  >
                    {row.name}
                  </span>
                  {row.rankChange ? <RankChangeBadge change={row.rankChange} /> : null}
                </span>
                <div data-bar-track={row.slug} className="h-3 rounded-[6px] bg-[#e8eaee]">
                  <div
                    data-chain-bar={row.slug}
                    className="h-3 rounded-[6px] bg-[#1b8f58]"
                    style={{ width: `${Math.max(0, Math.min(100, Number(row.barPercent) || 0))}%` }}
                  />
                </div>
                <span
                  data-chain-amount={row.formattedValue}
                  className="whitespace-nowrap text-right text-[40px] font-extrabold leading-none tabular-nums tracking-[-0.03em] text-[#111]"
                >
                  {row.formattedValue}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </ShareCardFrame>
    </div>
  );
}
