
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

  close(result.grossPnl, 1000);
  close(result.netPnl, 1000);
  close(result.initialRisk, 1000);
  close(result.r, 1);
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

  close(result.grossPnl, 10);
  close(result.initialRisk, 10);
  close(result.r, 1);
}

// 以太坊：空单盈利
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

  close(result.grossPnl, 10);
  close(result.initialRisk, 10);
  assert.equal(result.result, "win");
}

// 手续费需要从毛盈亏中扣除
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

  close(result.grossPnl, 10);
  close(result.netPnl, 7);
}

// 手动净盈亏优先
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

  close(result.netPnl, -5);
  assert.equal(result.result, "loss");
}

// 手动初始风险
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

  close(result.initialRisk, 20);
  close(result.r, 0.5);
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

  close(result.netPnl, 0);
  assert.equal(result.result, "flat");
}

// 缺少汇率时不计算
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

// 基础统计：盈利、亏损、保本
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

// 空值不能被误判成手动输入的 0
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

  close(result.grossPnl, 10);
  close(result.netPnl, 10);
  close(result.initialRisk, 10);
  close(result.r, 1);
}

// 缺少 R 值的交易不参与平均 R
{
  const stats = summarize([
    { netPnl: 100, r: 2 },
    { netPnl: -50, r: null }
  ]);

  close(stats.averageR, 2);
}

// 手动毛盈亏用于净盈亏计算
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
      commission: { amount: 2, included: false }
    }
  });

  close(result.grossPnl, 12);
  close(result.netPnl, 10);
}

// 新增：最大连续盈利和最大连续亏损
{
  const stats = summarize([
    { netPnl: 100 },
    { netPnl: -50 },
    { netPnl: -30 },
    { netPnl: -20 },
    { netPnl: 80 },
    { netPnl: -10 },
    { netPnl: -15 }
  ]);

  assert.equal(stats.maxConsecutiveWins, 1);
  assert.equal(stats.maxConsecutiveLosses, 3);

  assert.equal(stats.currentStreakType, "loss");
  assert.equal(stats.currentStreakCount, 2);

  assert.equal(stats.currentWinStreak, 0);
  assert.equal(stats.currentLossStreak, 2);
}

// 新增：保本交易会中断连续盈亏
{
  const stats = summarize([
    { netPnl: -10 },
    { netPnl: -20 },
    { netPnl: 0 },
    { netPnl: -30 }
  ]);

  assert.equal(stats.maxConsecutiveLosses, 2);
  assert.equal(stats.currentLossStreak, 1);
  assert.equal(stats.currentStreakType, "loss");
}

// 新增：无效净盈亏不参与统计
{
  const stats = summarize([
    { netPnl: 100 },
    { netPnl: null },
    { netPnl: "" },
    { netPnl: "无效数据" },
    { netPnl: -50 },
    { netPnl: NaN }
  ]);

  assert.equal(stats.totalTrades, 2);
  assert.equal(stats.winCount, 1);
  assert.equal(stats.lossCount, 1);
  assert.equal(stats.maxConsecutiveWins, 1);
  assert.equal(stats.maxConsecutiveLosses, 1);
}

// 新增：calculated 内部的净盈亏也能正常统计
{
  const stats = summarize([
    { calculated: { netPnl: 100, r: 2 } },
    { calculated: { netPnl: -50, r: -1 } }
  ]);

  assert.equal(stats.totalTrades, 2);
  assert.equal(stats.maxConsecutiveWins, 1);
  assert.equal(stats.maxConsecutiveLosses, 1);
  close(stats.averageR, 0.5);
}

console.log("TradeGo calculation tests completed.");
