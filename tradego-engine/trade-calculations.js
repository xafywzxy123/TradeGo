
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
      .map(t => t.calculated || t)
      .filter(t => t.netPnl !== null && t.netPnl !== undefined);

    const wins = closed.filter(t => t.netPnl > 0);
    const losses = closed.filter(t => t.netPnl < 0);
    const flats = closed.filter(t => t.netPnl === 0);

    const totalProfit = wins.reduce((s, t) => s + t.netPnl, 0);
    const totalLoss = losses.reduce((s, t) => s + Math.abs(t.netPnl), 0);
    const netProfit = totalProfit - totalLoss;

    const validR = closed
      .map(t => number(t.r))
      .filter(v => v !== null);

    const winningR = validR.filter(v => v > 0);
    const losingR = validR.filter(v => v < 0);

    const average = values => values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;

    const avgWin = average(wins.map(t => t.netPnl));
    const avgLoss = average(losses.map(t => Math.abs(t.netPnl)));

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
      expectancyR: average(validR)
    };
  }

  function calculateDrawdown(trades, initialEquity = 0) {
    const sorted = [...trades].sort((a, b) => {
      return new Date(a.exitTime || 0) - new Date(b.exitTime || 0);
    });

    let equity = initialEquity;
    let peak = initialEquity;
    let maxDrawdown = 0;
    let maxDrawdownPercent = 0;

    sorted.forEach(trade => {
      const item = trade.calculated || trade;
      const pnl = number(item.netPnl);

      if (pnl === null) return;

      equity += pnl;
      peak = Math.max(peak, equity);

      const drawdown = peak - equity;
      const percent = peak > 0 ? drawdown / peak : null;

      maxDrawdown = Math.max(maxDrawdown, drawdown);

      if (percent !== null) {
        maxDrawdownPercent = Math.max(
          maxDrawdownPercent,
          percent
        );
      }
    });

    return {
      maxDrawdown,
      maxDrawdownPercent,
      endingEquity: equity,
      warning: "未调整资金存取款；正式账户回撤需纳入资金流水"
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
