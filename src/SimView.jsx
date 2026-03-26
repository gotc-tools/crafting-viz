import { useState, useRef, useCallback, useEffect } from 'react';
import {
  simulate, simulateFast, CRAFT_LEVELS, ALL_LEVELS,
  QUAL_COLORS, QUAL_NAMES,
} from './engine';

const NUM_COLS = ALL_LEVELS.length;

const SPEED_OPTIONS = [
  { label: '0.5x', value: 0.5 },
  { label: '1x', value: 1 },
  { label: '2x', value: 2 },
  { label: '5x', value: 5 },
  { label: 'Instant', value: Infinity },
];

function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export default function SimView({ numL10, strategy, rates }) {
  const canvasRef = useRef(null);
  const [speed, setSpeed] = useState(1);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState(null);
  const [levelInfos, setLevelInfos] = useState({});

  const itemsRef = useRef(new Map());
  const particlesRef = useRef([]);
  const speedRef = useRef(speed);
  const cancelRef = useRef(false);
  const rafRef = useRef(null);
  const activeLevelRef = useRef(null);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });

  speedRef.current = speed;

  const delay = useCallback((ms) => {
    if (speedRef.current === Infinity) return Promise.resolve();
    return new Promise(r => setTimeout(r, ms / speedRef.current));
  }, []);

  const spawnParticles = useCallback((x, y, color, count = 14) => {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 0.02 + Math.random() * 0.05;
      particlesRef.current.push({
        x, y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 1,
        decay: 1.5 + Math.random(),
        size: 2 + Math.random() * 3,
        color,
      });
    }
  }, []);

  // Canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let lastTime = performance.now();

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      sizeRef.current = { w: canvas.width, h: canvas.height, dpr };
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas.parentElement);

    const render = (now) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const { w, h, dpr } = sizeRef.current;
      if (w === 0 || h === 0) {
        rafRef.current = requestAnimationFrame(render);
        return;
      }

      ctx.clearRect(0, 0, w, h);

      // Background
      ctx.fillStyle = '#0a0b12';
      ctx.fillRect(0, 0, w, h);

      // Vignette
      const vig = ctx.createRadialGradient(
        w / 2, h / 2, Math.min(w, h) * 0.25,
        w / 2, h / 2, Math.max(w, h) * 0.7,
      );
      vig.addColorStop(0, 'transparent');
      vig.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      const headerH = 34 * dpr;
      const bodyH = h - headerH;

      // Active level column glow
      const activeLevel = activeLevelRef.current;
      if (activeLevel) {
        const idx = ALL_LEVELS.indexOf(activeLevel);
        const cx = ((idx + 0.5) / NUM_COLS) * w;
        const colW = w / NUM_COLS;
        const glow = ctx.createLinearGradient(cx - colW / 2, 0, cx + colW / 2, 0);
        glow.addColorStop(0, 'transparent');
        glow.addColorStop(0.3, 'rgba(245,158,11,0.03)');
        glow.addColorStop(0.5, 'rgba(245,158,11,0.05)');
        glow.addColorStop(0.7, 'rgba(245,158,11,0.03)');
        glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow;
        ctx.fillRect(cx - colW / 2, headerH, colW, bodyH);
      }

      // Column dividers
      ctx.strokeStyle = 'rgba(30,41,59,0.5)';
      ctx.lineWidth = 1;
      for (let i = 1; i < NUM_COLS; i++) {
        const x = Math.round((i / NUM_COLS) * w) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, headerH);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      // Level labels
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < NUM_COLS; i++) {
        const x = ((i + 0.5) / NUM_COLS) * w;
        const lv = ALL_LEVELS[i];
        const isActive = lv === activeLevel;
        ctx.font = `bold ${(isActive ? 12 : 11) * dpr}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = isActive ? '#f59e0b' : '#3b4252';
        ctx.fillText(`L${lv}`, x, headerH / 2);
      }

      // Separator line
      ctx.strokeStyle = 'rgba(30,41,59,0.8)';
      ctx.beginPath();
      ctx.moveTo(0, headerH);
      ctx.lineTo(w, headerH);
      ctx.stroke();

      // Items
      const items = itemsRef.current;
      const isInstant = speedRef.current === Infinity;
      const lerpRate = isInstant ? 1 : 1 - Math.exp(-14 * dt);

      for (const [, item] of items) {
        item.x += (item.tx - item.x) * lerpRate;
        item.y += (item.ty - item.y) * lerpRate;
        item.opacity += (item.topacity - item.opacity) * lerpRate;
        item.scale += (item.tscale - item.scale) * lerpRate;

        if (item.opacity < 0.01) continue;

        const px = item.x * w;
        const py = headerH + item.y * bodyH;
        const sz = item.size * dpr * item.scale;

        if (sz < 0.3) continue;

        const color = QUAL_COLORS[item.quality];

        // Outer glow
        const glowR = sz * 2.8;
        const glow = ctx.createRadialGradient(px, py, 0, px, py, glowR);
        glow.addColorStop(0, hexToRgba(color, 0.22 * item.opacity));
        glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, glowR, 0, Math.PI * 2);
        ctx.fill();

        // Main orb
        const grad = ctx.createRadialGradient(
          px - sz * 0.2, py - sz * 0.2, 0,
          px, py, sz,
        );
        grad.addColorStop(0, hexToRgba(color, 0.95 * item.opacity));
        grad.addColorStop(0.55, hexToRgba(color, 0.7 * item.opacity));
        grad.addColorStop(1, hexToRgba(color, 0.3 * item.opacity));

        ctx.beginPath();
        ctx.arc(px, py, sz, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // Specular highlight
        if (sz > 2) {
          const specR = sz * 0.4;
          const spec = ctx.createRadialGradient(
            px - sz * 0.22, py - sz * 0.28, 0,
            px - sz * 0.1, py - sz * 0.1, specR,
          );
          spec.addColorStop(0, `rgba(255,255,255,${0.45 * item.opacity})`);
          spec.addColorStop(1, 'transparent');
          ctx.fillStyle = spec;
          ctx.beginPath();
          ctx.arc(px - sz * 0.15, py - sz * 0.18, specR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Particles
      const parts = particlesRef.current;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.life -= p.decay * dt;

        if (p.life <= 0) { parts.splice(i, 1); continue; }

        const px = p.x * w;
        const py = headerH + p.y * bodyH;
        const psz = p.size * dpr * p.life;

        ctx.beginPath();
        ctx.arc(px, py, psz, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(p.color, p.life * 0.7);
        ctx.fill();
      }

      rafRef.current = requestAnimationFrame(render);
    };

    rafRef.current = requestAnimationFrame(render);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      ro.disconnect();
    };
  }, []);

  // Forge (animated)
  const forgeAnimated = useCallback(async () => {
    cancelRef.current = false;
    setRunning(true);
    setSummary(null);
    setLevelInfos({});
    activeLevelRef.current = null;

    const events = simulate(numL10, strategy, rates);
    const items = itemsRef.current;
    items.clear();
    particlesRef.current = [];

    const idMap = {};
    let uid = 0;

    const orbSize = numL10 <= 20 ? 7 : numL10 <= 50 ? 5.5
      : numL10 <= 100 ? 4 : numL10 <= 200 ? 3 : 2;

    const initEv = events.find(e => e.type === 'init');
    const summaryEv = events.find(e => e.type === 'campaign_end');

    const levelBatches = [];
    let batch = null;
    for (const ev of events) {
      if (ev.type === 'level_start') {
        batch = { start: ev, rolls: [], combines: [], wastes: [], end: null };
        levelBatches.push(batch);
      }
      if (batch) {
        if (ev.type === 'roll') batch.rolls.push(ev);
        if (ev.type === 'combine') batch.combines.push(ev);
        if (ev.type === 'waste') batch.wastes.push(ev);
        if (ev.type === 'level_end') batch.end = ev;
      }
    }

    // Init items
    const n = initEv.items.length;
    for (let i = 0; i < n; i++) {
      const it = initEv.items[i];
      const uiId = `u${uid++}`;
      idMap[it.id] = uiId;
      items.set(uiId, {
        x: 0.5 / NUM_COLS, y: (i + 0.5) / n,
        tx: 0.5 / NUM_COLS, ty: (i + 0.5) / n,
        quality: it.quality,
        opacity: 0, topacity: 1,
        scale: 0, tscale: 1,
        size: orbSize,
      });
    }

    await delay(600);
    if (cancelRef.current) { setRunning(false); return; }

    for (const lvl of levelBatches) {
      if (cancelRef.current) break;
      const levelIdx = ALL_LEVELS.indexOf(lvl.start.level);
      activeLevelRef.current = lvl.start.level;

      const rollMap = {};
      for (const roll of lvl.rolls) {
        const uiId = idMap[roll.oldId];
        idMap[roll.newId] = uiId;
        rollMap[uiId] = roll.toQuality;
      }

      // Slide to column
      const colX = (levelIdx + 0.5) / NUM_COLS;
      for (const [, it] of items) it.tx = colX;
      await delay(450);
      if (cancelRef.current) break;

      // Roll qualities
      for (const [id, newQ] of Object.entries(rollMap)) {
        const it = items.get(id);
        if (it) { it.quality = newQ; it.tscale = 1.4; }
      }
      await delay(180);
      for (const [, it] of items) it.tscale = 1;
      await delay(200);
      if (cancelRef.current) break;

      // Combines
      for (const comb of lvl.combines) {
        if (cancelRef.current) break;
        const survId = idMap[comb.survivorId];
        const surv = items.get(survId);
        if (!surv) continue;

        const consumedIds = comb.consumed.map(id => idMap[id]);
        const mergingIds = consumedIds.filter(id => id !== survId);
        idMap[comb.produced.id] = survId;

        for (const mid of mergingIds) {
          const it = items.get(mid);
          if (it) { it.tx = surv.tx; it.ty = surv.ty; it.tscale = 0.2; it.topacity = 0.4; }
        }

        await delay(260);
        if (cancelRef.current) break;

        for (const mid of mergingIds) items.delete(mid);
        spawnParticles(surv.tx, surv.ty, QUAL_COLORS[comb.toQ], 16);
        surv.quality = comb.toQ;
        surv.tscale = 1.6;
        await delay(100);
        surv.tscale = 1;
        await delay(80);
      }

      if (cancelRef.current) break;

      // Waste
      for (const waste of lvl.wastes) {
        const uiId = idMap[waste.itemId];
        const it = items.get(uiId);
        if (it) { it.topacity = 0; it.tscale = 0; }
      }
      await delay(300);
      if (cancelRef.current) break;

      for (const waste of lvl.wastes) items.delete(idMap[waste.itemId]);

      // Compact survivors
      const surviving = [...items.values()];
      surviving.forEach((it, i) => {
        it.ty = (i + 0.5) / Math.max(surviving.length, 1);
      });

      if (lvl.end) {
        setLevelInfos(prev => ({
          ...prev,
          [lvl.start.level]: {
            legendaries: lvl.end.legendaries,
            combinedLegs: lvl.end.combinedLegs,
          },
        }));
      }
      await delay(250);
    }

    activeLevelRef.current = null;
    if (summaryEv && !cancelRef.current) setSummary(summaryEv);
    setRunning(false);
  }, [numL10, strategy, rates, delay, spawnParticles]);

  // Forge (instant)
  const forgeInstant = useCallback(() => {
    cancelRef.current = true;
    setRunning(false);
    setSummary(null);
    setLevelInfos({});
    activeLevelRef.current = null;

    const result = simulateFast(numL10, strategy, rates);
    const items = itemsRef.current;
    items.clear();
    particlesRef.current = [];

    // Show final legendaries in last column that had results
    const finalLevelIdx = ALL_LEVELS.indexOf(result.finalLevel);
    const colX = (finalLevelIdx + 0.5) / NUM_COLS;
    const orbSize = result.finalLegs <= 20 ? 7 : result.finalLegs <= 50 ? 5.5 : 4;

    for (let i = 0; i < result.finalLegs; i++) {
      items.set(`f${i}`, {
        x: colX, y: (i + 0.5) / Math.max(result.finalLegs, 1),
        tx: colX, ty: (i + 0.5) / Math.max(result.finalLegs, 1),
        quality: 5, opacity: 1, topacity: 1,
        scale: 1, tscale: 1, size: orbSize,
      });
    }

    // Populate level infos
    const infos = {};
    for (const [lv, data] of Object.entries(result.levelResults)) {
      infos[+lv] = { legendaries: data.legendaries, combinedLegs: data.combinedLegs };
    }
    setLevelInfos(infos);

    setSummary({
      totalCost: result.totalCost,
      templateCost: result.templateCost,
      materialCost: result.materialCost,
      finalLegs: result.finalLegs,
      finalLevel: result.finalLevel,
    });
  }, [numL10, strategy, rates]);

  const forge = useCallback(() => {
    cancelRef.current = true;
    itemsRef.current.clear();
    particlesRef.current = [];

    if (speedRef.current === Infinity) {
      setTimeout(forgeInstant, 20);
    } else {
      setTimeout(forgeAnimated, 20);
    }
  }, [forgeAnimated, forgeInstant]);

  const stop = useCallback(() => {
    cancelRef.current = true;
    setRunning(false);
  }, []);

  return (
    <div className="sim-view">
      <div className="sim-controls">
        <div className="speed-group">
          <span className="speed-label" title="Control animation playback speed">Speed</span>
          <div className="speed-btns">
            {SPEED_OPTIONS.map(opt => (
              <button
                key={opt.label}
                className={`speed-btn${speed === opt.value ? ' active' : ''}`}
                onClick={() => setSpeed(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        {!running ? (
          <button className="btn-forge" onClick={forge}
            title={`Run a single Monte Carlo simulation with ${numL10} L10 templates`}>
            Forge {numL10} Templates
          </button>
        ) : (
          <button className="btn-stop" onClick={stop}>Stop</button>
        )}
      </div>

      <div className="sim-canvas-wrap">
        <canvas ref={canvasRef} className="sim-canvas" />
        {/* Level result badges */}
        {Object.keys(levelInfos).length > 0 && (
          <div className="sim-level-badges">
            {ALL_LEVELS.map((lv, i) => {
              const info = levelInfos[lv];
              if (!info) return null;
              return (
                <div key={lv} className="sim-badge"
                  style={{ left: `${((i + 0.5) / NUM_COLS) * 100}%` }}>
                  <span className="badge-legs">{info.legendaries}L</span>
                  {info.combinedLegs > 0 && (
                    <span className="badge-comb">+{info.combinedLegs}c</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {summary && (
        <div className="sim-summary">
          <div className="sim-summary-title">Campaign Complete</div>
          <div className="sim-summary-grid">
            <div className="ss-stat">
              <div className="ss-val gold">{summary.finalLegs}</div>
              <div className="ss-label">Legendary L{summary.finalLevel}s</div>
            </div>
            <div className="ss-stat">
              <div className="ss-val">${summary.totalCost.toFixed(2)}</div>
              <div className="ss-label">Total Cost</div>
            </div>
            {summary.finalLegs > 0 && (
              <div className="ss-stat">
                <div className="ss-val gold">
                  ${(summary.totalCost / summary.finalLegs).toFixed(2)}
                </div>
                <div className="ss-label">Cost per L{summary.finalLevel}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {!running && !summary && (
        <div className="sim-empty">
          Configure your strategy in the Plan tab, then hit <strong>Forge</strong> to watch the simulation play out.
        </div>
      )}
    </div>
  );
}
