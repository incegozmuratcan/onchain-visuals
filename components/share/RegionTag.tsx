/**
 * EU / US region pill from the approved 1200px references, scaled ×1.28 for the
 * 1536px capture (44px tag → 56.32px). Altcoin's own sheet draws the 44px tag
 * inside a zoomed 1200px canvas, which lands on the same size.
 */
export function RegionTag({ code }: { code: "EU" | "US" }) {
  const src = code === "EU" ? "/logos/flags/eu.svg" : "/logos/flags/us.svg";
  const label = code === "EU" ? "EU flag" : "US flag";
  return (
    <span
      data-region={code}
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border-[1.5px] border-[#dfe2e8] bg-[#f4f5f8] py-0 pl-1.5 pr-3 lg:h-[56.32px] lg:gap-[12.8px] lg:border-[1.92px] lg:pl-[8.96px] lg:pr-[20.48px]"
      style={{ boxShadow: "0 1px 2px rgba(15,23,42,.05), 0 3px 8px rgba(15,23,42,.06)" }}
    >
      <span className="block h-6 w-9 overflow-hidden rounded-[5px] shadow-[0_0_0_1px_rgba(15,23,42,.10)] lg:h-[38.4px] lg:w-[57.6px] lg:rounded-[7.68px]">
        <img src={src} alt={label} className="block h-full w-full object-cover" />
      </span>
      <span className="text-[16px] font-extrabold leading-none tracking-[1.2px] text-[#111827] lg:text-[26.88px] lg:tracking-[1.92px]">
        {code}
      </span>
    </span>
  );
}
