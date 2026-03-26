import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { batchSimulate, QUAL_COLORS } from './engine';

const RUN_OPTIONS = [100, 500, 1000, 5000, 10000];

export default function AnalyzeView({ numL10, strategy, includeSteel, steelRate }) {
  const [numRuns, setNumRuns] = useState(1000);
  const [results, setResults] = useState(null);
  const [running, setRunning] = useState(false);

  const runAnalysis = () => {
    setRunning(true);
    setTimeout(() => {
      const res = batchSimulate(numL10, numRuns, strategy, steelRate, includeSteel);
      setResults(res);
      setRunning(false);
    }, 30);
  };

  return (
    <div className="analyze-view">
      <div className="analyze-controls">
        <div className="runs-group">
          <span className="runs-label">Simulations</span>
          <div className="runs-btns">
            {RUN_OPTIONS.map(n => (
              <button
                key={n}
                className={`runs-btn${numRuns === n ? ' active' : ''}`}
                onClick={() => setNumRuns(n)}
              >
                {n >= 1000 ? `${n / 1000}k` : n}
              </button>
            ))}
          </div>
        </div>
        <button className="btn-analyze" onClick={runAnalysis} disabled={running}>
          {running ? 'Running...' : `Run ${numRuns.toLocaleString()} Simulations`}
        </button>
      </div>

      <AnimatePresence>
        {results && !running && (
          <motion.div
            className="analyze-results"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
          >
            {/* Key stats */}
            <div className="a-metrics">
              <div className="a-metric gold">
                <div className="a-val">{results.meanL50s.toFixed(2)}</div>
                <div className="a-label">Avg L50s / run</div>
              </div>
              <div className="a-metric">
                <div className="a-val">${results.costPerL50 === Infinity ? '--' : results.costPerL50.toFixed(0)}</div>
                <div className="a-label">Avg Cost / L50</div>
              </div>
              <div className="a-metric">
                <div className="a-val">${results.mean.toFixed(0)}</div>
                <div className="a-label">Mean Cost</div>
              </div>
              <div className="a-metric">
                <div className="a-val">${results.median.toFixed(0)}</div>
                <div className="a-label">Median Cost</div>
              </div>
              <div className="a-metric">
                <div className="a-val">{results.zeroL50Pct.toFixed(1)}%</div>
                <div className="a-label">Runs with 0 L50s</div>
              </div>
            </div>

            {/* Histogram */}
            <div className="section-label">Cost Distribution</div>
            <Histogram bins={results.bins} median={results.median} mean={results.mean} />

            {/* Percentiles */}
            <div className="section-label">Percentiles</div>
            <div className="percentile-table">
              {[
                ['Min', results.min],
                ['10th', results.p10],
                ['25th', results.p25],
                ['Median', results.median],
                ['75th', results.p75],
                ['90th', results.p90],
                ['Max', results.max],
              ].map(([label, val]) => (
                <div key={label} className={`pct-row${label === 'Median' ? ' highlight' : ''}`}>
                  <span className="pct-label">{label}</span>
                  <span className="pct-val">${val.toFixed(2)}</span>
                  <div className="pct-bar">
                    <div
                      className="pct-fill"
                      style={{
                        width: `${results.max > 0 ? (val / results.max) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* L50 yield distribution */}
            <div className="section-label">L50 Yield Distribution</div>
            <div className="yield-dist">
              {results.l50Distribution.map(d => {
                const maxPct = Math.max(...results.l50Distribution.map(x => x.pct));
                return (
                  <div key={d.count} className="yield-row">
                    <span className="yield-count">{d.count} L50s</span>
                    <div className="yield-bar-wrap">
                      <div
                        className="yield-bar"
                        style={{ width: `${(d.pct / maxPct) * 100}%` }}
                      />
                    </div>
                    <span className="yield-pct">{d.pct.toFixed(1)}%</span>
                    <span className="yield-freq">({d.freq})</span>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!results && !running && (
        <div className="analyze-empty">
          Run a batch of simulations to see the statistical distribution of outcomes.
        </div>
      )}
    </div>
  );
}

function Histogram({ bins, median, mean }) {
  const maxCount = Math.max(...bins.map(b => b.count));

  return (
    <div className="histogram">
      <div className="hist-bars">
        {bins.map((bin, i) => (
          <div key={i} className="hist-col">
            <div
              className="hist-bar"
              style={{ height: `${maxCount > 0 ? (bin.count / maxCount) * 100 : 0}%` }}
              title={`$${bin.lo.toFixed(0)} - $${bin.hi.toFixed(0)}: ${bin.count} runs`}
            />
          </div>
        ))}
      </div>
      <div className="hist-axis">
        <span>${bins[0]?.lo.toFixed(0)}</span>
        <span>${bins[Math.floor(bins.length / 2)]?.lo.toFixed(0)}</span>
        <span>${bins[bins.length - 1]?.hi.toFixed(0)}</span>
      </div>
    </div>
  );
}
