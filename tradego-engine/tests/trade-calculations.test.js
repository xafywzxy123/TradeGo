
"use strict";

const assert = require("node:assert/strict");
const engine = require("../trade-calculations");

const {
  calculateTrade,
  summarize,
  calculateDrawdown
} = engine;

function close(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < 0.000001,
    message || `Expected ${expected}, received ${actual}`
  );
}

// 黄金：价格上涨 10 美元，1 手，合约规格 100
{
  const result = calculateTrade({
    symbol: "XAUUSD",
    direction: "long",
    entryPrice: 2000,
    exitPrice: 2010,
    initialStopLoss: 1990,
    lots: 1,
    quoteToAccountRate: 1
  });

  close(result.grossPnl, 1000, "XAUUSD gross PnL");
  close(result.netPnl, 1000, "XAUUSD net PnL");
  close(result.initialRisk, 1000, "XAUUSD initial risk");
  close(result.r, 1, "XAUUSD R");
  assert.equal(result.result, "win");
}

// 比特币：价格上涨 100 美元，0.1 手
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    initialStopLoss: 59900,
    lots: 0.1,
    quoteToAccountRate: 1
  });

  close(result.grossPnl, 10, "BTCUSD gross PnL");
  close(result.initialRisk, 10, "BTCUSD initial risk");
  close(result.r, 1, "BTCUSD R");
}

// 以太坊：价格下跌，空单盈利
{
  const result = calculateTrade({
    symbol: "ETHUSD",
    direction: "short",
    entryPrice: 3000,
    exitPrice: 2900,
    initialStopLoss: 3100,
    lots: 0.1,
    quoteToAccountRate: 1
  });

  close(result.grossPnl, 10, "ETHUSD gross PnL");
  close(result.initialRisk, 10, "ETHUSD initial risk");
  assert.equal(result.result, "win");
}

// 手续费：未包含的成本需要扣除
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    initialStopLoss: 59900,
    lots: 0.1,
    quoteToAccountRate: 1,
    costs: {
      commission: { amount: 2, included: false },
      swap: { amount: 1, included: false },
      spread: { amount: 0, included: true }
    }
  });

  close(result.grossPnl, 10, "Gross before costs");
  close(result.netPnl, 7, "Net after costs");
}

// 手动录入净盈亏优先
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    initialStopLoss: 59900,
    lots: 0.1,
    quoteToAccountRate: 1,
    manualNetPnl: -5
  });

  close(result.netPnl, -5, "Manual net PnL");
  assert.equal(result.result, "loss");
}

// 手动录入初始风险
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    lots: 0.1,
    quoteToAccountRate: 1,
    manualInitialRisk: 20
  });

  close(result.initialRisk, 20, "Manual initial risk");
  close(result.r, 0.5, "Manual risk R");
}

// 保本交易
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60000,
    initialStopLoss: 59900,
    lots: 0.1,
    quoteToAccountRate: 1
  });

  close(result.netPnl, 0, "Breakeven PnL");
  assert.equal(result.result, "flat");
}

// 缺少汇率时不允许错误计算
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    initialStopLoss: 59900,
    lots: 0.1
  });

  assert.equal(result.grossPnl, null);
  assert.equal(result.initialRisk, null);
}

// 统计：盈利、亏损、保本
{
  const stats = summarize([
    { netPnl: 100, r: 2 },
    { netPnl: -50, r: -1 },
    { netPnl: 0, r: 0 }
  ]);

  assert.equal(stats.totalTrades, 3);
  assert.equal(stats.winCount, 1);
  assert.equal(stats.lossCount, 1);
  assert.equal(stats.flatCount, 1);
  close(stats.winRate, 0.5);
  close(stats.profitFactor, 2);
  close(stats.expectancyMoney, 50 / 3);
  close(stats.averageR, 1 / 3);
}

// 最大回撤
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 100 },
    { exitTime: "2026-01-02", netPnl: -40 },
    { exitTime: "2026-01-03", netPnl: 20 }
  ], 1000);

  close(result.maxDrawdown, 40);
  close(result.maxDrawdownPercent, 40 / 1100);
}

// 空值不能被误判为手动输入的 0
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    initialStopLoss: 59900,
    lots: 0.1,
    quoteToAccountRate: 1,
    manualNetPnl: null,
    manualGrossPnl: null,
    manualInitialRisk: null
  });

  close(result.grossPnl, 10, "Null manual gross should use calculated gross");
  close(result.netPnl, 10, "Null manual net should use calculated net");
  close(result.initialRisk, 10, "Null manual risk should use calculated risk");
  close(result.r, 1, "Null manual values should preserve R");
}

// 缺少 R 值的交易不能被当作 0R 纳入平均 R
{
  const stats = summarize([
    { netPnl: 100, r: 2 },
    { netPnl: -50, r: null }
  ]);

  close(stats.averageR, 2, "Missing R should be excluded from average R");
}

// 手动毛盈亏应作为展示值，并用于计算净盈亏
{
  const result = calculateTrade({
    symbol: "BTCUSD",
    direction: "long",
    entryPrice: 60000,
    exitPrice: 60100,
    initialStopLoss: 59900,
    lots: 0.1,
    quoteToAccountRate: 1,
    manualGrossPnl: 12,
    costs: {
      commission: {
        amount: 2,
        included: false
      }
    }
  });

  close(result.grossPnl, 12, "Manual gross should be displayed");
  close(result.netPnl, 10, "Manual gross should be used for net PnL");
}

console.log("TradeGo calculation tests completed.");
