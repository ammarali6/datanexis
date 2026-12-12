# Third-Party Notices

## TradingView Advanced Chart widget

The optional **Full TradingView chart** tab loads TradingView's free Advanced
Chart widget from `https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js`.
TradingView branding, side drawing toolbar, and chart attribution remain visible
in the widget.

The widget is a display-only, independent exploration surface labelled
`TradingView chart for free exploration. Not part of the Datanexis evidence.`
DATANEXIS passes only the selected symbol (`BINANCE:BTCUSDT` or
`BINANCE:ETHUSDT`), mapped timeframe interval (`5`, `15`, `60`, `240`, `D`),
and light/dark display theme. DATANEXIS does not send its candles, evidence,
indicators, drawings, account data, or model outputs to TradingView, and it
does not read or consume data from the widget.

**Terms review record:** The project owner reviewed and accepted TradingView's
current [Terms of Use](https://www.tradingview.com/policies/) and [Advanced
Chart widget documentation](https://www.tradingview.com/widget-docs/widgets/charts/advanced-chart/)
on 2026-12-08, and reconfirmed acceptance on 2026-12-09. Recheck the current
terms before the final release.

## KLineCharts

The primary **Datanexis chart** tab renders historical backend candles and
display-only live overlays using [KLineCharts](https://github.com/klinecharts/KLineChart),
licensed under the Apache License 2.0.

## Supabase authentication and verification

- [`@supabase/supabase-js`](https://github.com/supabase/supabase-js) is used for
  browser authentication and RLS-protected Postgres requests; it is licensed
  under the MIT License.
- [`PyJWT`](https://github.com/jpadilla/pyjwt) is used by FastAPI to verify
  asymmetric Supabase access tokens; it is licensed under the MIT License.
- [`@testing-library/react`](https://github.com/testing-library/react-testing-library),
  [`@testing-library/dom`](https://github.com/testing-library/dom-testing-library),
  and [`jsdom`](https://github.com/jsdom/jsdom) support frontend auth and
  storage tests; each is licensed under the MIT License.
