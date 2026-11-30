# Feature Manifest

All rows are indexed by candle open time and interpreted at that candle's close.
Every feature uses only candles closed by the feature row's close. Pivot values
are first emitted when their right-hand confirmation window has closed.

Features are generated for 5m, 15m, 1h, 4h and 1d data. The 5m history starts
on 2023-01-01; other timeframes start on 2021-01-01. The primary timeframe
remains 1h. Zone expiry is 1000 primary-timeframe candles (1000 hours), converted
to the equivalent candle count for each timeframe.

| Feature | Definition | Lookback / availability |
| --- | --- | --- |
| `ema_{ema_fast}` | Exponential moving average of close with `adjust=False`. | Configured EMA span; recursive from the first candle. |
| `ema_{ema_slow}` | Exponential moving average of close with `adjust=False`. | Configured EMA span; recursive from the first candle. |
| `rsi_{rsi}` | Wilder RSI from exponentially smoothed gains and losses. | Configured RSI period; recursive from available close changes. |
| `true_range` | Maximum of high-low, absolute high-prev-close, and absolute low-prev-close. | Current candle and previous close. |
| `atr_{atr}` | Wilder-smoothed true range. | Configured ATR period; recursive. |
| `bollinger_middle` | Rolling SMA of close. | Configured Bollinger period. |
| `bollinger_upper`, `bollinger_lower` | Middle ± configured standard deviations times population rolling deviation (`ddof=0`). | Configured Bollinger period. |
| `bollinger_percent_b` | `(close - lower) / (upper - lower)`. | Current close and Bollinger bands. |
| `bollinger_bandwidth` | `(upper - lower) / middle`. | Current Bollinger bands. |
| `body` | Absolute close-open difference. | Current candle. |
| `upper_wick` | High minus max(open, close). | Current candle. |
| `lower_wick` | Min(open, close) minus low. | Current candle. |
| `range` | High minus low. | Current candle. |
| `body_ratio` | Body divided by range; zero for a zero range. | Current candle. |
| `direction` | +1 for up, -1 for down, 0 for unchanged close. | Current candle. |
| `last_pivot_high_price`, `last_pivot_high_time` | Most recently confirmed pivot high and its pivot time. | Configured pivot window on both sides; emitted at confirmation candle close. |
| `last_pivot_low_price`, `last_pivot_low_time` | Most recently confirmed pivot low and its pivot time. | Configured pivot window on both sides; emitted at confirmation candle close. |
| `last_high_structure` | HH, LH, or EH versus the preceding confirmed pivot high. | Confirmed pivots only. |
| `last_low_structure` | HL, LL, or EL versus the preceding confirmed pivot low. | Confirmed pivots only. |
| `trend_state` | Uptrend for HH+HL, downtrend for LH+LL, otherwise range. | Latest confirmed high and low classifications. |
| `bullish_bos`, `bearish_bos` | One-close event beyond the latest confirmed pivot high/low; closes only. | Latest confirmed pivot and current/previous close. |
| `previous_week_high`, `previous_week_low`, `previous_week_close` | Prior UTC Monday-to-Monday week's OHLC levels. | Available from the following week's Monday 00:00 UTC. |
| `close_to_previous_week_{high,low,close}_atr` | Close minus the prior-week level divided by ATR. | Current close, prior-week level, configured ATR period. |
| `bullish_fvg_{lower,upper,status,time}` | Most recent bullish three-candle gap and its open/partially-filled/filled state. | Configured FVG candle count; event known at current candle close. |
| `bearish_fvg_{lower,upper,status,time}` | Most recent bearish three-candle gap and its open/partially-filled/filled state. | Configured FVG candle count; event known at current candle close. |
| `equal_highs`, `equal_highs_level`, `equal_highs_pivot_count` | Event and latest price cluster of confirmed highs within the configured ATR tolerance. | Confirmed pivots; tolerance uses ATR at the latest pivot confirmation. |
| `equal_lows`, `equal_lows_level`, `equal_lows_pivot_count` | Event and latest price cluster of confirmed lows within the configured ATR tolerance. | Confirmed pivots; tolerance uses ATR at the latest pivot confirmation. |
| `nearest_{support,resistance,contested}_{lower,upper,touch_count,first_pivot_time,last_touch_time}` | Nearest visible zone for each relation to close, with protocol bounds and touch metadata. | Confirmed pivot clusters; configured ATR width, minimum touches, and expiry. |
| `nearest_support_distance_atr` | Close minus nearest support upper bound, divided by ATR. | Current close, nearest confirmed support, configured ATR period. |
| `nearest_resistance_distance_atr` | Nearest resistance lower bound minus close, divided by ATR. | Current close, nearest confirmed resistance, configured ATR period. |
| `{support,resistance,contested}_zone_count` | Number of visible zones by relation to close. | Confirmed pivot clusters at the current close. |
| `gap_in_lookback` | True when a missing-candle interval is within the configured recent-candle window. | Configured gap lookback; no gap filling. |
| `is_warmup` | True for the first configured number of candles in the series. | Configured warm-up candle count. |

Numerical periods and thresholds are loaded from `config/settings.yaml`.

## Scale-free ML features

`ml/features.py` returns only numeric columns. Early rows flagged as warm-up
may contain zero placeholders for unavailable history; those rows are excluded
from the ML dataset. Rows after warm-up with genuinely missing ML features are
counted by the drop-reason report and excluded.

| Feature | Definition |
| --- | --- |
| `rsi_14`, `bollinger_percent_b`, `bollinger_bandwidth` | Existing bounded/relative indicator values. |
| `ema20_dist_atr`, `ema50_dist_atr`, `ema_spread_atr` | EMA distances/spread divided by ATR. |
| `atr_pct`, `range_atr` | ATR divided by close; candle range divided by ATR. |
| `body_ratio`, `upper_wick_ratio`, `lower_wick_ratio`, `direction` | Candle geometry; wick ratios are zero for zero range. |
| `log_return_1`, `log_return_4`, `log_return_24` | Log close return over the configured past-only lags. |
| `volume_ratio_24` | Current volume divided by the rolling mean including the current candle. |
| `trend_state_code`, `high_structure_code`, `low_structure_code` | Causal categorical encodings; unclassified structure is zero. |
| `bullish_bos`, `bearish_bos` | 0/1 close-based structure breaks. |
| `close_to_previous_week_high_atr`, `close_to_previous_week_low_atr`, `close_to_previous_week_close_atr` | Prior-week level distances in ATR units. |
| `nearest_support_distance_atr`, `nearest_resistance_distance_atr` | Nonnegative zone distances capped at `zone_distance_cap_atr`; absent zones use the cap. |
| `has_support_zone`, `has_resistance_zone`, `support_zone_count`, `resistance_zone_count`, `in_contested_zone` | Zone availability, counts, and current contested-zone membership. |
| `has_open_bullish_fvg`, `has_open_bearish_fvg` | 0/1 for open or partially filled fair value gaps. |
| `equal_highs`, `equal_lows` | 0/1 confirmed equal-level indicators. |

The ordered feature schema is `ML_FEATURE_COLUMNS` in `ml/features.py`.
Raw price-level columns, timestamps, strings, and zone timestamp metadata are
kept out of the model feature matrix.
