/**
 * GoT: Conquest Crafting Simulation Engine
 */

export const Q = { P: 0, C: 1, F: 2, X: 3, E: 4, L: 5 };
export const QUAL = ['P', 'C', 'F', 'X', 'E', 'L'];
export const QUAL_NAMES = ['Poor', 'Common', 'Fine', 'Exquisite', 'Epic', 'Legendary'];

// Corrected colors: P=gray, C=green, F=blue, X=purple, E=orange, L=gold
export const QUAL_COLORS = {
  0: '#6b7280',
  1: '#22c55e',
  2: '#3b82f6',
  3: '#a855f7',
  4: '#f97316',
  5: '#eab308',
};
export const QUAL_GLOW = {
  0: 'rgba(107,114,128,0.4)',
  1: 'rgba(34,197,94,0.5)',
  2: 'rgba(59,130,246,0.5)',
  3: 'rgba(168,85,247,0.6)',
  4: 'rgba(249,115,22,0.6)',
  5: 'rgba(234,179,8,0.7)',
};

export const SLOT_OPTIONS = {
  1: [2, 20], 5: [3, 30], 10: [3, 60], 15: [3, 360], 20: [3, 1200],
  25: [4, 4800], 30: [4, 12000], 35: [4, 48000], 40: [4, 180000],
  45: [4, 480000], 50: [4, 1800000],
};

// Available slot counts per level
export const LEVEL_SLOT_OPTIONS = {
  15: [2, 3], 20: [2, 3, 4], 25: [2, 3, 4], 30: [2, 3, 4],
  35: [3, 4], 40: [4], 45: [4], 50: [4],
};

// Total base materials per craft at each level and slot count
// Same total for 2/3 slots; 4 slots at L20 is slightly higher (game-specific)
export const SLOT_BASES = {
  1: { 2: 20, 3: 18 },
  5: { 2: 30, 3: 30 },
  10: { 2: 60, 3: 60 },
  15: { 2: 360, 3: 360 },
  20: { 2: 1200, 3: 1200, 4: 1600 },
  25: { 2: 4800, 3: 4800, 4: 4800 },
  30: { 2: 12000, 3: 12000, 4: 12000 },
  35: { 3: 48000, 4: 48000 },
  40: { 4: 180000 },
  45: { 4: 480000 },
  50: { 4: 1800000 },
};

export const STEEL = {
  1: 22, 5: 182, 10: 1669, 15: 6767, 20: 24419,
  25: 82313, 30: 267517, 35: 841421, 40: 2602006,
  45: 7911195, 50: 23779317,
};

// Rates object: { basic, adv, steel, includeSteel }
// basic/adv/steel = USD per 1 unit of material
export const DEFAULT_RATES = {
  basic: 100 / 68_400_000,
  adv: 100 / 10_000_000,
  steel: 100 / 150_000_000,
  includeSteel: false,
};

// Defaults in millions (for UI display)
export const DEFAULT_PER_100_M = { basic: 68.4, adv: 10, steel: 150 };

// No advanced by default
export const DEFAULT_STRATEGY = {
  15: { mats: [3, 3, 3],    adv: null },
  20: { mats: [3, 3, 3],    adv: null },
  25: { mats: [2, 2, 2, 2], adv: null },
  30: { mats: [3, 3, 3, 3], adv: null },
  35: { mats: [2, 2, 2, 2], adv: null },
  40: { mats: [2, 2, 2, 2], adv: null },
  45: { mats: [2, 2, 2, 2], adv: null },
  50: { mats: [1, 1, 1, 1], adv: null },
};

export const CRAFT_LEVELS = [15, 20, 25, 30, 35, 40, 45, 50];
export const ALL_LEVELS = [10, 15, 20, 25, 30, 35, 40, 45, 50];

