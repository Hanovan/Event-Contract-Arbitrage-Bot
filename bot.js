#!/usr/bin/env node
/**
 * Event Contract Arbitrage Bot
 *
 * Usage:
 *   node src/bot.js          → run once and exit
 *   node src/bot.js --watch  → run every SCAN_INTERVAL_SECS (continuous)
 *
 * Set DRY_RUN=false in .env to enable trade execution.
 */

const cron = require('node-cron');
const { bot } = require('./config');
const log = require('./logger');
const display = require('./display');
const { groupByEvent } = require('./matcher');
const { detectAll } = require('./detector');
const { executeArb } = require('./executor');

// Market fetchers (enabled ones only)
const fetchers = [
  require('./fetchers/kalshi'),
  require('./fetchers/polymarket'),
  require('./fetchers/predictit'),
  require('./fetchers/manifold'),
  require('./fetchers/metaculus'),
];

let scanCount = 0;

async function fetchAll() {
  const results = await Promise.allSettled(
    fetchers.map(f => f.fetchMarkets())
  );

  const all = [];
  for (const r of results) {
    if (r.status === 'fulfilled') {
      all.push(...r.value);
    } else {
      log.warn(`Fetcher failed: ${r.reason?.message}`);
    }
  }
  return all;
}

async function scan() {
  scanCount++;
  const start = Date.now();
  log.info(`Starting scan #${scanCount}…`);

  // 1. Fetch all contracts from all markets
  const allContracts = await fetchAll();
  log.info(`Fetched ${allContracts.length} total contracts`);

  // 2. Match same events across markets
  const groups = groupByEvent(allContracts);
  log.info(`Matched ${groups.length} cross-market event groups`);

  // 3. Detect arbitrage opportunities
  const opportunities = detectAll(groups);
  const nicheOpps = opportunities.filter(o => o.isNiche);
  const elapsed = Date.now() - start;

  // 4. Display results
  const bestEdge = opportunities[0]?.edgePct ?? '0.00';
  display.header(scanCount, elapsed);
  display.summaryRow({
    total: allContracts.length,
    matched: groups.length,
    opps: opportunities.length,
    niche: nicheOpps.length,
    bestEdge,
  });

  // Show niche opportunities first, then rest
  const sorted = [
    ...nicheOpps,
    ...opportunities.filter(o => !o.isNiche),
  ];
  display.oppTable(sorted);

  if (sorted.length > 0) {
    display.oppDetail(sorted[0]);
  }

  // 5. Execute top opportunities (if not dry-run)
  if (!bot.dryRun && opportunities.length > 0) {
    log.arb(`Executing top ${Math.min(3, opportunities.length)} opportunities…`);
    for (const opp of opportunities.slice(0, 3)) {
      try {
        await executeArb(opp);
      } catch (e) {
        log.error(`Execution failed: ${e.message}`);
      }
      // Small delay between orders to avoid rate limits
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  return { opportunities, elapsed };
}

async function main() {
  const args = process.argv.slice(2);
  const isWatch = args.includes('--watch') || args.includes('--w');

  if (bot.dryRun) {
    log.warn('Running in DRY RUN mode — no trades will be placed. Set DRY_RUN=false to enable execution.');
  } else {
    log.warn('⚡ LIVE TRADING MODE — real orders will be placed!');
  }

  // Always run immediately on start
  await scan();

  if (isWatch) {
    const intervalSecs = bot.scanIntervalSecs;
    log.info(`\nWatch mode: rescanning every ${intervalSecs}s. Ctrl+C to stop.\n`);
    // Use setInterval rather than cron for sub-minute intervals
    setInterval(scan, intervalSecs * 1000);
  }
}

main().catch(e => {
  log.error(`Fatal: ${e.message}`);
  process.exit(1);
});
