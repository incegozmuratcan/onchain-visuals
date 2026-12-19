import type { ReactNode, Ref } from "react";
import { formatShareUpdated } from "@/lib/formatters";
import { RegionTag } from "./RegionTag";

export type ShareCardBrand = {
  shortName: string;
  cardFooterText: string;
  createdWithText: string;
};

export const defaultShareCardBrand: ShareCardBrand = {
  shortName: "Onchain Visuals",
  cardFooterText: "Source-backed DeFi market card",
  createdWithText: "Created with Onchain Visuals",
};

export { formatShareUpdated };

function sourceWordmark(source: string) {
  const key = source.toLowerCase();
  if (key.includes("farside")) return { src: "/logos/farside-wordmark-grey.png", alt: "Farside" };
  if (key.includes("defillama") || key.includes("llama")) return { src: "/logos/defillama-wordmark-grey.png", alt: "DefiLlama" };
  return null;
}

/**
 * Site share-card shell: category line, title, subtitle, brand pill, and footer.
 * Category bodies slot in as children so later cards can reuse the same chrome.
 */
export function ShareCardFrame({
  brand = defaultShareCardBrand,
  eyebrow,
  title,
  description,
  source,
  updatedAt,
  children,
  cardRef,
  density = "daily",
  titleBadge,
  spacedFooterMeta = false,
  region,
  footerLeft,
}: {
  brand?: ShareCardBrand;
  eyebrow: string;
  title: string;
  description: string;
  source: string;
  updatedAt?: string | null;
  children: ReactNode;
  cardRef?: Ref<HTMLDivElement>;
  /** Weekly capture uses the v21 chrome so five day rows fit 1536×1134. Daily stays on the original spacing. */
  density?: "daily" | "weekly";
  /** Short black cadence badge drawn after the title, e.g. "24H" on the Chain Revenue card. */
  titleBadge?: string;
  /** Chain Revenue v17 footer: 6px between Source, the dot, and Updated. ETF cards keep the tight footer. */
  spacedFooterMeta?: boolean;
  /** US or EU pill drawn before the title. */
  region?: "US" | "EU";
  /** Replaces the SOURCE wordmark. The altcoin card passes its issuer strip. */
  footerLeft?: ReactNode;
}) {
  const weekly = density === "weekly";
  const wordmark = sourceWordmark(source);
  return (
    <div
      ref={cardRef}
      id="share-card"
      role="region"
      aria-label={title}
      className={`relative flex h-full w-full flex-col overflow-hidden rounded-[28px] bg-white px-5 pb-8 pt-8 antialiased lg:px-12 ${
        weekly ? "lg:pb-[27px] lg:pt-11" : "lg:pb-[46px] lg:pt-[60px]"
      }`}
      style={{
        boxShadow: "0 8px 30px rgba(0,0,0,.08)",
        fontFeatureSettings: '"ss01" 1, "cv01" 1, "tnum" 1',
        lineHeight: "normal",
      }}
    >
      <div className="absolute right-5 top-6 rounded-full border-[1.5px] border-[#e3e5ea] bg-white px-3 py-2 text-[13px] font-extrabold text-[#111] lg:right-12 lg:top-[44px] lg:px-6 lg:py-3 lg:text-[20px]">
        {brand.shortName}
      </div>

      <p className="pr-24 text-[12px] font-bold uppercase tracking-[2px] text-[#8a8f99] lg:pr-0 lg:text-[17px] lg:tracking-[4px]">
        {eyebrow}
      </p>
      {titleBadge ? (
        <div className="mt-2 flex min-w-0 items-center gap-[10px] pr-24 lg:mt-[10px] lg:gap-[14px] lg:pr-[250px]">
          {region ? <RegionTag code={region} /> : null}
          <h2 className="whitespace-nowrap text-[32px] font-black leading-none tracking-[-0.055em] text-[#020617] lg:text-[48px]">
            {title}
          </h2>
          <span
            data-title-badge={titleBadge}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-[10px] bg-[#020617] px-[11px] text-[27px] font-black leading-none tracking-[-0.055em] text-white lg:h-12 lg:rounded-[14px] lg:px-4 lg:text-[40px]"
          >
            {titleBadge}
          </span>
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-[12px] lg:mt-[10px] lg:gap-4">
          {region ? <RegionTag code={region} /> : null}
          <h2 className="text-[32px] font-black leading-[0.95] tracking-[-0.055em] text-[#020617] lg:text-[48px]">
            {title}
          </h2>
        </div>
      )}
      <p
        className={`mt-2 text-[15px] font-normal text-[#7b808a] lg:text-[22px] ${
          titleBadge ? "lg:mt-3" : "lg:mt-[10px]"
        }`}
      >
        {description}
      </p>

      <div className={`relative mt-6 flex min-h-0 flex-1 flex-col ${weekly ? "lg:mt-[26px]" : "lg:mt-12"}`}>
        <div className="relative z-[1] flex min-h-0 flex-1 flex-col">{children}</div>
        <img
          src="/logos/ov-watermark.png"
          alt=""
          data-card-watermark=""
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 w-[375px] max-w-none -translate-x-1/2 -translate-y-1/2 select-none opacity-[0.08] lg:w-[480px]"
        />
      </div>

      <div
        className={`mt-6 flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 ${
          weekly ? "lg:mt-[27px]" : "lg:mt-[46px]"
        }`}
      >
        {footerLeft ?? (
          <div className="flex h-[30px] items-center lg:h-[38.4px]">
            <span
              className="mr-5 flex h-[30px] items-center text-[13px] font-bold uppercase leading-none tracking-[3px] text-[#8a8f99] lg:mr-[25.6px] lg:h-[38.4px] lg:text-[16.64px] lg:tracking-[3.84px]"
              style={{ position: "relative", top: "0.96px" }}
            >
              Source
            </span>
            {wordmark ? (
              <img src={wordmark.src} alt={wordmark.alt} className="block h-[21.5px] w-auto lg:h-[27.52px]" />
            ) : null}
          </div>
        )}
        <span
          className={`inline-flex items-center text-[13px] text-[#9aa0a8] lg:text-[18px] ${spacedFooterMeta ? "gap-[6px]" : "gap-[5px] lg:gap-[6px]"}`}
        >
          <span>Updated:</span>
          <span className="font-bold text-[#111]">{formatShareUpdated(updatedAt)}</span>
        </span>
      </div>
    </div>
  );
}
