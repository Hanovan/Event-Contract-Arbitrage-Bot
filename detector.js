/**
 * Arbitrage detector
 *
 * For each matched event group, finds the best pair of markets where:
 *   costToBuyYES_on_A + costToBuyNO_on_B < $1.00
 *
 * This locks in a guaranteed $1.00 payout regardless of outcome.
 * Edge = payout - combined_cost - estimated_fees
 *
 * Also detects "directional mispricing" — large divergence between
 * two markets that isn't fully riskless but may indicate one is wrong.
 */

const { bot } = require('./config');
const config = require('./config');

function getMarketFee(source) {
  return config[source.toLowerCase()]?.fee ?? 0.02;
}

/**
 * For a given event group, find the best arb opportunity.
 * Returns null if no opportunity meets the minimum edge threshold.
 */
function detectArb(group) {
  const { contracts } = group;
  const opportunities = [];

  for (let i = 0; i < contracts.length; i++) {
    for (let j = i + 1; j < contracts.length; j++) {
      const A = contracts[i];
      const B = contracts[j];

      const feeA = getMarketFee(A.source);
      const feeB = getMarketFee(B.source);

      // Strategy 1: Buy YES on A, Buy NO on B
      // Cost = A.yesPrice + B.noPrice
      const cost1 = A.yesPrice + B.noPrice;
      const fees1 = feeA * A.yesPrice + feeB * B.noPrice;
      const edge1 = 1 - cost1 - fees1;

      // Strategy 2: Buy NO on A, Buy YES on B
      const cost2 = A.noPrice + B.yesPrice;
      const fees2 = feeA * A.noPrice + feeB * B.yesPrice;
      const edge2 = 1 - cost2 - fees2;

      const [edge, cost, fees, buyYesSrc, buyNoSrc, buyYesPrice, buyNoPrice] =
        edge1 >= edge2
          ? [edge1, cost1, fees1, A, B, A.yesPrice, B.noPrice]
          : [edge2, cost2, fees2, B, A, B.yesPrice, A.noPrice];

      if (edge < bot.minEdgePct / 100) continue;

      const isNiche = (buyYesSrc.volume + buyNoSrc.volume) / 2 < bot.nicheVolMax;

      // Directional misprice: how far apart are the YES prices?
      const priceDivergence = Math.abs(A.yesPrice - B.yesPrice);

      opportunities.push({
        type: 'riskless_arb',
        isNiche,
        edgePct: (edge * 100).toFixed(2),
        edgeRaw: edge,
        cost: cost.toFixed(4),
        fees: fees.toFixed(4),
        profitPer100: (edge * 100).toFixed(2),
        profitAtMaxStake: (edge * bot.maxStakeUsd).toFixed(2),
        maxStake: bot.maxStakeUsd,

        // The two legs
        legYes: {
          action: 'BUY YES',
          source: buyYesSrc.source,
          price: buyYesPrice,
          id: buyYesSrc.id,
          title: buyYesSrc.title,
          url: buyYesSrc.url,
          canExecute: config[buyYesSrc.source.toLowerCase()]?.canExecute ?? false,
        },
        legNo: {
          action: 'BUY NO',
          source: buyNoSrc.source,
          price: buyNoPrice,
          id: buyNoSrc.id,
          title: buyNoSrc.title,
          url: buyNoSrc.url,
          canExecute: config[buyNoSrc.source.toLowerCase()]?.canExecute ?? false,
        },

        volume: { A: A.volume, B: B.volume, avg: (A.volume + B.volume) / 2 },
        priceDivergence,
        canonicalTitle: [A, B].sort((a, b) => b.title.length - a.title.length)[0].title,
        sources: [A.source, B.source],
        timestamp: new Date().toISOString(),
      });
    }
  }

  if (opportunities.length === 0) return null;

  // Return the best opportunity (highest edge)
  return opportunities.sort((a, b) => b.edgeRaw - a.edgeRaw)[0];
}

/**
 * Run arb detection across all event groups.
 * Returns sorted array of opportunities (best first).
 */
function detectAll(groups) {
  const opps = [];
  for (const group of groups) {
    const opp = detectArb(group);
    if (opp) opps.push(opp);
  }
  return opps.sort((a, b) => b.edgeRaw - a.edgeRaw);
}

module.exports = { detectAll, detectArb };
