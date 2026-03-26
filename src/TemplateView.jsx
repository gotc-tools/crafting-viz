import { useState, useMemo } from 'react';
import NumInput from './NumInput';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  MAT_KEYS, MAT_LABELS, RECIPES, POOR_PER_LEGENDARY,
  balanceMaterials, findMaxTemplates, poorToLegendary, legendaryToPoorM,
} from './templates';

export default function TemplateView({ inventory, setInventory }) {
  const [numTemplates, setNumTemplates] = useState(100);
  const [result, setResult] = useState(null);
  const [computing, setComputing] = useState(false);

  const setMat = (key, val) => {
    setInventory(inv => ({ ...inv, [key]: Math.max(0, parseFloat(val) || 0) }));
  };

  const setAllMats = (val) => {
    const v = Math.max(0, parseFloat(val) || 0);
    setInventory(Object.fromEntries(MAT_KEYS.map(k => [k, v])));
  };

  const clearAll = () => {
    setInventory(Object.fromEntries(MAT_KEYS.map(k => [k, 0])));
    setResult(null);
  };

  const calculate = () => {
    setComputing(true);
    setResult(null);
    setTimeout(() => {
      setResult(balanceMaterials(inventory, numTemplates));
      setComputing(false);
    }, 0);
  };

  const handleMax = () => {
    setComputing(true);
    setResult(null);
    setTimeout(() => {
      const max = findMaxTemplates(inventory);
      if (max > 0) {
        setNumTemplates(max);
        setResult(balanceMaterials(inventory, max));
      }
      setComputing(false);
    }, 0);
  };

  const legendaryAvail = useMemo(() => {
    const entries = MAT_KEYS.map(k => ({
      key: k,
      label: MAT_LABELS[k],
      poorM: inventory[k],
      legendary: poorToLegendary(inventory[k]),
    }));
    const total = entries.reduce((s, e) => s + e.legendary, 0);
    return { entries, total };
  }, [inventory]);

  const perTemplate = 108;
  const theoreticalMax = Math.floor(legendaryAvail.total / perTemplate);

  return (
    <div className="template-view">
      <div className="tmpl-layout">
        {/* Left: Inventory inputs */}
        <div className="tmpl-panel">
          <div className="tmpl-section-title">Material Inventory</div>
          <p className="tmpl-hint">
            Enter materials in millions of Poor quality.
            1 Legendary = {POOR_PER_LEGENDARY.toLocaleString()} Poor (4 per tier, 5 tiers).
            Values are saved automatically.
          </p>

          <div className="tmpl-toolbar">
            <label className="tmpl-set-all-label" title="Set all materials to the same value">
              Set all:
              <input type="number" step="0.1" min="0" placeholder="M"
                onChange={e => setAllMats(e.target.value)} />
              <span className="rate-unit">M</span>
            </label>
            <button className="btn-small" onClick={clearAll}>Clear All</button>
          </div>

          <div className="mat-grid">
            {MAT_KEYS.map(k => (
              <div key={k} className="mat-input-row">
                <label className="mat-label">{MAT_LABELS[k]}</label>
                <div className="mat-input-wrap">
                  <input type="number" step="0.1" min="0" className="mat-input"
                    value={inventory[k] || ''}
                    placeholder="0"
                    onChange={e => setMat(k, e.target.value)} />
                  <span className="rate-unit">M</span>
                </div>
                <span className="mat-leg-count" title="Legendary units available">
                  {poorToLegendary(inventory[k]).toLocaleString()} L
                </span>
              </div>
            ))}
          </div>

          <div className="tmpl-total-row">
            <span>Total Legendary Available</span>
            <strong>{legendaryAvail.total.toLocaleString()}</strong>
          </div>
          <div className="tmpl-total-row subtle">
            <span>Theoretical Max Templates</span>
            <span title="Based on 108 legendary per template (CT L1)">{theoreticalMax.toLocaleString()}</span>
          </div>

          <div className="tmpl-desired">
            <label>
              <span>Templates Desired</span>
              <NumInput value={numTemplates} min={1} max={100000}
                onChange={v => setNumTemplates(v)} />
            </label>
            <button className="btn-primary" onClick={calculate} disabled={computing}>
              {computing ? 'Computing…' : 'Calculate Plan'}
            </button>
            <button className="btn-small" onClick={handleMax} disabled={computing}
              title="Find the maximum number of L10 templates you can make">MAX</button>
          </div>
        </div>

        {/* Right: Results */}
        <div className="tmpl-panel">
          {computing && (
            <div className="tmpl-empty">Computing optimal plan…</div>
          )}

          {!computing && !result && (
            <div className="tmpl-empty">
              Enter your material inventory and desired template count, then hit Calculate.
            </div>
          )}

          {result && !result.feasible && (
            <div className="tmpl-warning">
              Not enough materials for {numTemplates} templates.
              Try reducing the count or adding more materials.
            </div>
          )}

          {result && result.feasible && (
            <>
              <div className="tmpl-section-title">Crafting Plan</div>

              {[1, 5, 10].map(level => {
                const summary = result.levelSummaries[level];
                if (!summary || summary.entries.length === 0) return null;
                return (
                  <div key={level} className="tmpl-level-card">
                    <div className="tmpl-level-header">
                      <span className="tmpl-level-badge">Level {level}</span>
                      <span className="tmpl-level-count">{summary.totalCrafts} crafts</span>
                    </div>
                    <div className="tmpl-recipe-list">
                      {summary.entries.map(({ name, count }) => {
                        const recipe = RECIPES[level].find(r => r.name === name);
                        const matStr = recipe
                          ? Object.entries(recipe.mats).map(([m, q]) => `${q} ${MAT_LABELS[m]}`).join(', ')
                          : '';
                        return (
                          <div key={name} className="tmpl-recipe-row">
                            <span className="tmpl-recipe-name">
                              {name}
                              {recipe?.ct && <span className="tmpl-ct-badge">CT</span>}
                            </span>
                            <span className="tmpl-recipe-count">x{count}</span>
                            <span className="tmpl-recipe-mats">{matStr}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Material consumption chart */}
              <div className="tmpl-section-title">Material Consumption</div>
              <div className="chart-card">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart
                    data={MAT_KEYS.map(k => ({
                      name: MAT_LABELS[k],
                      consumed: legendaryToPoorM(result.consumption[k]),
                      remaining: result.remainingPoorM[k],
                    }))}
                    margin={{ top: 5, right: 5, bottom: 60, left: 10 }}
                  >
                    <XAxis dataKey="name"
                      tick={{ fill: '#94a3b8', fontSize: 9 }}
                      axisLine={{ stroke: '#1e293b' }}
                      tickLine={false} angle={-45} textAnchor="end" interval={0} />
                    <YAxis tick={{ fill: '#64748b', fontSize: 10 }}
                      axisLine={{ stroke: '#1e293b' }} tickLine={false}
                      tickFormatter={v => `${v.toFixed(1)}M`} />
                    <RTooltip
                      contentStyle={{ background: '#1a1b23', border: '1px solid #2d3748', borderRadius: 6, fontSize: 12, color: '#e2e8f0' }}
                      formatter={(value, name) => [`${value.toFixed(2)}M Poor`, name === 'consumed' ? 'Consumed' : 'Remaining']} />
                    <Bar dataKey="consumed" stackId="a" fill="#ef4444aa" name="consumed" />
                    <Bar dataKey="remaining" stackId="a" fill="#22c55e44" name="remaining" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Remaining balance */}
              <div className="tmpl-section-title">Remaining Balance</div>
              <div className="tmpl-balance-grid">
                {MAT_KEYS.map(k => {
                  const orig = inventory[k];
                  const rem = result.remainingPoorM[k];
                  const pct = orig > 0 ? (rem / orig) * 100 : 0;
                  return (
                    <div key={k} className="tmpl-balance-row">
                      <span className="tmpl-bal-label">{MAT_LABELS[k]}</span>
                      <div className="tmpl-bal-bar-wrap">
                        <div className="tmpl-bal-bar" style={{ width: `${Math.max(pct, 0.5)}%` }} />
                      </div>
                      <span className="tmpl-bal-val">{rem.toFixed(1)}M</span>
                    </div>
                  );
                })}
              </div>

              <div className="tmpl-total-row">
                <span>Total Materials Used</span>
                <strong>{result.totalPoorM.toFixed(1)}M Poor ({result.totalLegendary.toLocaleString()} Legendary)</strong>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
