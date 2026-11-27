(function (root, factory) {
  let brokerInstruments = root
    ? root.TradeGoBrokerInstruments
    : null;

  let calculations = root
    ? root.TradeGoCalculations
    : null;

  if (typeof module === "object" && module.exports) {
    brokerInstruments = require("./broker-instruments");
    calculations = require("./tradego-engine/trade-calculations");
  }

  const api = factory(brokerInstruments, calculations);

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.TradeGoBrokerAdapter = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  brokerInstruments,
  calculations
) {
  "use strict";

  function checkDependencies() {
    if (!brokerInstruments) {
      throw new Error("缺少经纪商合约规格模块");
    }

    if (!calculations) {
      throw new Error("缺少 TradeGo 计算引擎");
    }
  }

  // 根据经纪商和品种取得合约规格
  function getInstrument(broker, symbol) {
    checkDependencies();

    return brokerInstruments.getBrokerInstrument(
      broker,
      symbol
    );
  }

  // 检查交易手数是否合法
  function validateLots(broker, symbol, lots) {
    checkDependencies();

    return brokerInstruments.validateLots(
      broker,
      symbol,
      lots
    );
  }

  // 使用指定经纪商的合约规格计算交易
  function calculateTrade(trade, broker) {
    checkDependencies();

    if (!trade || typeof trade !== "object") {
      return {
        grossPnl: null,
        netPnl: null,
        initialRisk: null,
        r: null,
        result: "invalid",
        errors: ["交易数据无效"]
      };
    }

    const brokerName = String(broker || "").trim();

    if (!brokerName) {
      return {
        grossPnl: null,
        netPnl: null,
        initialRisk: null,
        r: null,
        result: "invalid",
        errors: ["缺少经纪商信息，无法确定合约规格"]
      };
    }

    const instrument = getInstrument(
      brokerName,
      trade.symbol
    );

    if (!instrument) {
      return {
        grossPnl: null,
        netPnl: null,
        initialRisk: null,
        r: null,
        result: "invalid",
        errors: [
          `未找到 ${brokerName} 的 ${trade.symbol} 合约规格`
        ]
      };
    }

    const lotCheck = validateLots(
      brokerName,
      trade.symbol,
      trade.lots
    );

    if (!lotCheck.valid) {
      return {
        grossPnl: null,
        netPnl: null,
        initialRisk: null,
        r: null,
        result: "invalid",
        errors: [lotCheck.error]
      };
    }

    const result = calculations.calculateTrade(
      trade,
      { instrument }
    );

    return {
      ...result,
      broker: brokerName,
      instrument: { ...instrument },
      instrumentSource: "broker-profile"
    };
  }

  return {
    getInstrument,
    validateLots,
    calculateTrade
  };
});
