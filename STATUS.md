# STATUS

Updated 2026-12-28. Read this, `docs/DESIGN.md` and `docs/BOTS.md` (bot roles and shared rules) before older history.

## Live X posts

- ETF Daily (v5): one BTC+ETH card. Caption names both nets on {Mon D} (inflows or outflows, spelled million/billion). No leader fund and no Bitcoin tag. Site: `/onchain/btc-eth-etf-daily-flowboard`.
- ETF Weekly (v21): Sunday 16:00 through Tuesday, previous Mon–Fri week. Caption names both nets for the week of {Mon D} – {Mon D}. Site: `/onchain/btc-eth-etf-weekly-flowboard`.
- ETF Monthly: days 1–5, previous Europe/Istanbul month. Caption names both nets for the month of {Month}. Site: `/onchain/btc-eth-etf-monthly-flowboard`.
- Chain Revenue Daily (v17): site only, not posted on X since 2026-11-23. Caption `How much revenue did blockchains generate on {Month D}?` Site: `/onchain/chain-revenue-daily`.
- Chain Revenue Weekly and Monthly: on X. Same v17 shell, badges `7D` and `1M`, rank-change chips. Weekly caption is unchanged. Monthly caption names the total, the percent change, the leader, up to two risers, and one new top-10 chain, with at most 3 `Name (@handle)` tags. A new top-10 entry leaves #1 untagged. Bitcoin is never tagged. Sites: `/onchain/chain-revenue-weekly`, `/onchain/chain-revenue-monthly`.
- BTC-only ETF (`.github/workflows/x-btc-etf-daily.yml`) is a manual emergency dispatch. It has no timer.

## Mint / Burn alerts

Kod hazır, canlı değil (onay bekliyor). Workflow `.github/workflows/x-mint-burn.yml` (`X Mint and burn alerts`), `workflow_dispatch` only, dry run by default. The five daily cron-job.org jobs (8980126, 8980130, 8980127, 9001163, 9011820) were disabled on 2026-12-07. A single multi-chain daily card will replace them. No URL in the post. Secrets: `ETHERSCAN_API_KEY`, `TRONGRID_API_KEY`, `HELIUS_API_KEY`. X OAuth secrets are the existing @OnchainVis ones, used only when a live run is requested.

Instant alerts (`mode: instant`) are off. `INSTANT_CHAINS` in `lib/mint-burn/rules.mjs` is empty, so an instant run does nothing and exits successfully. Add a chain there to turn that alert back on. There is no GitHub schedule for instant mode.

- No Polygon USDT. Only treasury issuance. Bridge mints and burns are excluded (CCTP, Gateway, and the USDT0 OFT contracts). There is no site page yet.
- Daily cards (`mode: daily`) sum the previous UTC day when a live run is requested. They are not scheduled. The disabled jobs were Ethereum, Solana, Tron, Arbitrum, and Polygon. Solana includes USDC and Tether USDT. Arbitrum includes native USDC (`0xaf88…5831`) and USDT0 (`0xFd08…Cbb9`, Tether Safe only). Polygon includes native USDC (`0x3c49…3359`) only. No dollar threshold. A day with no treasury mint or burn is not posted. A failed, rate-limited, malformed, or empty-shaped scan leaves the day pending. The same mint-burn `posted-state.json` records the date. No backfill: the first post is the first new daily run.

## Schedules

