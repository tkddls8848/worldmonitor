---
noindex: true
---

# World Lens data layer

## Embedded store inventory

This inventory uses the Nov 30, 2026 UTC embedded-store snapshot taken before verification. Counts reflect the stated feed and window. Some keys in the file had already expired by the time the server was restarted.

| Candidate | Country coverage in the embedded snapshot | Freshness and depth |
| --- | --- | --- |
| Policy pressure | 13 targets with a directed sanctions or tariff link in seven days | Nov 30 snapshot with bounded rolling evidence. No daily country-lens history. |
| Conflict | 84 UCDP country-day series over its complete rolling year, 39 countries named in the unrest feed, 31 military CII scores | UCDP has 366 daily totals through Oct 2026. Unrest is a recent event feed and military CII is point-in-time. Each describes the locations or countries the feed observed. |
| Economic cycle | 17 OECD CLI country series | Monthly, with latest level and one-month change. G20 and OECD aggregate series are excluded. |
| Growth | 191 IMF growth records | Nov 20 fetch. The existing growth view uses the current year (including WEO estimates) and keeps release deltas. |
| Inflation | 133 usable recent monthly IMF national YoY values; 27 Eurostat national series present | Aug–Oct 2026 for the 133 IMF values. The IMF latest projection holds approximately 14 months of monthly levels. |
| Food prices | 27 countries with a local price dated August or later across 33 food-source keys. The global FAO index has zero country observations. | Local baskets have different items, units and sampling. The FAO Food Price Index stores 12 monthly global points. |
| Energy | 24 oil-trade countries and 18 gas-storage countries | Oil-trade view through Oct 2026, with monthly country series. Gas storage and disruption sets are separate feeds. |
| Financial stress | 186 WEO debt entries, 120 World Bank external-debt records and 45 measured FX currencies | Debt feeds fetched Nov 20. The FX key is one quote snapshot and currencies can span several countries. Funding stress primarily covers US funding and global stress. |
| Trade | 197 country IDs and 17 chapters in the scenario manifest; 259 Comtrade reporter-to-world keys including aggregates | Route exposure is the latest modeled snapshot. Comtrade series carry up to 30 annual observations per reporter. |
| Displacement | 210 keyed rows in the annual UNHCR summary (196 with positive refugee counts), 76 IDMC countries and 26 IOM DTM operations | UNHCR year-labeled stock. IDMC retains a six-month event window. DTM coverage varies by operation. |
| Geopolitical risk | 44 country GPR values | Monthly country point; 730 daily observations belong to the global index. |
| Sanctions | 177 in the country-count key, 12 in the sanctions-pressure preview | Nov 19 list date. The count key is a stock of listed associations and changes are published separately. |

## Coverage and methods

| Lens ID | Headline and higher values | Country reading period |
| --- | --- | --- |
| `conflict` | UCDP GED and Candidate Events best-estimate deaths from organized violence, grouped by event location. Higher means more recorded deaths. | Trailing 12 calendar months through the newest event day in a complete source window. The uncapped, deduplicated daily series sums UCDP's reported best estimates without a per-event minimum. A country with no recorded deaths in that complete window is measured as 0. An incomplete window or an older cache without the best-estimate daily aggregate leaves the lens unavailable. |
| `growth` | Real GDP annual change, %. Higher means faster growth. | Prior calendar year in the latest IMF WEO vintage. Published historical estimates can be revised. |
| `inflation` | National CPI year-over-year change, %. Higher means faster price rises. | Latest usable month within 120 days, with a national CPI observation for the same month a year earlier. |
| `debt` | General government gross debt as % of GDP. Higher means more debt relative to GDP. | Prior calendar year in the latest IMF WEO vintage. |
| `trade` | Goods and services imports plus exports as % of GDP. Higher means more trade intensity. | Latest available WDI reading in the three completed calendar years. |
| `fuel-imports` | Fuels as % of merchandise imports. Higher means fuels make up more of those imports. | Latest available WDI reading in the three completed calendar years. |
| `displacement` | Refugees abroad by country of origin, in people. Higher means more refugees abroad. | UNHCR origin aggregates for the latest preceding year with at least 100 reported origins, looking back up to three years. |
| `pressure` | Incoming sanctions plus tariff impact-link points, higher for more captured pressure. **Partial.** | Directed, qualifying links seen in the preceding seven days. Components provide the points by kind and `asOf` is the newest qualifying evidence. |
| `cycle` | OECD CLI, 100 = trend. Higher means the indicator is further above trend. **Partial.** | Latest country month within 120 days. |
| `gpr` | Caldara–Iacoviello country GPR. Higher means more country-related geopolitical risk coverage in the newspapers analyzed. **Partial.** | Latest country month within 120 days. |

