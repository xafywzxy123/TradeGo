
(function (root, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.TradeGoCalculations = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_INSTRUMENTS = {
    XAUUSD: {
      symbol: "XAUUSD",
      contractSize: 100,
      digits: 2,
      minLot: 0.01,
      maxLot: 80,
      lotStep: 0.01,
      quoteCurrency: "USD"
    },
    BTCUSD: {
      symbol: "BTCUSD",
      contractSize: 1,
      digits: 2,
      minLot: 0.01,
      maxLot: 80,
      lotStep: 0.01,
      quoteCurrency: "USD"
    },
    ETHUSD: {
      symbol: "ETHUSD",
      contractSize: 1,
      digits: 1,
      minLot: 0.01,
      maxLot: 80,
      lotStep: 0.01,
      quoteCurrency: "USD"
    }
  };

  function number(value) {
    if (
      value === null ||
      value === undefined ||
      (typeof value === "string" && value.trim() === "")
    ) {
      return null;
    }

    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function getInstrument(symbol, overrides = {}) {
    const base = DEFAULT_INSTRUMENTS[symbol];

    if (!base) {
      return { ...overrides, symbol };
    }

    return { ...base, ...overrides };
  }

  function calculateGrossPnl(trade, instrument) {
    const entry = number(trade.entryPrice);
    const exit = number(trade.exitPrice);
    const lots = number(trade.lots);
    const contractSize = number(instrument.contractSize);
    const rate = number(trade.quoteToAccountRate);

    if ([entry, exit, lots, contractSize, rate].some(v => v === null)) {
      return {
        value: null,
        errors: ["缺少价格、手数、合约规格或汇率"]
      };
    }

    if (lots <= 0 || contractSize <= 0 || rate <= 0) {
      return {
        value: null,
        errors: ["手数、合约规格和汇率必须大于零"]
      };
    }

    let difference = exit - entry;

    if (trade.direction === "short") {
      difference = entry - exit;
    } else if (trade.direction !== "long") {
      return {
        value: null,
        errors: ["交易方向必须是 long 或 short"]
      };
    }

    return {
      value: difference * contractSize * lots * rate,
      errors: []
    };
  }

  function calculateNetPnl(trade, grossResult) {
    const manualNet = number(trade.manualNetPnl);

    if (manualNet !== null) {
      return {
        value: manualNet,
        source: "manualNetPnl"
      };
    }

    const manualGross = number(trade.manualGrossPnl);
    const gross = manualGross !== null
      ? manualGross
      : grossResult.value;

    if (gross === null) {
      return { value: null, source: "unavailable" };
    }

    const costs = trade.costs || {};
    let totalCosts = 0;

    ["commission", "spread", "slippage", "swap"].forEach(key => {
      const item = costs[key];

      if (item && item.included !== true) {
        const amount = number(item.amount);

        if (amount !== null) {
          totalCosts += amount;
        }
      }
    });

    return {
      value: gross - totalCosts,
      source: manualGross !== null ? "manualGrossPnl" : "calculated"
    };
  }

  function calculateInitialRisk(trade, instrument) {
    const manualRisk = number(trade.manualInitialRisk);

    if (manualRisk !== null) {
      return manualRisk > 0 ? manualRisk : null;
    }

    const entry = number(trade.entryPrice);
    const stop = number(trade.initialStopLoss);
    const lots = number(trade.lots);
    const contractSize = number(instrument.contractSize);
    const rate = number(trade.quoteToAccountRate);

    if ([entry, stop, lots, contractSize, rate].some(v => v === null)) {
      return null;
    }

    if (lots <= 0 || contractSize <= 0 || rate <= 0) {
      return null;
    }

    if (trade.direction === "long" && stop >= entry) {
      return null;
    }

    if (trade.direction === "short" && stop <= entry) {
      return null;
    }

    if (!["long", "short"].includes(trade.direction)) {
      return null;
    }

    return Math.abs(entry - stop) * contractSize * lots * rate;
  }

  function calculateTrade(trade, overrides = {}) {
    const instrument = getInstrument(
      trade.symbol,
      overrides.instrument || {}
    );

    const grossResult = calculateGrossPnl(trade, instrument);
    const netResult = calculateNetPnl(trade, grossResult);
    const initialRisk = calculateInitialRisk(trade, instrument);

    const manualGross = number(trade.manualGrossPnl);

    const grossPnl = manualGross !== null
      ? manualGross
      : grossResult.value;

    const netPnl = netResult.value;

    const r = netPnl !== null && initialRisk !== null
      ? netPnl / initialRisk
      : null;

    let result = "open";

    if (netPnl !== null) {
      if (netPnl > 0) result = "win";
      else if (netPnl < 0) result = "loss";
      else result = "flat";
    }

    return {
      grossPnl,
      netPnl,
      initialRisk,
      r,
      result,
      errors: grossResult.errors
    };
  }

  function summarize(trades) {
    const closed = trades
      .map(t => t && (t.calculated || t))
      .filter(t => t && number(t.netPnl) !== null)
      .map(t => ({
        ...t,
        netPnl: number(t.netPnl),
        r: number(t.r)
      }));

    const wins = closed.filter(t => t.netPnl > 0);
    const losses = closed.filter(t => t.netPnl < 0);
    const flats = closed.filter(t => t.netPnl === 0);

    const totalProfit = wins.reduce((s, t) => s + t.netPnl, 0);
    const totalLoss = losses.reduce((s, t) => s + Math.abs(t.netPnl), 0);
    const netProfit = totalProfit - totalLoss;

    const validR = closed
      .map(t => t.r)
      .filter(v => v !== null);

    const winningR = validR.filter(v => v > 0);
    const losingR = validR.filter(v => v < 0);

    const average = values => values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;

    const avgWin = average(wins.map(t => t.netPnl));
    const avgLoss = average(losses.map(t => Math.abs(t.netPnl)));

    let currentStreakType = null;
    let currentStreakCount = 0;
    let maxConsecutiveWins = 0;
    let maxConsecutiveLosses = 0;

    closed.forEach(trade => {
      let type = null;

      if (trade.netPnl > 0) {
        type = "win";
      } else if (trade.netPnl < 0) {
        type = "loss";
      }

      if (type === null) {
        currentStreakType = null;
        currentStreakCount = 0;
        return;
      }

      if (type === currentStreakType) {
        currentStreakCount += 1;
      } else {
        currentStreakType = type;
        currentStreakCount = 1;
      }

      if (type === "win") {
        maxConsecutiveWins = Math.max(
          maxConsecutiveWins,
          currentStreakCount
        );
      } else {
        maxConsecutiveLosses = Math.max(
          maxConsecutiveLosses,
          currentStreakCount
        );
      }
    });

    return {
      totalTrades: closed.length,
      winCount: wins.length,
      lossCount: losses.length,
      flatCount: flats.length,

      winRate: wins.length + losses.length
        ? wins.length / (wins.length + losses.length)
        : null,

      profitFactor: totalLoss > 0
        ? totalProfit / totalLoss
        : totalProfit > 0 ? Infinity : null,

      averageWin: avgWin,
      averageLoss: avgLoss,

      averageWinLossRatio: avgWin !== null && avgLoss > 0
        ? avgWin / avgLoss
        : null,

      netProfit,

      expectancyMoney: closed.length
        ? netProfit / closed.length
        : null,

      averageR: average(validR),
      averageWinR: average(winningR),
      averageLossR: average(losingR),

      totalProfitR: winningR.reduce((s, v) => s + v, 0),
      totalLossR: losingR.reduce((s, v) => s + v, 0),

      expectancyR: average(validR),

      maxConsecutiveWins,
      maxConsecutiveLosses,

      currentStreakType,
      currentStreakCount,

      currentWinStreak: currentStreakType === "win"
        ? currentStreakCount
        : 0,

      currentLossStreak: currentStreakType === "loss"
        ? currentStreakCount
        : 0
    };
  }

  // 资金流水调整后的最大回撤
  function calculateDrawdown(trades, initialEquity = 0, cashFlows = []) {
    const errors = [];

    const startingEquity = number(initialEquity);

    if (startingEquity === null) {
      errors.push("初始资金无效，暂按 0 计算");
    }

    const initial = startingEquity === null ? 0 : startingEquity;

    let totalTradingPnl = 0;
    let netCashFlow = 0;
    let excludedTradeCount = 0;

    const validTrades = [];
    const flows = [];

    // 只有净盈亏和有效平仓时间都存在的交易，才参与本次回撤计算
    (Array.isArray(trades) ? trades : []).forEach((trade, index) => {
      const item = trade && (trade.calculated || trade);
      const pnl = item ? number(item.netPnl) : null;

      if (pnl === null) {
        return;
      }

      const time = trade && trade.exitTime
        ? Date.parse(trade.exitTime)
        : NaN;

      if (!Number.isFinite(time)) {
        excludedTradeCount += 1;
        errors.push(
          `第 ${index + 1} 笔交易缺少有效平仓时间，已从本次回撤及盈亏计算中排除`
        );
        return;
      }

      totalTradingPnl += pnl;

      validTrades.push({
        time,
        pnl,
        index
      });
    });

    // 整理入金和出金记录
    (Array.isArray(cashFlows) ? cashFlows : []).forEach((flow, index) => {
      if (!flow) {
        errors.push(`第 ${index + 1} 条资金流水无效`);
        return;
      }

      const amount = number(flow.amount);

      if (amount === null || amount <= 0) {
        errors.push(`第 ${index + 1} 条资金流水金额必须大于 0`);
        return;
      }

      let signedAmount = 0;

      if (flow.type === "deposit") {
        signedAmount = amount;
      } else if (flow.type === "withdrawal") {
        signedAmount = -amount;
      } else {
        errors.push(`第 ${index + 1} 条资金流水类型无效`);
        return;
      }

      const timeValue = flow.time || flow.date;
      const time = timeValue ? Date.parse(timeValue) : NaN;

      if (!Number.isFinite(time)) {
        errors.push(`第 ${index + 1} 条资金流水缺少有效时间`);
        return;
      }

      netCashFlow += signedAmount;

      flows.push({
        time,
        signedAmount,
        index
      });
    });

    validTrades.sort((a, b) => {
      return a.time - b.time || a.index - b.index;
    });

    // 交易表现曲线不受入金和出金影响
    let adjustedEquity = initial;
    let peak = initial;
    let maxDrawdown = 0;
    let maxDrawdownPercent = 0;

    validTrades.forEach(trade => {
      adjustedEquity += trade.pnl;
      peak = Math.max(peak, adjustedEquity);

      const drawdown = peak - adjustedEquity;
      const percent = peak > 0
        ? drawdown / peak
        : null;

      maxDrawdown = Math.max(maxDrawdown, drawdown);

      if (percent !== null) {
        maxDrawdownPercent = Math.max(
          maxDrawdownPercent,
          percent
        );
      }
    });

    const adjustedEndingEquity = initial + totalTradingPnl;
    const endingEquity = adjustedEndingEquity + netCashFlow;

    return {
      initialEquity: initial,
      totalTradingPnl,
      netCashFlow,
      adjustedEndingEquity,
      endingEquity,
      maxDrawdown,
      maxDrawdownPercent,
      validTradeCount: validTrades.length,
      excludedTradeCount,
      validCashFlowCount: flows.length,
      errors,
      warning: "最大回撤根据有效平仓时间的交易记录计算；无效时间交易已排除；不包含持仓中的浮动盈亏"
    };
  }

  return {
    DEFAULT_INSTRUMENTS,
    getInstrument,
    calculateGrossPnl,
    calculateNetPnl,
    calculateInitialRisk,
    calculateTrade,
    summarize,
    calculateDrawdown
  };
});
