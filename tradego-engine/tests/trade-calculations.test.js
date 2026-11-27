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

// 1. 黄金：价格上涨 10 美元，1 手，合约规格 100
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

// 2. 比特币：价格上涨 100 美元，0.1 手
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

// 3. 以太坊：空单盈利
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

// 4. 手续费需要从毛盈亏中扣除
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

// 5. 手动净盈亏优先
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

// 6. 手动初始风险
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

// 7. 保本交易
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

// 8. 缺少汇率时不计算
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

// 9. 基础统计：盈利、亏损、保本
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

// 10. 基础最大回撤
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 100 },
    { exitTime: "2026-01-02", netPnl: -40 },
    { exitTime: "2026-01-03", netPnl: 20 }
  ], 1000);

  close(result.maxDrawdown, 40);
  close(result.maxDrawdownPercent, 40 / 1100);
}

// 11. 空值不能被误判成手动输入的 0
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

// 12. 缺少 R 值的交易不参与平均 R
{
  const stats = summarize([
    { netPnl: 100, r: 2 },
    { netPnl: -50, r: null }
  ]);

  close(stats.averageR, 2);
}

// 13. 手动毛盈亏用于净盈亏计算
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

// 14. 最大连续盈利和最大连续亏损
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

// 15. 保本交易会中断连续盈亏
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

// 16. 无效净盈亏不参与统计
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

// 17. calculated 内部的净盈亏也能正常统计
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

// 18. 入金不应增加交易表现曲线的权益
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 200 },
    { exitTime: "2026-01-03", netPnl: -300 }
  ], 1000, [
    {
      type: "deposit",
      amount: 500,
      time: "2026-01-02T10:00:00"
    }
  ]);

  close(result.totalTradingPnl, -100);
  close(result.netCashFlow, 500);
  close(result.adjustedEndingEquity, 900);
  close(result.endingEquity, 1400);
  close(result.maxDrawdown, 300);
  close(result.maxDrawdownPercent, 300 / 1200);
  assert.equal(result.validCashFlowCount, 1);
}

// 19. 出金不应降低交易表现曲线的权益
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 200 },
    { exitTime: "2026-01-03", netPnl: -300 }
  ], 1000, [
    {
      type: "withdrawal",
      amount: 500,
      time: "2026-01-02T10:00:00"
    }
  ]);

  close(result.totalTradingPnl, -100);
  close(result.netCashFlow, -500);
  close(result.endingEquity, 400);
  close(result.maxDrawdown, 300);
  close(result.maxDrawdownPercent, 300 / 1200);
}

// 20. 不提供资金流水时，原有最大回撤计算仍然有效
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 100 },
    { exitTime: "2026-01-02", netPnl: -40 },
    { exitTime: "2026-01-03", netPnl: 20 }
  ], 1000);

  close(result.adjustedEndingEquity, 1080);
  close(result.endingEquity, 1080);
  close(result.maxDrawdown, 40);
  close(result.maxDrawdownPercent, 40 / 1100);
}

// 21. 无效资金流水应被排除并返回错误
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 100 }
  ], 1000, [
    {
      type: "deposit",
      amount: -500,
      time: "2026-01-02"
    },
    {
      type: "unknown",
      amount: 200,
      time: "2026-01-03"
    }
  ]);

  close(result.netCashFlow, 0);
  close(result.endingEquity, 1100);
  assert.equal(result.validCashFlowCount, 0);
  assert.equal(result.errors.length, 2);
}

// 22. 没有有效平仓时间的交易必须同时排除在盈亏和回撤之外
{
  const result = calculateDrawdown([
    { exitTime: "2026-01-01", netPnl: 100 },
    { netPnl: -500 },
    { exitTime: "2026-01-03", netPnl: -40 }
  ], 1000, [
    {
      type: "deposit",
      amount: 200,
      time: "2026-01-02"
    }
  ]);

  // 无效时间的 -500 不得计入交易总盈亏
  close(result.totalTradingPnl, 60);

  // 只统计两笔具有有效平仓时间的交易
  assert.equal(result.validTradeCount, 2);
  assert.equal(result.excludedTradeCount, 1);

  // 交易表现曲线：1000 + 100 - 40 = 1060
  close(result.adjustedEndingEquity, 1060);

  // 实际期末权益：1060 + 200 入金 = 1260
  close(result.endingEquity, 1260);

  // 最高权益为 1100，之后亏损 40
  close(result.maxDrawdown, 40);
  close(result.maxDrawdownPercent, 40 / 1100);

  // 应明确告知有一笔交易被排除
  assert.equal(result.errors.length, 1);
  assert.ok(result.errors[0].includes("已从本次回撤及盈亏计算中排除"));
}

console.log("TradeGo calculation tests completed.");
