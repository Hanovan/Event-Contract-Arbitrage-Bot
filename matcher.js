/**
 * Event matcher — finds the same event listed on multiple prediction markets.
 *
 * Strategy:
 *  1. Normalize titles: lowercase, strip punctuation, remove stopwords
 *  2. Extract structured tokens: numbers, years, percentages, named entities
 *  3. Compute Jaccard similarity on word sets
 *  4. Apply bonus for matching numbers/years (high-signal tokens)
 *  5. Threshold match at configurable similarity (default 0.38)
 *
 * Returns groups of contracts that represent the same underlying event.
 */

const { bot } = require('./config');

// Words that add noise without adding signal
const STOPWORDS = new Set([
  'will', 'the', 'a', 'an', 'be', 'is', 'are', 'was', 'were', 'have', 'has',
  'had', 'do', 'does', 'did', 'at', 'in', 'on', 'of', 'to', 'for', 'by',
  'with', 'from', 'and', 'or', 'but', 'not', 'any', 'all', 'this', 'that',
  'before', 'after', 'during', 'least', 'more', 'than', 'its', 'their',
  'it', 'they', 'he', 'she', 'we', 'us', 'who', 'what', 'when', 'where',
  'which', 'how', 'if', 'then', 'market', 'contract', 'question', 'event',
  'first', 'last', 'next', 'new', 'old', 'one', 'two', 'three', 'about',
]);

function normalize(title) {
  return title
    .toLowerCase()
    .replace(/[''`]/g, '')
    // Normalize shorthand numbers: 100k→100000, 1.5m→1500000, 2b→2000000000
    .replace(/(\d+\.?\d*)\s*k\b/g, (_, n) => String(Math.round(parseFloat(n) * 1e3)))
    .replace(/(\d+\.?\d*)\s*m\b/g, (_, n) => String(Math.round(parseFloat(n) * 1e6)))
    .replace(/(\d+\.?\d*)\s*b\b/g, (_, n) => String(Math.round(parseFloat(n) * 1e9)))
    // Normalize price-like strings: $100,000 → 100000
    .replace(/\$[\d,]+/g, s => s.replace(/[$,]/g, ''))
    .replace(/[^\w\s%.$€£¥]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(title) {
  const norm = normalize(title);
  const raw = norm.split(' ').filter(Boolean);
  const tokens = new Set();
  const highSignal = new Set();  // numbers, years, percentages

  for (const t of raw) {
    if (STOPWORDS.has(t)) continue;
    if (t.length < 2) continue;

    tokens.add(t);

    // Numbers, years (2020-2030), percentages are high-signal
    if (/^\d/.test(t) || /%/.test(t) || /\$/.test(t)) {
      highSignal.add(t);
    }
  }

  return { tokens, highSignal };
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 0;
  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return intersection.size / union.size;
}

function similarity(titleA, titleB) {
  const a = tokenize(titleA);
  const b = tokenize(titleB);

  const baseScore = jaccardSimilarity(a.tokens, b.tokens);

  // Bonus: any matching high-signal token (number/year/%) boosts score
  const hsMatch = [...a.highSignal].filter(t => b.highSignal.has(t)).length;
  const hsTotal = Math.max(1, a.highSignal.size + b.highSignal.size);
  const hsBonus = (hsMatch / hsTotal) * 0.25;

  // Penalty: mismatched high-signal tokens (different numbers = likely different event)
  // Each mismatched number/threshold subtracts significantly from score
  const hsMismatch = [...a.highSignal].filter(t => b.highSignal.size > 0 && !b.highSignal.has(t)).length;
  const hsPenalty = hsMismatch > 0 ? Math.min(0.4, hsMismatch * 0.20) : 0;

  return Math.min(1, baseScore + hsBonus - hsPenalty);
}

/**
 * Group contracts from multiple markets by event similarity.
 * Returns an array of groups, each group being an array of contracts
 * that represent the same event across different markets.
 *
 * Only includes groups with contracts from at least 2 different sources.
 */
function groupByEvent(allContracts) {
  const threshold = bot.matchSimilarityThreshold;
  const groups = [];
  const assigned = new Set();

  // Sort by title length descending (longer = more specific = better seed)
  const sorted = [...allContracts].sort((a, b) => b.title.length - a.title.length);

  for (let i = 0; i < sorted.length; i++) {
    if (assigned.has(i)) continue;

    const group = [sorted[i]];
    assigned.add(i);

    for (let j = i + 1; j < sorted.length; j++) {
      if (assigned.has(j)) continue;

      // Don't add two contracts from the same source to a group
      const alreadySources = new Set(group.map(c => c.source));
      if (alreadySources.has(sorted[j].source)) continue;

      const score = similarity(sorted[i].title, sorted[j].title);
      if (score >= threshold) {
        group.push(sorted[j]);
        assigned.add(j);
      }
    }

    // Only keep groups with 2+ different sources (needed for arb)
    const sources = new Set(group.map(c => c.source));
    if (sources.size >= 2) {
      groups.push({ contracts: group, score: 0 });
    }
  }

  return groups;
}

module.exports = { groupByEvent, similarity, tokenize };