- cron-job.org dispatches `workflow_dispatch` with `{"ref":"main","inputs":{"dry_run":false}}`. A period already shared is skipped via that job's `posted-state.json`.
- ETF Daily: job 8833197, `*/30 8-23 * * *`, is updated on cron-job.org (every 30 min, 08:00–23:30 TR, including the Sun–Mon catch-up). GitHub backup is 08:30, 10:30, and 13:30 TR those days.
- ETF Weekly: job 8859799, `*/30 16-23 * * 0`, Sunday 16:00–23:30 TR. Catch-up job 9086141, `*/30 8-23 * * 1-2`, Monday–Tuesday 08:00–23:30 TR. Both every 30 min. The gate skips Sunday before 16:00 TR. GitHub backup is Sunday 16:30 and 19:30, and Monday–Tuesday 08:30 and 11:30.
- EU BTC+ETH ETP weekly: workflow `x-eu-btc-eth-etp-weekly.yml`, cron-job.org job 9086146, `*/30 20-23 * * 6`, Saturday 20:00–23:30 TR, every 30 min. GitHub backup Saturday 20:30 and 21:30. Dry run unless dispatched with dry_run false.
- Altcoin ETP weekly: workflow `x-altcoin-etp-weekly.yml`, cron-job.org job 9086144, `*/30 16-23 * * 6`, Saturday 16:00–23:30 TR, every 30 min (4 hours before the BTC+ETH post). GitHub backup Saturday 16:30 and 17:30. A missing issuer, including CoinShares, is left off the card. The week still posts when at least one issuer has valid data. Dry run unless dispatched with dry_run false.
- ETF Monthly: `*/30 8-23 1-5 * *`, job 8869747. GitHub backup 08:30 and 11:30 TR on days 1–5.
- Chain Revenue Daily: job 8880708 is disabled on cron-job.org and has no GitHub backup cron.
- Stablecoin supply weekly: job 8928991, `*/30 16-23 * * 1`, Mondays 16:00–23:30 TR, workflow `x-chain-stablecoin-supply-weekly.yml`. GitHub backup 16:30 and 19:30 TR.
- Stablecoin supply monthly: job 8928992, `*/30 16-23 1-5 * *`, days 1–5, 16:00–23:30 TR, workflow `x-chain-stablecoin-supply-monthly.yml`. GitHub backup 16:30, 19:30, and 20:30 TR. On a Monday the monthly gate waits 4 hours after the weekly post.
- Chain Revenue Weekly: job 8919886, `*/30 16-23 * * 2`, Tuesdays 16:00–23:30 TR. GitHub backup 16:30 and 19:30 TR. The weekly no longer waits for the daily.
- Chain Revenue Monthly: job 8919887, `*/30 16-23 2-5 * *`, days 2–5, 16:00–23:30 TR. GitHub backup 16:30, 19:30, and 20:30 TR. On a Tuesday the server gate holds it until 4 hours after the weekly post.
- Protocol Revenue weekly: job 9118846, `*/30 16-23 * * 3`, Wednesdays 16:00–23:30 TR, workflow `x-protocol-revenue-weekly.yml`. Monthly: job 9118847, `*/30 16-23 3-6 * *`, days 3–6, 16:00–23:30 TR, workflow `x-protocol-revenue-monthly.yml`. Both dispatch only.
- Yearly cards are dispatch only. ETF yearly: job 9118848, `x-btc-eth-etf-yearly.yml`, `*/30 12-23 1-5 1 *`, Jan 1–5, 12:00–23:30 TR. Stablecoin supply yearly: job 9118849, `x-chain-stablecoin-supply-yearly.yml`, `*/30 20-23 1-5 1 *`, Jan 1–5, 20:00–23:30 TR. Chain Revenue yearly: job 9118850, `x-chain-revenue-yearly.yml`, `*/30 20-23 2-6 1 *`, Jan 2–6, 20:00–23:30 TR. Protocol Revenue yearly: job 9118851, `x-protocol-revenue-yearly.yml`, `*/30 20-23 3-7 1 *`, Jan 3–7, 20:00–23:30 TR.
- European ETP recorder (no X post): cron-job.org jobs 9033888 'ETP snapshot weekday' (Mon–Fri 07:00, 11:00, 19:00, 23:00 TR) and 9033889 'ETP snapshot saturday' (Sat 07:00, 11:00 TR). GitHub's own schedule did not fire on 2026-12-08.
- GitHub backup crons follow repo var `X_DRY_RUN` (unset, or anything other than `false` / `0` / `off`, is a dry run). Owner reports `X_DRY_RUN=false`.

## Son yapılanlar

