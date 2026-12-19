import "server-only";
import { query, hasDatabaseConfig } from "@/lib/server/postgres";
import {
  approvedLogoCandidateSlugs,
  autoApproveSource,
  canAutoApproveCoinGecko,
  getLogo,
  getLogoSources,
  logoSlug,
  upsertLogo,
  upsertLogoSource,
  type AdminLogo,
} from "@/lib/admin/logoDb";
import { searchCoinGeckoIds } from "@/lib/admin/coingeckoSearch";
import { searchCoinMarketCapIds } from "@/lib/admin/cmcSearch";
import { searchDefiLlamaSources } from "@/lib/admin/defillamaResolver";
import { resolveApiSecret } from "@/lib/admin/apiSecrets";

const ITEM_TIMEOUT_MS = 7_000;

export type ShareLogoEntity = {
  name: string;
  slug?: string;
  category?: "chain" | "project" | "asset";
  defillamaLogo?: string | null;
};

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("logo register timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function normalize(value: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

async function existingLogo(name: string, slug?: string) {
  const candidates = approvedLogoCandidateSlugs(name);
  if (slug) candidates.push(logoSlug(slug), slug);
  const slugs = [...new Set(candidates.filter(Boolean))];
  if (!slugs.length) return null;
  const quoted = slugs.map((_, index) => `$${index + 1}`).join(", ");
  const logoResult = await query<AdminLogo>(`SELECT * FROM logos WHERE slug IN (${quoted}) LIMIT 1`, slugs);
  if (logoResult.rows[0]) return logoResult.rows[0];
  const aliasResult = await query<AdminLogo>(
    `SELECT l.*
     FROM logo_aliases a
     JOIN logos l ON l.id = a.logo_id
     WHERE a.alias IN (${quoted})
     LIMIT 1`,
    slugs,
  ).catch(() => ({ rows: [] as AdminLogo[] }));
  return aliasResult.rows[0] ?? null;
}

async function fetchCoinGeckoLogoSource(coinId: string) {
  const resolved = await resolveApiSecret("coingecko");
  const response = await fetch(
    `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`,
    {
      headers: {
        accept: "application/json",
        ...(resolved.value ? { "x-cg-demo-api-key": resolved.value } : {}),
      },
      signal: AbortSignal.timeout(ITEM_TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`CoinGecko lookup for ${coinId} failed (${response.status}).`);
  const json = await response.json();
  const imageUrl = json.image?.large || json.image?.small || json.image?.thumb || "";
  if (!imageUrl) throw new Error(`CoinGecko did not return an image URL for ${coinId}.`);
  return {
    imageUrl,
    sourceUrl: `https://www.coingecko.com/en/coins/${coinId}`,
    metadata: { coinId, symbol: json.symbol, name: json.name, slug: coinId },
    name: String(json.name || ""),
    id: String(json.id || coinId),
  };
}

async function fetchCoinMarketCapLogoSource(cmcId: string) {
  const resolved = await resolveApiSecret("coinmarketcap");
  if (!resolved.value) throw new Error("CoinMarketCap API key missing");
  const response = await fetch(
    `https://pro-api.coinmarketcap.com/v2/cryptocurrency/info?id=${encodeURIComponent(cmcId)}`,
    {
      headers: { accept: "application/json", "X-CMC_PRO_API_KEY": resolved.value },
      signal: AbortSignal.timeout(ITEM_TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`CoinMarketCap lookup for ${cmcId} failed (${response.status}).`);
  const json = await response.json();
  const record = json.data?.[cmcId] ?? (Object.values(json.data ?? {})[0] as { logo?: string; slug?: string });
  const imageUrl = record?.logo || "";
  if (!imageUrl || !/^https:\/\//.test(imageUrl)) throw new Error(`CoinMarketCap did not return an HTTPS logo URL for ${cmcId}.`);
  return {
    imageUrl,
    sourceUrl: `https://coinmarketcap.com/currencies/${record?.slug || cmcId}/`,
    metadata: { cmcId, coinMarketCapId: cmcId, slug: record?.slug || cmcId },
  };
}

function exactCoinGeckoMatch(candidate: { id: string; name: string }, name: string, slug: string) {
  const targetName = normalize(name);
  const targetSlug = normalize(slug || logoSlug(name));
  return normalize(candidate.name) === targetName || normalize(candidate.id) === targetSlug || candidate.id === logoSlug(name);
}

async function registerOne(entity: ShareLogoEntity) {
  const name = String(entity.name || "").trim();
  if (!name) return;
  const existing = await existingLogo(name, entity.slug);
  if (existing) return;
  const category = entity.category || "project";
  const logo = await upsertLogo(name, category);
  if (logo.status === "approved" || logo.status === "rejected") return;

  if (entity.defillamaLogo) {
    await upsertLogoSource({
      logoId: logo.id,
      provider: "defillama",
      imageUrl: entity.defillamaLogo,
      sourceUrl: entity.defillamaLogo,
      metadata: { slug: entity.slug || logo.slug, defillamaSlug: entity.slug || logo.slug, shareRegister: true },
      status: "candidate",
    });
  }

  try {
    const foundLlama = await searchDefiLlamaSources(name, {
      targetName: name,
      targetSlug: logo.slug,
      category: logo.category,
    });
    const llama = foundLlama.candidates?.find((candidate) => candidate.recommended) || foundLlama.candidates?.[0];
    if (llama?.imageUrl) {
      await upsertLogoSource({
        logoId: logo.id,
        provider: "defillama",
        imageUrl: llama.imageUrl,
        sourceUrl: llama.sourceUrl,
        metadata: { slug: llama.slug, defillamaSlug: llama.slug, shareRegister: true },
        status: "candidate",
      });
    }
  } catch (error) {
    console.warn(`DefiLlama logo candidate skipped for ${name}.`, error);
  }

  try {
    const foundCmc = await searchCoinMarketCapIds(name, { targetName: name, targetSlug: logo.slug });
    const cmc = foundCmc.candidates.find((candidate) => candidate.recommended && /^\d+$/.test(candidate.id));
    if (cmc) {
      const source = await fetchCoinMarketCapLogoSource(cmc.id);
      await upsertLogoSource({
        logoId: logo.id,
        provider: "coinmarketcap",
        ...source,
        status: "candidate",
      });
    }
  } catch (error) {
    console.warn(`CoinMarketCap logo candidate skipped for ${name}.`, error);
  }

  const foundCg = await searchCoinGeckoIds(name, { targetName: name, targetSlug: logo.slug });
  const exact = foundCg.candidates.find((candidate) => exactCoinGeckoMatch(candidate, name, entity.slug || logo.slug));
  if (!exact) return;
  const source = await fetchCoinGeckoLogoSource(exact.id);
  const sources = (await getLogoSources(logo.id)).rows;
  const fresh = (await getLogo(logo.slug)) || logo;
  const auto = canAutoApproveCoinGecko(fresh, sources, source.imageUrl, source.sourceUrl);
  const created = await upsertLogoSource({
    logoId: logo.id,
    provider: "coingecko",
    imageUrl: source.imageUrl,
    sourceUrl: source.sourceUrl,
    metadata: { ...source.metadata, shareRegister: true, approvalOrigin: auto.ok ? "auto" : "candidate" },
    status: auto.ok ? "candidate" : "candidate",
  });
  if (auto.ok && created?.id) await autoApproveSource(created.id, auto.reason);
}

/**
 * Non-destructive Top 15 registration. Existing approved/rejected/needs_review
 * rows, aliases, and vault copies are left untouched. Failures never throw.
 */
export async function registerMissingShareLogos(entities: ShareLogoEntity[]) {
  try {
    if (!hasDatabaseConfig()) return;
    const seen = new Set<string>();
    for (const entity of entities.slice(0, 15)) {
      const key = logoSlug(entity.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      try {
        await withTimeout(registerOne(entity), ITEM_TIMEOUT_MS);
      } catch (error) {
        console.warn(`Share logo registration skipped for ${entity.name}.`, error);
      }
    }
  } catch (error) {
    console.warn("Share logo registration unavailable; card rendering continues.", error);
  }
}
