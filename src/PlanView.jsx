import { useState, useMemo, useCallback } from 'react';
import NumInput from './NumInput';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip,
  ResponsiveContainer, Cell,
} from 'recharts';
import {
  CRAFT_LEVELS, QUAL, QUAL_NAMES, QUAL_COLORS, LEVEL_SLOT_OPTIONS,
  computeWeights, fmtMats, matCostUsd, costPerL10,
  analyticalExpected, batchSimulate, simulateFast, simulateSingleLevel, solveMDP, DEFAULT_PER_100_M,
} from './engine';
import { findMaxTemplates, poorToLegendary, MAT_KEYS } from './templates';

const MAT_OPTIONS = [
  { value: 0, label: 'Poor' },
  { value: 1, label: 'Common' },
  { value: 2, label: 'Fine' },
  { value: 3, label: 'Exquisite' },
  { value: 4, label: 'Epic' },
  { value: 5, label: 'Legendary' },
];

const RUN_OPTIONS = [100, 500, 1000, 5000, 10000];

function Tip({ text, children }) {
  return <span className="tip-wrap" title={text}>{children}</span>;
}

export default function PlanView({ numL10, setNumL10, strategy, setStrategy, rates, setRates, inventory }) {
  const [ratesOpen, setRatesOpen] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const [numRuns, setNumRuns] = useState(1000);
  const [mcResults, setMcResults] = useState(null);
  const [mcRunning, setMcRunning] = useState(false);
  const [baseline, setBaseline] = useState(null);

  // Single-level roller state
  const [slLevel, setSlLevel] = useState(35);
  const [slTemplates, setSlTemplates] = useState(50);
  const [slRuns, setSlRuns] = useState(1000);
  const [slResults, setSlResults] = useState(null);
  const [slRunning, setSlRunning] = useState(false);

  // Dry Run state
  const [dryRunResults, setDryRunResults] = useState(null);
  const [dryRunning, setDryRunning] = useState(false);

  // Budget Planner state
  const [budget, setBudget] = useState('');
  const [budgetResults, setBudgetResults] = useState(null);
  const [budgetRunning, setBudgetRunning] = useState(false);

  // A/B Comparison state
  const [compareStrategy, setCompareStrategy] = useState(null);
  const [compareResults, setCompareResults] = useState(null);
  const [compareRunning, setCompareRunning] = useState(false);

  // Event Timer state
  const [eventDeadline, setEventDeadline] = useState('');
  const [eventCurrentL10, setEventCurrentL10] = useState(0);
  const [eventTargetL50, setEventTargetL50] = useState(1);

  // Budget target level
  const [budgetTargetLevel, setBudgetTargetLevel] = useState(50);

  const expected = useMemo(
    () => analyticalExpected(numL10, strategy, rates),
    [numL10, strategy, rates]
  );
  const templateUnitCost = costPerL10(rates);

  // MDP optimal recommendations (recomputes when rates or slots change)
  const mdpOptimal = useMemo(() => {
    const slotOverrides = {};
    for (const lv of CRAFT_LEVELS) {
      slotOverrides[lv] = strategy[lv].mats.length;
    }
    return solveMDP(rates, slotOverrides);
  }, [rates, strategy]);

  const updateLevel = (level, field, value) => {
    const s = { ...strategy };
    s[level] = { ...s[level] };
    if (field === 'matQ') s[level].mats = Array(s[level].mats.length).fill(value);
    else if (field === 'adv') s[level].adv = value ? 0 : null;
    else if (field === 'slots') {
      const q = s[level].mats[0];
      s[level].mats = Array(value).fill(q);
      if (s[level].adv != null && s[level].adv >= value) s[level].adv = null;
    }
    setStrategy(s);
  };

  const updateRate = (key, mVal) => {
    const v = parseFloat(mVal);
    if (v > 0) setRates(r => ({ ...r, [key]: 100 / (v * 1_000_000) }));
  };

  const runMC = useCallback(() => {
    setMcRunning(true);
    setTimeout(() => {
      setMcResults(batchSimulate(numL10, numRuns, strategy, rates));
      setMcRunning(false);
    }, 30);
  }, [numL10, numRuns, strategy, rates]);

  const runSL = useCallback(() => {
    setSlRunning(true);
    setTimeout(() => {
      const { mats, adv } = strategy[slLevel] || { mats: [2, 2, 2, 2], adv: null };
      setSlResults(simulateSingleLevel(slLevel, slTemplates, mats, adv, rates, slRuns));
      setSlRunning(false);
    }, 30);
  }, [slLevel, slTemplates, slRuns, strategy, rates]);

  // Dry Run: use inventory to find max L10s, then simulate end-to-end
  const hasInventory = useMemo(
    () => MAT_KEYS.some(k => (inventory?.[k] || 0) > 0),
    [inventory]
  );
  const inventoryL10s = useMemo(
    () => hasInventory ? findMaxTemplates(inventory) : 0,
    [inventory, hasInventory]
  );

  const runDryRun = useCallback(() => {
    if (inventoryL10s <= 0) return;
    setDryRunning(true);
    setTimeout(() => {
      const mc = batchSimulate(inventoryL10s, 1000, strategy, rates);
      const tmplCost = inventoryL10s * costPerL10(rates);
      setDryRunResults({ ...mc, inventoryL10s, templateCost: tmplCost });
      setDryRunning(false);
    }, 30);
  }, [inventoryL10s, strategy, rates]);

  // Budget Planner — accounts for full chain cost (templates + L15-L50 materials)
  const runBudget = useCallback(() => {
    const usd = parseFloat(budget);
    if (!usd || usd <= 0) return;
    setBudgetRunning(true);
    setTimeout(() => {
      // Binary search for max L10s affordable within budget (including chain costs)
      let lo = 1, hi = 100000, bestN = 1;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const est = analyticalExpected(mid, strategy, rates);
        if (est.totalCost <= usd) {
          bestN = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const affordableL10 = bestN;
      const est = analyticalExpected(affordableL10, strategy, rates);

      // Find the target level's expected output
      const targetLevelData = est.levels.find(l => l.level === budgetTargetLevel);
      const expectedAtTarget = targetLevelData ? targetLevelData.legendaries : est.expectedL50s;

      // Run MC sim for distribution
      const mc = batchSimulate(affordableL10, 1000, strategy, rates);

      // Calculate target-level specific MC stats if not L50
      let targetMcStats = null;
      if (budgetTargetLevel < 50) {
        const targetCounts = [];
        for (let i = 0; i < 1000; i++) {
          const r = simulateFast(affordableL10, strategy, rates);
          // Find legendaries at target level
          const lvResult = r.levelResults[budgetTargetLevel];
          targetCounts.push(lvResult ? lvResult.legendaries : 0);
        }
        const total = targetCounts.reduce((a, b) => a + b, 0);
        const zeroCount = targetCounts.filter(x => x === 0).length;
        // Cost up to target level
        let costToTarget = affordableL10 * costPerL10(rates);
        for (const lv of est.levels) {
          costToTarget += lv.levelCost;
          if (lv.level === budgetTargetLevel) break;
        }
        targetMcStats = {
          meanOut: total / 1000,
          zeroRisk: (zeroCount / 1000) * 100,
          costToTarget,
        };
      }

      setBudgetResults({
        ...mc,
        budget: usd,
        affordableL10,
        totalEstCost: est.totalCost,
        expectedAtTarget,
        targetLevel: budgetTargetLevel,
        targetMcStats,
        confidence: budgetTargetLevel === 50
          ? 100 - mc.zeroL50Pct
          : targetMcStats ? 100 - targetMcStats.zeroRisk : 100 - mc.zeroL50Pct,
      });
      setBudgetRunning(false);
    }, 30);
  }, [budget, strategy, rates, budgetTargetLevel]);

  // A/B Comparison
  const pinComparison = useCallback(() => {
    setCompareStrategy(JSON.parse(JSON.stringify(strategy)));
    setCompareResults(null);
  }, [strategy]);

  const runComparison = useCallback(() => {
    if (!compareStrategy) return;
    setCompareRunning(true);
    setTimeout(() => {
      const runsN = 2000;
      const mcA = batchSimulate(numL10, runsN, strategy, rates);
      const mcB = batchSimulate(numL10, runsN, compareStrategy, rates);
      setCompareResults({
        current: mcA,
        pinned: mcB,
        currentExpected: analyticalExpected(numL10, strategy, rates),
        pinnedExpected: analyticalExpected(numL10, compareStrategy, rates),
      });
      setCompareRunning(false);
    }, 30);
  }, [numL10, strategy, compareStrategy, rates]);

  const applyMDP = useCallback(() => {
    if (!mdpOptimal) return;
    const s = { ...strategy };
    for (const lv of CRAFT_LEVELS) {
      const opt = mdpOptimal[lv];
      if (opt?.mats) {
        s[lv] = { ...s[lv], mats: [...opt.mats] };
      }
    }
    setStrategy(s);
  }, [mdpOptimal, strategy, setStrategy]);

  const per100 = (key) => (100 / rates[key] / 1_000_000);
  const isDefault = (key) => Math.abs(per100(key) - DEFAULT_PER_100_M[key]) < 0.01;

  const pinBaseline = () => setBaseline({ expected: { ...expected } });
  const clearBaseline = () => setBaseline(null);

  const deltaFn = (current, base, fmt, invert) => {
    if (base == null) return null;
    const d = current - base;
    if (Math.abs(d) < 0.001) return null;
    const positive = invert ? d < 0 : d > 0;
    return <span className={`delta ${positive ? 'good' : 'bad'}`}>{d > 0 ? '+' : ''}{fmt(d)}</span>;
  };

  return (
    <div className="plan-analyze">
      {/* ─── LEFT: Strategy + Monte Carlo ─────────────────────── */}
      <div className="plan-panel">
        <div className="panel-title">Strategy</div>

        {/* Cost rates */}
        <div className="panel-section">
          <button className="section-toggle" onClick={() => setRatesOpen(!ratesOpen)}>
            Cost Rates {ratesOpen ? '\u25BE' : '\u25B8'}
            {!ratesOpen && (
              <span className="toggle-preview">
                Basic: {per100('basic').toFixed(1)}M | Adv: {per100('adv').toFixed(1)}M
                {rates.includeSteel && ` | Steel: ${per100('steel').toFixed(1)}M`}
              </span>
            )}
          </button>
          {ratesOpen && (
            <div className="rates-grid">
              <RateInput label="Basic Materials" k="basic" per100={per100} isDefault={isDefault} updateRate={updateRate}
                tip="Basic material units per $100 pack" />
              <RateInput label="Advanced Materials" k="adv" per100={per100} isDefault={isDefault} updateRate={updateRate}
                tip="Advanced material units per $100 pack" />
              <div className="rate-row">
                <label className="rate-check" title="Include steel cost in calculations">
                  <input type="checkbox" checked={rates.includeSteel}
                    onChange={e => setRates(r => ({ ...r, includeSteel: e.target.checked }))} />
                  Include Steel
                </label>
              </div>
              {rates.includeSteel && (
                <RateInput label="Steel" k="steel" per100={per100} isDefault={isDefault} updateRate={updateRate}
                  tip="Steel units per $100 pack" />
              )}
            </div>
          )}
        </div>

        {/* Strategy table */}
        {mdpOptimal && (
          <div className="strat-toolbar">
            <button className="btn-apply-optimal" onClick={applyMDP}
              title="Apply MDP-optimal material qualities to all levels">Apply Optimal Strategy</button>
          </div>
        )}
        <div className="strat-table">
          <div className="strat-header-row">
            <div className="st-lv">Level</div>
            <div className="st-slots"><Tip text="Number of material slots for this level's gear piece">Slots</Tip></div>
            <div className="st-mat">Quality</div>
            <div className="st-adv"><Tip text="Use 1 Advanced material slot">Adv</Tip></div>
            <div className="st-prob">Probability</div>
            <div className="st-cost">$/Craft</div>
            <div className="st-in"><Tip text="Templates entering">In</Tip></div>
            <div className="st-out"><Tip text="Legendaries out">Out</Tip></div>
          </div>
          {expected.levels.map(lv => {
            const slotOptions = LEVEL_SLOT_OPTIONS[lv.level] || [strategy[lv.level].mats.length];
            const currentSlots = strategy[lv.level].mats.length;
            return (
              <div key={lv.level} className="strat-data-row">
                <div className="st-lv"><span className="lv-badge">L{lv.level}</span></div>
                <div className="st-slots">
                  {slotOptions.length > 1 ? (
                    <select value={currentSlots}
                      onChange={e => updateLevel(lv.level, 'slots', +e.target.value)}
                      title="Number of material slots">
                      {slotOptions.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  ) : (
                    <span className="slots-static">{currentSlots}</span>
                  )}
                </div>
                <div className="st-mat">
                  <select value={strategy[lv.level].mats[0]}
                    onChange={e => updateLevel(lv.level, 'matQ', +e.target.value)}>
                    {MAT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  {(() => {
                    const opt = mdpOptimal?.[lv.level];
                    if (!opt?.mats) return null;
                    const optQ = opt.mats[0];
                    const curQ = strategy[lv.level].mats[0];
                    if (optQ === curQ) return <span className="mdp-match" title="Matches optimal">&#10003;</span>;
                    return (
                      <span className="mdp-rec" title={`Optimal: ${MAT_OPTIONS[optQ]?.label} ($${opt.cost.toFixed(2)}/craft, ${(opt.pLeg*100).toFixed(1)}% P(L))`}
                        onClick={() => updateLevel(lv.level, 'matQ', optQ)}>
                        {MAT_OPTIONS[optQ]?.label?.slice(0, 3)}
                      </span>
                    );
                  })()}
                </div>
                <div className="st-adv">
                  <input type="checkbox" checked={strategy[lv.level].adv !== null}
                    onChange={e => updateLevel(lv.level, 'adv', e.target.checked)}
                    title="Use 1 advanced material slot" />
                </div>
                <div className="st-prob">
                  <ProbBar probs={lv.probs} />
                  <span className="pleg-text">{(lv.pLeg * 100).toFixed(1)}%</span>
                </div>
                <div className="st-cost">${lv.cost.toFixed(2)}</div>
                <div className="st-in">{fmtNum(lv.templatesIn)}</div>
                <div className="st-out"><span className="out-leg">{fmtNum(lv.legendaries)}</span></div>
              </div>
            );
          })}
        </div>

        {/* ── Monte Carlo ─────────────────────────────────────── */}
        <div className="analysis-divider">Monte Carlo Simulation</div>

        <div className="analyze-controls">
          <div className="runs-group">
            <span className="runs-label" title="Number of simulation runs">Runs</span>
            <div className="speed-btns">
              {RUN_OPTIONS.map(n => (
                <button key={n} className={`speed-btn${numRuns === n ? ' active' : ''}`}
                  onClick={() => setNumRuns(n)}>
                  {n >= 1000 ? `${n / 1000}k` : n}
                </button>
              ))}
            </div>
          </div>
          <button className="btn-primary" onClick={runMC} disabled={mcRunning}>
            {mcRunning ? 'Running...' : `Run ${numRuns.toLocaleString()}`}
          </button>
        </div>

        {mcResults && !mcRunning && (
          <div className="mc-results">
            <div className="metrics-row">
              <MetricCard gold label="Avg L50s" value={mcResults.meanL50s.toFixed(2)}
                tip="Average Legendary L50s per run" />
              <MetricCard label="Cost / L50"
                value={mcResults.costPerL50 === Infinity ? '--' : `$${mcResults.costPerL50.toFixed(0)}`}
                tip="Total cost / total L50s across all runs" />
              <MetricCard label="0 L50 Runs" value={`${mcResults.zeroL50Pct.toFixed(1)}%`}
                tip="Runs producing zero L50s" />
            </div>

            <div className="section-label">Cost Distribution</div>
            <div className="chart-card">
              <ResponsiveContainer width="100%" height={140}>
                <BarChart data={mcResults.bins} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
                  <XAxis dataKey="lo" tickFormatter={v => `$${Math.round(v)}`}
                    tick={{ fill: '#64748b', fontSize: 9 }} axisLine={{ stroke: '#1e293b' }}
                    tickLine={false} interval="preserveStartEnd" />
                  <YAxis hide />
                  <RTooltip
                    contentStyle={{ background: '#1a1b23', border: '1px solid #2d3748', borderRadius: 6, fontSize: 11, color: '#e2e8f0' }}
                    formatter={(value) => [value, 'Runs']}
                    labelFormatter={(v) => `$${Math.round(v)}`} />
                  <Bar dataKey="count" radius={[2, 2, 0, 0]}>
                    {mcResults.bins.map((_, i) => (
                      <Cell key={i} fill={`rgba(234,179,8,${0.4 + 0.6 * (i / mcResults.bins.length)})`} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="section-label">Percentiles</div>
            <div className="panel-card">
              {[
                ['Min', mcResults.min], ['10th', mcResults.p10],
                ['25th', mcResults.p25], ['Median', mcResults.median],
                ['75th', mcResults.p75], ['90th', mcResults.p90],
                ['Max', mcResults.max],
              ].map(([label, val]) => (
                <div key={label} className={`pct-row${label === 'Median' ? ' highlight' : ''}`}>
                  <span className="pct-label">{label}</span>
                  <span className="pct-val">${val.toFixed(2)}</span>
                  <div className="pct-bar">
                    <div className="pct-fill"
                      style={{ width: `${mcResults.max > 0 ? (val / mcResults.max) * 100 : 0}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="section-label">L50 Yield Distribution</div>
            <div className="chart-card">
              <ResponsiveContainer width="100%" height={Math.max(80, mcResults.l50Distribution.length * 28)}>
                <BarChart data={mcResults.l50Distribution} layout="vertical"
                  margin={{ top: 5, right: 30, bottom: 5, left: 40 }}>
                  <XAxis type="number" tickFormatter={v => `${v}%`}
                    tick={{ fill: '#64748b', fontSize: 9 }} axisLine={{ stroke: '#1e293b' }} tickLine={false} />
                  <YAxis type="category" dataKey="count" tickFormatter={v => `${v} L50s`}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 600 }}
                    axisLine={false} tickLine={false} width={45} />
                  <RTooltip
                    contentStyle={{ background: '#1a1b23', border: '1px solid #2d3748', borderRadius: 6, fontSize: 11, color: '#e2e8f0' }}
                    formatter={(value, name, props) => [`${value.toFixed(1)}% (${props.payload.freq} runs)`, '']} />
                  <Bar dataKey="pct" radius={[0, 4, 4, 0]} fill="#22c55e88" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* ── Single-Level Roller ─────────────────────────────── */}
        <div className="analysis-divider">Single-Level Simulator</div>

        <div className="sl-controls">
          <div className="sl-row">
            <label className="sl-label">
              Level
              <select value={slLevel} onChange={e => { setSlLevel(+e.target.value); setSlResults(null); }}>
                {CRAFT_LEVELS.map(lv => <option key={lv} value={lv}>L{lv}</option>)}
              </select>
            </label>
            <label className="sl-label">
              Templates In
              <NumInput value={slTemplates} min={1} max={100000}
                onChange={v => setSlTemplates(v)} />
            </label>
          </div>
          <div className="sl-row">
            <div className="sl-strat-preview">
              Using: <strong>{fmtMats(strategy[slLevel].mats, strategy[slLevel].adv)}</strong>
              <span className="sl-hint">(from strategy above)</span>
            </div>
          </div>
          <div className="sl-row">
            <div className="runs-group">
              <span className="runs-label">Runs</span>
              <div className="speed-btns">
                {RUN_OPTIONS.map(n => (
                  <button key={n} className={`speed-btn${slRuns === n ? ' active' : ''}`}
                    onClick={() => setSlRuns(n)}>
                    {n >= 1000 ? `${n / 1000}k` : n}
                  </button>
                ))}
              </div>
            </div>
            <button className="btn-primary" onClick={runSL} disabled={slRunning}>
              {slRunning ? 'Running...' : 'Simulate'}
            </button>
          </div>
        </div>

        {slResults && !slRunning && (
          <div className="sl-results">
            <div className="metrics-row">
              <MetricCard gold label="Avg L Out" value={slResults.meanLegs.toFixed(2)}
                tip="Average legendary items out per run" />
              <MetricCard label="P(L) / Roll" value={`${(slResults.probLegendary * 100).toFixed(1)}%`}
                tip="Probability of rolling Legendary on each craft" />
              <MetricCard label="Cost / Run" value={`$${slResults.costPerRun.toFixed(0)}`}
                tip="Material cost for this batch" />
              <MetricCard label="Cost / L" value={slResults.costPerLeg === Infinity ? '--' : `$${slResults.costPerLeg.toFixed(0)}`}
                tip="Cost per Legendary output" />
            </div>

            <div className="sl-combining">
              <span>Direct L: <strong>{slResults.avgDirectLegs.toFixed(1)}</strong></span>
              <span>Combined L (4-for-1): <strong>{slResults.avgCombinedLegs.toFixed(1)}</strong></span>
              <span>Range: {slResults.minLegs}–{slResults.maxLegs}</span>
            </div>

            <div className="section-label">Legendary Output Distribution</div>
            <div className="chart-card">
              <ResponsiveContainer width="100%" height={Math.max(100, Math.min(slResults.legDistribution.length * 24, 300))}>
                <BarChart data={slResults.legDistribution} layout="vertical"
                  margin={{ top: 5, right: 30, bottom: 5, left: 45 }}>
                  <XAxis type="number" tickFormatter={v => `${v}%`}
                    tick={{ fill: '#64748b', fontSize: 9 }} axisLine={{ stroke: '#1e293b' }} tickLine={false} />
                  <YAxis type="category" dataKey="count" tickFormatter={v => `${v} L`}
                    tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 600 }}
                    axisLine={false} tickLine={false} width={40} />
                  <RTooltip
                    contentStyle={{ background: '#1a1b23', border: '1px solid #2d3748', borderRadius: 6, fontSize: 11, color: '#e2e8f0' }}
                    formatter={(value, name, props) => [`${value.toFixed(1)}% (${props.payload.freq} runs)`, '']} />
                  <Bar dataKey="pct" radius={[0, 4, 4, 0]} fill="#3b82f688" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* ─── RIGHT: Analysis ──────────────────────────────────── */}
      <div className="analyze-panel">
        <div className="panel-title">
          Analysis
          <div className="baseline-btns">
            {!baseline ? (
              <button className="btn-small" onClick={pinBaseline}
                title="Snapshot current results as comparison baseline">Pin Baseline</button>
            ) : (
              <button className="btn-small active" onClick={clearBaseline}>Clear Baseline</button>
            )}
          </div>
        </div>

        {/* Key metrics */}
        <div className="metrics-row">
          <MetricCard gold label="Expected L50s"
            value={fmtExp(expected.expectedL50s)}
            delta={deltaFn(expected.expectedL50s, baseline?.expected.expectedL50s, d => fmtExp(d))}
            tip="Estimated Legendary L50s (includes 4-for-1 combining)" />
          <MetricCard label="Cost / L50"
            value={expected.costPerL50 === Infinity ? '--' : `$${expected.costPerL50.toFixed(0)}`}
            delta={deltaFn(expected.costPerL50, baseline?.expected.costPerL50, d => `$${d.toFixed(0)}`, true)}
            tip="Estimated cost per Legendary L50" />
          <MetricCard label="Total Cost"
            value={`$${expected.totalCost.toFixed(0)}`}
            delta={deltaFn(expected.totalCost, baseline?.expected.totalCost, d => `$${d.toFixed(0)}`, true)}
            tip="Total estimated material cost" />
        </div>

        {/* Template Flow */}
        <div className="section-label">Template Flow</div>
        <div className="flow-gauge">
          <FlowRow level={10} count={numL10} maxCount={numL10} />
          {expected.levels.map((lv, i) => {
            const survivalRate = lv.templatesIn > 0 ? (lv.legendaries / lv.templatesIn) * 100 : 0;
            const baseLv = baseline?.expected.levels[i];
            return (
              <FlowRow key={lv.level} level={lv.level} count={lv.legendaries}
                maxCount={numL10} survivalRate={survivalRate} pLeg={lv.pLeg}
                baseCount={baseLv?.legendaries} />
            );
          })}
        </div>

        {/* Funnel */}
        <div className="section-label">Funnel</div>
        <div className="funnel">
          <FunnelRow level={10} count={numL10} maxCount={numL10} />
          {expected.levels.map(lv => (
            <FunnelRow key={lv.level} level={lv.level} count={lv.legendaries} maxCount={numL10} />
          ))}
        </div>

        {/* Cost breakdown (collapsible) */}
        <div className="panel-section">
          <button className="section-toggle" onClick={() => setCostOpen(!costOpen)}>
            Cost Breakdown {costOpen ? '\u25BE' : '\u25B8'}
            {!costOpen && (
              <span className="toggle-preview">Total: ${expected.totalCost.toFixed(0)}</span>
            )}
          </button>
          {costOpen && (
            <div className="cost-breakdown-inner">
              <div className="cb-row">
                <span className="cb-name">Templates (L1-10)</span>
                <span className="cb-crafts">{numL10}</span>
                <span className="cb-cost">${(numL10 * templateUnitCost).toFixed(2)}</span>
                <span className="cb-pct">{((numL10 * templateUnitCost) / expected.totalCost * 100).toFixed(0)}%</span>
              </div>
              {expected.levels.map(lv => (
                <div key={lv.level} className="cb-row">
                  <span className="cb-name">L{lv.level} ({lv.matStr})</span>
                  <span className="cb-crafts">{fmtNum(lv.templatesIn)}</span>
                  <span className="cb-cost">${lv.levelCost.toFixed(2)}</span>
                  <span className="cb-pct">{(lv.levelCost / expected.totalCost * 100).toFixed(0)}%</span>
                </div>
              ))}
              <div className="cb-row cb-total">
                <span className="cb-name">Total</span>
                <span className="cb-crafts"></span>
                <span className="cb-cost">${expected.totalCost.toFixed(2)}</span>
                <span className="cb-pct">100%</span>
              </div>
            </div>
          )}
        </div>

        {/* ── Dry Run ───────────────────────────────────────── */}
        <div className="analysis-divider">Dry Run</div>
        {!hasInventory ? (
          <div className="dr-hint">
            Enter your material inventory in the Templates tab to enable Dry Run.
          </div>
        ) : (
          <>
            <div className="dr-info">
              From your inventory: <strong>{inventoryL10s.toLocaleString()}</strong> L10 templates possible
              <button className="btn-small dr-use-btn" onClick={() => setNumL10(inventoryL10s)}
                title="Set L10 count to match inventory">Use in Plan</button>
            </div>
            <button className="btn-primary dr-btn" onClick={runDryRun} disabled={dryRunning || inventoryL10s <= 0}>
              {dryRunning ? 'Simulating...' : `Dry Run (${inventoryL10s} L10s x 1k runs)`}
            </button>
            {dryRunResults && !dryRunning && (
              <div className="dr-results">
                <div className="metrics-row">
                  <MetricCard gold label="Avg L50s" value={dryRunResults.meanL50s.toFixed(2)}
                    tip="Average Legendary L50s from your inventory" />
                  <MetricCard label="Cost / L50"
                    value={dryRunResults.costPerL50 === Infinity ? '--' : `$${dryRunResults.costPerL50.toFixed(0)}`}
                    tip="Total cost per L50 (templates + materials)" />
                  <MetricCard label="Confidence"
                    value={`${(100 - dryRunResults.zeroL50Pct).toFixed(0)}%`}
                    tip="Chance of getting at least 1 L50" />
                </div>
                <div className="dr-cost-summary">
                  <span>Template cost: <strong>${dryRunResults.templateCost.toFixed(0)}</strong></span>
                  <span>Median total: <strong>${dryRunResults.median.toFixed(0)}</strong></span>
                  <span>90th %ile: <strong>${dryRunResults.p90.toFixed(0)}</strong></span>
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Budget Planner ────────────────────────────────── */}
        <div className="analysis-divider">Budget Planner</div>
        <div className="budget-controls">
          <label className="sl-label">
            Budget
            <div className="budget-input-wrap">
              <span className="budget-dollar">$</span>
              <input type="number" min={1} step={50} value={budget}
                placeholder="500"
                onChange={e => setBudget(e.target.value)} />
            </div>
          </label>
          <label className="sl-label">
            Target
            <select value={budgetTargetLevel}
              onChange={e => { setBudgetTargetLevel(+e.target.value); setBudgetResults(null); }}>
              {[15, 20, 25, 30, 35, 40, 45, 50].map(lv => (
                <option key={lv} value={lv}>L{lv}</option>
              ))}
            </select>
          </label>
          <button className="btn-primary" onClick={runBudget}
            disabled={budgetRunning || !budget || parseFloat(budget) <= 0}>
            {budgetRunning ? 'Running...' : 'Calculate'}
          </button>
        </div>
        {budgetResults && !budgetRunning && (
          <div className="budget-results">
            <div className="dr-info">
              ${budgetResults.budget} buys <strong>{budgetResults.affordableL10.toLocaleString()}</strong> L10 templates
              (total est. cost incl. chain: ${budgetResults.totalEstCost.toFixed(0)})
            </div>
            <div className="metrics-row">
              <MetricCard gold label={`Avg L${budgetResults.targetLevel}s`}
                value={budgetResults.targetLevel === 50
                  ? budgetResults.meanL50s.toFixed(2)
                  : budgetResults.targetMcStats
                    ? budgetResults.targetMcStats.meanOut.toFixed(2)
                    : budgetResults.meanL50s.toFixed(2)}
                tip={`Expected Legendary L${budgetResults.targetLevel}s for this budget`} />
              <MetricCard label="Confidence"
                value={`${budgetResults.confidence.toFixed(0)}%`}
                tip={`Chance of getting at least 1 L${budgetResults.targetLevel}`} />
              <MetricCard label={`Cost / L${budgetResults.targetLevel}`}
                value={(() => {
                  if (budgetResults.targetLevel === 50) {
                    return budgetResults.costPerL50 === Infinity ? '--' : `$${budgetResults.costPerL50.toFixed(0)}`;
                  }
                  const ms = budgetResults.targetMcStats;
                  if (!ms || ms.meanOut === 0) return '--';
                  return `$${(ms.costToTarget / ms.meanOut).toFixed(0)}`;
                })()}
                tip={`Average cost per Legendary L${budgetResults.targetLevel}`} />
            </div>
            {budgetResults.l50Distribution.length > 0 && budgetResults.targetLevel === 50 && (
              <>
                <div className="section-label">L50 Yield</div>
                <div className="chart-card">
                  <ResponsiveContainer width="100%" height={Math.max(60, budgetResults.l50Distribution.length * 26)}>
                    <BarChart data={budgetResults.l50Distribution} layout="vertical"
                      margin={{ top: 5, right: 30, bottom: 5, left: 40 }}>
                      <XAxis type="number" tickFormatter={v => `${v}%`}
                        tick={{ fill: '#64748b', fontSize: 9 }} axisLine={{ stroke: '#1e293b' }} tickLine={false} />
                      <YAxis type="category" dataKey="count" tickFormatter={v => `${v} L50s`}
                        tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 600 }}
                        axisLine={false} tickLine={false} width={45} />
                      <RTooltip
                        contentStyle={{ background: '#1a1b23', border: '1px solid #2d3748', borderRadius: 6, fontSize: 11, color: '#e2e8f0' }}
                        formatter={(value, name, props) => [`${value.toFixed(1)}% (${props.payload.freq} runs)`, '']} />
                      <Bar dataKey="pct" radius={[0, 4, 4, 0]} fill="#a855f788" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── A/B Comparison ────────────────────────────────── */}
        <div className="analysis-divider">Strategy Comparison</div>
        <div className="compare-controls">
          {!compareStrategy ? (
            <button className="btn-small" onClick={pinComparison}
              title="Snapshot current strategy as Strategy B for comparison">
              Pin Current as Strategy B
            </button>
          ) : (
            <>
              <div className="compare-info">
                <span>Strategy B pinned: {CRAFT_LEVELS.map(lv =>
                  `L${lv}:${fmtMats(compareStrategy[lv].mats, compareStrategy[lv].adv)}`
                ).join(' ')}</span>
              </div>
              <div className="compare-btns">
                <button className="btn-primary" onClick={runComparison} disabled={compareRunning}>
                  {compareRunning ? 'Running...' : `Compare (2k runs each)`}
                </button>
                <button className="btn-small" onClick={() => { setCompareStrategy(null); setCompareResults(null); }}>
                  Clear B
                </button>
                <button className="btn-small" onClick={pinComparison}>Re-pin B</button>
              </div>
            </>
          )}
        </div>
        {compareResults && !compareRunning && (
          <div className="compare-results">
            <div className="compare-grid">
              <div className="compare-col">
                <div className="compare-col-header">Strategy A (current)</div>
                <div className="compare-stat">
                  <span className="compare-stat-label">Expected L50s</span>
                  <span className="compare-stat-val gold">{fmtExp(compareResults.currentExpected.expectedL50s)}</span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">MC Avg L50s</span>
                  <span className="compare-stat-val">{compareResults.current.meanL50s.toFixed(2)}</span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">Cost / L50</span>
                  <span className="compare-stat-val">
                    {compareResults.current.costPerL50 === Infinity ? '--' : `$${compareResults.current.costPerL50.toFixed(0)}`}
                  </span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">Median Cost</span>
                  <span className="compare-stat-val">${compareResults.current.median.toFixed(0)}</span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">0 L50 Risk</span>
                  <span className="compare-stat-val">{compareResults.current.zeroL50Pct.toFixed(1)}%</span>
                </div>
              </div>
              <div className="compare-col">
                <div className="compare-col-header">Strategy B (pinned)</div>
                <div className="compare-stat">
                  <span className="compare-stat-label">Expected L50s</span>
                  <span className="compare-stat-val gold">{fmtExp(compareResults.pinnedExpected.expectedL50s)}</span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">MC Avg L50s</span>
                  <span className="compare-stat-val">{compareResults.pinned.meanL50s.toFixed(2)}</span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">Cost / L50</span>
                  <span className="compare-stat-val">
                    {compareResults.pinned.costPerL50 === Infinity ? '--' : `$${compareResults.pinned.costPerL50.toFixed(0)}`}
                  </span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">Median Cost</span>
                  <span className="compare-stat-val">${compareResults.pinned.median.toFixed(0)}</span>
                </div>
                <div className="compare-stat">
                  <span className="compare-stat-label">0 L50 Risk</span>
                  <span className="compare-stat-val">{compareResults.pinned.zeroL50Pct.toFixed(1)}%</span>
                </div>
              </div>
            </div>
            {(() => {
              const aBetter = compareResults.current.costPerL50 < compareResults.pinned.costPerL50;
              const diff = Math.abs(compareResults.current.costPerL50 - compareResults.pinned.costPerL50);
              const winner = aBetter ? 'A' : 'B';
              if (compareResults.current.costPerL50 === Infinity && compareResults.pinned.costPerL50 === Infinity)
                return <div className="compare-verdict">Both strategies failed to produce L50s.</div>;
              if (diff < 1)
                return <div className="compare-verdict">Strategies are roughly equal in cost efficiency.</div>;
              return (
                <div className={`compare-verdict ${aBetter ? 'good' : 'bad'}`}>
                  Strategy {winner} saves ~${diff.toFixed(0)}/L50
                  ({((diff / Math.max(compareResults.current.costPerL50, compareResults.pinned.costPerL50)) * 100).toFixed(0)}% cheaper)
                </div>
              );
            })()}
          </div>
        )}

        {/* ── Event Timer ───────────────────────────────────── */}
        <div className="analysis-divider">Event Timer</div>
        <div className="event-timer">
          <div className="event-row">
            <label className="sl-label">
              Deadline
              <input type="date" value={eventDeadline}
                onChange={e => setEventDeadline(e.target.value)} />
            </label>
            <label className="sl-label">
              Target L50s
              <NumInput value={eventTargetL50} min={1}
                onChange={v => setEventTargetL50(v)} />
            </label>
          </div>
          <div className="event-row">
            <label className="sl-label">
              L10s Ready
              <NumInput value={eventCurrentL10} min={0}
                onChange={v => setEventCurrentL10(v)} />
            </label>
          </div>
          {eventDeadline && (() => {
            const now = new Date();
            const deadline = new Date(eventDeadline + 'T23:59:59');
            const daysLeft = Math.max(0, Math.ceil((deadline - now) / (1000 * 60 * 60 * 24)));
            const neededL10 = (() => {
              if (expected.expectedL50s <= 0) return Infinity;
              return Math.ceil(eventTargetL50 / (expected.expectedL50s / numL10));
            })();
            const deficit = Math.max(0, neededL10 - eventCurrentL10);
            const deficitCost = deficit * costPerL10(rates);
            const perDay = daysLeft > 0 ? deficit / daysLeft : Infinity;
            const onTrack = eventCurrentL10 >= neededL10;
            return (
              <div className="event-summary">
                <div className="event-stat-row">
                  <span>Days remaining</span>
                  <strong className={daysLeft <= 2 ? 'urgent' : ''}>{daysLeft}</strong>
                </div>
                <div className="event-stat-row">
                  <span>L10s needed (est.)</span>
                  <strong>{neededL10 === Infinity ? '--' : neededL10.toLocaleString()}</strong>
                </div>
                <div className="event-stat-row">
                  <span>L10 deficit</span>
                  <strong className={deficit > 0 ? 'urgent' : 'good'}>
                    {deficit === 0 ? 'None' : deficit.toLocaleString()}
                  </strong>
                </div>
                {deficit > 0 && (
                  <>
                    <div className="event-stat-row">
                      <span>Deficit cost</span>
                      <strong>${deficitCost.toFixed(0)}</strong>
                    </div>
                    <div className="event-stat-row">
                      <span>L10s/day needed</span>
                      <strong>{perDay === Infinity ? '--' : perDay.toFixed(1)}</strong>
                    </div>
                  </>
                )}
                <div className={`event-verdict ${onTrack ? 'good' : 'bad'}`}>
                  {onTrack
                    ? 'On track! You have enough templates.'
                    : `Need ${deficit.toLocaleString()} more L10s (~$${deficitCost.toFixed(0)})`}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

/* ── Sub-components ─────────────────────────────────────────────── */

function RateInput({ label, k, per100, isDefault, updateRate, tip }) {
  return (
    <div className="rate-row">
      <label className="rate-label" title={tip}>{label}</label>
      <div className="rate-input-wrap">
        <input type="number" step="0.1" className="rate-input"
          value={per100(k).toFixed(1)}
          onChange={e => updateRate(k, e.target.value)} />
        <span className="rate-unit">M per $100</span>
        {isDefault(k) && <span className="rate-default">default</span>}
      </div>
    </div>
  );
}

function MetricCard({ label, value, gold, subtle, tip, delta }) {
  return (
    <div className={`metric-card${gold ? ' gold' : ''}${subtle ? ' subtle' : ''}`} title={tip}>
      <div className="metric-val">{value}{delta}</div>
      <div className="metric-label">{label}</div>
    </div>
  );
}

function ProbBar({ probs }) {
  return (
    <div className="prob-bar">
      {probs.map((p, q) => p > 0 ? (
        <div key={q} className="prob-seg"
          style={{ width: `${p * 100}%`, backgroundColor: QUAL_COLORS[q] }}
          title={`${QUAL_NAMES[q]}: ${(p * 100).toFixed(1)}%`} />
      ) : null)}
    </div>
  );
}

function FlowRow({ level, count, maxCount, survivalRate, pLeg, baseCount }) {
  const barPct = maxCount > 0 ? Math.max((count / maxCount) * 100, 0.5) : 0;
  const d = baseCount != null ? count - baseCount : null;
  return (
    <div className="flow-row">
      <span className="flow-lv">L{level}</span>
      <div className="flow-bar-wrap">
        <div className="flow-bar" style={{ width: `${barPct}%` }}>
          <span className="flow-count">{fmtNum(count)}</span>
        </div>
      </div>
      <div className="flow-stats">
        {survivalRate != null && (
          <span className="flow-rate" title="Survival rate through this level">{survivalRate.toFixed(0)}%</span>
        )}
        {d != null && Math.abs(d) >= 0.001 && (
          <span className={`delta ${d > 0 ? 'good' : 'bad'}`}>{d > 0 ? '+' : ''}{fmtNum(d)}</span>
        )}
      </div>
    </div>
  );
}

function FunnelRow({ level, count, maxCount }) {
  const pct = maxCount > 0 ? (count / maxCount) * 100 : 0;
  return (
    <div className="funnel-row">
      <span className="funnel-lv">L{level}</span>
      <div className="funnel-bar-wrap">
        <div className="funnel-bar"
          style={{
            width: `${Math.max(pct, 1.5)}%`,
            backgroundColor: QUAL_COLORS[5],
            opacity: Math.max(0.35, pct / 100),
          }}>
          <span className="funnel-count">{fmtNum(count)}</span>
        </div>
      </div>
    </div>
  );
}

function fmtNum(n) {
  if (n >= 1) return Math.round(n).toString();
  if (n >= 0.1) return n.toFixed(1);
  if (n >= 0.01) return n.toFixed(2);
  return n.toFixed(3);
}

function fmtExp(n) {
  if (n >= 10) return Math.round(n).toString();
  if (n >= 1) return n.toFixed(1);
  if (n >= 0.01) return n.toFixed(2);
  return n.toFixed(3);
}
