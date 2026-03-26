/**
 * GoT:C Template Crafting Material Balancer
 *
 * Uses javascript-lp-solver for optimal allocation (matching the Python MILP),
 * with a swap-based refinement for integer rounding.
 *
 * Objective: minimize  max(remaining) − min(remaining)
 * Constraints:
 *   - Exactly N crafts at each of L1, L5, L10
 *   - No material goes negative
 */

import solver from 'javascript-lp-solver';

export const POOR_PER_LEGENDARY = 4 ** 5; // 1024

export const MAT_KEYS = [
  'blackIron', 'copperBar', 'dragonglass', 'goldenheartWood',
  'hide', 'ironwood', 'kingswoodOak', 'leatherStraps',
  'milkOfThePoppy', 'silk', 'weirwood', 'wildfire',
];

export const MAT_LABELS = {
  blackIron: 'Black Iron',
  copperBar: 'Copper Bar',
  dragonglass: 'Dragonglass',
  goldenheartWood: 'Goldenheart Wood',
  hide: 'Hide',
  ironwood: 'Ironwood',
  kingswoodOak: 'Kingswood Oak',
  leatherStraps: 'Leather Straps',
  milkOfThePoppy: 'Milk of the Poppy',
  silk: 'Silk',
  weirwood: 'Weirwood',
  wildfire: 'Wildfire',
};

export const DEFAULT_INVENTORY = Object.fromEntries(MAT_KEYS.map(k => [k, 0]));

export const RECIPES = {
  1: [
    { name: 'CT Helm', ct: true, mats: { silk: 6, blackIron: 6, copperBar: 6 } },
    { name: 'CT Chestplate', ct: true, mats: { milkOfThePoppy: 6, hide: 6, ironwood: 6 } },
    { name: 'CT Pants', ct: true, mats: { kingswoodOak: 6, wildfire: 6, hide: 6 } },
    { name: 'CT Boots', ct: true, mats: { ironwood: 6, goldenheartWood: 6, wildfire: 6 } },
    { name: 'CT Ring', ct: true, mats: { weirwood: 6, leatherStraps: 6, blackIron: 6 } },
    { name: 'CT Sword', ct: true, mats: { ironwood: 6, weirwood: 6, wildfire: 6 } },
    { name: 'Wooden Bucket', ct: false, mats: { weirwood: 10, kingswoodOak: 10 } },
    { name: 'Leather Vest', ct: false, mats: { hide: 10, leatherStraps: 10 } },
    { name: 'Flax Legwraps', ct: false, mats: { milkOfThePoppy: 10, goldenheartWood: 10 } },
    { name: 'Straw Sandals', ct: false, mats: { leatherStraps: 10, hide: 10 } },
    { name: 'Copper Band', ct: false, mats: { copperBar: 10, blackIron: 10 } },
    { name: 'Dagger', ct: false, mats: { ironwood: 10, kingswoodOak: 10 } },
  ],
  5: [
    { name: 'CT Helm', ct: true, mats: { kingswoodOak: 10, wildfire: 10, hide: 10 } },
    { name: 'CT Chestplate', ct: true, mats: { silk: 10, blackIron: 10, copperBar: 10 } },
    { name: 'CT Pants', ct: true, mats: { wildfire: 10, leatherStraps: 10, blackIron: 10 } },
    { name: 'CT Boots', ct: true, mats: { milkOfThePoppy: 10, hide: 10, ironwood: 10 } },
    { name: 'CT Ring', ct: true, mats: { ironwood: 10, goldenheartWood: 10, wildfire: 10 } },
    { name: 'CT Sword', ct: true, mats: { copperBar: 10, dragonglass: 10, leatherStraps: 10 } },
    { name: 'Wool Bandana', ct: false, mats: { kingswoodOak: 15, milkOfThePoppy: 15 } },
    { name: 'Boiled Leather Shirt', ct: false, mats: { hide: 15, dragonglass: 15 } },
    { name: 'Leather Poleyns', ct: false, mats: { hide: 15, leatherStraps: 15 } },
    { name: 'Leather Booties', ct: false, mats: { hide: 10, silk: 10, weirwood: 10 } },
    { name: 'Bronze Band', ct: false, mats: { copperBar: 15, milkOfThePoppy: 15 } },
    { name: 'Spear', ct: false, mats: { leatherStraps: 15, wildfire: 15 } },
  ],
  10: [
    { name: 'CT Helm', ct: true, mats: { kingswoodOak: 20, wildfire: 20, hide: 20 } },
    { name: 'CT Chestplate', ct: true, mats: { silk: 20, blackIron: 20, copperBar: 20 } },
    { name: 'CT Pants', ct: true, mats: { wildfire: 20, leatherStraps: 20, blackIron: 20 } },
    { name: 'CT Boots', ct: true, mats: { milkOfThePoppy: 20, hide: 20, ironwood: 20 } },
    { name: 'CT Ring', ct: true, mats: { ironwood: 20, goldenheartWood: 20, wildfire: 20 } },
    { name: 'CT Sword', ct: true, mats: { copperBar: 20, dragonglass: 20, leatherStraps: 20 } },
    { name: 'Copper Pot', ct: false, mats: { copperBar: 30, leatherStraps: 30 } },
    { name: 'Straw Hat', ct: false, mats: { silk: 20, leatherStraps: 20, dragonglass: 20 } },
    { name: 'Wool Robe', ct: false, mats: { milkOfThePoppy: 30, hide: 30 } },
    { name: 'Padded Armor', ct: false, mats: { ironwood: 30, silk: 30 } },
    { name: 'Wool Leggings', ct: false, mats: { hide: 30, wildfire: 30 } },
    { name: 'Ragged Shorts', ct: false, mats: { leatherStraps: 30, milkOfThePoppy: 30 } },
    { name: 'Velvet Boots', ct: false, mats: { silk: 30, wildfire: 30 } },
    { name: 'Galoshes', ct: false, mats: { weirwood: 30, ironwood: 30 } },
    { name: 'Pyrite Lament', ct: false, mats: { dragonglass: 30, kingswoodOak: 30 } },
    { name: 'Quartz Ring', ct: false, mats: { dragonglass: 30, weirwood: 30 } },
    { name: 'Mace', ct: false, mats: { weirwood: 30, blackIron: 30 } },
    { name: 'Short Bow', ct: false, mats: { goldenheartWood: 30, silk: 30 } },
  ],
};

