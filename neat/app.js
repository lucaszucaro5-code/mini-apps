(function () {
  'use strict';

  const STORAGE_KEY = 'sm_neat_v7_1_state';
  const DRAFT_KEY = 'sm_neat_v7_2_today';
  const LOGS_KEY = 'sm_neat_v7_2_logs';
  const DEFAULT_WEIGHT = 72.7;
  const DEFAULT_STREET_SPEED = 5.0;
  const DEFAULT_INCLINE_SPEED = 5.0;
  const DEFAULT_BIKE_SPEED = 20;

  const fmtInt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  const fmtDec = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmtSpeed = (v) => (Number.isInteger(v) ? fmtInt.format(v) : fmtDec.format(v));

  const DEFAULT_SLIDERS = {
    street: 20,
    streetSpeed: 5,
    inclineMin: 35,
    inclineSpeed: 5,
    grade: 6,
    bike: 0,
    bikeSpeed: 20
  };

  const streetEl = document.getElementById('in-street');
  const streetSpeedEl = document.getElementById('in-street-speed');
  const inclineMinEl = document.getElementById('in-incline-min');
  const inclineSpeedEl = document.getElementById('in-incline-speed');
  const gradeEl = document.getElementById('in-grade');
  const bikeEl = document.getElementById('in-bike');
  const bikeSpeedEl = document.getElementById('in-bike-speed');
  const stepBtns = document.querySelectorAll('.step-btn');

  const todayDateEl = document.getElementById('today-date');

  let activeDate = getLocalTodayIso();
  let draft = { date: activeDate, items: [] };
  let logs = {};
  let toastTimer = null;
  let autoSaveTimer = null;
  let autoSavePendingDate = null;

  function getLocalTodayIso(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateDisplay(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '--';
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    return `${days[dt.getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  }

  function formatShortDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '--';
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function parseOptionalNumber(raw) {
    const s = String(raw ?? '').trim().replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
  }

  function showToast(msg, ms = 2800) {
    const el = document.getElementById('neat-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, ms);
  }

  // ==================== FÍSICA NEAT v7.1 ====================
  // Caminata: Looney et al. (2019) — LCDA. EE en W/kg (incluye 1,44 W/kg de pie);
  // única ecuación para calle (G = 0) y cinta (G = inclinación en %).
  // kcal/min = EE * peso * 60/4184.
  function calcWalkRate(weight, speedKmh, gradePct = 0) {
    const S = speedKmh / 3.6;
    const G = gradePct;
    const phi = G === 0 ? 0 : (1 - Math.pow(1.05, 1 - Math.pow(1.1, G + 32)));
    const eeWkg = 1.44 + 1.94 * Math.pow(S, 0.43) + 0.24 * Math.pow(S, 4) + 0.34 * S * G * phi;
    const kcalPerMin = eeWkg * weight * (60 / 4184);
    const restKcalPerMin = (3.5 * weight) / 200;
    const mets = restKcalPerMin > 0 ? kcalPerMin / restKcalPerMin : 0;
    return { kcalPerMin, mets, eeWkg };
  }

  function calcStreetWalkRate(weight, speedKmh) {
    return calcWalkRate(weight, speedKmh, 0);
  }

  function calcMtbBikeRate(weight, speedKmh) {
    // MTB en terreno mixto (ciudad, campo y ruta): Crr=0.008, CdA=0.50 m², bici+equipo=13 kg, transmisión 96% + ecuación ACSM
    const v = speedKmh / 3.6;
    const totalMass = weight + 13.0;
    const pRoll = 0.008 * totalMass * 9.81 * v;
    const pAero = 0.5 * 1.225 * 0.50 * (v * v * v);
    const watts = (pRoll + pAero) / 0.96;
    const kcalPerMin = (7.0 * weight + 10.8 * watts) / 200.0;
    return { watts, kcalPerMin };
  }

  function calcActivityMetrics(type, weight, params) {
    const restKcalPerMin = (3.5 * weight) / 200;
    const target10kKcal = calcWalkRate(weight, 5.0, 0).kcalPerMin * 91;

    if (type === 'street') {
      const minutes = params.minutes || 0;
      const speedKmh = params.speedKmh || DEFAULT_STREET_SPEED;
      const rate = calcStreetWalkRate(weight, speedKmh);
      const kcalGross = minutes * rate.kcalPerMin;
      const kcalNet = Math.max(0, kcalGross - minutes * restKcalPerMin);
      const km = (minutes * speedKmh) / 60;
      const steps = Math.round((kcalGross / target10kKcal) * 10000);
      return {
        type: 'street',
        label: `Calle ${fmtSpeed(speedKmh)} km/h`,
        detail: `${minutes} min · ${fmtDec.format(km)} km`,
        minutes,
        km,
        speedKmh,
        kcalGross,
        kcalNet,
        steps
      };
    }

    if (type === 'incline') {
      const minutes = params.minutes || 0;
      const grade = params.grade || 6;
      const speedKmh = params.speedKmh || DEFAULT_INCLINE_SPEED;
      const rate = calcWalkRate(weight, speedKmh, grade);
      const kcalGross = minutes * rate.kcalPerMin;
      const kcalNet = Math.max(0, kcalGross - minutes * restKcalPerMin);
      const km = (minutes * speedKmh) / 60;
      const steps = Math.round((kcalGross / target10kKcal) * 10000);
      return {
        type: 'incline',
        label: `Cinta ${fmtSpeed(speedKmh)} km/h · ${grade}%`,
        detail: `${minutes} min · ${fmtSpeed(speedKmh)} km/h · ${grade}% · ${fmtDec.format(km)} km`,
        minutes,
        km,
        speedKmh,
        grade,
        kcalGross,
        kcalNet,
        steps
      };
    }

    if (type === 'bike') {
      const minutes = params.minutes || 0;
      const speedKmh = params.speedKmh || DEFAULT_BIKE_SPEED;
      const rate = calcMtbBikeRate(weight, speedKmh);
      const kcalGross = minutes * rate.kcalPerMin;
      const kcalNet = Math.max(0, kcalGross - minutes * restKcalPerMin);
      const km = (minutes * speedKmh) / 60;
      const steps = Math.round((kcalGross / target10kKcal) * 10000);
      return {
        type: 'bike',
        label: `Bici MTB ${fmtSpeed(speedKmh)} km/h`,
        detail: `${minutes} min · ${fmtDec.format(km)} km · ~${fmtInt.format(Math.round(rate.watts))} W`,
        minutes,
        km,
        speedKmh,
        watts: Math.round(rate.watts),
        kcalGross,
        kcalNet,
        steps
      };
    }

    const extraSteps = Math.max(0, Math.round(params.steps || 0));
    const kcalGross = (extraSteps / 10000) * target10kKcal;
    return {
      type: 'extra',
      label: 'Pasos extra / reloj',
      detail: 'Carga directa',
      minutes: 0,
      km: 0,
      kcalGross,
      kcalNet: kcalGross,
      steps: extraSteps
    };
  }

  function clampToInput(el, value, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    const min = parseFloat(el.min);
    const max = parseFloat(el.max);
    const step = parseFloat(el.step);
    const clamped = Math.min(max, Math.max(min, n));
    const snapped = min + Math.round((clamped - min) / step) * step;
    return step < 1 ? Math.round(snapped * 10) / 10 : Math.round(snapped);
  }

  // ==================== PERSISTENCIA LOCAL ====================
  function saveSliderState() {
    const nowIso = new Date().toISOString();
    const state = {
      street: parseFloat(streetEl.value),
      streetSpeed: parseFloat(streetSpeedEl.value),
      inclineMin: parseFloat(inclineMinEl.value),
      inclineSpeed: parseFloat(inclineSpeedEl.value),
      grade: parseFloat(gradeEl.value),
      bike: parseFloat(bikeEl.value),
      bikeSpeed: parseFloat(bikeSpeedEl.value),
      updatedAt: nowIso
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const ts = JSON.parse(localStorage.getItem('forma_meta_timestamps_v1') || '{}');
      ts.neatSliders = nowIso;
      localStorage.setItem('forma_meta_timestamps_v1', JSON.stringify(ts));
    } catch (_) {}
    notifyParentOrStandalone(false);
  }

  function loadSliderState() {
    let saved = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (_) {
      saved = null;
    }

    if (saved && typeof saved === 'object') {
      streetSpeedEl.value = clampToInput(streetSpeedEl, saved.streetSpeed, DEFAULT_STREET_SPEED);
      inclineSpeedEl.value = clampToInput(inclineSpeedEl, saved.inclineSpeed, DEFAULT_INCLINE_SPEED);
      bikeSpeedEl.value = clampToInput(bikeSpeedEl, saved.bikeSpeed, DEFAULT_BIKE_SPEED);
      streetEl.value = clampToInput(streetEl, saved.street, DEFAULT_SLIDERS.street);
      inclineMinEl.value = clampToInput(inclineMinEl, saved.inclineMin, DEFAULT_SLIDERS.inclineMin);
      gradeEl.value = clampToInput(gradeEl, saved.grade, DEFAULT_SLIDERS.grade);
      bikeEl.value = clampToInput(bikeEl, saved.bike, DEFAULT_SLIDERS.bike);
    } else {
      streetEl.value = DEFAULT_SLIDERS.street;
      streetSpeedEl.value = DEFAULT_STREET_SPEED;
      inclineMinEl.value = DEFAULT_SLIDERS.inclineMin;
      inclineSpeedEl.value = DEFAULT_INCLINE_SPEED;
      gradeEl.value = DEFAULT_SLIDERS.grade;
      bikeEl.value = DEFAULT_SLIDERS.bike;
      bikeSpeedEl.value = DEFAULT_BIKE_SPEED;
    }
  }

  function loadLogs() {
    try {
      const raw = localStorage.getItem(LOGS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      logs = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      logs = {};
    }
  }

  function getEffectiveWeightKg() {
    const dates = Object.keys(logs).sort().reverse();
    for (const d of dates) {
      const w = logs[d] && logs[d].weightKg;
      if (Number.isFinite(w) && w > 0) return w;
    }
    return DEFAULT_WEIGHT;
  }

  let standaloneSyncTimer = null;

  function notifyParentOrStandalone(isLogOrDraftChange = true, dateIso = null) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'forma-logs-updated', date: dateIso || null }, location.origin);
        return;
      }
    } catch (_) {}
    if (isLogOrDraftChange) {
      try { localStorage.setItem('forma_cloud_dirty_v1', '1'); } catch (_) {}
    }
    if (standaloneSyncTimer) clearTimeout(standaloneSyncTimer);
    standaloneSyncTimer = setTimeout(() => standaloneCloudSync(true), 1400);
  }

  async function standaloneCloudSync(isPush = false) {
    if (window.parent && window.parent !== window) return;
    if (!navigator.onLine) return;
    let url = '';
    let token = '';
    try {
      url = (localStorage.getItem('forma_sync_url_v1') || '').trim();
      token = (localStorage.getItem('forma_sync_token_v1') || '').trim();
    } catch (_) {}
    if (!url || !token) return;
    try {
      if (isPush) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'cloud_sync',
            token,
            changedDates: [activeDate],
            state: {
              logs,
              neatDraft: draft,
              neatSliders: JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'),
              deletedLogDates: JSON.parse(localStorage.getItem('forma_deleted_logs_v1') || '{}')
            }
          })
        });
        const d = await res.json().catch(() => null);
        if (d && d.ok && d.state) applyCloudSyncState(d.state);
      } else {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'cloud_pull', token })
        });
        const d = await res.json().catch(() => null);
        if (d && d.ok && d.state) applyCloudSyncState(d.state);
      }
    } catch (_) {}
  }

  function applyCloudSyncState(st) {
    if (!st || typeof st !== 'object') return;
    if (st.logs && typeof st.logs === 'object') {
      logs = { ...logs, ...st.logs };
      try { localStorage.setItem(LOGS_KEY, JSON.stringify(logs)); } catch (_) {}
    }
    if (st.neatDraft && st.neatDraft.date === activeDate) {
      const remTs = Date.parse(st.neatDraft.updatedAt || '') || 0;
      const locTs = Date.parse(draft.updatedAt || '') || 0;
      if (remTs > locTs) {
        draft = st.neatDraft;
        try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch (_) {}
      }
    }
    renderToday();
    renderLogs();
  }

  function saveLogs(dateIso = null) {
    try {
      localStorage.setItem(LOGS_KEY, JSON.stringify(logs));
    } catch (_) {}
    notifyParentOrStandalone(true, dateIso);
  }

  function saveDraft(silent = false) {
    if (!silent) {
      draft.updatedAt = new Date().toISOString();
    } else if (draft.updatedAt === undefined) {
      draft.updatedAt = '';
    }
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch (_) {}
    if (!silent) {
      notifyParentOrStandalone(true, null);
    }
  }

  const themeMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  if (themeMq && themeMq.addEventListener) {
    themeMq.addEventListener('change', () => {
      try {
        const rawTheme = localStorage.getItem('forma_theme_v1');
        const cfg = rawTheme ? JSON.parse(rawTheme) : null;
        if (!cfg || cfg.mode === 'auto') applyTheme('auto', cfg && cfg.accent);
      } catch (_) {}
    });
  }

  function applyTheme(mode, accent) {
    const dark = mode === 'dark'
      || (mode === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.accent = accent || 'blue';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#000000' : '#F2F4F8');
  }

  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.type === 'forma-theme-changed') {
      applyTheme(e.data.mode, e.data.accent);
      return;
    }
    if (e.data.type === 'forma-logs-updated' || e.data.type === 'forma-cloud-synced') {
      loadSliderState();
      loadLogs();
      try {
        const rawDraft = localStorage.getItem(DRAFT_KEY);
        const parsedDraft = rawDraft ? JSON.parse(rawDraft) : null;
        if (parsedDraft && parsedDraft.date === activeDate && Array.isArray(parsedDraft.items)) {
          draft = parsedDraft;
        }
      } catch (_) {}
      updateCalc(false);
      renderToday();
      renderLogs();
    }
  });

  function loadInitialDayState() {
    const todayIso = getLocalTodayIso();
    activeDate = todayIso;
    todayDateEl.value = todayIso;

    let savedDraft = null;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) savedDraft = JSON.parse(raw);
    } catch (_) {
      savedDraft = null;
    }

    if (savedDraft && savedDraft.date && Array.isArray(savedDraft.items)) {
      if (savedDraft.date === todayIso) {
        draft = savedDraft;
      } else if (savedDraft.items.length > 0) {
        let deletedMap = {};
        try { deletedMap = JSON.parse(localStorage.getItem('forma_deleted_logs_v1') || '{}'); } catch (_) {}
        const isDeletedOld = !!deletedMap[savedDraft.date];
        const existingOld = logs[savedDraft.date];
        const oldChanged = !existingOld || JSON.stringify(existingOld.items || []) !== JSON.stringify(savedDraft.items);
        if (!isDeletedOld && oldChanged) {
          upsertDailyLog(savedDraft.date, { items: savedDraft.items, mergeExistingItems: false });
        }
        draft = {
          date: todayIso,
          items: logs[todayIso] ? cloneItems(logs[todayIso].items) : []
        };
      } else {
        draft = {
          date: todayIso,
          items: logs[todayIso] ? cloneItems(logs[todayIso].items) : []
        };
      }
    } else {
      draft = {
        date: todayIso,
        items: logs[todayIso] ? cloneItems(logs[todayIso].items) : []
      };
    }

    saveDraft(true);
  }

  function cloneItems(items) {
    return Array.isArray(items) ? items.map((x) => ({ ...x })) : [];
  }

  // ==================== RENDER SIMULADOR ====================
  function applyGoalBadge(el, steps, emptyText) {
    if (steps === 0 && emptyText) {
      el.textContent = emptyText;
      el.style.background = 'var(--surface-dim)';
      el.style.color = 'var(--on-surface-variant)';
      return;
    }
    if (steps >= 10000) {
      el.textContent = 'Meta 10k alcanzada';
      el.style.background = 'var(--positive-container)';
      el.style.color = 'var(--positive)';
    } else if (steps >= 8000) {
      el.textContent = 'Piso 8k alcanzado';
      el.style.background = 'var(--accent-container)';
      el.style.color = 'var(--primary)';
    } else {
      el.textContent = `Faltan ${fmtInt.format(8000 - steps)} para 8k`;
      el.style.background = 'var(--error-container)';
      el.style.color = 'var(--error)';
    }
  }

  function updateCalc(persist = true) {
    const weight = getEffectiveWeightKg();
    const streetMin = parseFloat(streetEl.value);
    const streetSpeed = parseFloat(streetSpeedEl.value);
    const inclineMin = parseFloat(inclineMinEl.value);
    const inclineSpeed = parseFloat(inclineSpeedEl.value);
    const grade = parseFloat(gradeEl.value);
    const bikeMin = parseFloat(bikeEl.value);
    const bikeSpeed = parseFloat(bikeSpeedEl.value);

    const restKcalPerMin = (3.5 * weight) / 200;

    const streetMetrics = calcWalkRate(weight, streetSpeed, 0);
    const streetKcal = streetMin * streetMetrics.kcalPerMin;
    const inclineMetrics = calcWalkRate(weight, inclineSpeed, grade);
    const inclineKcal = inclineMin * inclineMetrics.kcalPerMin;
    const bikeMetrics = calcMtbBikeRate(weight, bikeSpeed);
    const bikeKcal = bikeMin * bikeMetrics.kcalPerMin;

    const totalKcal = streetKcal + inclineKcal + bikeKcal;
    const totalMin = streetMin + inclineMin + bikeMin;
    const netKcal = Math.max(0, totalKcal - (totalMin * restKcalPerMin));

    const target10kKcal = calcWalkRate(weight, 5.0, 0).kcalPerMin * 91;
    const eqSteps = Math.round((totalKcal / target10kKcal) * 10000);
    const totalKm = (streetMin * streetSpeed + inclineMin * inclineSpeed + bikeMin * bikeSpeed) / 60;

    const refWeightEl = document.getElementById('neat-ref-weight');
    if (refWeightEl) refWeightEl.textContent = `Peso de referencia: ${fmtDec.format(weight)} kg`;
    document.getElementById('val-street').textContent = `${streetMin} min`;
    document.getElementById('val-street-speed').textContent = `${fmtSpeed(streetSpeed)} km/h`;
    document.getElementById('leg-street-speed').textContent = fmtSpeed(streetSpeed);
    document.getElementById('hint-street-rate').textContent = `${fmtDec.format(streetMetrics.kcalPerMin)} kcal/min · ${fmtDec.format(streetMetrics.mets)} METs`;
    document.getElementById('val-incline-min').textContent = `${inclineMin} min`;
    document.getElementById('val-incline-speed').textContent = `${fmtSpeed(inclineSpeed)} km/h`;
    document.getElementById('leg-incline-speed').textContent = fmtSpeed(inclineSpeed);
    document.getElementById('hint-incline-rate').textContent = `${fmtDec.format(inclineMetrics.kcalPerMin)} kcal/min · ${fmtDec.format(inclineMetrics.mets)} METs`;
    document.getElementById('val-grade').textContent = `${grade}%`;
    document.getElementById('val-bike').textContent = `${bikeMin} min`;
    document.getElementById('val-bike-speed').textContent = `${fmtSpeed(bikeSpeed)} km/h`;
    document.getElementById('leg-bike-speed').textContent = fmtSpeed(bikeSpeed);
    document.getElementById('hint-bike-rate').textContent = `~${fmtInt.format(Math.round(bikeMetrics.watts))} W · ${fmtDec.format(bikeMetrics.kcalPerMin)} kcal/min`;

    document.getElementById('out-steps').textContent = fmtInt.format(eqSteps);
    document.getElementById('out-kcal').textContent = `${fmtInt.format(totalKcal)} kcal`;
    document.getElementById('out-net').textContent = `Neto extra: ${fmtInt.format(netKcal)} kcal`;
    document.getElementById('out-time').textContent = `${totalMin} min`;
    document.getElementById('out-dist').textContent = `Recorrido: ${fmtDec.format(totalKm)} km`;

    applyGoalBadge(document.getElementById('out-badge'), eqSteps);

    document.getElementById('leg-street').textContent = `${fmtInt.format(streetKcal)} kcal`;
    document.getElementById('leg-incline').textContent = `${fmtInt.format(inclineKcal)} kcal`;
    document.getElementById('leg-bike').textContent = `${fmtInt.format(bikeKcal)} kcal`;

    const segS = document.getElementById('seg-street');
    const segI = document.getElementById('seg-incline');
    const segB = document.getElementById('seg-bike');

    if (totalKcal > 0) {
      const pS = Math.round((streetKcal / totalKcal) * 100);
      const pI = Math.round((inclineKcal / totalKcal) * 100);
      const pB = Math.max(0, 100 - pS - pI);
      segS.style.width = `${pS}%`;
      segS.textContent = pS >= 10 ? `${pS}%` : '';
      segI.style.width = `${pI}%`;
      segI.textContent = pI >= 10 ? `${pI}%` : '';
      segB.style.width = `${pB}%`;
      segB.textContent = pB >= 10 ? `${pB}%` : '';
    } else {
      [segS, segI, segB].forEach((s) => { s.style.width = '0%'; s.textContent = ''; });
    }

    // Actualizar botones "+ Sumar a hoy" por actividad
    const stSteps = Math.round((streetKcal / target10kKcal) * 10000);
    const inSteps = Math.round((inclineKcal / target10kKcal) * 10000);
    const bkSteps = Math.round((bikeKcal / target10kKcal) * 10000);

    const btnStreet = document.getElementById('btn-add-street');
    const btnIncline = document.getElementById('btn-add-incline');
    const btnBike = document.getElementById('btn-add-bike');
    const btnAll = document.getElementById('btn-add-all');

    btnStreet.disabled = streetMin <= 0;
    btnStreet.textContent = streetMin > 0 ? `+ Sumar (+${fmtInt.format(stSteps)})` : '+ Sumar a hoy';

    btnIncline.disabled = inclineMin <= 0;
    btnIncline.textContent = inclineMin > 0 ? `+ Sumar (+${fmtInt.format(inSteps)})` : '+ Sumar a hoy';

    btnBike.disabled = bikeMin <= 0;
    btnBike.textContent = bikeMin > 0 ? `+ Sumar (+${fmtInt.format(bkSteps)})` : '+ Sumar a hoy';

    btnAll.disabled = totalMin <= 0;
    btnAll.textContent = totalMin > 0
      ? `+ Agregar todo a hoy (+${fmtInt.format(eqSteps)})`
      : '+ Agregar todo a hoy';

    if (persist) saveSliderState();
  }

  // ==================== ACUMULADO DEL DÍA ====================
  function summarizeItems(items) {
    return items.reduce((acc, item) => {
      acc.steps += Math.round(Number(item.steps) || 0);
      acc.kcalGross += Number(item.kcalGross) || 0;
      acc.kcalNet += Number(item.kcalNet) || 0;
      acc.minutes += Number(item.minutes) || 0;
      acc.km += Number(item.km) || 0;
      return acc;
    }, { steps: 0, kcalGross: 0, kcalNet: 0, minutes: 0, km: 0 });
  }

  function setSavedBadge(mode) {
    const badge = document.getElementById('today-saved-badge');
    if (!badge) return;
    if (mode === 'saving') {
      badge.style.display = 'inline-block';
      badge.style.background = 'var(--surface-bright)';
      badge.style.color = 'var(--on-surface-variant)';
      badge.textContent = 'Guardando...';
      return;
    }
    if (mode === 'saved') {
      badge.style.display = 'inline-block';
      badge.style.background = 'var(--positive-container)';
      badge.style.color = 'var(--positive)';
      badge.textContent = 'Guardado ✓';
      return;
    }
    badge.style.display = 'none';
  }

  function commitDraftToLog(dateIso = activeDate) {
    if (!dateIso) return;
    const existing = logs[dateIso];
    const items = cloneItems(draft.items);
    if (!items.length) {
      if (!existing) {
        setSavedBadge('hidden');
        return;
      }
      const hasOtherData = Number.isFinite(existing.weightKg)
        || Number.isFinite(existing.waistCm)
        || Number.isFinite(existing.bodyFatPct)
        || !!(existing.note || '');
      if (!hasOtherData) {
        delete logs[dateIso];
        try {
          const delMap = JSON.parse(localStorage.getItem('forma_deleted_logs_v1') || '{}');
          delMap[dateIso] = new Date().toISOString();
          localStorage.setItem('forma_deleted_logs_v1', JSON.stringify(delMap));
        } catch (_) {}
        saveLogs(dateIso);
        renderLogs();
        setSavedBadge('hidden');
        return;
      }
      upsertDailyLog(dateIso, { items: [], mergeExistingItems: false, explicitClearSteps: true });
      renderLogs();
      setSavedBadge('saved');
      return;
    }
    upsertDailyLog(dateIso, { items, mergeExistingItems: false });
    renderLogs();
    setSavedBadge('saved');
  }

  function scheduleAutoSaveToday(dateIso = activeDate) {
    setSavedBadge('saving');
    autoSavePendingDate = dateIso;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      commitDraftToLog(autoSavePendingDate || activeDate);
    }, 600);
  }

  function flushAutoSaveToday() {
    if (autoSaveTimer === null) return;
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
    commitDraftToLog(autoSavePendingDate || activeDate);
  }

  function addActivityToDraft(item) {
    if (!item || item.steps <= 0) return;
    draft.items.push({
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...item
    });
    draft.explicitClear = false;
    saveDraft(false);
    scheduleAutoSaveToday();
    renderToday();
    showToast(`+${fmtInt.format(item.steps)} pasos sumados (${item.label})`);
  }

  function removeActivityFromDraft(itemId) {
    draft.items = draft.items.filter((x) => x.id !== itemId);
    draft.explicitClear = draft.items.length === 0;
    saveDraft(false);
    scheduleAutoSaveToday();
    renderToday();
  }

  function renderToday() {
    const totals = summarizeItems(draft.items);
    document.getElementById('today-steps').textContent = fmtInt.format(totals.steps);
    document.getElementById('today-kcal').textContent =
      `${fmtInt.format(totals.kcalGross)} kcal brutas · ${fmtInt.format(totals.kcalNet)} netas`;
    document.getElementById('today-time-dist').textContent =
      `${Math.round(totals.minutes)} min · ${fmtDec.format(totals.km)} km`;

    const badge = document.getElementById('today-goal-badge');
    applyGoalBadge(badge, totals.steps, 'Sin actividades aún');

    const fill = document.getElementById('today-progress-fill');
    const pct = Math.min(100, Math.round((totals.steps / 10000) * 100));
    fill.style.width = `${pct}%`;
    fill.style.background = totals.steps >= 10000
      ? 'var(--positive)'
      : totals.steps >= 8000
        ? 'var(--primary)'
        : '#d97706';

    const listEl = document.getElementById('today-activities-list');
    if (!draft.items.length) {
      listEl.innerHTML = `<div class="activity-empty">Todavía no sumaste actividades para esta fecha. Elegí una abajo y tocá <strong>+ Sumar a hoy</strong>.</div>`;
    } else {
      listEl.innerHTML = draft.items.map((item) => `
        <div class="activity-item">
          <div class="activity-info">
            <div class="activity-name">${escHtml(item.label)}</div>
            <div class="activity-meta">${escHtml(item.detail)} · ${fmtInt.format(item.kcalGross)} kcal</div>
          </div>
          <div class="activity-right">
            <span class="activity-steps-pill">+${fmtInt.format(item.steps)}</span>
            <button type="button" class="btn-icon-remove" data-remove-id="${escHtml(item.id)}" aria-label="Quitar actividad">×</button>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('button[data-remove-id]').forEach((btn) => {
        btn.addEventListener('click', () => removeActivityFromDraft(btn.dataset.removeId));
      });
    }
  }

  function upsertDailyLog(dateIso, { items, weightKg, waistCm, note, mergeExistingItems = false, explicitClearSteps = false }) {
    const prev = logs[dateIso] || {};
    const finalItems = mergeExistingItems ? cloneItems(prev.items) : cloneItems(items !== undefined ? items : prev.items);
    const totals = summarizeItems(finalItems);

    const resolvedWeight = weightKg !== undefined ? weightKg : (Number.isFinite(prev.weightKg) ? prev.weightKg : null);
    const resolvedWaist = waistCm !== undefined ? waistCm : (Number.isFinite(prev.waistCm) ? prev.waistCm : null);
    const resolvedNote = note !== undefined ? note : (prev.note || '');

    logs[dateIso] = {
      date: dateIso,
      items: finalItems,
      totalSteps: totals.steps,
      totalKcalGross: Math.round(totals.kcalGross),
      totalKcalNet: Math.round(totals.kcalNet),
      totalMinutes: Math.round(totals.minutes),
      totalKm: Math.round(totals.km * 10) / 10,
      weightKg: resolvedWeight,
      waistCm: resolvedWaist,
      bodyFatPct: Number.isFinite(prev.bodyFatPct) ? prev.bodyFatPct : null,
      note: resolvedNote,
      explicitClearSteps: explicitClearSteps === true,
      updatedAt: new Date().toISOString()
    };
    saveLogs(dateIso);
  }

  function renderLogs() {
    const allDates = Object.keys(logs).sort().reverse();
    const sortedDates = allDates.filter((d) => {
      const e = logs[d];
      return e && (e.totalSteps > 0 || (Array.isArray(e.items) && e.items.length > 0));
    });
    document.getElementById('logs-count-badge').textContent = String(sortedDates.length);
    document.getElementById('logs-total-label').textContent =
      sortedDates.length === 1 ? '1 día' : `${sortedDates.length} días`;
    document.getElementById('stat-total-days').textContent = String(sortedDates.length);

    // KPIs de resumen
    const today = new Date();
    const sevenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    const cutoffIso = getLocalTodayIso(sevenDaysAgo);

    const recentWithSteps = sortedDates
      .map((d) => logs[d])
      .filter((e) => e.date >= cutoffIso);

    if (recentWithSteps.length > 0) {
      const avg = Math.round(recentWithSteps.reduce((s, e) => s + e.totalSteps, 0) / recentWithSteps.length);
      const ge8k = recentWithSteps.filter((e) => e.totalSteps >= 8000).length;
      document.getElementById('stat-avg-steps').textContent = fmtInt.format(avg);
      document.getElementById('stat-days-8k').textContent = `${ge8k}/${recentWithSteps.length} días ≥ 8k`;
    } else {
      document.getElementById('stat-avg-steps').textContent = '--';
      document.getElementById('stat-days-8k').textContent = 'Sin días activos';
    }

    const listEl = document.getElementById('logs-list');
    if (!sortedDates.length) {
      listEl.innerHTML = `<div class="activity-empty">Todavía no hay registros. Sumá actividades en <strong>Hoy</strong> y se guardan solas.</div>`;
      return;
    }

    listEl.innerHTML = sortedDates.map((d) => {
      const e = logs[d];
      const hasSteps = e.totalSteps > 0 || (e.items && e.items.length > 0);
      let badgeBg = 'var(--surface-bright)';
      let badgeCol = 'var(--on-surface-variant)';
      let badgeTxt = 'Sin pasos';

      if (hasSteps) {
        if (e.totalSteps >= 10000) {
          badgeBg = 'var(--positive-container)';
          badgeCol = 'var(--positive)';
          badgeTxt = 'Meta 10k';
        } else if (e.totalSteps >= 8000) {
          badgeBg = 'var(--accent-container)';
          badgeCol = 'var(--primary)';
          badgeTxt = 'Piso 8k';
        } else {
          badgeBg = 'var(--error-container)';
          badgeCol = 'var(--error)';
          badgeTxt = '< 8k';
        }
      }

      const chips = [];
      if (hasSteps) {
        chips.push(`<span class="log-chip"><strong>${fmtInt.format(e.totalSteps)}</strong> pasos</span>`);
        chips.push(`<span class="log-chip">${fmtInt.format(e.totalKcalGross)} kcal · ${e.totalMinutes} min · ${fmtDec.format(e.totalKm)} km</span>`);
      }

      const actsHtml = (e.items && e.items.length)
        ? `<div class="log-activities-chips">${e.items.map((it) =>
            `<span class="log-act-chip">${escHtml(it.label)} (${it.minutes > 0 ? `${it.minutes}m` : `+${fmtInt.format(it.steps)}`})</span>`
          ).join('')}</div>`
        : '';

      const noteHtml = e.note ? `<div class="log-note">${escHtml(e.note)}</div>` : '';

      return `
        <div class="log-entry-card">
          <div class="log-entry-top">
            <span class="log-date">${escHtml(formatDateDisplay(e.date))}</span>
            <span class="status-pill" style="background:${badgeBg};color:${badgeCol};">${badgeTxt}</span>
          </div>
          <div class="log-metrics-grid">${chips.join('')}</div>
          ${actsHtml}
          ${noteHtml}
          <div class="log-actions">
            <button type="button" class="btn btn-sm" data-edit-log="${escHtml(e.date)}">Editar en Hoy</button>
            <button type="button" class="btn btn-danger-ghost btn-sm" data-del-log="${escHtml(e.date)}">Eliminar</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('button[data-edit-log]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.editLog;
        switchToDateInToday(d);
        switchMainTab('today');
        showToast(`Editando registro del ${formatShortDate(d)}`);
      });
    });

    listEl.querySelectorAll('button[data-del-log]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.delLog;
        const entry = logs[d] || {};
        const hasOtherData = Number.isFinite(entry.weightKg)
          || Number.isFinite(entry.waistCm)
          || Number.isFinite(entry.bodyFatPct)
          || !!(entry.note || '').trim();
        const question = hasOtherData
          ? `¿Eliminar solo la actividad NEAT del ${formatDateDisplay(d)}? Se conservan peso y medidas.`
          : `¿Eliminar el registro del ${formatDateDisplay(d)}?`;
        if (!window.confirm(question)) return;

        if (hasOtherData) {
          logs[d] = {
            ...entry,
            date: d,
            items: [],
            totalSteps: 0,
            totalKcalGross: 0,
            totalKcalNet: 0,
            totalMinutes: 0,
            totalKm: 0,
            explicitClearSteps: true,
            updatedAt: new Date().toISOString()
          };
          if (d === activeDate) {
            draft.items = [];
            draft.explicitClear = true;
            saveDraft(true);
            renderToday();
          }
          saveLogs(d);
          renderLogs();
          showToast('Actividad NEAT eliminada (medidas conservadas)');
          return;
        }

        delete logs[d];
        try {
          const delMap = JSON.parse(localStorage.getItem('forma_deleted_logs_v1') || '{}');
          delMap[d] = new Date().toISOString();
          localStorage.setItem('forma_deleted_logs_v1', JSON.stringify(delMap));
        } catch (_) {}
        saveLogs(d);
        if (window.parent && window.parent !== window && location.origin && location.origin !== 'null') {
          try { window.parent.postMessage({ type: 'forma-logs-updated', date: d }, location.origin); } catch (_) {}
        }
        if (d === activeDate) {
          draft.items = [];
          saveDraft(true);
          renderToday();
          setSavedBadge('hidden');
        }
        renderLogs();
        showToast(`Registro del ${formatShortDate(d)} eliminado`);
      });
    });
  }

  function switchToDateInToday(dateIso) {
    if (!dateIso) return;
    flushAutoSaveToday();
    activeDate = dateIso;
    todayDateEl.value = dateIso;
    draft = {
      date: dateIso,
      items: logs[dateIso] ? cloneItems(logs[dateIso].items) : []
    };
    saveDraft(true);
    renderToday();
    setSavedBadge(logs[dateIso] ? 'saved' : 'hidden');
  }

  function switchMainTab(tabName) {
    document.querySelectorAll('.main-tab-btn').forEach((btn) => {
      const act = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', act);
      btn.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    document.getElementById('panel-today').classList.toggle('is-active', tabName === 'today');
    document.getElementById('panel-logs').classList.toggle('is-active', tabName === 'logs');
  }

  // ==================== EVENTOS ====================
  document.querySelectorAll('.main-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchMainTab(btn.dataset.tab));
  });

  todayDateEl.addEventListener('change', () => {
    if (!todayDateEl.value) return;
    flushAutoSaveToday();
    switchToDateInToday(todayDateEl.value);
  });

  document.getElementById('btn-add-street').addEventListener('click', () => {
    const w = getEffectiveWeightKg();
    const m = parseFloat(streetEl.value);
    const sp = parseFloat(streetSpeedEl.value);
    if (m <= 0) return;
    addActivityToDraft(calcActivityMetrics('street', w, { minutes: m, speedKmh: sp }));
  });

  document.getElementById('btn-add-incline').addEventListener('click', () => {
    const w = getEffectiveWeightKg();
    const m = parseFloat(inclineMinEl.value);
    const sp = parseFloat(inclineSpeedEl.value);
    const g = parseFloat(gradeEl.value);
    if (m <= 0) return;
    addActivityToDraft(calcActivityMetrics('incline', w, { minutes: m, grade: g, speedKmh: sp }));
  });

  document.getElementById('btn-add-bike').addEventListener('click', () => {
    const w = getEffectiveWeightKg();
    const m = parseFloat(bikeEl.value);
    const sp = parseFloat(bikeSpeedEl.value);
    if (m <= 0) return;
    addActivityToDraft(calcActivityMetrics('bike', w, { minutes: m, speedKmh: sp }));
  });

  document.getElementById('btn-add-all').addEventListener('click', () => {
    const w = getEffectiveWeightKg();
    const st = parseFloat(streetEl.value);
    const stSp = parseFloat(streetSpeedEl.value);
    const inc = parseFloat(inclineMinEl.value);
    const incSp = parseFloat(inclineSpeedEl.value);
    const gr = parseFloat(gradeEl.value);
    const bk = parseFloat(bikeEl.value);
    const sp = parseFloat(bikeSpeedEl.value);
    const added = [];
    if (st > 0) added.push(calcActivityMetrics('street', w, { minutes: st, speedKmh: stSp }));
    if (inc > 0) added.push(calcActivityMetrics('incline', w, { minutes: inc, grade: gr, speedKmh: incSp }));
    if (bk > 0) added.push(calcActivityMetrics('bike', w, { minutes: bk, speedKmh: sp }));
    if (!added.length) return;
    for (const item of added) {
      draft.items.push({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ...item
      });
    }
    const totalAdded = added.reduce((s, x) => s + x.steps, 0);
    draft.explicitClear = false;
    saveDraft(false);
    scheduleAutoSaveToday();
    renderToday();
    renderLogs();
    showToast(`+${fmtInt.format(totalAdded)} pasos agregados a hoy`);
  });

  document.getElementById('btn-add-extra-steps').addEventListener('click', () => {
    const inp = document.getElementById('in-extra-steps');
    const val = Math.round(Number(inp.value));
    if (!Number.isFinite(val) || val <= 0) {
      showToast('Ingresá una cantidad válida de pasos extra.');
      return;
    }
    const w = getEffectiveWeightKg();
    addActivityToDraft(calcActivityMetrics('extra', w, { steps: val }));
    inp.value = '';
  });

  [streetEl, streetSpeedEl, inclineMinEl, inclineSpeedEl, gradeEl, bikeEl, bikeSpeedEl].forEach((el) => {
    el.addEventListener('input', () => updateCalc(true));
  });

  stepBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const dir = Number(btn.dataset.dir);
      const step = parseFloat(input.step);
      const current = parseFloat(input.value);
      input.value = clampToInput(input, current + dir * step, current);
      updateCalc(true);
    });
  });

  // ==================== OFFLINE / SERVICE WORKER ====================
  const offlineText = document.getElementById('offline-text');
  const offlineDot = document.getElementById('offline-dot');
  let swReadyState = false;

  function updateOfflineIndicator() {
    if (!navigator.onLine) {
      offlineText.textContent = 'Offline';
      offlineDot.style.background = '#d97706';
    } else if (swReadyState) {
      offlineText.textContent = 'Offline listo';
      offlineDot.style.background = 'var(--positive)';
    } else {
      offlineText.textContent = 'En línea';
      offlineDot.style.background = 'var(--positive)';
    }
  }

  window.addEventListener('online', updateOfflineIndicator);
  window.addEventListener('offline', updateOfflineIndicator);
  window.addEventListener('pagehide', flushAutoSaveToday);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAutoSaveToday();
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
    navigator.serviceWorker.register('../sw.js', { scope: '../' })
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        swReadyState = true;
        updateOfflineIndicator();
      })
      .catch(() => updateOfflineIndicator());
  } else {
    updateOfflineIndicator();
  }

  // ==================== INICIALIZACIÓN ====================
  loadSliderState();
  loadLogs();
  loadInitialDayState();
  updateCalc(false);
  renderToday();
  renderLogs();
  setSavedBadge(logs[activeDate] ? 'saved' : 'hidden');
  if (window.parent === window) {
    setTimeout(() => standaloneCloudSync(false), 350);
  }
})();
