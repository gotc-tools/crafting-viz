import { useState, useCallback, useEffect } from 'react';
import { CRAFT_LEVELS, DEFAULT_STRATEGY, DEFAULT_RATES } from './engine';
import { MAT_KEYS } from './templates';
import PlanView from './PlanView';
import TemplateView from './TemplateView';
import NumInput from './NumInput';
import './App.css';

const STRAT_LS_KEY = 'gotc-saved-strategies';
const INV_LS_KEY = 'gotc-template-inventory';

function loadInventory() {
  try {
    const raw = localStorage.getItem(INV_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const inv = {};
      for (const k of MAT_KEYS) inv[k] = typeof parsed[k] === 'number' ? parsed[k] : 0;
      return inv;
    }
  } catch {}
  return Object.fromEntries(MAT_KEYS.map(k => [k, 0]));
}

function loadSavedStrategies() {
  try {
    const raw = localStorage.getItem(STRAT_LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function persistStrategies(list) {
  localStorage.setItem(STRAT_LS_KEY, JSON.stringify(list.slice(0, 20)));
}

function makeDefaultStrategy() {
  const s = {};
  for (const lv of CRAFT_LEVELS) {
    s[lv] = { mats: [...DEFAULT_STRATEGY[lv].mats], adv: DEFAULT_STRATEGY[lv].adv };
  }
  return s;
}

export default function App() {
  const [tab, setTab] = useState('plan');
  const [numL10, setNumL10] = useState(100);
  const [strategy, setStrategy] = useState(makeDefaultStrategy);
  const [rates, setRates] = useState({ ...DEFAULT_RATES });

  // Shared inventory (used by both Templates and Plan tabs)
  const [inventory, setInventory] = useState(loadInventory);
  useEffect(() => {
    localStorage.setItem(INV_LS_KEY, JSON.stringify(inventory));
  }, [inventory]);

  // Saved strategies
  const [savedStrategies, setSavedStrategies] = useState(loadSavedStrategies);
  const [loadedName, setLoadedName] = useState(null);

  const saveStrategy = useCallback((name) => {
    const entry = {
      name,
      savedAt: new Date().toISOString(),
      strategy: JSON.parse(JSON.stringify(strategy)),
      rates: { ...rates },
    };
    setSavedStrategies(prev => {
      const filtered = prev.filter(s => s.name !== name);
      const updated = [entry, ...filtered];
      persistStrategies(updated);
      return updated;
    });
    setLoadedName(name);
  }, [strategy, rates]);

  const handleSave = useCallback(() => {
    if (loadedName) {
      saveStrategy(loadedName);
    } else {
      const name = prompt('Strategy name:');
      if (name?.trim()) saveStrategy(name.trim());
    }
  }, [loadedName, saveStrategy]);

  const handleSaveAs = useCallback(() => {
    const name = prompt('Strategy name:');
    if (name?.trim()) saveStrategy(name.trim());
  }, [saveStrategy]);

  const handleLoad = useCallback((name) => {
    const entry = savedStrategies.find(s => s.name === name);
    if (!entry) return;
    setStrategy(JSON.parse(JSON.stringify(entry.strategy)));
    setRates({ ...entry.rates });
    setLoadedName(name);
  }, [savedStrategies]);

  const handleDelete = useCallback(() => {
    if (!loadedName) return;
    setSavedStrategies(prev => {
      const updated = prev.filter(s => s.name !== loadedName);
      persistStrategies(updated);
      return updated;
    });
    setLoadedName(null);
  }, [loadedName]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>GoT:C Craft Planner</h1>
        <p className="subtitle">Plan your crafting. Save your gold.</p>
      </header>

      <nav className="tab-bar">
        {[
          { id: 'plan', label: 'Plan & Analyze' },
          { id: 'templates', label: 'Templates' },
        ].map(t => (
          <button
            key={t.id}
            className={`tab${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'plan' && (
        <div className="shared-bar">
          <label className="shared-input" title="Number of Legendary Level 10 templates to start with">
            <span>L10 Templates</span>
            <NumInput value={numL10} min={1} max={100000}
              onChange={v => setNumL10(v)} />
          </label>
          <div className="strat-save-group">
            {savedStrategies.length > 0 && (
              <select className="strat-select"
                value={loadedName || ''}
                onChange={e => e.target.value ? handleLoad(e.target.value) : setLoadedName(null)}>
                <option value="">-- Load Strategy --</option>
                {savedStrategies.map(s => (
                  <option key={s.name} value={s.name}>{s.name}</option>
                ))}
              </select>
            )}
            <button className="btn-small" onClick={handleSave} title="Save current strategy">
              Save{loadedName ? '' : ' As'}
            </button>
            {loadedName && (
              <>
                <button className="btn-small" onClick={handleSaveAs} title="Save as new name">Save As</button>
                <button className="btn-small btn-danger" onClick={handleDelete} title="Delete this saved strategy">Del</button>
              </>
            )}
            {loadedName && <span className="strat-loaded-name">{loadedName}</span>}
          </div>
        </div>
      )}

      <main className="view-container">
        {tab === 'plan' && (
          <PlanView
            numL10={numL10}
            setNumL10={setNumL10}
            strategy={strategy}
            setStrategy={setStrategy}
            rates={rates}
            setRates={setRates}
            inventory={inventory}
          />
        )}
        {tab === 'templates' && (
          <TemplateView inventory={inventory} setInventory={setInventory} />
        )}
      </main>
    </div>
  );
}