export function poorToLegendary(poorMillions) {
  return Math.floor(poorMillions * 1_000_000 / POOR_PER_LEGENDARY);
}

export function legendaryToPoorM(legendary) {
  return (legendary * POOR_PER_LEGENDARY) / 1_000_000;
}

/**
 * Solve via LP: minimize (z_max - z_min) subject to:
 *   sum(x_i) = N per level, remaining_m >= 0, z_max >= rem_m, z_min <= rem_m
 *
 * Returns counts per recipe or null if infeasible.
 */
function solveLP(inv, recipePools, numTemplates) {
  const LEVELS = [1, 5, 10];
  const model = {
    optimize: 'objective',
    opType: 'min',
    constraints: {},
    variables: {},
  };

  // Variable names
  const varNames = {};
  for (const lv of LEVELS) {
    varNames[lv] = recipePools[lv].map((_, i) => `x${lv}_${i}`);
  }

  // Per-level sum = numTemplates (equality: min and max both = N)
  for (const lv of LEVELS) {
    model.constraints[`sumL${lv}`] = { min: numTemplates, max: numTemplates };
  }

  // For each material m:
  //   remaining_m = inv_m - consumed_m
  //   consumed_m <= inv_m              (feasibility)
  //   z_max >= remaining_m             → z_max + consumed_m >= inv_m
  //   z_min <= remaining_m             → z_min + consumed_m <= inv_m
  for (const mat of MAT_KEYS) {
    model.constraints[`zmx_${mat}`] = { min: inv[mat] };  // z_max + consumed >= inv
    model.constraints[`zmn_${mat}`] = { max: inv[mat] };  // z_min + consumed <= inv
  }

  // z_max: objective coefficient +1, appears in all zmx constraints
  const zMaxVar = { objective: 1 };
  for (const mat of MAT_KEYS) zMaxVar[`zmx_${mat}`] = 1;
  model.variables['zMax'] = zMaxVar;

  // z_min: objective coefficient -1, appears in all zmn constraints
  const zMinVar = { objective: -1 };
  for (const mat of MAT_KEYS) zMinVar[`zmn_${mat}`] = 1;
  model.variables['zMin'] = zMinVar;

  // Recipe variables
  for (const lv of LEVELS) {
    const recipes = recipePools[lv];
    for (let i = 0; i < recipes.length; i++) {
      const vname = varNames[lv][i];
      const v = { [`sumL${lv}`]: 1 };

      for (const [mat, qty] of Object.entries(recipes[i].mats)) {
        v[`zmx_${mat}`] = qty;
        v[`zmn_${mat}`] = qty;
      }

      model.variables[vname] = v;
    }
  }

  const result = solver.Solve(model);
  if (!result.feasible) return null;

  // Extract counts
  const counts = {};
  for (const lv of LEVELS) {
    counts[lv] = recipePools[lv].map((_, i) => Math.round(result[varNames[lv][i]] || 0));
    // Fix rounding to ensure exact sum
    const sum = counts[lv].reduce((a, b) => a + b, 0);
    if (sum !== numTemplates) {
      const maxIdx = counts[lv].indexOf(Math.max(...counts[lv]));
      counts[lv][maxIdx] += numTemplates - sum;
    }
  }

  return counts;
}