export function computeWeights(mats, templ) {
  const counts = {};
  for (const m of mats) counts[m] = (counts[m] || 0) + 1;
  const n = mats.length;
  const lo = Math.min(...mats, templ);
  const hi = Math.max(...mats, templ);
  const W = [0, 0, 0, 0, 0, 0];
  for (let q = lo; q <= hi; q++) {
    W[q] = 2 * (counts[q] || 0) + (hi - q) + (q === templ ? 2 * n : 0);
  }
  return W;
}

export function getProbs(mats, templ) {
  const W = computeWeights(mats, templ);
  const total = W.reduce((a, b) => a + b, 0);
  return W.map(w => w / total);
}

function sampleQuality(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  let cumul = 0;
  for (let q = 0; q < 6; q++) {
    cumul += weights[q];
    if (r <= cumul) return q;
  }
  return 5;
}

export function matCostUsd(level, mats, advSlot, rates) {
  const nSlots = mats.length;
  const tb = SLOT_BASES[level]?.[nSlots] ?? SLOT_OPTIONS[level]?.[1] ?? 0;
  const perSlot = tb / nSlots;
  let cost = rates.includeSteel ? STEEL[level] * rates.steel : 0;
  for (let i = 0; i < mats.length; i++) {
    const peq = perSlot * Math.pow(4, mats[i]);
    cost += peq * (i === advSlot ? rates.adv : rates.basic);
  }
  return cost;
}

export function costPerL10(rates) {
  return (
    matCostUsd(1, [5, 5], null, rates) +
    matCostUsd(5, [5, 5, 5], null, rates) +
    matCostUsd(10, [5, 5, 5], null, rates)
  );
}

export function fmtMats(mats, advSlot) {
  return mats.map((q, i) => QUAL[q] + (i === advSlot ? '*' : '')).join('+');
}

/* ── MDP Optimal Strategy Solver ───────────────────────────────── */

function combinationsWithReplacement(n, k) {
  const result = [];
  const combo = new Array(k).fill(0);
  function gen(start, depth) {
    if (depth === k) { result.push([...combo]); return; }
    for (let i = start; i < n; i++) {
      combo[depth] = i;
      gen(i, depth + 1);
    }
  }
  gen(0, 0);
  return result;
}

