# STATUS

Updated 2026-12-19. Read this, `docs/DESIGN.md` and `docs/BOTS.md` (bot roles and shared rules) before older history.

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
- Altcoin ETP weekly: workflow `x-altcoin-etp-weekly.yml`, cron-job.org job 9086144, `*/30 16-23 * * 6`, Saturday 16:00–23:30 TR, every 30 min (4 hours before the BTC+ETH post). GitHub backup Saturday 16:30 and 17:30. Posts only when CoinShares flows can be computed; otherwise it logs the reason and exits without posting. Dry run unless dispatched with dry_run false.
- ETF Monthly: `*/30 8-23 1-5 * *`, job 8869747. GitHub backup 08:30 and 11:30 TR on days 1–5.
- Chain Revenue Daily: job 8880708 is disabled on cron-job.org and has no GitHub backup cron.
- Chain Revenue Weekly: `*/30 16-23 * * 1`, job 8919886. Mondays 16:00–23:30 TR. GitHub backup 16:30 and 19:30 TR. The weekly no longer waits for the daily.
- Chain Revenue Monthly: `*/30 16-23 1-5 * *`, job 8919887. Days 1–5, 16:00–23:30 TR. GitHub backup 16:30, 19:30, and 20:30 TR. On a Monday the server gate holds it until 4 hours after the weekly post. No cron-job.org schedule change.
- Stablecoin supply weekly and monthly are live on cron-job.org. Weekly: job 8928991, `*/30 16-23 * * 2`, Tuesdays 16:00–23:30 TR, workflow `x-chain-stablecoin-supply-weekly.yml`. Monthly: job 8928992, `*/30 16-23 2-5 * *`, days 2–5, workflow `x-chain-stablecoin-supply-monthly.yml`. On a Tuesday the monthly gate waits 4 hours after the weekly post.
- European ETP recorder (no X post): cron-job.org jobs 9033888 'ETP snapshot weekday' (Mon–Fri 07:00, 11:00, 19:00, 23:00 TR) and 9033889 'ETP snapshot saturday' (Sat 07:00, 11:00 TR). GitHub's own schedule did not fire on 2026-12-08.
- GitHub backup crons follow repo var `X_DRY_RUN` (unset, or anything other than `false` / `0` / `off`, is a dry run). Owner reports `X_DRY_RUN=false`.

## Son yapılanlar

- 2026-12-19: Paylaşım kartı footer'ı, iç panellerin altı ile beyaz kartın alt kenarı arasında dikey ortalandı (günlük 46/46 px, haftalık ve EU ETP 27/27 px). Kart ve panel ölçüleri aynı kaldı.
- 2026-12-19: Altcoin ETP weekly hero totals, inflow/outflow counts, and Prior week sum every tracked single-altcoin ETP with a non-zero weekly flow. The table still shows the top 10 by absolute flow.
- 2026-12-19: Altcoin ETP captions can tag Uniswap (@Uniswap), Zcash (@Zcash), and Ondo (@Ondo).
- 2026-12-19: Altcoin ETP card height is 1216 (capture 1556) so the 10-row panel clears the ISSUERS / Updated footer, and the weekly capture checks that height per card.
- 2026-12-17: ETF daily posts only the latest ready session and records older pending days as skipped. An override or the 21Shares TBIT share-count fallback recomputes that day's total. Blank TBIT uses (share change × NAV) from data/tbit-shares.json when the issuer page dates that session; a Farside value or a manual override wins.
- 2026-12-16: ARKB is now TBIT (21Shares) on BTC ETF cards. Farside headers ARKB and TBIT both map to that fund. Overrides: BTC 2026-12-14 = -4.2, 2026-12-15 = 0.0. Already posted days stay posted.
- 2026-12-15: EU BTC+ETH ETP Weekly Flowboard (`/onchain/eu-btc-eth-etp-weekly-flowboard`). Monday flow is prior Friday × NAV when that snapshot exists. CoinShares joins that card only when every Mon–Fri BTC/ETH flow can be computed; otherwise the three issuers stay, with no note. Altcoin still will not post unless CoinShares flows can be computed. X workflows stay dry-run unless dispatched with dry_run false. ETF weekly starts Sunday 16:00 TR.
- 2026-12-14: Altcoin ETP Flowboard sitede (`/onchain/altcoin-etp-flowboard`). Önceki hafta aynı ihraççı kapsamı yoksa "—". CoinShares notu yok. Filigran panellerin üstünde. X akışı bu turda eklendi, canlı değil.
- 2026-12-13: docs/BOTS.md eklendi: çoklu bot düzeni, X algoritma notları, devir kuralı.
- 2026-12-08: Site geçici kilit (yalnız arayüz): `lib/siteLock.ts` `SITE_LOCKED = true`. Data library'deki tüm metrik butonları ve dönem çipleri "soon" görünümünde ve tıklanamaz; ana sayfadaki sorgu kutusu, "Try these cards" ve varsayılan BTC ETF kartının otomatik yüklenmesi kapalı. API'ler, veri tanımları ve X kart sayfaları değişmedi.

## Sıradakiler

- Site hazır olunca kilidi aç: `lib/siteLock.ts` içinde `SITE_LOCKED = false`.
- X bio and banner for @OnchainVis. The banner tagline is cut on mobile, and the title font should match the cards' bold sans-serif (Inter, weight 900).
- Fix the Farside 403, DefiLlama `/cexs`, and derivatives 402 sources.
- İçerik fikirleri: USDT/USDC basım uyarıları, VS kıyaslama kartları, olası pasta grafik, Base/BNB için ücretsiz veri kaynağı.

## Known issues

- Chain Revenue gate: a missing previous-day top-10 chain blocks only when that chain had revenue on all 3 prior days. The 20:00 Europe/Istanbul waiver is that day's own run day (the UTC date plus one day), so older days in a weekly or monthly check are waived any time. Before 20:00 TR on the next day, the daily still blocks for a stable missing chain. A missing tron, ethereum, or solana still blocks. A day under 95% of the median count still passes when every chain that reported on the prior 3 days and is missing that day is outside the previous top 10. Those chains are left out, not estimated. A missing top-10 chain still fails the count check.
- Farside returns 403 from Vercel, so the ETH ETF, ETF monthly, BTC-vs-ETH, and issuer monthly site pages fail there. The X jobs fetch Farside from GitHub Actions. Node `fetch` is also blocked on some hosts; `curl` from those hosts worked.
- DefiLlama `/cexs` field change breaks `cex-transparency` (`fetchCexTransparency` reads `json.cexs`). DefiLlama derivatives returns 402, so `perp-protocol-volume-oi` fails.

## Owner-only to-dos

- Fine-grained cron-job.org GitHub token.
- Vercel and Neon spend limits.
- 2FA on @OnchainVis, GitHub, and cron-job.org.
- Strong admin password.
- Protect `main` and add an `x-live` environment. `main` is unprotected today.
- Delete stale branch `cursor/vercel-cron-etf-daily-5486` (still on the remote).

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