/**
 * Swap-based refinement for post-LP integer rounding.
 * Optimizes the range (max-min of remaining) by swapping crafts between recipes.
 */
function swapRefine(inv, recipePools, counts, numTemplates) {
  const LEVELS = [1, 5, 10];
  const matIdx = {};
  MAT_KEYS.forEach((m, i) => { matIdx[m] = i; });

  const recMats = {};
  for (const lv of LEVELS) {
    recMats[lv] = recipePools[lv].map(r => {
      const v = new Float64Array(12);
      for (const [mat, qty] of Object.entries(r.mats)) v[matIdx[mat]] = qty;
      return v;
    });
  }

  const invArr = new Float64Array(12);
  MAT_KEYS.forEach((m, i) => { invArr[i] = inv[m]; });

  function computeRem() {
    const rem = new Float64Array(invArr);
    for (const lv of LEVELS) {
      const rc = recMats[lv];
      const ct = counts[lv];
      for (let i = 0; i < ct.length; i++) {
        if (ct[i] === 0) continue;
        for (let m = 0; m < 12; m++) rem[m] -= rc[i][m] * ct[i];
      }
    }
    return rem;
  }

  function rangeScore(rem) {
    let lo = Infinity, hi = -Infinity, penalty = 0;
    for (let m = 0; m < 12; m++) {
      if (rem[m] < 0) penalty += -rem[m] * 1e6;
      if (rem[m] < lo) lo = rem[m];
      if (rem[m] > hi) hi = rem[m];
    }
    return penalty + (hi - lo);
  }

  let rem = computeRem();
  let score = rangeScore(rem);

  const batchSizes = [1];
  for (const b of [Math.round(numTemplates * 0.25), Math.round(numTemplates * 0.1), 50, 20, 10, 5, 2]) {
    if (b > 1 && b < numTemplates && !batchSizes.includes(b)) batchSizes.push(b);
  }
  batchSizes.sort((a, b) => b - a);

  const maxIter = Math.min(5000, Math.max(500, Math.round(50000 / numTemplates)));
  let improved = true;
  let iter = 0;
  while (improved && iter < maxIter) {
    improved = false;
    iter++;
    for (const batch of batchSizes) {
      for (const lv of LEVELS) {
        const rc = recMats[lv];
        const ct = counts[lv];
        const k = ct.length;
        for (let from = 0; from < k; from++) {
          if (ct[from] < batch) continue;
          for (let to = 0; to < k; to++) {
            if (from === to) continue;
            for (let m = 0; m < 12; m++) rem[m] += (rc[from][m] - rc[to][m]) * batch;
            const s = rangeScore(rem);
            if (s < score - 0.001) {
              ct[from] -= batch;
              ct[to] += batch;
              score = s;
              improved = true;
              if (ct[from] < batch) break;
            } else {
              for (let m = 0; m < 12; m++) rem[m] -= (rc[from][m] - rc[to][m]) * batch;
            }
          }
        }
      }
    }
  }

  return rem;
}

/**
 * Main balancer: given material inventory (in M poor) and desired templates,
 * allocate recipes at L1, L5, L10 to balance material drain.
 */
