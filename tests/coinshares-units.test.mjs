import test from "node:test";
import assert from "node:assert/strict";
import {
  coinsharesCoinPrice,
  coinsharesUnits,
  observationFromProduct,
  parseUsd,
  productsFromWidget,
  statsFromWidget,
} from "../scripts/etp/coinshares.mjs";

test("parseUsd keeps cents and ignores the US$ label", () => {
  assert.equal(parseUsd("US$ 91,531,562.76"), 91531562.76);
  assert.equal(parseUsd("US$ 28.09"), 28.09);
  assert.equal(parseUsd("36.71885729"), 36.71885729);
  assert.equal(parseUsd(""), null);
  assert.equal(parseUsd("—"), null);
});

test("units are AUM divided by entitlement times coin price, not by the rounded security price", () => {
  const aum = 1_000_000;
  const entitlement = 2.5;
  const coinPrice = 10.004;
  const roundedSecurity = Math.round(entitlement * coinPrice * 100) / 100;
  assert.equal(roundedSecurity, 25.01);
  const units = coinsharesUnits({ aum, entitlementPerUnit: entitlement, coinPrice });
  assert.equal(units, aum / (entitlement * coinPrice));
  assert.notEqual(units, aum / roundedSecurity);
  assert.equal(coinsharesUnits({ aum, entitlementPerUnit: 0, coinPrice }), null);
  assert.equal(coinsharesUnits({ aum, entitlementPerUnit: entitlement, coinPrice: null }), null);
});

test("a supplied coin price is not replaced by the rounded security price", () => {
  const entitlement = 36.71885729;
  const coinPrice = 0.78067;
  const securityPrice = 28.09;
  assert.equal(coinsharesCoinPrice({ securityPrice, entitlementPerUnit: entitlement, coinPrice }), coinPrice);
  const precise = coinsharesUnits({ aum: 91_531_562.76, entitlementPerUnit: entitlement, coinPrice });
  const impliedRate = coinsharesCoinPrice({ securityPrice, entitlementPerUnit: entitlement });
  const viaRounded = coinsharesUnits({ aum: 91_531_562.76, entitlementPerUnit: entitlement, coinPrice: impliedRate });
  assert.notEqual(precise, viaRounded);
  assert.ok(Math.abs(viaRounded - 91_531_562.76 / securityPrice) < 1e-6);
});

test("a product observation stores units from entitlement and the rate date", () => {
  const product = productsFromWidget([
    {
      key: "ETP_PRODUCTS",
      sections: [
        {
          meta: [
            { key: "isin", value: "GB00BLD4ZN31" },
            { key: "ticker", value: "XRPL" },
            { key: "asset", value: "XRP" },
            { key: "type", value: "Single Asset" },
            { key: "topname", value: "CoinShares" },
            { key: "bottomname", value: "XRP ETP" },
            { key: "aum", value: "US$ 91531562.76" },
            { key: "pricepersecurity", value: "US$ 28.09" },
          ],
        },
      ],
    },
  ])[0];
  const stats = statsFromWidget(
    [
      {
        key: "ISIN_KEYSTATS_GB00BLD4ZN31",
        type: "STANDARD",
        sections: [
          {
            key: "GB00BLD4ZN31_OVERVIEW",
            meta: [
              { key: "pricePerSecurity", value: "28.09" },
              { key: "aUM", value: "91531562.76" },
              { key: "coinEntitlement", value: "36.71885729" },
              { key: "rateDate", value: "2026-12-11" },
            ],
          },
          { key: "GB00BLD4ZN31_NAN", meta: [{ key: "name", value: "CoinShares XRP ETP" }] },
        ],
      },
    ],
    "GB00BLD4ZN31",
  );
  const row = observationFromProduct(product, stats, { fetchedAt: "2026-12-14T00:00:00.000Z" });
  assert.equal(row.issuer, "coinshares");
  assert.equal(row.ticker, "XRPL");
  assert.equal(row.name, "CoinShares XRP ETP");
  assert.equal(row.nav_date, "2026-12-11");
  assert.equal(row.currency, "USD");
  assert.equal(row.aum, 91531562.76);
  assert.equal(row.nav_per_share, 28.09);
  assert.ok(Math.abs(row.units_outstanding - 91531562.76 / 28.09) < 1e-6);
  assert.equal(row.flags.includes("coinshares_entitlement_units"), true);
});