export function solveMDP(rates, slotOverrides) {
  const ALL = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  const results = {};
  let E_prev = 0;

  for (const level of ALL) {
    const nSlots = slotOverrides?.[level] ?? (SLOT_BASES[level] ? Math.max(...Object.keys(SLOT_BASES[level]).map(Number)) : 3);
    const combos = combinationsWithReplacement(6, nSlots);

    const costs = new Map();
    const restartP = new Map();
    const rerollP = new Map();

    for (const mats of combos) {
      const key = mats.join(',');
      costs.set(key, matCostUsd(level, mats, null, rates));

      if (level === 1) {
        // Level 1: no template
        const W = [0, 0, 0, 0, 0, 0];
        const counts = {};
        for (const m of mats) counts[m] = (counts[m] || 0) + 1;
        for (let q = 0; q < 6; q++) {
          W[q] += 2 * (counts[q] || 0);
          for (let r = q + 1; r < 6; r++) W[q] += (r - q) * (counts[r] || 0);
        }
        const total = W.reduce((a, b) => a + b, 0);
        restartP.set(key, total > 0 ? W.map(w => w / total) : [0, 0, 0, 0, 0, 0]);
      } else {
        restartP.set(key, getProbs(mats, 5));
        for (let q = 0; q < 5; q++) {
          rerollP.set(`${q},${key}`, getProbs(mats, q));
        }
      }
    }

    // Value iteration
    let V = [1e15, 1e15, 1e15, 1e15, 1e15];
    let policy = [null, null, null, null, null];

    for (let it = 0; it < 3000; it++) {
      const Vnew = [0, 0, 0, 0, 0];
      const newPol = [null, null, null, null, null];

      for (let q = 0; q < 5; q++) {
        let bestVal = Infinity;
        let bestAct = null;

        // Reroll options (level > 1 only)
        if (level > 1) {
          for (const mats of combos) {
            const key = mats.join(',');
            const p = rerollP.get(`${q},${key}`);
            if (p[5] <= 0) continue;
            let val = costs.get(key);
            for (let r = 0; r < 5; r++) val += p[r] * V[r];
            if (val < bestVal) {
              bestVal = val;
              bestAct = { type: 'reroll', mats: [...mats], pLeg: p[5] };
            }
          }
        }

        // Restart options
        for (const mats of combos) {
          const key = mats.join(',');
          const p = restartP.get(key);
          if (p[5] <= 0) continue;
          let val = E_prev + costs.get(key);
          for (let r = 0; r < 5; r++) val += p[r] * V[r];
          if (val < bestVal) {
            bestVal = val;
            bestAct = { type: 'restart', mats: [...mats], pLeg: p[5] };
          }
        }

        Vnew[q] = bestVal;
        newPol[q] = bestAct;
      }

      let diff = 0;
      for (let q = 0; q < 5; q++) diff = Math.max(diff, Math.abs(Vnew[q] - V[q]));
      V = Vnew;
      policy = newPol;
      if (diff < 1e-9) break;
    }

    // Best initial attempt
    let bestInitVal = Infinity;
    let bestInitMats = null;
    let bestInitPLeg = 0;
    for (const mats of combos) {
      const key = mats.join(',');
      const p = restartP.get(key);
      if (p[5] <= 0) continue;
      let val = E_prev + costs.get(key);
      for (let r = 0; r < 5; r++) val += p[r] * V[r];
      if (val < bestInitVal) {
        bestInitVal = val;
        bestInitMats = [...mats];
        bestInitPLeg = p[5];
      }
    }

    results[level] = {
      E: bestInitVal,
      mats: bestInitMats,
      pLeg: bestInitPLeg,
      cost: bestInitMats ? costs.get(bestInitMats.join(',')) : 0,
      policy: policy.map((p, q) => p ? { ...p, quality: QUAL[q] } : null),
      V: [...V],
    };
    E_prev = bestInitVal;
  }

  return results;
}

/* ── Analytical expected values ─────────────────────────────────── */

export function analyticalExpected(numL10, strategy, rates) {
  const tmplCost = costPerL10(rates);
  let templates = numL10;
  let totalCost = numL10 * tmplCost;
  const levels = [];

  for (const level of CRAFT_LEVELS) {
    const { mats, adv } = strategy[level] || DEFAULT_STRATEGY[level];
    const weights = computeWeights(mats, 5);
    const totalW = weights.reduce((a, b) => a + b, 0);
    const probs = weights.map(w => w / totalW);
    const cost = matCostUsd(level, mats, adv, rates);
    const levelCost = templates * cost;
    totalCost += levelCost;

    // Continuous combining: N/4 upgrades per tier (no floor).
    // This is the correct expected value — floor would introduce
    // a systematic downward bias. MC sim handles real floor mechanics.
    const counts = probs.map(p => templates * p);
    for (let q = 0; q < 5; q++) {
      const upgrades = counts[q] / 4;
      counts[q] -= upgrades * 4;
      counts[q + 1] += upgrades;
    }

    levels.push({
      level, templatesIn: templates, probs, pLeg: probs[5],
      cost, levelCost, legendaries: counts[5], matStr: fmtMats(mats, adv),
    });
    templates = counts[5];
  }

  return {
    templateCost: numL10 * tmplCost, totalCost,
    expectedL50s: templates,
    costPerL50: templates > 0 ? totalCost / templates : Infinity,
    levels,
  };
}

/* ── Fast simulation (Monte Carlo) ──────────────────────────────── */

