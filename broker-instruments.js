
(function (root, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.TradeGoBrokerInstruments = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // 经用户确认的 TMGM MT5 合约规格
  const BROKER_PROFILES = {
    TMGM: {
      broker: "TMGM",
      platform: "MT5",

      accountTypes: ["demo", "live"],

      instruments: {
        XAUUSD: {
          symbol: "XAUUSD",
          contractSize: 100,
          minLot: 0.01,
          maxLot: 80,
          lotStep: 0.01,
          digits: 2,
          quoteCurrency: "USD"
        },

        BTCUSD: {
          symbol: "BTCUSD",
          contractSize: 1,
          minLot: 0.01,
          maxLot: 80,
          lotStep: 0.01,
          digits: 2,
          quoteCurrency: "USD"
        },

        ETHUSD: {
          symbol: "ETHUSD",
          contractSize: 1,
          minLot: 0.01,
          maxLot: 80,
          lotStep: 0.01,
          digits: 1,
          quoteCurrency: "USD"
        }
      }
    }
  };

  function getBrokerProfile(broker) {
    if (!broker) return null;

    const key = String(broker).trim().toUpperCase();
    const profile = BROKER_PROFILES[key];

    if (!profile) return null;

    return JSON.parse(JSON.stringify(profile));
  }

  function getBrokerInstrument(broker, symbol) {
    const profile = getBrokerProfile(broker);

    if (!profile || !symbol) return null;

    const instrument = profile.instruments[
      String(symbol).trim().toUpperCase()
    ];

    if (!instrument) return null;

    return { ...instrument };
  }

  function validateLots(broker, symbol, lots) {
    const instrument = getBrokerInstrument(broker, symbol);
    const value = Number(lots);

    if (!instrument) {
      return {
        valid: false,
        error: "未找到该经纪商的品种合约规格"
      };
    }

    if (!Number.isFinite(value) || value <= 0) {
      return {
        valid: false,
        error: "手数必须是大于零的有效数字"
      };
    }

    if (value < instrument.minLot) {
      return {
        valid: false,
        error: `最小交易手数为 ${instrument.minLot}`
      };
    }

    if (value > instrument.maxLot) {
      return {
        valid: false,
        error: `最大交易手数为 ${instrument.maxLot}`
      };
    }

    const steps =
      (value - instrument.minLot) / instrument.lotStep;

    if (Math.abs(steps - Math.round(steps)) > 0.000001) {
      return {
        valid: false,
        error: `手数必须按照 ${instrument.lotStep} 的步长递增`
      };
    }

    return {
      valid: true,
      error: null
    };
  }

  return {
    BROKER_PROFILES,
    getBrokerProfile,
    getBrokerInstrument,
    validateLots
  };
});
