
"use strict";

const assert = require("node:assert/strict");

const brokerInstruments = require("../../broker-instruments");
const adapter = require("../../broker-calculation-adapter");

// 1. 检查 TMGM 黄金合约规格
{
  const instrument = brokerInstruments.getBrokerInstrument(
    "TMGM",
    "XAUUSD"
  );

  assert.equal(instrument.contractSize, 100);
  assert.equal(instrument.minLot, 0.01);
  assert.equal(instrument.maxLot, 80);
  assert.equal(instrument.lotStep, 0.01);
  assert.equal(instrument.digits, 2);
  assert.equal(instrument.quoteCurrency, "USD");
}

// 2. 检查 TMGM 比特币合约规格
{
  const instrument = brokerInstruments.getBrokerInstrument(
    "TMGM",
    "BTCUSD"
  );

  assert.equal(instrument.contractSize, 1);
  assert.equal(instrument.minLot, 0.01);
  assert.equal(instrument.maxLot, 80);
  assert.equal(instrument.lotStep, 0.01);
  assert.equal(instrument.digits, 2);
}

// 3. 检查 TMGM 以太坊合约规格
{
  const instrument = brokerInstruments.getBrokerInstrument(
    "TMGM",
    "ETHUSD"
  );

  assert.equal(instrument.contractSize, 1);
  assert.equal(instrument.minLot, 0.01);
  assert.equal(instrument.maxLot, 80);
  assert.equal(instrument.lotStep, 0.01);
  assert.equal(instrument.digits, 1);
}

// 4. 检查黄金手数边界
{
  assert.equal(adapter.validateLots("TMGM", "XAUUSD", 0.01).valid, true);
  assert.equal(adapter.validateLots("TMGM", "XAUUSD", 80).valid, true);
  assert.equal(adapter.validateLots("TMGM", "XAUUSD", 0.005).valid, false);
  assert.equal(adapter.validateLots("TMGM", "XAUUSD", 80.01).valid, false);
  assert.equal(adapter.validateLots("TMGM", "XAUUSD", 0.02).valid, true);
  assert.equal(adapter.validateLots("TMGM", "XAUUSD", 0.015).valid, false);
}

// 5. 检查 TMGM 黄金盈亏计算
{
  const result = adapter.calculateTrade(
    {
      symbol: "XAUUSD",
      direction: "long",
      entryPrice: 2000,
      exitPrice: 2010,
      initialStopLoss: 1990,
      lots: 0.1,
      quoteToAccountRate: 1
    },
    "TMGM"
  );

  assert.equal(result.grossPnl, 100);
  assert.equal(result.netPnl, 100);
  assert.equal(result.initialRisk, 100);
  assert.equal(result.r, 1);
  assert.equal(result.result, "win");
  assert.equal(result.broker, "TMGM");
}

// 6. 检查 TMGM 比特币盈亏计算
{
  const result = adapter.calculateTrade(
    {
      symbol: "BTCUSD",
      direction: "long",
      entryPrice: 60000,
      exitPrice: 60100,
      initialStopLoss: 59900,
      lots: 0.1,
      quoteToAccountRate: 1
    },
    "TMGM"
  );

  assert.equal(result.grossPnl, 10);
  assert.equal(result.netPnl, 10);
  assert.equal(result.initialRisk, 10);
  assert.equal(result.r, 1);
}

// 7. 检查 TMGM 以太坊盈亏计算
{
  const result = adapter.calculateTrade(
    {
      symbol: "ETHUSD",
      direction: "short",
      entryPrice: 3000,
      exitPrice: 2900,
      initialStopLoss: 3100,
      lots: 0.1,
      quoteToAccountRate: 1
    },
    "TMGM"
  );

  assert.equal(result.grossPnl, 10);
  assert.equal(result.netPnl, 10);
  assert.equal(result.initialRisk, 10);
  assert.equal(result.r, 1);
}

// 8. 未知经纪商不得使用 TMGM 或默认规格
{
  const result = adapter.calculateTrade(
    {
      symbol: "XAUUSD",
      direction: "long",
      entryPrice: 2000,
      exitPrice: 2010,
      initialStopLoss: 1990,
      lots: 0.1,
      quoteToAccountRate: 1
    },
    "UNKNOWN"
  );

  assert.equal(result.grossPnl, null);
  assert.equal(result.netPnl, null);
  assert.equal(result.initialRisk, null);
  assert.equal(result.result, "invalid");
  assert.ok(result.errors.length > 0);
}

// 9. 不支持的品种不能偷偷使用默认规格
{
  const result = adapter.calculateTrade(
    {
      symbol: "EURUSD",
      direction: "long",
      entryPrice: 1.1,
      exitPrice: 1.2,
      initialStopLoss: 1.0,
      lots: 0.1,
      quoteToAccountRate: 1
    },
    "TMGM"
  );

  assert.equal(result.grossPnl, null);
  assert.equal(result.result, "invalid");
}

// 10. 不符合手数步长时拒绝计算
{
  const result = adapter.calculateTrade(
    {
      symbol: "XAUUSD",
      direction: "long",
      entryPrice: 2000,
      exitPrice: 2010,
      initialStopLoss: 1990,
      lots: 0.015,
      quoteToAccountRate: 1
    },
    "TMGM"
  );

  assert.equal(result.grossPnl, null);
  assert.equal(result.result, "invalid");
}

// 11. 不提供经纪商时拒绝计算
{
  const result = adapter.calculateTrade(
    {
      symbol: "XAUUSD",
      direction: "long",
      entryPrice: 2000,
      exitPrice: 2010,
      initialStopLoss: 1990,
      lots: 0.1,
      quoteToAccountRate: 1
    }
  );

  assert.equal(result.grossPnl, null);
  assert.equal(result.result, "invalid");
}

console.log("TradeGo broker instrument tests completed.");