export function simulateFast(numL10, strategy, rates) {
  const templateCost = numL10 * costPerL10(rates);
  let totalMatCost = 0;
  let templates = numL10;
  const levelResults = {};

  for (const level of CRAFT_LEVELS) {
    if (templates === 0) break;
    const { mats, adv } = strategy[level] || DEFAULT_STRATEGY[level];
    const weights = computeWeights(mats, 5);
    const cost = matCostUsd(level, mats, adv, rates);
    totalMatCost += templates * cost;

    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < templates; i++) counts[sampleQuality(weights)]++;
    const directLegs = counts[5];
    for (let q = 0; q < 5; q++) {
      const up = Math.floor(counts[q] / 4);
      counts[q] %= 4;
      counts[q + 1] += up;
    }

    levelResults[level] = {
      templatesIn: templates, legendaries: counts[5],
      directLegs, combinedLegs: counts[5] - directLegs,
      cost: templates * cost,
    };
    templates = counts[5];
  }

  return {
    totalCost: templateCost + totalMatCost, templateCost,
    materialCost: totalMatCost, finalLegs: templates,
    finalLevel: Object.keys(levelResults).map(Number).pop() || 10,
    levelResults,
  };
}

/* ── Batch simulation ───────────────────────────────────────────── */

export function batchSimulate(numL10, numRuns, strategy, rates) {
  const costs = [];
  const l50s = [];

  for (let i = 0; i < numRuns; i++) {
    const r = simulateFast(numL10, strategy, rates);
    costs.push(r.totalCost);
    l50s.push(r.finalLegs);
  }

  costs.sort((a, b) => a - b);
  const n = costs.length;
  const totalL50 = l50s.reduce((a, b) => a + b, 0);
  const mean = costs.reduce((a, b) => a + b) / n;

  const l50Dist = {};
  for (const x of l50s) l50Dist[x] = (l50Dist[x] || 0) + 1;
  const l50Distribution = Object.entries(l50Dist)
    .map(([count, freq]) => ({ count: +count, freq, pct: freq / n * 100 }))
    .sort((a, b) => a.count - b.count);

  const binCount = Math.min(30, Math.max(10, Math.ceil(Math.sqrt(n))));
  const min = costs[0];
  const max = costs[n - 1];
  const binWidth = (max - min) / binCount || 1;
  const bins = [];
  for (let i = 0; i < binCount; i++) {
    bins.push({ lo: min + i * binWidth, hi: min + (i + 1) * binWidth, count: 0 });
  }
  for (const c of costs) {
    const idx = Math.min(Math.floor((c - min) / binWidth), binCount - 1);
    bins[idx].count++;
  }

  return {
    runs: numRuns, mean, median: costs[Math.floor(n / 2)],
    p10: costs[Math.floor(n * 0.1)], p25: costs[Math.floor(n * 0.25)],
    p75: costs[Math.floor(n * 0.75)], p90: costs[Math.floor(n * 0.9)],
    min, max, meanL50s: totalL50 / n, totalL50,
    zeroL50Pct: l50s.filter(x => x === 0).length / n * 100,
    l50Distribution, bins,
    costPerL50: totalL50 > 0 ? costs.reduce((a, b) => a + b) / totalL50 : Infinity,
  };
}

/* ── Single-level simulation ───────────────────────────────────── */

export function simulateSingleLevel(level, templatesIn, mats, advSlot, rates, numRuns) {
  const weights = computeWeights(mats, 5);
  const probs = getProbs(mats, 5);
  const costPerCraft = matCostUsd(level, mats, advSlot, rates);
  const costPerRun = templatesIn * costPerCraft;

  const legResults = [];
  let totalDirect = 0;
  let totalCombined = 0;

  for (let run = 0; run < numRuns; run++) {
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < templatesIn; i++) counts[sampleQuality(weights)]++;
    const directLegs = counts[5];
    for (let q = 0; q < 5; q++) {
      const up = Math.floor(counts[q] / 4);
      counts[q] %= 4;
      counts[q + 1] += up;
    }
    legResults.push(counts[5]);
    totalDirect += directLegs;
    totalCombined += counts[5] - directLegs;
  }

  legResults.sort((a, b) => a - b);
  const n = numRuns;
  const totalLegs = legResults.reduce((a, b) => a + b, 0);
  const meanLegs = totalLegs / n;

  const dist = {};
  for (const x of legResults) dist[x] = (dist[x] || 0) + 1;
  const legDistribution = Object.entries(dist)
    .map(([count, freq]) => ({ count: +count, freq, pct: freq / n * 100 }))
    .sort((a, b) => a.count - b.count);

  return {
    runs: n,
    meanLegs,
    medianLegs: legResults[Math.floor(n / 2)],
    minLegs: legResults[0],
    maxLegs: legResults[n - 1],
    costPerRun,
    costPerLeg: totalLegs > 0 ? (costPerRun * n) / totalLegs : Infinity,
    avgDirectLegs: totalDirect / n,
    avgCombinedLegs: totalCombined / n,
    probLegendary: probs[5],
    legDistribution,
  };
}

