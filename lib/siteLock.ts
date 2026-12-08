/**
 * Temporary public-site lock (UI only).
 *
 * When true, every metric button in the homepage Data library renders with the
 * existing "coming soon" look and is not clickable, and the homepage query box,
 * "Try these cards" shortcuts and the auto-loaded default card are disabled so
 * visitors cannot open unfinished views.
 *
 * This does NOT change dataset statuses in lib/datasets.ts, any API route, or
 * the /onchain/[slug] pages used by the X card renders. Flip to false to
 * restore the site.
 */
export const SITE_LOCKED = true;