Display scores use percentile midranks from 0 to 100, with equal raw values sharing a score. A singleton scores 50. The rank column uses descending competition rank. The measured population is recalculated for each date, so the same raw value can have a different display score on another date. A missing observation has no raw value, display score or rank. A reported zero participates normally. Annual `asOf` values mark year-end, monthly values identify the first day of the reported month, and policy pressure carries an evidence timestamp.

The archive retains a 90-day span inclusive of both endpoints and writes only changed values, periods and explicit gaps. The latest successful write within a UTC day replaces that day's snapshot. The archive builds from actual collection dates. The source period and the archive date answer different questions. The API provides exact 7-day and 30-day raw changes. The Workbench calculates 90-day changes from the exact archived endpoint. Absent dates or measurements have no delta.

The API exposes the ranked country set at `get-world-lenses`, profiles and history for one to three countries at `get-country-lens-profile`, and event exposure at `get-event-exposure`, all under `/api/world-overview/v1`. The World Lens RPCs read on demand. Annual inputs refresh daily. The watch collector rebuilds the lens archive after the impact-link collector using the latest published UCDP, CPI, CLI, GPR and annual inputs.

### Event exposure

For a chokepoint template, the reader scans the existing `supply-chain:exposure:{ISO2}:{HS2}:v1` records. It reports the maximum seeded score across the affected chapters and chokepoints, scaled by the template's disruption percentage, and returns each available component. The maximum avoids adding scores for overlapping routes. The basis distinguishes Comtrade flow-weighted route overlap from the country-route fallback. A missing component or fallback makes the result partial. The score is in model points. Results with zero matched route exposure still count toward the number of countries with evidence.

For an impact-link ID, the reader returns the directed target or both endpoints of an explicitly selected bilateral link. A kind and actor match selects directed links from that actor and sums their observed magnitudes per target. This uses the impact-link snapshot and makes no trade-loss estimate.

### Sources that could improve coverage