/* ── Event-based simulation (animated playback) ─────────────────── */

export function simulate(numL10, strategy, rates) {
  const events = [];
  let nextId = 0;
  const getId = () => `item-${nextId++}`;

  const l10Cost = costPerL10(rates);
  const templateCost = numL10 * l10Cost;
  let totalMatCost = 0;

  let currentItems = [];
  for (let i = 0; i < numL10; i++) currentItems.push({ id: getId(), quality: 5 });

  events.push({ type: 'init', items: currentItems.map(it => ({ ...it })), templateCost });

  for (const level of CRAFT_LEVELS) {
    if (currentItems.length === 0) break;
    const { mats, adv } = strategy[level] || DEFAULT_STRATEGY[level];
    const weights = computeWeights(mats, 5);
    const totalW = weights.reduce((a, b) => a + b, 0);
    const pLeg = weights[5] / totalW;
    const craftCost = matCostUsd(level, mats, adv, rates);
    const levelCost = currentItems.length * craftCost;
    totalMatCost += levelCost;

    events.push({
      type: 'level_start', level, numTemplates: currentItems.length,
      pLeg, costPerCraft: craftCost, levelCost, matStr: fmtMats(mats, adv),
    });

    const rolledItems = [];
    for (const item of currentItems) {
      const newQ = sampleQuality(weights);
      const newId = getId();
      rolledItems.push({ id: newId, quality: newQ });
      events.push({ type: 'roll', level, oldId: item.id, newId, toQuality: newQ });
    }

    const itemsByQuality = {};
    for (const item of rolledItems) {
      if (!itemsByQuality[item.quality]) itemsByQuality[item.quality] = [];
      itemsByQuality[item.quality].push(item);
    }

    const directLegs = (itemsByQuality[5] || []).length;
    const survivingItems = [];

    for (let q = 0; q < 5; q++) {
      const items = itemsByQuality[q] || [];
      while (items.length >= 4) {
        const consumed = items.splice(0, 4);
        const produced = { id: getId(), quality: q + 1 };
        events.push({
          type: 'combine', level,
          consumed: consumed.map(c => c.id), survivorId: consumed[0].id,
          produced: { ...produced }, fromQ: q, toQ: q + 1,
        });
        if (!itemsByQuality[q + 1]) itemsByQuality[q + 1] = [];
        itemsByQuality[q + 1].push(produced);
      }
    }

    for (const item of (itemsByQuality[5] || [])) survivingItems.push(item);
    for (let q = 0; q < 5; q++) {
      for (const item of (itemsByQuality[q] || [])) {
        events.push({ type: 'waste', level, itemId: item.id, quality: item.quality });
      }
    }

    events.push({
      type: 'level_end', level, legendaries: survivingItems.length,
      directLegs, combinedLegs: survivingItems.length - directLegs, levelCost,
    });
    currentItems = survivingItems;
  }

  const finalLevel = events.filter(e => e.type === 'level_end').pop()?.level || 10;
  events.push({
    type: 'campaign_end',
    totalCost: templateCost + totalMatCost, templateCost,
    materialCost: totalMatCost, finalLegs: currentItems.length, finalLevel,
  });
  return events;
}