- 2027-01-02: data/farside-overrides.json fills the blank BTC BRRR cell for 2026-12-31 with 0.0 (ByKaranteli + InflowScan), unblocking the 2026-12-31 ETF daily card and the 2026 ETF yearly card.
- 2026-12-30: Protocol Revenue cards show Pumpfun instead of pump.fun.
- 2026-12-30: Card preview mode added to scripts/x-share-card.mjs with --preview flag; skips share gate, never posts to X, writes PNG to artifacts and optional --out path. Build passed, tests unchanged (2 pre-existing TBIT failures).
- 2026-12-30: On request, İçerik can have Kripto Uzmanı verify its ideas on the Mac (`~/.hermes/bin/dogrulat`); BOTS.md updated.
- 2026-12-30: TBIT tests use their own overrides file (`FARSIDE_OVERRIDES_FILE`), so real data/farside-overrides.json no longer breaks them; all tests pass.
- 2026-12-30: Fixed card:preview to support both --out <path> and --out=<path>, and to start/stop the server automatically in preview mode. JSON files use real newlines.
- 2026-12-28: The weekly European ETP footers use the approved darker WisdomTree wordmark, sized to the same height as the other issuer logos.
- 2026-12-28: Weekly European ETP cards include WisdomTree BTCW SW, ETHW SW, LIST SW, SOLW SW, XRPW SW, XLMW SW, ADAW SW, and DOTW SW. A blank WisdomTree flow cell is 0. A missing issuer, including CoinShares on the altcoin card, is left off the totals and the ISSUERS footer, and the card still posts when another issuer has data. Share-card `Updated:` footers show the UTC date only.
- 2026-12-19: cron-job.org now runs the live X cards on the finalized Europe/Istanbul schedule. Stablecoin supply weekly is Mondays and monthly is days 1–5; Chain Revenue weekly is Tuesdays and monthly is days 2–5. Protocol Revenue weekly is Wednesdays, monthly is days 3–6, and the four yearly cards run in January. GitHub backup crons for the four existing weekly and monthly jobs match those days. The six new workflows stay `workflow_dispatch` only.
- 2026-12-19: Protocol Revenue 7D/1M/1Y, Chain Revenue 1Y, Stablecoin Supply 1Y, and US BTC+ETH ETF 1Y share cards are in the repo. Missing Top 15 logos can register in Logo Manager without changing approved or rejected rows.
- 2026-12-19: Paylaşım kartı footer'ı, iç panellerin altı ile beyaz kartın alt kenarı arasında dikey ortalandı (günlük 46/46 px, haftalık ve EU ETP 27/27 px). Kart ve panel ölçüleri aynı kaldı.
- 2026-12-19: Altcoin ETP weekly hero totals, inflow/outflow counts, and Prior week sum every tracked single-altcoin ETP with a non-zero weekly flow. The table still shows the top 10 by absolute flow.
- 2026-12-19: Altcoin ETP captions can tag Uniswap (@Uniswap), Zcash (@Zcash), and Ondo (@Ondo).
- 2026-12-19: Altcoin ETP card height is 1216 (capture 1556) so the 10-row panel clears the ISSUERS / Updated footer, and the weekly capture checks that height per card.
- 2026-12-17: ETF daily posts only the latest ready session and records older pending days as skipped. An override or the 21Shares TBIT share-count fallback recomputes that day's total. Blank TBIT uses (share change × NAV) from data/tbit-shares.json when the issuer page dates that session; a Farside value or a manual override wins.

## Sıradakiler

- Site hazır olunca kilidi aç: `lib/siteLock.ts` içinde `SITE_LOCKED = false`.
- X bio and banner for @OnchainVis. The banner tagline is cut on mobile, and the title font should match the cards' bold sans-serif (Inter, weight 900).
- Fix the Farside 403, DefiLlama `/cexs`, and derivatives 402 sources.

## Known issues

- Chain Revenue gate: a missing previous-day top-10 chain blocks only when that chain had revenue on all 3 prior days. The 20:00 Europe/Istanbul waiver is that day's own run day (the UTC date plus one day), so older days in a weekly or monthly check are waived any time. Before 20:00 TR on the next day, the daily still blocks for a stable missing chain. A missing tron, ethereum, or solana still blocks. A day under 95% of the median count still passes when every chain that reported on the prior 3 days and is missing that day is outside the previous top 10. Those chains are left out, not estimated. A missing top-10 chain still fails the count check.
- Farside returns 403 from Vercel, so the ETH ETF, ETF monthly, BTC-vs-ETH, and issuer monthly site pages fail there. The X jobs fetch Farside from GitHub Actions. Node `fetch` is also blocked on some hosts; `curl` from those hosts worked.
- DefiLlama `/cexs` field change breaks `cex-transparency` (`fetchCexTransparency` reads `json.cexs`). DefiLlama derivatives returns 402, so `perp-protocol-volume-oi` fails.

## Owner-only to-dos

- Vercel and Neon spend limits.
- 2FA on @OnchainVis, GitHub, and cron-job.org.
- Strong admin password.
- Protect `main` and add an `x-live` environment. `main` is unprotected today.

## How to work

- Discuss before writing code, opening a PR, or merging. The owner approves anything that goes live.
- Check chain logos before a card ships.
- Anything posted on X also goes on the site. The X account is the site's portfolio.
- Stay lean: read `STATUS.md` and `docs/DESIGN.md` instead of long history. Update `STATUS.md` at the end of each task.
- Use APIs/connectors first, browser as little as possible. cron-job.org and other services are managed via API/connectors.
- Don't choose the model or its settings; by default the owner's Cursor settings are used. If a complex multi-file task needs High effort, ask the owner before launching, and launch with High only after approval. Cloud agents are started without model or model_params. Cloud ajanlar model/model_params verilmeden başlatılır.
- 2 kez hata → dur: aynı adım 2 kez hata verirse dur ve neyin takıldığını söyle.
- Bot devrinde ~300 kelimelik devir notu (handoff) yazılır.
- Captions are in English. The English must be correct and natural first, then X's translate button must give a good Turkish translation. Show the owner the Turkish meaning of any proposed English text.
- cron-job.org API: api.cron-job.org, key in env CRONJOB_API_KEY (never print it).