| Access | What it would unlock |
| --- | --- |
| [ACLED account and API registration](https://acleddata.com/api-documentation/getting-started) | Comparable conflict and protest event coverage across more countries, subject to API access and usage terms. |
| [UN Comtrade account and API key](https://comtradeplus.un.org/en/api-docs) | More complete bilateral product series and fewer route-only fallbacks where trade reporters publish detail. |
| [EIA API key](https://www.eia.gov/opendata/register.php) | Additional international energy series and more timing detail for some energy exposures. |

## Live verification

The rebuilt personal server returned Nov 30, 2026 UTC after a focused collector pass. The following values are in the raw units listed above. The last two columns are shown from highest to lowest and lowest to highest, respectively.

| Lens | Coverage | Observation period | Highest five | Lowest five |
| --- | ---: | --- | --- | --- |
| Recorded conflict deaths | 239 | 2025-11-01 to 2026-10-31 | UA 91,039, IR 23,728, NG 8,431, YE 7,064, SD 6,340 | KR, JP, DE and other countries tied at zero |
| Growth | 193 | 2025 | SS 41.4, GY 19.3, LY 15.9, KG 11.1, RW 9.4 | GQ −5.8, HT −2.7, MM −2, BO −1.6, IR −0.9 |
| Inflation | 117 | Sep–Oct 2026 | VE 376.9032, IR 88.6578, AR 33.1327, TR 29.7315, RW 20.0476 | TD −1.6529, GW −0.6731, TL −0.0796, BN −0.0695, CR 0.3437 |
| Debt | 190 | 2025 | JP 204.8, SD 204.4, SG 165.7, LY 153.8, GR 146.6 | MO 0, LI 0.5, BN 1.6, TV 2.8, TM 3.1 |
| Trade | 176 | 2023–2025 | HK 396.6454, LU 349.8869, SM 340.9834, SG 320.3060, IE 239.9589 | SD 2.3819, HT 15.8855, VE 25.0115, US 25.0160, PK 27.1935 |
| Fuel import share | 165 | 2023–2025 | BN 65.3972, BF 41.1489, ML 36.2630, MR 34.7147, NG 33.1597 | PF 0.4588, KW 0.6114, AG 0.6778, TT 0.8445, DZ 1.2422 |
| Refugees abroad | 203 | 2025 | UA 5,224,131, SY 4,865,764, SD 2,820,737, AF 2,671,560, SS 2,386,499 | VG, TV, PF, MH, KY (tied at zero, among others) |
| Policy pressure | 5, partial | Nov 25–30, 2026 | IR 16, CN 9, IN 6, BR 5, RU 5 | RU 5, BR 5, IN 6, CN 9, IR 16 |
| Economic cycle | 17, partial | Oct 2026 | BR 102.4283, MX 102.1289, KR 101.9779, CA 101.7892, IN 101.4458 | CN 97.1306, ID 98.4852, ES 99.3528, AU 99.9724, IT 100.0433 |
| Geopolitical risk | 44, partial | Oct 2026 | US 3.7622, RU 1.7238, GB 1.5459, UA 1.4981, IL 1.2723 | TN 0.0068, CL 0.0068, PT 0.0205, HU 0.0205, PE 0.0342 |

Every live mover list was empty because the archive contained one date. Fixture tests exercised exact 7-day and 30-day changes, ties, measured zero, missing days and values, same-day refresh, and the 90-day cutoff.

### Korea profile

The comparison RPC returned KR, JP and US in request order. KR's current values follow. Neither change horizon had a live baseline.

| Lens | Raw value | Period | Display | Rank |
| --- | ---: | --- | ---: | ---: |
| Growth | 1.1% | 2025 | 16.41 | 160 / 193 |
| Inflation | 2.8189% | Oct 2026 | 25.86 | 87 / 117 |
| Debt | 52.4% of GDP | 2025 | 48.15 | 99 / 190 |
| Trade | 86.3616% of GDP | 2025 | 54.86 | 80 / 176 |
| Fuel imports | 22.1810% of merchandise imports | 2025 | 85.37 | 25 / 165 |
| Refugees abroad | 117 people | 2025 | 26.98 | 148 / 203 |
| Policy pressure | No data | — | — | — |
| Economic cycle | 101.9779 | Oct 2026 | 87.50 | 3 / 17 |
| Geopolitical risk | 0.1505 | Oct 2026 | 55.81 | 20 / 44 |

The Hormuz template read stored Nov 30 evidence for 197 of 197 manifest countries. 68 had positive exposure and 57 of those had at least one flow-weighted component. The five highest scores were BH 90 (route-only fallback), QA 87.3, JP 69, ZA 61, and KR 60.5. KR's flow-weighted scores were 60.5 for HS 27 and 34.1 for HS 29. The existing model uses the union of importer and exporter route overlaps, which can produce a baseline response for a partner without a confirmed passage through Hormuz. The observed-link example `tariffs:US:CN` returned CN at 9 points.

### Storage and runtime

| Measurement | Size |
| --- | ---: |
| Stored annual inputs, including seed envelope | 34,548 B |
| Stored archive with one UTC date, including seed envelope | 61,123 B |
| World lens responses, including no-data rows | 18,645–30,060 B |
| Three-country comparison response with one UTC date | 11,492 B |
| Hormuz scenario response | 17,571 B |

The pre-run snapshot was 245 MB on disk. The largest key families were World Bank country histories (27.9 MB), yield curves (27.5 MB), story tracks (18.9 MB), and the two intelligence snapshot families (15.2 MB each). The personal server process measured 362 MB working set before the collector and 524 MB after the focused collector, health sweep and RPC checks. This short session did not reproduce the reported 1.9 GB, so it establishes payload contribution and the largest persisted families. It does not establish a cause for long-running memory growth.

Both new datasets reported `OK` in `/api/health`. The overall health state was `UNHEALTHY` during this focused restart of a paused collector installation. The collector and server were stopped after the snapshot had persisted, and port 3000 was confirmed closed.
