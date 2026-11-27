# TradeGo Calculation Engine

TradeGo is a personal trading journal and backtesting tool.

This module provides independent trading calculations, broker-specific instrument specifications, and automated tests.

The calculation engine is currently developed independently and has not yet been integrated into the website frontend.

## 1. Project Structure

```text
TradeGo/
├── broker-instruments.js
├── broker-calculation-adapter.js
└── tradego-engine/
    ├── trade-calculations.js
    ├── README.md
    └── tests/
        ├── trade-calculations.test.js
        └── broker-instruments.test.js
```

## 2. Calculation Engine

File:

`tradego-engine/trade-calculations.js`

Main functions:

- `calculateTrade(trade, overrides)`
- `calculateGrossPnl(trade, instrument)`
- `calculateNetPnl(trade, grossPnl)`
- `calculateInitialRisk(trade, instrument)`
- `summarize(trades)`
- `calculateDrawdown(trades, initialEquity, cashFlows)`

### Main calculation results

- Gross PnL
- Net PnL
- Initial risk
- R multiple
- Win / loss / breakeven classification
- Profit factor
- Win rate
- Average win
- Average loss
- Average win/loss ratio
- Expectancy
- Average R
- Average winning R
- Average losing R
- Total profit R
- Total loss R
- Maximum consecutive wins
- Maximum consecutive losses
- Current winning or losing streak
- Maximum drawdown

## 3. Broker Instrument Specifications

File:

`broker-instruments.js`

Broker-specific specifications are stored separately from the calculation engine.

The currently configured broker is TMGM.

### TMGM MT5 specifications

| Symbol | Contract Size | Min Lot | Max Lot | Lot Step | Digits |
|---|---:|---:|---:|---:|---:|
| XAUUSD | 100 | 0.01 | 80 | 0.01 | 2 |
| BTCUSD | 1 | 0.01 | 80 | 0.01 | 2 |
| ETHUSD | 1 | 0.01 | 80 | 0.01 | 1 |

Additional specification:

- Quote currency: USD
- Trading unit: Lots
- Demo and live account specifications were confirmed by the user to be identical for these three instruments.

These specifications apply only to the confirmed TMGM MT5 account configuration.

They must not be automatically applied to other MT5 brokers.

## 4. Broker Calculation Adapter

File:

`broker-calculation-adapter.js`

The adapter connects broker-specific instrument specifications with the independent calculation engine.

Main functions:

- `getInstrument(broker, symbol)`
- `validateLots(broker, symbol, lots)`
- `calculateTrade(trade, broker)`

The adapter:

- Requires a valid broker name.
- Requires a supported instrument.
- Validates minimum lot, maximum lot, and lot step.
- Rejects unsupported brokers and instruments.
- Passes the selected broker's instrument specification to the calculation engine.

Unknown brokers must not silently fall back to TMGM specifications.

## 5. PnL Calculation

For price-based calculations:

`Gross PnL = Price Difference × Contract Size × Lots × Quote-to-Account Rate`

For long positions:

`Price Difference = Exit Price - Entry Price`

For short positions:

`Price Difference = Entry Price - Exit Price`

Net PnL accounts for applicable trading costs:

- Commission
- Spread
- Slippage
- Swap

Costs already included in the manually entered PnL must not be deducted again.

Manual net PnL takes priority when supplied.

## 6. Risk and R Multiple

Initial risk is calculated using the entry price and initial stop-loss price, unless a valid manual initial risk is provided.

`R = Net PnL / Initial Risk`

The initial risk must remain based on the original stop-loss risk, not a subsequently moved stop-loss.

## 7. Drawdown and Cash Flows

The drawdown calculation supports:

- Initial account equity
- Deposits
- Withdrawals
- Trading PnL
- Maximum drawdown
- Maximum drawdown percentage

Example cash flow:

```js
{
  type: "deposit",
  amount: 500,
  time: "2026-01-03T10:00:00"
}
```

Cash flow amounts are positive numbers. The `type` field determines whether the amount is a deposit or withdrawal.

Deposits and withdrawals are excluded from the trading-performance equity curve.

Actual ending equity includes net cash flow:

`Ending Equity = Initial Equity + Trading PnL + Net Cash Flow`

Important limitations:

- Only trades with valid closing times are included in drawdown calculations.
- Open-position floating PnL is not included.
- The current drawdown calculation is not a complete time-weighted return or unitized NAV calculation.
- Trade order must be chronological for correct streak and drawdown statistics.

## 8. Automated Tests

Test files:

- `tradego-engine/tests/trade-calculations.test.js`
- `tradego-engine/tests/broker-instruments.test.js`

Run tests locally with Node.js:

```bash
node tradego-engine/tests/trade-calculations.test.js

node tradego-engine/tests/broker-instruments.test.js
```

GitHub Actions automatically runs both test files when changes are pushed to the development branch.

## 9. Current Development Status

Completed:

- Independent calculation engine
- PnL and risk calculations
- R multiple calculations
- Trading statistics
- Consecutive win/loss statistics
- Drawdown calculations with cash flow support
- TMGM instrument specifications
- Broker calculation adapter
- Automated calculation tests
- Automated broker instrument tests

Not yet completed:

- Frontend integration
- Broker and platform selection in the website
- Trade form integration
- Historical trade data migration or compatibility verification
- Frontend display of the new calculation results

The calculation engine and broker adapter are currently independent modules. They are not yet connected to the live TradeGo website.

## 10. Development Principles

- Preserve existing user data.
- Keep broker specifications separate from calculation logic.
- Do not assume all MT5 brokers use identical contract specifications.
- Do not overwrite manually entered net PnL.
- Reject unsupported or invalid instrument configurations.
- Test changes before integrating them into the website.
- Keep all development on the feature branch until integration and regression testing are complete.