export function balanceMaterials(inventoryPoorM, numTemplates) {
  const LEVELS = [1, 5, 10];

  // Convert inventory to legendary
  const inv = {};
  for (const k of MAT_KEYS) inv[k] = poorToLegendary(inventoryPoorM[k] || 0);

  // Try CT-only L1 first
  let pools = {
    1: RECIPES[1].filter(r => r.ct),
    5: RECIPES[5],
    10: RECIPES[10],
  };

  let counts = solveLP(inv, pools, numTemplates);

  // If CT-only fails, try all L1 recipes
  if (!counts) {
    pools[1] = RECIPES[1];
    counts = solveLP(inv, pools, numTemplates);
  }

  if (!counts) {
    return {
      feasible: false,
      plan: { 1: {}, 5: {}, 10: {} },
      levelSummaries: {
        1: { entries: [], totalCrafts: 0 },
        5: { entries: [], totalCrafts: 0 },
        10: { entries: [], totalCrafts: 0 },
      },
      consumption: Object.fromEntries(MAT_KEYS.map(k => [k, 0])),
      remaining: { ...inv },
      remainingPoorM: Object.fromEntries(MAT_KEYS.map(k => [k, inventoryPoorM[k] || 0])),
      totalLegendary: 0,
      totalPoorM: 0,
    };
  }

  // Refine with swap optimizer
  const rem = swapRefine(inv, pools, counts, numTemplates);

  // Build results
  const consumption = Object.fromEntries(MAT_KEYS.map(k => [k, 0]));
  const remaining = {};
  MAT_KEYS.forEach((k, i) => { remaining[k] = rem[i]; });

  const plan = {};
  for (const lv of LEVELS) {
    plan[lv] = {};
    const recipes = pools[lv];
    for (let i = 0; i < recipes.length; i++) {
      if (counts[lv][i] > 0) {
        plan[lv][recipes[i].name] = counts[lv][i];
        for (const [mat, qty] of Object.entries(recipes[i].mats)) {
          consumption[mat] += qty * counts[lv][i];
        }
      }
    }
  }

  const totalLeg = Object.values(consumption).reduce((a, b) => a + b, 0);
  const remainingPoorM = {};
  for (const k of MAT_KEYS) remainingPoorM[k] = legendaryToPoorM(remaining[k]);

  const levelSummaries = {};
  for (const level of LEVELS) {
    const p = plan[level] || {};
    const entries = Object.entries(p)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
    const totalCrafts = entries.reduce((s, e) => s + e.count, 0);
    levelSummaries[level] = { entries, totalCrafts };
  }

  return {
    feasible: true,
    plan,
    levelSummaries,
    consumption,
    remaining,
    remainingPoorM,
    totalLegendary: totalLeg,
    totalPoorM: legendaryToPoorM(totalLeg),
  };
}

/**
 * Fast feasibility check: can we make N templates without exceeding inventory?
 * Uses a simple LP (no balancing objective) for speed.
 */
function checkFeasible(inv, numTemplates) {
  const LEVELS = [1, 5, 10];
  const pools = {
    1: RECIPES[1],
    5: RECIPES[5],
    10: RECIPES[10],
  };

  const model = {
    optimize: 'dummy',
    opType: 'min',
    constraints: {},
    variables: {},
  };

  for (const lv of LEVELS) {
    model.constraints[`sumL${lv}`] = { min: numTemplates, max: numTemplates };
  }

  for (const mat of MAT_KEYS) {
    model.constraints[`cap_${mat}`] = { max: inv[mat] };
  }

  for (const lv of LEVELS) {
    for (let i = 0; i < pools[lv].length; i++) {
      const v = { [`sumL${lv}`]: 1, dummy: 0 };
      for (const [mat, qty] of Object.entries(pools[lv][i].mats)) {
        v[`cap_${mat}`] = (v[`cap_${mat}`] || 0) + qty;
      }
      model.variables[`x${lv}_${i}`] = v;
    }
  }

  return solver.Solve(model).feasible;
}

/**
 * Binary search for the maximum number of templates that can be crafted.
 */
export function findMaxTemplates(inventoryPoorM) {
  const inv = {};
  for (const k of MAT_KEYS) inv[k] = poorToLegendary(inventoryPoorM[k] || 0);

  const totalLeg = Object.values(inv).reduce((a, b) => a + b, 0);
  let hi = Math.floor(totalLeg / 108);
  let lo = 0;

  if (hi === 0 || !checkFeasible(inv, 1)) return 0;

  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (checkFeasible(inv, mid)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  return lo;
}
