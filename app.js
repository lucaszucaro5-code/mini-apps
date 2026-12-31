(function () {
  'use strict';

  // ==================== STORAGE KEYS ====================
  const KEYS = {
    logs: 'sm_neat_v7_2_logs',
    neatDraft: 'sm_neat_v7_2_today',
    neatSliders: 'sm_neat_v7_1_state',
    gymState: 'sm_gym_state_v1',
    gymHistory: 'sm_gym_history_v1',
    gymSync: 'sm_gym_sheets_sync_v1',
    seededFlag: 'forma_hist_seeded_v1',
    syncUrl: 'forma_sync_url_v1',
    syncToken: 'forma_sync_token_v1',
    syncQueue: 'forma_sync_queue_v1',
    cloudDirty: 'forma_cloud_dirty_v1',
    deletedLogs: 'forma_deleted_logs_v1',
    metaTs: 'forma_meta_timestamps_v1',
    lastSync: 'forma_last_sync_v1',
    lastSyncError: 'forma_last_sync_error_v1',
    chartRange: 'forma_home_chart_range_v1',
    factors: 'forma_cooking_factors_v1',
    customEq: 'forma_custom_equivalences_v1',
    mealExtras: 'forma_meals_extras_v1',
    mealsCalcState: 'forma_meals_calc_v1'
  };

  const DEFAULT_SYNC_URL = '';
  const APP_VERSION = 'v46';
  const THEME_KEY = 'forma_theme_v1';
  const THEME_ACCENTS = ['blue', 'green', 'indigo', 'graphite'];

  // Forma Cloud (Supabase) — login y REST
  const SUPABASE_URL = 'https://eklxzvtujvisvjtblohf.supabase.co';
  const SUPABASE_PUB = 'sb_publishable_03Yk50XAz5ydyK5aBjwTSA_w5xtzSMP';
  const SUPA_SESSION_KEY = 'forma_supabase_session_v1';
  const SUPA_REFRESH_LOCK_KEY = 'forma_supa_refresh_lock_v1';
  let supaRefreshPromise = null;
  let PLAN_VERSION = (function () {
    try { return localStorage.getItem('forma_plan_version_v1') || ''; } catch (_) { return ''; }
  })();

  function getSupaSession() {
    try { return JSON.parse(localStorage.getItem(SUPA_SESSION_KEY) || 'null'); } catch (_) { return null; }
  }

  function supaLoggedIn() {
    const s = getSupaSession();
    // Con refresh_token alcanza: el primer supaFetch refresca antes de usar el access_token.
    return !!(s && (s.access_token || s.refresh_token));
  }

  function supaLogout() {
    try { localStorage.removeItem(SUPA_SESSION_KEY); } catch (_) {}
  }

  async function refreshSupaSessionSingleFlight() {
    if (supaRefreshPromise) return supaRefreshPromise;
    supaRefreshPromise = (async () => {
      const doRefresh = async () => {
        const current = getSupaSession();
        if (!current || !current.refresh_token) return null;
        if (current.access_token && current.expires_at && Date.now() < current.expires_at) {
          return current;
        }
        try {
          const r = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
            method: 'POST',
            headers: { apikey: SUPABASE_PUB, 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: current.refresh_token })
          });
          const d = await r.json();
          if (r.ok && d.access_token) {
            const next = Object.assign({}, current, {
              access_token: d.access_token,
              refresh_token: d.refresh_token || current.refresh_token,
              expires_at: Date.now() + ((d.expires_in || 3600) * 1000)
            });
            try { localStorage.setItem(SUPA_SESSION_KEY, JSON.stringify(next)); } catch (_) {}
            return next;
          }
          try { localStorage.removeItem(SUPA_SESSION_KEY); } catch (_) {}
          return null;
        } catch (_) {
          // Ante fallo de red, no devolver un access_token vencido.
          const latest = getSupaSession();
          return (latest && latest.access_token && (!latest.expires_at || Date.now() < latest.expires_at)) ? latest : null;
        }
      };

      if (navigator.locks && typeof navigator.locks.request === 'function') {
        return navigator.locks.request(SUPA_REFRESH_LOCK_KEY, doRefresh);
      }
      const lockRaw = Number(String(localStorage.getItem(SUPA_REFRESH_LOCK_KEY) || '0').split(':')[0]);
      if (lockRaw && Date.now() - lockRaw < 8000) {
        for (let i = 0; i < 6; i++) {
          await new Promise((r) => setTimeout(r, 250));
          const fresh = getSupaSession();
          if (!fresh) return null;
          if (fresh.access_token && (!fresh.expires_at || Date.now() < fresh.expires_at)) return fresh;
          if (!localStorage.getItem(SUPA_REFRESH_LOCK_KEY)) break;
        }
      }
      const ownerToken = String(Date.now()) + ':' + Math.random().toString(36).slice(2, 7);
      try { localStorage.setItem(SUPA_REFRESH_LOCK_KEY, ownerToken); } catch (_) {}
      try {
        return await doRefresh();
      } finally {
        try {
          if (localStorage.getItem(SUPA_REFRESH_LOCK_KEY) === ownerToken) {
            localStorage.removeItem(SUPA_REFRESH_LOCK_KEY);
          }
        } catch (_) {}
      }
    })();
    try {
      return await supaRefreshPromise;
    } finally {
      supaRefreshPromise = null;
    }
  }

  async function supaFetch(path, options = {}) {
    let s = getSupaSession();
    if (s && s.refresh_token && (!s.access_token || (s.expires_at && Date.now() >= s.expires_at))) {
      s = await refreshSupaSessionSingleFlight();
      if (!s || !s.access_token) {
        return { ok: false, status: 401, data: null };
      }
    }
    const headers = Object.assign({ apikey: SUPABASE_PUB, 'Content-Type': 'application/json' }, options.headers || {});
    if (s && s.access_token) headers.Authorization = 'Bearer ' + s.access_token;
    const res = await fetch(SUPABASE_URL + path, Object.assign({}, options, { headers }));
    let data = null;
    try { data = await res.json(); } catch (_) {}
    return { ok: res.ok, status: res.status, data };
  }

  function saveSupaSession(s) {
    try { localStorage.setItem(SUPA_SESSION_KEY, JSON.stringify(s)); } catch (_) {}
  }

  function openLoginSheet() {
    const view = document.getElementById('settings-view');
    if (!view) return;
    updateSyncStatusUI();
    view.classList.add('is-open');
    document.documentElement.classList.add('is-settings-open');
    document.body.classList.add('is-settings-open');
  }

  async function supaLogin(email, password) {
    try {
      const res = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: SUPABASE_PUB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, password: password })
      });
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        showToast(data.msg || data.error_description || 'Credenciales incorrectas');
        return false;
      }
      saveSupaSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token || null,
        expires_at: Date.now() + ((data.expires_in || 3600) * 1000),
        email: email
      });
      updateSyncStatusUI();
      syncWithSupabase(true);
      showToast('Cuenta conectada · sincronizando');
      return true;
    } catch (_) {
      showToast('Sin conexión para entrar');
      return false;
    }
  }

  // Constantes Protocolo Sistema Maestro (valores por defecto; el plan oficial llega de Forma Cloud)
  const PROTOCOL = {
    startWeightKg: 76.5,
    startWaistCm: 93.0,
    goalWeightKg: 70.7,
    goalWaistCm: 83.5,
    anchorDate: '2026-09-21',
    baseKcal: 2316,
    tdeeKcal: 2860,
    dailyDeficit: -544,
    weeklyDeficitTarget: -3808,
    baseProtG: 156.4
  };

  const fmtInt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  const fmtDec1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmtDec2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Datos reales se cargan vía sync privado con clave o importación local (no expuestos en el repo público)
  const SEED_PESAJES = [];

  // ==================== DATOS NUTRICIÓN ====================
  const QUOTA_PRESETS = [
    { id: 'papa_pollo', label: 'Papa Pollo (330g)', grams: 330, dir: 'raw_to_cooked', factorId: 'papa_horno' },
    { id: 'papa_carne', label: 'Papa Carne (245g)', grams: 245, dir: 'raw_to_cooked', factorId: 'papa_horno' },
    { id: 'batata_pollo', label: 'Batata Pollo (300g)', grams: 300, dir: 'raw_to_cooked', factorId: 'batata_horno' },
    { id: 'calabaza_pollo', label: 'Calabaza (550g)', grams: 550, dir: 'raw_to_cooked', factorId: 'calabaza_horno' },
    { id: 'arroz_alm', label: 'Arroz Alm. (80g)', grams: 80, dir: 'raw_to_cooked', factorId: 'arroz_blanco' },
    { id: 'pollo_alm', label: 'Pollo Alm. (80g coc.)', grams: 80, dir: 'cooked_to_raw', factorId: 'pollo_pechuga' },
    { id: 'pollo_cena', label: 'Pollo Cena (100g coc.)', grams: 100, dir: 'cooked_to_raw', factorId: 'pollo_pechuga' },
    { id: 'carne_cena', label: 'Carne Cena (200g cruda)', grams: 200, dir: 'raw_to_cooked', factorId: 'carne_magra' },
    { id: 'custom', label: 'Cuota libre', grams: 150, dir: 'raw_to_cooked', factorId: 'papa_hervida_trozos' }
  ];

  const DEFAULT_FACTORS = [
    { id: 'papa_horno', name: 'Papa al horno / Airfryer', factor: 0.72, note: 'Merma ~28% por evaporación' },
    { id: 'papa_hervida_trozos', name: 'Papa hervida en trozos (sin piel)', factor: 0.90, note: 'Merma ~10%' },
    { id: 'papa_hervida_piel', name: 'Papa hervida entera (con piel)', factor: 0.95, note: 'Merma ~5%' },
    { id: 'papa_pure', name: 'Puré de papa base (sin leche/aceite)', factor: 0.92, note: 'Merma ~8%' },
    { id: 'batata_hervida', name: 'Batata hervida', factor: 0.92, note: 'Merma ~8%' },
    { id: 'batata_horno', name: 'Batata al horno / Airfryer', factor: 0.74, note: 'Merma ~26%' },
    { id: 'calabaza_horno', name: 'Calabaza al horno / Airfryer', factor: 0.62, note: 'Pierde mucha agua (~38%)' },
    { id: 'calabaza_hervida', name: 'Calabaza hervida', factor: 0.85, note: 'Merma ~15%' },
    { id: 'arroz_blanco', name: 'Arroz blanco largo fino', factor: 2.80, note: 'Hidrata ~2,8x peso seco' },
    { id: 'arroz_basmati', name: 'Arroz Basmati / Integral', factor: 2.65, note: 'Hidrata ~2,65x peso seco' },
    { id: 'fideos_semola', name: 'Fideos de sémola secos', factor: 2.35, note: 'Hidrata ~2,35x peso seco' },
    { id: 'lentejas_secas', name: 'Lentejas / Legumbres secas', factor: 2.40, note: 'Hidrata ~2,4x peso seco' },
    { id: 'pollo_pechuga', name: 'Pechuga de pollo (plancha / horno)', factor: 0.75, note: '80g cocidos ≈ 107g crudos' },
    { id: 'carne_magra', name: 'Carne vacuna magra (plancha)', factor: 0.73, note: '200g cruda ≈ 146g cocida' }
  ];

  const SWAP_BASES = [
    { id: 'avena', name: 'Avena instantánea (Merienda · 75 g)', quotaG: 75, kcalPer100: 369.33, protPer100: 13.5, carbsPer100: 66.0, fatPer100: 7.0 },
    { id: 'papa_pollo', name: 'Papa cruda — Cena Pollo (330 g)', quotaG: 330, kcalPer100: 77, protPer100: 2.0, carbsPer100: 17.5, fatPer100: 0.1 },
    { id: 'papa_carne', name: 'Papa cruda — Cena Carne (245 g)', quotaG: 245, kcalPer100: 77, protPer100: 2.0, carbsPer100: 17.5, fatPer100: 0.1 },
    { id: 'arroz', name: 'Arroz blanco seco — Almuerzo (80 g)', quotaG: 80, kcalPer100: 360, protPer100: 7.0, carbsPer100: 80.0, fatPer100: 0.6 },
    { id: 'pan', name: 'Pan integral — Desayuno (52 g)', quotaG: 52, kcalPer100: 245, protPer100: 9.0, carbsPer100: 43.0, fatPer100: 3.5 },
    { id: 'queso', name: 'Queso Port Salut — Desayuno (62 g)', quotaG: 62, kcalPer100: 270, protPer100: 24.0, carbsPer100: 1.5, fatPer100: 19.0 },
    { id: 'almendras', name: 'Almendras — Merienda (20 g)', quotaG: 20, kcalPer100: 579, protPer100: 21.2, carbsPer100: 21.6, fatPer100: 49.9 },
    { id: 'naranja', name: 'Naranja — Almuerzo / Noche (190 g)', quotaG: 190, kcalPer100: 47, protPer100: 0.9, carbsPer100: 11.8, fatPer100: 0.1 }
  ];

  const SWAP_ITEMS = [
    { id: 'turron', name: 'Turrón de maní (25 g)', unitLabel: 'Unidades (1 u = 25 g)', unitGrams: 25, kcal: 98, prot: 1.3, carbs: 19.0, fat: 1.8 },
    { id: 'galleta_arroz', name: 'Galleta de arroz sin sal (10 g)', unitLabel: 'Unidades (1 u = 10 g)', unitGrams: 10, kcal: 38, prot: 0.8, carbs: 8.2, fat: 0.2 },
    { id: 'choco_80', name: 'Chocolate 80% cacao (10 g)', unitLabel: 'Porciones (1 u = 10 g)', unitGrams: 10, kcal: 56, prot: 0.9, carbs: 3.2, fat: 4.3 },
    { id: 'barrita_cereal', name: 'Barrita de cereal clásica (22 g)', unitLabel: 'Unidades (1 u = 22 g)', unitGrams: 22, kcal: 86, prot: 1.5, carbs: 16.0, fat: 1.7 },
    { id: 'banana', name: 'Banana mediana (100 g)', unitLabel: 'Unidades (100 g netos)', unitGrams: 100, kcal: 89, prot: 1.1, carbs: 22.8, fat: 0.3 },
    { id: 'pasta_mani', name: 'Pasta de maní 100% (15 g)', unitLabel: 'Cucharadas (15 g)', unitGrams: 15, kcal: 88, prot: 3.9, carbs: 2.7, fat: 7.5 },
    { id: 'pan_masa_madre', name: 'Pan de masa madre (45 g)', unitLabel: 'Rebanadas (45 g)', unitGrams: 45, kcal: 115, prot: 3.8, carbs: 23.0, fat: 0.6 },
    { id: 'fajita', name: 'Fajita integral (45 g)', unitLabel: 'Unidades (1 u = 45 g)', unitGrams: 45, kcal: 130, prot: 4.0, carbs: 22.0, fat: 2.8 },
    { id: 'dulce', name: 'Mermelada / Dulce (20 g)', unitLabel: 'Cucharadas (20 g)', unitGrams: 20, kcal: 54, prot: 0.1, carbs: 13.5, fat: 0.0 },
    { id: 'custom', name: 'Otro alimento (carga manual)', unitLabel: 'Porciones', unitGrams: 1, kcal: 120, prot: 0, carbs: 20, fat: 2 }
  ];

  const OFFICIAL_MATRIX = [
    { group: 'Desayuno (Pan)', text: '52 g Pan integral = 1 Fajita integral = 45 g pan masa madre = 3 galletas arroz + 25 g avena' },
    { group: 'Desayuno (Queso)', text: '62 g Port Salut = 55 g Tybo magro = 40 g Port Salut + 30 g Jamón cocido = 100 g Ricota magra' },
    { group: 'Almuerzo (Proteína)', text: '80 g Pollo cocido = 80 g Solomillo cerdo = 80 g Peceto/Nalga cocido = 100 g Merluza = 80 g Atún' },
    { group: 'Almuerzo (Carbos)', text: '55 g Arroz seco = 55 g Fideos sémola = 55 g Arroz Basmati = 60 g Quinoa lavada (en menú base actual: 80 g arroz seco)' },
    { group: 'Almuerzo (Legumbres)', text: '50 g Lentejas = 50 g Garbanzos = 50 g Porotos = 60 g Choclo / Arvejas' },
    { group: 'Merienda (Grasas)', text: '20 g Almendras = 20 g Pasta de maní = 18 g Nueces = 22 g Semillas girasol/zapallo' },
    { group: 'Cena Pollo (Tubérculos)', text: '330 g Papa cruda = 295–300 g Batata cruda = 550 g Calabaza = Mix 165 g papa + 275 g calabaza' },
    { group: 'Cena Carne (Tubérculos)', text: '245 g Papa cruda = 230 g Batata cruda = 410 g Calabaza' },
    { group: 'Fruta / Nocturno', text: '190 g Naranja = 150 g Kiwi = 200 g Mandarina = 250 g Frutillas = 165 g Manzana' }
  ];

  const FIXED_MENU = [
    { time: '08:30 hs', title: 'Despertar y Regulación Autonómica', body: 'Luz solar directa + Respiración coherente (3 rondas Wim Hof solo en Semáforo Verde).', macros: 'Hábito' },
    { time: '09:30 hs', title: 'Desayuno Proteico Fortificado', body: 'Pan integral 50–53 g, Queso Port Salut 60–64 g, Café con leche 1% + 26 g Leche Protein (disolver leche en polvo en agua tibia antes).', macros: '450 kcal · 33g P · 42g C · 16g G' },
    { time: '13:00 hs', title: 'Almuerzo Pre-Entreno Aligerado', body: '80 g Pollo cocido (pechuga), 80 g Arroz seco, Ensalada, 5 g AOVE, 190 g Naranja.', macros: '579 kcal · 33,1g P · 90,2g C · 8,6g G' },
    { time: '14:00 hs', title: 'Descanso Neuro-Vegetativo', body: 'Protocolo NSDR · 20 min a oscuras, cuello neutro.', macros: 'Recuperación' },
    { time: '15:30 hs', title: 'Activación Pre-Entreno', body: 'Mate calibrado (45–50 g yerba, máx 300 ml agua). Corte estricto de cafeína 15:50 hs.', macros: 'Estimulación' },
    { time: '17:35 hs', title: 'Merienda Post-Entreno Anabólica', body: '75 g Avena instantánea (reposo 10 min con 30–40 ml agua), 250 g Yogur natural, 20 g Almendras picadas al final, 7 g Creatina. Sin leche en polvo, cacao ni canela.', macros: '544 kcal · 16g P · 55g C · 23g G' },
    { time: '21:30 hs', title: 'Cena Reparadora', body: 'Pollo (100 g cocido) + 330 g Papa cruda O Carne (200 g cruda) + 245 g Papa cruda, Verdura. 0 g AOVE en cena.', macros: '611 kcal (pollo) / 573 (carne) · 41g P · 58g C · 14g G' }
  ];

  // ==================== STATE ====================
  let activeTab = 'home';
  let logFilter = 'all';
  let logs = {};
  let syncQueue = {};
  let deletedLogs = {};
  let metaTs = {};
  let factors = [];
  let customEquivalences = [];
  let mealExtras = {};
  let rcMode = 'witness';
  let selectedQuotaId = 'papa_pollo';
  let toastTimer = null;
  let swReady = false;
  let syncBusy = false;
  let syncQueuedWhileBusy = false;
  let syncDebounceTimer = null;
  let lastAutoPullMs = 0;
  let homeChartRange = 'all';
  let historyExpanded = false;
  const loadedFrames = { gym: false, neat: false };

  // ==================== HELPERS ====================
  function getTodayIso(d = new Date()) {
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
    const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return `${days[dt.getDay()]} ${d} ${months[m - 1]} ${y}`;
  }

  function formatShortDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '--';
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  }

  function calcWeekNum(dateIso = getTodayIso()) {
    const parts = dateIso.split('-').map(Number);
    if (parts.length !== 3) return 9;
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    const anchor = new Date(2026, 8, 21); // 2026-09-21
    const diff = Math.floor((dt.getTime() - anchor.getTime()) / 86400000);
    return diff <= 0 ? 1 : Math.floor(diff / 7) + 1;
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function writeJsonStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function parseOptionalNum(raw, decimals = 2) {
    const clean = String(raw ?? '').trim().replace(',', '.');
    if (!clean) return null;
    const n = Number(clean);
    if (!Number.isFinite(n) || n <= 0) return null;
    const factor = Math.pow(10, decimals);
    return Math.round(n * factor) / factor;
  }

  function showToast(msg, ms = 2600) {
    const el = document.getElementById('forma-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), ms);
  }

  // ==================== STORAGE BOOT & SEEDING ====================
  function bootstrapLogs() {
    const stored = readJsonStorage(KEYS.logs, {});
    logs = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};

    if (!localStorage.getItem(KEYS.seededFlag)) {
      for (const s of SEED_PESAJES) {
        const prev = logs[s.date] || {};
        logs[s.date] = {
          date: s.date,
          items: Array.isArray(prev.items) ? prev.items : [],
          totalSteps: Number.isFinite(prev.totalSteps) ? prev.totalSteps : 0,
          totalKcalGross: Number.isFinite(prev.totalKcalGross) ? prev.totalKcalGross : 0,
          totalKcalNet: Number.isFinite(prev.totalKcalNet) ? prev.totalKcalNet : 0,
          totalMinutes: Number.isFinite(prev.totalMinutes) ? prev.totalMinutes : 0,
          totalKm: Number.isFinite(prev.totalKm) ? prev.totalKm : 0,
          weightKg: Number.isFinite(prev.weightKg) ? prev.weightKg : s.weightKg,
          waistCm: Number.isFinite(prev.waistCm) ? prev.waistCm : s.waistCm,
          bodyFatPct: Number.isFinite(prev.bodyFatPct) ? prev.bodyFatPct : s.bodyFatPct,
          note: prev.note || s.note,
          updatedAt: prev.updatedAt || `${s.date}T12:00:00.000Z`
        };
      }
      writeJsonStorage(KEYS.logs, logs);
      try { localStorage.setItem(KEYS.seededFlag, '1'); } catch (_) {}
    }
  }

  function loadAppData() {
    bootstrapLogs();
    const q = readJsonStorage(KEYS.syncQueue, {});
    syncQueue = q && typeof q === 'object' && !Array.isArray(q) ? q : {};

    const d = readJsonStorage(KEYS.deletedLogs, {});
    deletedLogs = d && typeof d === 'object' && !Array.isArray(d) ? d : {};

    const ts = readJsonStorage(KEYS.metaTs, {});
    metaTs = ts && typeof ts === 'object' && !Array.isArray(ts) ? ts : {};
    if (!metaTs.mealExtrasDates || typeof metaTs.mealExtrasDates !== 'object') {
      metaTs.mealExtrasDates = {};
    }

    const savedFactors = readJsonStorage(KEYS.factors, null);
    factors = Array.isArray(savedFactors) && savedFactors.length ? savedFactors : DEFAULT_FACTORS.map((x) => ({ ...x }));

    const savedEq = readJsonStorage(KEYS.customEq, null);
    customEquivalences = Array.isArray(savedEq) ? savedEq : [
      { id: 'eq_turron_avena', title: '1 Turrón maní (25 g) ↔ -27 g Avena', detail: 'Reemplazo parcial merienda: dejás 48 g de avena en balanza (98 kcal).' },
      { id: 'eq_galleta_avena', title: '2 Galletas arroz (20 g) ↔ -21 g Avena', detail: '76 kcal · Pesás 54 g de avena en merienda.' }
    ];

    const savedExtras = readJsonStorage(KEYS.mealExtras, {});
    mealExtras = savedExtras && typeof savedExtras === 'object' ? savedExtras : {};
  }

  function touchMetaTs(field, subDate = null) {
    const nowIso = new Date().toISOString();
    if (!metaTs || typeof metaTs !== 'object') metaTs = { mealExtrasDates: {} };
    if (!metaTs.mealExtrasDates) metaTs.mealExtrasDates = {};
    if (field === 'mealExtras' && subDate) {
      metaTs.mealExtrasDates[subDate] = nowIso;
    } else {
      metaTs[field] = nowIso;
    }
    writeJsonStorage(KEYS.metaTs, metaTs);
    return nowIso;
  }

  function isCloudDirty() {
    try {
      return localStorage.getItem(KEYS.cloudDirty) === '1' || Object.keys(syncQueue).length > 0;
    } catch (_) {
      return Object.keys(syncQueue).length > 0;
    }
  }

  function markCloudDirty(changedDate = null) {
    try { localStorage.setItem(KEYS.cloudDirty, '1'); } catch (_) {}
    if (changedDate && /^\d{4}-\d{2}-\d{2}$/.test(changedDate) && logs[changedDate]) {
      syncQueue[changedDate] = {
        date: changedDate,
        weightKg: logs[changedDate].weightKg,
        waistCm: logs[changedDate].waistCm,
        bodyFatPct: logs[changedDate].bodyFatPct,
        totalSteps: logs[changedDate].totalSteps,
        note: logs[changedDate].note
      };
      writeJsonStorage(KEYS.syncQueue, syncQueue);
    }
  }

  function clearCloudDirty() {
    try { localStorage.setItem(KEYS.cloudDirty, '0'); } catch (_) {}
    syncQueue = {};
    writeJsonStorage(KEYS.syncQueue, syncQueue);
  }

  function notifyOtherModules(eventType = 'forma-logs-updated') {
    if (!location.origin || location.origin === 'null') return;
    if (loadedFrames.neat) {
      const f = document.getElementById('frame-neat');
      if (f && f.contentWindow) f.contentWindow.postMessage({ type: eventType }, location.origin);
    }
    if (loadedFrames.gym && eventType === 'forma-cloud-synced') {
      const fg = document.getElementById('frame-gym');
      if (fg && fg.contentWindow) fg.contentWindow.postMessage({ type: 'forma-cloud-synced' }, location.origin);
    }
  }

  // ==================== TAB NAVIGATION ====================
  function switchTab(tab) {
    if (!['home', 'gym', 'neat', 'meals'].includes(tab)) return;
    activeTab = tab;
    document.body.classList.toggle('is-frame-tab', tab === 'gym' || tab === 'neat');

    document.querySelectorAll('.tabbar-item').forEach((btn) => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', isActive);
      if (isActive) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    document.querySelectorAll('.forma-view').forEach((v) => {
      v.classList.toggle('is-active', v.id === `view-${tab}`);
    });

    if (tab === 'gym' && !loadedFrames.gym) {
      document.getElementById('frame-gym').src = './gym/?embedded=1';
      loadedFrames.gym = true;
    }
    if (tab === 'neat' && !loadedFrames.neat) {
      document.getElementById('frame-neat').src = './neat/?embedded=1';
      loadedFrames.neat = true;
    }
    if (tab === 'home') {
      loadAppData();
      renderHome();
      if (isCloudDirty() && navigator.onLine && supaLoggedIn() && !syncBusy) {
        syncWithSupabase(false);
      }
    }
    if (tab === 'meals') {
      renderMealsAll();
    }

    try { history.replaceState(null, '', `#${tab}`); } catch (_) {}
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  // ==================== TODAY LIVE METRICS (HOME PILLARS) ====================
  function getTodayLiveSteps(todayIso) {
    const draft = readJsonStorage(KEYS.neatDraft, null);
    const saved = logs[todayIso];
    let draftSteps = 0;
    if (draft && draft.date === todayIso && Array.isArray(draft.items)) {
      draftSteps = draft.items.reduce((s, it) => s + (Math.round(Number(it.steps) || 0)), 0);
    }
    const savedSteps = saved ? (Math.round(Number(saved.totalSteps) || 0)) : 0;
    return Math.max(draftSteps, savedSteps);
  }

  // ==================== WEIGHT TREND SVG CHART ====================
  function renderWeightChart(weightEntriesAsc) {
    const svg = document.getElementById('home-weight-chart');
    if (!svg) return;

    const slice = homeChartRange === 'recent' ? weightEntriesAsc.slice(-14) : weightEntriesAsc;
    const rangeEl = document.getElementById('home-chart-range');
    if (rangeEl) {
      rangeEl.querySelectorAll('[data-chart-range]').forEach((btn) => {
        const active = btn.dataset.chartRange === homeChartRange;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    if (slice.length < 2) {
      const emptyMsg = slice.length === 0
        ? 'Cargá tu primer pesaje abajo para ver tu curva.'
        : 'Agregá un pesaje más para dibujar la curva.';
      svg.classList.add('is-empty');
      svg.setAttribute('viewBox', '0 0 320 60');
      svg.setAttribute('aria-label', 'Gráfico de tendencia de peso sin datos suficientes');
      svg.innerHTML = `<text x="160" y="34" text-anchor="middle" fill="var(--label-3)" font-size="12">${emptyMsg}</text>`;
      return;
    }

    svg.classList.remove('is-empty');
    svg.setAttribute('viewBox', '0 0 320 116');

    const W = 320;
    const H = 116;
    const padL = 34;
    const padR = 12;
    const padT = 14;
    const padB = 22;

    const weights = slice.map((e) => e.weightKg);
    const minVal = Math.min(...weights, PROTOCOL.goalWeightKg) - 0.35;
    const maxVal = Math.max(...weights) + 0.35;
    const span = Math.max(0.5, maxVal - minVal);

    const xAt = (i) => padL + (i / (slice.length - 1)) * (W - padL - padR);
    const yAt = (val) => padT + ((maxVal - val) / span) * (H - padT - padB);

    const goalY = yAt(PROTOCOL.goalWeightKg);
    const pts = slice.map((e, i) => `${xAt(i).toFixed(1)},${yAt(e.weightKg).toFixed(1)}`).join(' ');

    const lastIdx = slice.length - 1;
    const maxW = Math.max(...weights);
    const minW = Math.min(...weights);
    const dense = slice.length > 24;

    svg.setAttribute('aria-label', homeChartRange === 'all'
      ? `Gráfico de tendencia de peso, histórico completo, ${slice.length} pesajes`
      : `Gráfico de tendencia de peso, últimos ${slice.length} pesajes`);

    svg.innerHTML = `
      <line x1="${padL}" y1="${goalY.toFixed(1)}" x2="${W - padR}" y2="${goalY.toFixed(1)}"
            stroke="var(--green)" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />
      <text x="2" y="${(goalY + 3).toFixed(1)}" fill="var(--green)" font-size="10" font-weight="600">${fmtDec1.format(PROTOCOL.goalWeightKg)}</text>
      <text x="2" y="${padT + 4}" fill="var(--label-3)" font-size="10">${fmtDec1.format(maxW)}</text>
      <polyline fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
      ${slice.map((e, i) => {
        const cx = xAt(i).toFixed(1);
        const cy = yAt(e.weightKg).toFixed(1);
        const isLast = i === lastIdx;
        if (dense && !isLast) return '';
        return `<circle cx="${cx}" cy="${cy}" r="${isLast ? 4 : 2.2}" fill="${isLast ? 'var(--accent)' : 'var(--surface)'}" stroke="var(--accent)" stroke-width="${isLast ? 2 : 1.5}" />`;
      }).join('')}
      <text x="${padL}" y="${H - 4}" fill="var(--label-3)" font-size="10">${formatShortDate(slice[0].date)}</text>
      <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="var(--label-2)" font-size="10" font-weight="600">${formatShortDate(slice[lastIdx].date)} · Mín ${fmtDec1.format(minW)}</text>
    `;
  }

  // ==================== RENDER HOME ====================
  function renderHome() {
    const todayIso = getTodayIso();
    const weekNum = calcWeekNum(todayIso);

    document.getElementById('home-greeting-title').textContent = 'Hoy';
    document.getElementById('home-subtitle').textContent =
      `${formatDateDisplay(todayIso)} · Plan Sistema Maestro${PLAN_VERSION ? ' ' + PLAN_VERSION : ''} · Sem ${weekNum}`;

    const datesAsc = Object.keys(logs).sort();
    const datesDesc = [...datesAsc].reverse();

    const withWeightAsc = datesAsc.map((d) => logs[d]).filter((e) => Number.isFinite(e.weightKg));
    const withWaistAsc = datesAsc.map((d) => logs[d]).filter((e) => Number.isFinite(e.waistCm));

    const latestW = withWeightAsc.length ? withWeightAsc[withWeightAsc.length - 1] : null;
    const latestWaist = withWaistAsc.length ? withWaistAsc[withWaistAsc.length - 1] : null;

    if (latestW) {
      document.getElementById('home-cur-weight').textContent = fmtDec2.format(latestW.weightKg);
      const deltaTotal = latestW.weightKg - PROTOCOL.startWeightKg;
      const sign = deltaTotal > 0 ? '+' : '';
      const pill = document.getElementById('home-delta-pill');
      pill.textContent = `${sign}${fmtDec2.format(deltaTotal)} kg acum.`;
      pill.className = `pill tabular ${deltaTotal <= 0 ? 'pill-green' : 'pill-amber'}`;

      const totalToLose = PROTOCOL.startWeightKg - PROTOCOL.goalWeightKg; // 5.80
      const lostSoFar = Math.max(0, PROTOCOL.startWeightKg - latestW.weightKg);
      const pct = Math.min(100, Math.max(0, Math.round((lostSoFar / totalToLose) * 100)));
      const remaining = Math.max(0, latestW.weightKg - PROTOCOL.goalWeightKg);

      document.getElementById('home-goal-fill').style.width = `${pct}%`;
      document.getElementById('home-goal-track').classList.remove('is-empty');
      document.getElementById('home-goal-track').setAttribute('aria-valuenow', String(pct));
      document.getElementById('home-goal-pct').textContent = remaining > 0
        ? `${pct}% completado · Faltan ${fmtDec2.format(remaining)} kg`
        : 'Hito 1 alcanzado (15% GC)';
      document.getElementById('home-to-goal').textContent = `${fmtDec1.format(PROTOCOL.goalWeightKg)} kg`;
    } else {
      document.getElementById('home-cur-weight').textContent = '--';
      const emptyPill = document.getElementById('home-delta-pill');
      emptyPill.textContent = 'Sin datos';
      emptyPill.className = 'pill pill-neutral tabular';
      document.getElementById('home-goal-track').classList.add('is-empty');
      document.getElementById('home-goal-track').setAttribute('aria-valuenow', '0');
      document.getElementById('home-goal-pct').textContent = `0% del camino a ${fmtDec1.format(PROTOCOL.goalWeightKg)} kg`;
    }

    // Promedio 7 días de peso
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 6);
    const cutoffIso = getTodayIso(cutoff);
    const recentW = withWeightAsc.filter((e) => e.date >= cutoffIso);
    const avgPool = recentW.length ? recentW : withWeightAsc.slice(-7);
    document.getElementById('home-avg-weight').textContent = avgPool.length
      ? `${fmtDec2.format(avgPool.reduce((s, e) => s + e.weightKg, 0) / avgPool.length)} kg`
      : '--';

    document.getElementById('home-cur-waist').textContent = latestWaist
      ? `${fmtDec1.format(latestWaist.waistCm)} cm`
      : '--';

    renderWeightChart(withWeightAsc);

    const todaySteps = getTodayLiveSteps(todayIso);
    document.getElementById('dot-neat-active').classList.toggle('is-visible', todaySteps > 0);
    const gymStateNow = readJsonStorage(KEYS.gymState, null);
    const gymTimerRunning = !!(gymStateNow && gymStateNow.workoutTimer
      && (gymStateNow.workoutTimer.status === 'running' || gymStateNow.workoutTimer.running));
    document.getElementById('dot-gym-active').classList.toggle('is-visible', gymTimerRunning);

    renderHistoryList(datesDesc);
    updateSyncStatusUI();
  }

  function renderHistoryList(datesDesc) {
    const filtered = datesDesc.filter((d) => {
      const e = logs[d];
      if (!e) return false;
      if (logFilter === 'weight') return Number.isFinite(e.weightKg);
      if (logFilter === 'waist') return Number.isFinite(e.waistCm) || Number.isFinite(e.bodyFatPct);
      return true;
    });

    document.getElementById('home-history-count').textContent =
      filtered.length === 1 ? '1 día' : `${filtered.length} días`;

    const filtersEl = document.getElementById('home-history-filters');
    if (filtersEl) {
      filtersEl.style.display = datesDesc.length > 0 ? '' : 'none';
    }

    const listEl = document.getElementById('home-history-list');
    if (!filtered.length) {
      listEl.innerHTML = `<div class="inset-row"><div class="inset-row-desc">No hay registros en este filtro. Cargá un registro arriba para empezar.</div></div>`;
      const emptyMore = document.getElementById('btn-history-more');
      if (emptyMore) emptyMore.hidden = true;
      return;
    }

    const shown = historyExpanded ? filtered : filtered.slice(0, 15);

    listEl.innerHTML = shown.map((d) => {
      const e = logs[d];
      const delta = Number.isFinite(e.weightKg) ? e.weightKg - PROTOCOL.startWeightKg : null;
      const badgeClass = Number.isFinite(e.waistCm)
        ? 'pill-blue'
        : (delta !== null && delta <= 0 ? 'pill-green' : 'pill-neutral');
      const badgeLabel = Number.isFinite(e.waistCm)
        ? 'Auditoría'
        : (delta !== null ? `${delta > 0 ? '+' : ''}${fmtDec2.format(delta)} kg` : `${fmtInt.format(e.totalSteps || 0)} p`);

      const chips = [];
      if (Number.isFinite(e.weightKg)) chips.push(`<span class="mini-chip tabular">${fmtDec2.format(e.weightKg)} kg</span>`);
      if (Number.isFinite(e.waistCm)) chips.push(`<span class="mini-chip tabular">${fmtDec1.format(e.waistCm)} cm</span>`);
      if (Number.isFinite(e.bodyFatPct)) chips.push(`<span class="mini-chip tabular">${fmtDec1.format(e.bodyFatPct)}% GC</span>`);
      if (e.totalSteps > 0) chips.push(`<span class="mini-chip tabular">${fmtInt.format(e.totalSteps)} pasos</span>`);

      const queuedBadge = syncQueue[d] ? `<span class="pill pill-amber" style="font-size:11px;padding:2px 7px;">Pendiente</span>` : '';

      return `
        <div class="inset-row">
          <div class="inset-row-top">
            <span class="inset-row-title">${escHtml(formatDateDisplay(d))}</span>
            <div style="display:flex;gap:5px;align-items:center;">
              ${queuedBadge}
              <span class="pill ${badgeClass} tabular">${badgeLabel}</span>
            </div>
          </div>
          <div class="log-metrics-line">${chips.join('')}</div>
          ${e.note ? `<div class="inset-row-desc">${escHtml(e.note)}</div>` : ''}
          <div class="btn-row" style="justify-content:flex-end;margin-top:8px;">
            <button type="button" class="btn btn-sm" data-edit-date="${escHtml(d)}">Editar</button>
            <button type="button" class="btn btn-sm btn-ghost-danger" data-del-date="${escHtml(d)}">Eliminar</button>
          </div>
        </div>
      `;
    }).join('');

    const moreBtn = document.getElementById('btn-history-more');
    if (moreBtn) {
      moreBtn.hidden = filtered.length <= 15;
      moreBtn.textContent = historyExpanded ? 'Mostrar menos' : `Ver todos (${filtered.length})`;
    }
    listEl.querySelectorAll('button[data-edit-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.editDate;
        loadDateIntoHomeForm(d);
        document.getElementById('home-log-anchor').scrollIntoView({ behavior: 'smooth' });
        showToast(`Editando ${formatShortDate(d)}`);
      });
    });

    listEl.querySelectorAll('button[data-del-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.delDate;
        if (!window.confirm(`¿Eliminar el registro del ${formatDateDisplay(d)}?`)) return;
        delete logs[d];
        delete syncQueue[d];
        deletedLogs[d] = new Date().toISOString();
        writeJsonStorage(KEYS.logs, logs);
        writeJsonStorage(KEYS.syncQueue, syncQueue);
        writeJsonStorage(KEYS.deletedLogs, deletedLogs);
        if (document.getElementById('hl-date').value === d) {
          loadDateIntoHomeForm(d);
        }
        renderHome();
        notifyOtherModules('forma-logs-updated');
        scheduleCloudPush();
        showToast(`Registro del ${formatShortDate(d)} eliminado`);
      });
    });
  }

  function loadDateIntoHomeForm(dateIso) {
    const dateEl = document.getElementById('hl-date');
    const weightEl = document.getElementById('hl-weight');
    const waistEl = document.getElementById('hl-waist');
    const fatEl = document.getElementById('hl-fat');
    const stepsEl = document.getElementById('hl-steps');
    const noteEl = document.getElementById('hl-note');
    const statusEl = document.getElementById('log-form-status');

    dateEl.value = dateIso;
    const entry = logs[dateIso];
    if (entry) {
      weightEl.value = Number.isFinite(entry.weightKg) ? String(entry.weightKg) : '';
      waistEl.value = Number.isFinite(entry.waistCm) ? String(entry.waistCm) : '';
      fatEl.value = Number.isFinite(entry.bodyFatPct) ? String(entry.bodyFatPct) : '';
      const steps = entry.totalSteps > 0 ? entry.totalSteps : (dateIso === getTodayIso() ? getTodayLiveSteps(dateIso) : 0);
      stepsEl.value = steps > 0 ? String(steps) : '';
      noteEl.value = entry.note || '';
      statusEl.textContent = 'Registro existente (podés editar)';
    } else {
      weightEl.value = '';
      waistEl.value = '';
      fatEl.value = '';
      const liveSteps = dateIso === getTodayIso() ? getTodayLiveSteps(dateIso) : 0;
      stepsEl.value = liveSteps > 0 ? String(liveSteps) : '';
      noteEl.value = '';
      statusEl.textContent = 'Nueva fecha limpia';
    }
  }

  function handleSaveHomeLog() {
    const dateIso = document.getElementById('hl-date').value || getTodayIso();
    const w = parseOptionalNum(document.getElementById('hl-weight').value, 2);
    const waist = parseOptionalNum(document.getElementById('hl-waist').value, 1);
    const fat = parseOptionalNum(document.getElementById('hl-fat').value, 1);
    const stepsRaw = parseOptionalNum(document.getElementById('hl-steps').value, 0);
    const note = document.getElementById('hl-note').value.trim();

    if (w === null && waist === null && fat === null && stepsRaw === null && !note) {
      showToast('Ingresá al menos peso, cintura, pasos o nota.');
      return;
    }

    const prev = logs[dateIso] || {};
    const liveDraftSteps = dateIso === getTodayIso() ? getTodayLiveSteps(dateIso) : 0;
    const finalSteps = stepsRaw !== null ? Math.round(stepsRaw) : Math.max(prev.totalSteps || 0, liveDraftSteps);

    logs[dateIso] = {
      date: dateIso,
      items: Array.isArray(prev.items) ? prev.items : [],
      totalSteps: finalSteps,
      totalKcalGross: Number.isFinite(prev.totalKcalGross) ? prev.totalKcalGross : 0,
      totalKcalNet: Number.isFinite(prev.totalKcalNet) ? prev.totalKcalNet : 0,
      totalMinutes: Number.isFinite(prev.totalMinutes) ? prev.totalMinutes : 0,
      totalKm: Number.isFinite(prev.totalKm) ? prev.totalKm : 0,
      weightKg: w,
      waistCm: waist,
      bodyFatPct: fat,
      note: note,
      updatedAt: new Date().toISOString()
    };

    writeJsonStorage(KEYS.logs, logs);
    if (deletedLogs[dateIso]) {
      delete deletedLogs[dateIso];
      writeJsonStorage(KEYS.deletedLogs, deletedLogs);
    }

    loadDateIntoHomeForm(dateIso);
    renderHome();
    notifyOtherModules('forma-logs-updated');
    scheduleCloudPush(dateIso);

    if (navigator.onLine && supaLoggedIn()) {
      showToast(`Guardado local · Sincronizando ${formatShortDate(dateIso)}...`);
    } else if (!supaLoggedIn()) {
      showToast(`Guardado local (${formatShortDate(dateIso)}). Conectá tu cuenta en Ajustes para sincronizar.`);
    } else {
      showToast(`Guardado offline (${formatShortDate(dateIso)}). Se sincronizará al volver internet.`);
    }
  }

  // ==================== CLOUD SYNC ENGINE (PC <-> IPHONE) ====================
  function toEpochMs(iso) {
    if (!iso) return 0;
    const t = Date.parse(String(iso));
    return Number.isNaN(t) ? 0 : t;
  }

  function mergeLogEntryClient(entryA, entryB) {
    if (!entryA) return entryB || null;
    if (!entryB) return entryA || null;
    const primary = toEpochMs(entryB.updatedAt) >= toEpochMs(entryA.updatedAt) ? entryB : entryA;
    const secondary = primary === entryB ? entryA : entryB;
    const merged = JSON.parse(JSON.stringify(primary));

    const primHasSteps = (Number(merged.totalSteps) > 0) || (Array.isArray(merged.items) && merged.items.length > 0);
    const secHasSteps = (Number(secondary.totalSteps) > 0) || (Array.isArray(secondary.items) && secondary.items.length > 0);
    if (!primHasSteps && secHasSteps && !merged.explicitClearSteps) {
      merged.items = Array.isArray(secondary.items) ? secondary.items : [];
      merged.totalSteps = Number(secondary.totalSteps) || 0;
      merged.totalKcalGross = Number(secondary.totalKcalGross) || 0;
      merged.totalKcalNet = Number(secondary.totalKcalNet) || 0;
      merged.totalMinutes = Number(secondary.totalMinutes) || 0;
      merged.totalKm = Number(secondary.totalKm) || 0;
    }
    if ((merged.weightKg === null || merged.weightKg === undefined) && secondary.weightKg !== null && secondary.weightKg !== undefined) {
      merged.weightKg = secondary.weightKg;
    }
    if ((merged.waistCm === null || merged.waistCm === undefined) && secondary.waistCm !== null && secondary.waistCm !== undefined) {
      merged.waistCm = secondary.waistCm;
    }
    if ((merged.bodyFatPct === null || merged.bodyFatPct === undefined) && secondary.bodyFatPct !== null && secondary.bodyFatPct !== undefined) {
      merged.bodyFatPct = secondary.bodyFatPct;
    }
    if (!merged.note && secondary.note) merged.note = secondary.note;
    return merged;
  }

  function collectLocalCloudState() {
    const neatDraft = readJsonStorage(KEYS.neatDraft, null);
    const neatSlidersRaw = readJsonStorage(KEYS.neatSliders, null);
    const neatSliders = neatSlidersRaw && typeof neatSlidersRaw === 'object'
      ? { ...neatSlidersRaw, updatedAt: neatSlidersRaw.updatedAt || metaTs.neatSliders || '' }
      : null;

    const wrappedExtras = {};
    for (const [d, v] of Object.entries(mealExtras || {})) {
      if (Array.isArray(v)) {
        wrappedExtras[d] = { items: v, updatedAt: (metaTs.mealExtrasDates && metaTs.mealExtrasDates[d]) || '' };
      } else if (v && typeof v === 'object') {
        wrappedExtras[d] = v;
      }
    }

    const gymHistRaw = readJsonStorage(KEYS.gymHistory, null);
    const gymStateRaw = readJsonStorage(KEYS.gymState, null);

    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      logs,
      deletedLogDates: deletedLogs,
      neatDraft,
      neatSliders,
      mealExtras: wrappedExtras,
      factors: { items: factors, updatedAt: metaTs.factors || '' },
      customEquivalences: { items: customEquivalences, updatedAt: metaTs.customEquivalences || '' },
      gymHistory: Array.isArray(gymHistRaw) ? { items: gymHistRaw, updatedAt: metaTs.gymHistory || '' } : null,
      gymState: gymStateRaw && typeof gymStateRaw === 'object' ? { data: gymStateRaw, updatedAt: metaTs.gymState || '' } : null
    };
  }

  function mergeRemoteCloudState(remoteState) {
    if (!remoteState || typeof remoteState !== 'object') return;

    // 1. Tombstones + logs diarios
    const remDel = (remoteState.deletedLogDates && typeof remoteState.deletedLogDates === 'object') ? remoteState.deletedLogDates : {};
    const mergedDel = { ...deletedLogs };
    for (const [d, ts] of Object.entries(remDel)) {
      if (toEpochMs(ts) >= toEpochMs(mergedDel[d])) mergedDel[d] = ts;
    }
    deletedLogs = mergedDel;
    writeJsonStorage(KEYS.deletedLogs, deletedLogs);

    const remLogs = (remoteState.logs && typeof remoteState.logs === 'object') ? remoteState.logs : {};
    const allDates = new Set([...Object.keys(logs), ...Object.keys(remLogs)]);
    const nextLogs = {};
    for (const d of allDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const cand = mergeLogEntryClient(logs[d], remLogs[d]);
      if (!cand) continue;
      if (toEpochMs(deletedLogs[d]) > toEpochMs(cand.updatedAt)) continue;
      nextLogs[d] = cand;
    }
    logs = nextLogs;
    writeJsonStorage(KEYS.logs, logs);

    // 2. NEAT Draft del día
    const localDraft = readJsonStorage(KEYS.neatDraft, null);
    const remDraft = remoteState.neatDraft;
    if (remDraft && remDraft.date) {
      let pickRemoteDraft = false;
      const localHasItems = localDraft && Array.isArray(localDraft.items) && localDraft.items.length > 0;
      const remHasItems = Array.isArray(remDraft.items) && remDraft.items.length > 0;
      if (!localDraft || !localDraft.date) pickRemoteDraft = true;
      else if (remDraft.date > localDraft.date) pickRemoteDraft = true;
      else if (remDraft.date === localDraft.date) {
        if (!localHasItems && !localDraft.explicitClear && remHasItems) {
          pickRemoteDraft = true;
        } else if (toEpochMs(remDraft.updatedAt) > toEpochMs(localDraft.updatedAt)) {
          pickRemoteDraft = true;
        }
      }
      if (pickRemoteDraft) writeJsonStorage(KEYS.neatDraft, remDraft);
    }

    // 3. NEAT Sliders
    const remSliders = remoteState.neatSliders;
    const localSliders = readJsonStorage(KEYS.neatSliders, null);
    const localSlidersTs = (localSliders && localSliders.updatedAt) || metaTs.neatSliders || '';
    if (remSliders && toEpochMs(remSliders.updatedAt) > toEpochMs(localSlidersTs)) {
      writeJsonStorage(KEYS.neatSliders, remSliders);
      metaTs.neatSliders = remSliders.updatedAt;
    }

    // 4. Factores y Equivalencias
    if (remoteState.factors && Array.isArray(remoteState.factors.items)) {
      if (toEpochMs(remoteState.factors.updatedAt) > toEpochMs(metaTs.factors)) {
        factors = remoteState.factors.items;
        metaTs.factors = remoteState.factors.updatedAt;
        writeJsonStorage(KEYS.factors, factors);
      }
    }
    if (remoteState.customEquivalences && Array.isArray(remoteState.customEquivalences.items)) {
      if (toEpochMs(remoteState.customEquivalences.updatedAt) > toEpochMs(metaTs.customEquivalences)) {
        customEquivalences = remoteState.customEquivalences.items;
        metaTs.customEquivalences = remoteState.customEquivalences.updatedAt;
        writeJsonStorage(KEYS.customEq, customEquivalences);
      }
    }

    // 5. Meal Extras por fecha
    if (remoteState.mealExtras && typeof remoteState.mealExtras === 'object') {
      if (!metaTs.mealExtrasDates) metaTs.mealExtrasDates = {};
      for (const [d, remObj] of Object.entries(remoteState.mealExtras)) {
        if (!remObj || !Array.isArray(remObj.items)) continue;
        const localExTs = metaTs.mealExtrasDates[d] || '';
        if (toEpochMs(remObj.updatedAt) > toEpochMs(localExTs)) {
          if (remObj.items.length) mealExtras[d] = remObj.items;
          else delete mealExtras[d];
          metaTs.mealExtrasDates[d] = remObj.updatedAt;
        }
      }
      writeJsonStorage(KEYS.mealExtras, mealExtras);
    }

    // 6. Gym History & Gym State (respetando reloj en curso)
    if (remoteState.gymHistory && Array.isArray(remoteState.gymHistory.items)) {
      if (toEpochMs(remoteState.gymHistory.updatedAt) > toEpochMs(metaTs.gymHistory)) {
        writeJsonStorage(KEYS.gymHistory, remoteState.gymHistory.items);
        metaTs.gymHistory = remoteState.gymHistory.updatedAt;
      }
    }
    if (remoteState.gymState && remoteState.gymState.data) {
      const localGym = readJsonStorage(KEYS.gymState, null);
      const timerActive = !!(localGym && localGym.workoutTimer && (localGym.workoutTimer.status === 'running' || localGym.workoutTimer.running));
      if (!timerActive && toEpochMs(remoteState.gymState.updatedAt) > toEpochMs(metaTs.gymState)) {
        writeJsonStorage(KEYS.gymState, remoteState.gymState.data);
        metaTs.gymState = remoteState.gymState.updatedAt;
      }
    }

    writeJsonStorage(KEYS.metaTs, metaTs);
    loadDateIntoHomeForm(document.getElementById('hl-date').value || getTodayIso());
    notifyOtherModules('forma-cloud-synced');
    if (activeTab === 'meals') renderMealsAll();
  }

  function scheduleCloudPush(changedDate = null) {
    markCloudDirty(changedDate);
    updateSyncStatusUI();
    if (!navigator.onLine || !supaLoggedIn()) return;
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      syncWithSupabase(false);
    }, 1200);
  }

  // ==================== APARIENCIA ====================
  function readThemeConfig() {
    try {
      const raw = localStorage.getItem(THEME_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const mode = parsed && ['auto', 'light', 'dark'].includes(parsed.mode) ? parsed.mode : 'auto';
      const accent = parsed && THEME_ACCENTS.includes(parsed.accent) ? parsed.accent : 'blue';
      return { mode, accent };
    } catch (_) {
      return { mode: 'auto', accent: 'blue' };
    }
  }

  function resolveDark(mode) {
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function applyTheme(cfg, broadcast = true) {
    const settingsView = document.getElementById('settings-view');
    const savedScroll = settingsView ? settingsView.scrollTop : 0;
    const dark = resolveDark(cfg.mode);
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.dataset.accent = cfg.accent;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#000000' : '#F2F4F8');

    document.querySelectorAll('[data-theme-mode]').forEach((btn) => {
      const active = btn.dataset.themeMode === cfg.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-theme-accent]').forEach((btn) => {
      const active = btn.dataset.themeAccent === cfg.accent;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (settingsView && settingsView.classList.contains('is-open')) {
      settingsView.scrollTop = savedScroll;
    }

    if (broadcast && location.origin && location.origin !== 'null') {
      ['frame-gym', 'frame-neat'].forEach((id) => {
        const frame = document.getElementById(id);
        if (!frame || !frame.contentWindow) return;
        try {
          frame.contentWindow.postMessage({ type: 'forma-theme-changed', mode: cfg.mode, accent: cfg.accent }, location.origin);
        } catch (_) {}
      });
    }
  }

  function setTheme(cfg) {
    try { localStorage.setItem(THEME_KEY, JSON.stringify(cfg)); } catch (_) {}
    applyTheme(cfg, true);
  }

  function updateSyncStatusUI() {
    const dot = document.getElementById('topbar-sync-dot');
    const pendingCount = Object.keys(syncQueue).length;
    const dirty = isCloudDirty();
    const logged = supaLoggedIn();
    const lastErr = String(localStorage.getItem(KEYS.lastSyncError) || '');
    const pendTotal = dirty ? Math.max(1, pendingCount) : pendingCount;
    const online = navigator.onLine;

    let dotClass = 'settings-status-dot is-hidden';
    let statusClass = '';
    let title = 'Sin cuenta conectada';
    let sub = 'Conectate para respaldar entre dispositivos';

    if (!online) {
      dotClass = 'settings-status-dot is-offline';
      statusClass = 'is-offline';
      title = 'Sin conexión';
      sub = pendTotal > 0
        ? `Tus datos siguen guardados en el dispositivo · ${pendTotal} pendientes`
        : 'Tus datos siguen guardados en el dispositivo';
    } else if (lastErr && logged && pendTotal > 0) {
      dotClass = 'settings-status-dot is-error';
      statusClass = 'is-error';
      title = 'Error de sincronización';
      sub = lastErr;
    } else if (!logged || pendTotal > 0) {
      dotClass = 'settings-status-dot is-pending';
      statusClass = 'is-pending';
      if (!logged) {
        title = 'Sin cuenta conectada';
        sub = 'Conectate para respaldar entre dispositivos';
      } else {
        title = `Pendiente (${pendTotal})`;
        sub = 'Se sincronizará automáticamente al tener señal';
      }
    } else {
      const lastIso = localStorage.getItem(KEYS.lastSync);
      const session = getSupaSession();
      title = 'Sincronizado';
      sub = lastIso
        ? `${session && session.email ? session.email + ' · ' : ''}Último sync: ${new Date(lastIso).toLocaleString('es-AR')}`
        : 'Todo al día';
      statusClass = 'is-ok';
    }

    if (dot) dot.className = dotClass;

    const syncDot = document.getElementById('settings-sync-dot');
    if (syncDot) syncDot.className = `settings-sync-dot ${statusClass}`;
    const titleEl = document.getElementById('settings-sync-title');
    if (titleEl) titleEl.textContent = title;
    const subEl = document.getElementById('settings-sync-sub');
    if (subEl) subEl.textContent = sub;

    const loginBox = document.getElementById('settings-login-box');
    const accountBox = document.getElementById('settings-account-box');
    if (loginBox) loginBox.hidden = logged;
    if (accountBox) accountBox.hidden = !logged;
    const emailEl = document.getElementById('settings-account-email');
    if (emailEl) {
      const session = getSupaSession();
      emailEl.textContent = logged ? (session && session.email ? session.email : 'Cuenta conectada') : '';
    }

    const detail = document.getElementById('sheet-sync-detail');
    if (detail) {
      detail.textContent = logged
        ? 'Sincroniza automáticamente al abrir la app cuando hay señal.'
        : 'Entrá una sola vez por dispositivo para sincronizar con Forma Cloud.';
    }

    const aboutPlan = document.getElementById('about-plan-version');
    if (aboutPlan) aboutPlan.textContent = PLAN_VERSION || 'Sistema Maestro';
    const aboutOffline = document.getElementById('about-offline-status');
    if (aboutOffline) aboutOffline.textContent = swReady ? 'Listo' : 'Disponible';
    const aboutVersion = document.getElementById('about-app-version');
    if (aboutVersion) aboutVersion.textContent = APP_VERSION;
    const topbarVersion = document.getElementById('topbar-app-version');
    if (topbarVersion) topbarVersion.textContent = APP_VERSION;
    const cacheInfo = document.getElementById('sheet-cache-info');
    if (cacheInfo) cacheInfo.textContent = swReady ? 'Versión lista' : 'Reiniciá la caché offline';
  }

  async function syncWithSupabase(manual = false) {
    if (syncBusy) {
      syncQueuedWhileBusy = true;
      return;
    }
    if (!navigator.onLine) {
      if (manual) showToast('Sin conexión. Tus datos siguen seguros offline.');
      updateSyncStatusUI();
      return;
    }
    if (!supaLoggedIn()) {
      updateSyncStatusUI();
      if (manual) openLoginSheet();
      return;
    }

    syncBusy = true;
    lastAutoPullMs = Date.now();
    try {
      // 1) Plan oficial (constantes + versión)
      try {
        const verRes = await supaFetch('/rest/v1/plan_versions?select=version,constants&active=eq.true&order=created_at.desc&limit=1');
        if (verRes.ok && Array.isArray(verRes.data) && verRes.data[0]) {
          PLAN_VERSION = verRes.data[0].version || '';
          try { localStorage.setItem('forma_plan_version_v1', PLAN_VERSION); } catch (_) {}
          const c = verRes.data[0].constants || {};
          if (Number(c.base_kcal)) PROTOCOL.baseKcal = Number(c.base_kcal);
          if (Number(c.prot_g)) PROTOCOL.baseProtG = Number(c.prot_g);
          if (Number(c.tdee_kcal)) PROTOCOL.tdeeKcal = Number(c.tdee_kcal);
          PROTOCOL.dailyDeficit = PROTOCOL.baseKcal - PROTOCOL.tdeeKcal;
          PROTOCOL.weeklyDeficitTarget = PROTOCOL.dailyDeficit * 7;
          if (Number(c.goal_weight_max_kg)) PROTOCOL.goalWeightKg = Number(c.goal_weight_max_kg);
          if (Number(c.goal_waist_max_cm)) PROTOCOL.goalWaistCm = Number(c.goal_waist_max_cm);
        }
      } catch (_) {}

      // 1b) Push de borrados (tombstones) antes del pull para evitar resurrecciones
      const delDates = Object.keys(deletedLogs || {});
      let deleteFailed = false;
      for (const d of delDates) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
        const delRes = await supaFetch('/rest/v1/body_logs?date=eq.' + encodeURIComponent(d), {
          method: 'DELETE'
        });
        if (delRes.ok || delRes.status === 404) {
          delete deletedLogs[d];
        } else {
          deleteFailed = true;
        }
      }
      writeJsonStorage(KEYS.deletedLogs, deletedLogs);
      if (deleteFailed) throw new Error('delete');

      // 2) Push de fechas pendientes (body_logs)
      const pendingDates = Object.keys(syncQueue);
      for (const d of pendingDates) {
        const e = logs[d];
        if (!e) continue;
        const body = {
          date: d,
          weight_kg: Number.isFinite(e.weightKg) ? e.weightKg : null,
          waist_cm: Number.isFinite(e.waistCm) ? e.waistCm : null,
          bodyfat_pct: Number.isFinite(e.bodyFatPct) ? e.bodyFatPct : null,
          steps: Number(e.totalSteps) || null,
          notes: e.note || null,
          source: 'forma'
        };
        const up = await supaFetch('/rest/v1/body_logs?on_conflict=user_id,date', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify(body)
        });
        if (!up.ok) throw new Error('push');
      }

      // 3) Pull remoto (merge por updated_at, respetando tombstones)
      const pull = await supaFetch('/rest/v1/body_logs?select=date,weight_kg,waist_cm,bodyfat_pct,steps,notes,updated_at&order=date.asc');
      if (pull.ok && Array.isArray(pull.data)) {
        for (const r of pull.data) {
          const remTs = r.updated_at ? toEpochMs(r.updated_at) : 0;
          if (deletedLogs[r.date] && toEpochMs(deletedLogs[r.date]) >= remTs) continue;
          const local = logs[r.date];
          const localTs = local && local.updatedAt ? toEpochMs(local.updatedAt) : 0;
          if (local && localTs >= remTs) continue;
          logs[r.date] = Object.assign({}, local || {
            date: r.date, items: [], totalSteps: 0, totalKcalGross: 0, totalKcalNet: 0, totalMinutes: 0, totalKm: 0
          }, {
            weightKg: r.weight_kg !== null && r.weight_kg !== undefined ? Number(r.weight_kg) : null,
            waistCm: r.waist_cm !== null && r.waist_cm !== undefined ? Number(r.waist_cm) : null,
            bodyFatPct: r.bodyfat_pct !== null && r.bodyfat_pct !== undefined ? Number(r.bodyfat_pct) : null,
            totalSteps: r.steps !== null && r.steps !== undefined ? Number(r.steps) : ((local && local.totalSteps) || 0),
            note: r.notes !== null && r.notes !== undefined ? String(r.notes) : '',
            updatedAt: r.updated_at || ((local && local.updatedAt) || new Date().toISOString())
          });
        }
        writeJsonStorage(KEYS.logs, logs);
      }

      clearCloudDirty();
      try { localStorage.removeItem(KEYS.lastSyncError); } catch (_) {}
      try { localStorage.setItem(KEYS.lastSync, new Date().toISOString()); } catch (_) {}
      loadDateIntoHomeForm(document.getElementById('hl-date').value || getTodayIso());
      notifyOtherModules('forma-cloud-synced');
      if (manual) showToast('Sincronizado con Forma Cloud');
    } catch (_) {
      try { localStorage.setItem(KEYS.lastSyncError, 'Error de red con Forma Cloud'); } catch (_) {}
      if (manual) showToast('No se pudo sincronizar con Forma Cloud');
    } finally {
      syncBusy = false;
      renderHome();
      if (syncQueuedWhileBusy) {
        syncQueuedWhileBusy = false;
        setTimeout(() => syncWithSupabase(false), 200);
      }
    }
  }

  // ==================== EXPORTACIÓN DE DATOS ====================
  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJson() {
    const payload = {
      app: 'Forma by Luxx',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      logs,
      factors,
      customEquivalences,
      mealExtras
    };
    downloadFile(`forma_luxx_datos_${getTodayIso()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    showToast('Copia de tus datos descargada');
  }

  // ==================== MEALS MODULE ====================
  function renderQuotaChips() {
    const container = document.getElementById('rc-quota-chips');
    container.innerHTML = QUOTA_PRESETS.map((q) => `
      <button type="button" class="chip-btn ${q.id === selectedQuotaId ? 'is-active' : ''}" data-quota-id="${q.id}">
        ${escHtml(q.label)}
      </button>
    `).join('');

    container.querySelectorAll('button[data-quota-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = QUOTA_PRESETS.find((x) => x.id === btn.dataset.quotaId);
        if (!q) return;
        selectedQuotaId = q.id;
        document.getElementById('rc-target-grams').value = q.grams;
        document.getElementById('rc-direction').value = q.dir;
        if (q.factorId && factors.some((f) => f.id === q.factorId)) {
          document.getElementById('rc-factor-select').value = q.factorId;
        }
        renderQuotaChips();
        calcRawCooked();
      });
    });
  }

  function renderFactorsSelect() {
    const sel = document.getElementById('rc-factor-select');
    const prev = sel.value;
    sel.innerHTML = factors.map((f) => `
      <option value="${escHtml(f.id)}">${escHtml(f.name)} (${fmtDec2.format(f.factor)}x)</option>
    `).join('');
    if (prev && factors.some((f) => f.id === prev)) {
      sel.value = prev;
    }
  }

  function getCurrentCookingFactor() {
    if (rcMode === 'witness') {
      const wRaw = parseOptionalNum(document.getElementById('rc-witness-raw').value, 2);
      const wCooked = parseOptionalNum(document.getElementById('rc-witness-cooked').value, 2);
      if (!wRaw || !wCooked) return null;
      return wCooked / wRaw;
    }
    const selId = document.getElementById('rc-factor-select').value;
    const found = factors.find((f) => f.id === selId);
    return found ? found.factor : 0.76;
  }

  function calcRawCooked() {
    const dir = document.getElementById('rc-direction').value;
    const target = parseOptionalNum(document.getElementById('rc-target-grams').value, 1) || 0;
    const targetLabel = document.getElementById('rc-target-label');
    targetLabel.textContent = dir === 'raw_to_cooked' ? 'Tu cuota en crudo (g)' : 'Tu cuota en cocido (g)';

    const factor = getCurrentCookingFactor();
    const outMain = document.getElementById('rc-out-main');
    const outExplain = document.getElementById('rc-out-explain');
    const outKicker = document.getElementById('rc-out-kicker');
    const pill = document.getElementById('rc-factor-pill');
    const plateIn = parseOptionalNum(document.getElementById('rc-plate-check').value, 1);
    const plateRes = document.getElementById('rc-plate-result');

    if (!factor || factor <= 0 || target <= 0) {
      outMain.textContent = '-- g';
      pill.textContent = 'Factor --';
      outExplain.textContent = 'Ingresá pesos válidos en crudo y cocido.';
      plateRes.textContent = '--';
      return;
    }

    const pctDiff = Math.round((factor - 1) * 100);
    const pctLabel = pctDiff >= 0 ? `+${pctDiff}% hidratación` : `${pctDiff}% merma`;
    pill.textContent = `Factor ${fmtDec2.format(factor)}x`;

    let expectedCooked = target;
    let expectedRaw = target;

    if (dir === 'raw_to_cooked') {
      expectedCooked = Math.round(target * factor);
      expectedRaw = target;
      outKicker.textContent = 'Servite en el plato';
      outMain.textContent = `${fmtInt.format(expectedCooked)} g cocidos`;
      outExplain.textContent = `Para cubrir ${fmtInt.format(target)} g crudos (${pctLabel}).`;
    } else {
      expectedRaw = Math.round(target / factor);
      expectedCooked = target;
      outKicker.textContent = 'Pesá en crudo antes de cocinar';
      outMain.textContent = `${fmtInt.format(expectedRaw)} g crudos`;
      outExplain.textContent = `Para lograr ${fmtInt.format(target)} g cocidos (${pctLabel}).`;
    }

    if (plateIn && plateIn > 0) {
      const equivRaw = Math.round(plateIn / factor);
      const diffCooked = expectedCooked - plateIn;
      const diffTxt = Math.abs(diffCooked) <= 3
        ? 'justo en cuota'
        : (diffCooked > 0 ? `te faltan ${fmtInt.format(diffCooked)} g cocidos` : `te pasaste ${fmtInt.format(Math.abs(diffCooked))} g cocidos`);
      plateRes.textContent = `= ${fmtInt.format(equivRaw)} g crudos (${diffTxt})`;
    } else {
      plateRes.textContent = 'Ingresá gramos cocidos del plato';
    }
  }

  function handleSaveFactor() {
    const factor = getCurrentCookingFactor();
    if (!factor || factor <= 0) {
      showToast('Calculá primero un factor válido.');
      return;
    }
    const name = window.prompt('Nombre para guardar este factor de cocción:', 'Papa testigo hoy');
    if (!name || !name.trim()) return;
    const item = {
      id: `custom_${Date.now()}`,
      name: name.trim(),
      factor: Math.round(factor * 1000) / 1000,
      note: 'Calibrado con testigo real'
    };
    factors.unshift(item);
    writeJsonStorage(KEYS.factors, factors);
    touchMetaTs('factors');
    renderFactorsSelect();
    document.getElementById('rc-factor-select').value = item.id;
    scheduleCloudPush();
    showToast(`Factor guardado: ${item.name} (${fmtDec2.format(item.factor)}x)`);
  }

  // ==================== PARTIAL SWAPS & EQUIVALENCES ====================
  function renderSwapSelects() {
    const baseSel = document.getElementById('swap-base-select');
    const itemSel = document.getElementById('swap-item-select');
    if (!baseSel.options.length) {
      baseSel.innerHTML = SWAP_BASES.map((b) => `<option value="${b.id}">${escHtml(b.name)}</option>`).join('');
    }
    if (!itemSel.options.length) {
      itemSel.innerHTML = SWAP_ITEMS.map((it) => `<option value="${it.id}">${escHtml(it.name)}</option>`).join('');
    }
  }

  function calcPartialSwap() {
    const baseId = document.getElementById('swap-base-select').value;
    const itemId = document.getElementById('swap-item-select').value;
    const qty = parseOptionalNum(document.getElementById('swap-qty').value, 2) || 0;
    const mode = document.getElementById('swap-mode').value;

    const base = SWAP_BASES.find((b) => b.id === baseId) || SWAP_BASES[0];
    const itemObj = SWAP_ITEMS.find((i) => i.id === itemId) || SWAP_ITEMS[0];

    const customRow = document.getElementById('swap-custom-item-row');
    customRow.style.display = itemId === 'custom' ? 'grid' : 'none';
    document.getElementById('swap-qty-label').textContent = itemObj.unitLabel;

    const baseTotalKcal = Math.round((base.quotaG / 100) * base.kcalPer100);
    document.getElementById('swap-base-target-readonly').textContent = `${base.quotaG} g · ${baseTotalKcal} kcal`;

    let addedKcal = itemObj.kcal * qty;
    let addedCarbs = itemObj.carbs * qty;
    let addedName = itemObj.name.split(' (')[0];

    if (itemId === 'custom') {
      const cName = document.getElementById('swap-custom-name').value.trim() || 'Extra';
      const cKcal = parseOptionalNum(document.getElementById('swap-custom-kcal').value, 1) || 0;
      addedKcal = cKcal * qty;
      addedCarbs = addedKcal / 4;
      addedName = cName;
    }

    let discountG = 0;
    if (mode === 'carbs' && base.carbsPer100 > 0) {
      discountG = Math.round(addedCarbs / (base.carbsPer100 / 100));
    } else {
      discountG = Math.round(addedKcal / (base.kcalPer100 / 100));
    }

    const remainingG = Math.max(0, base.quotaG - discountG);
    const shortBaseName = base.name.split(' (')[0].split(' —')[0];
    const remainingKcal = Math.round((remainingG / 100) * base.kcalPer100);

    document.getElementById('swap-out-main').textContent = `${fmtInt.format(remainingG)} g de ${shortBaseName}`;
    const pill = document.getElementById('swap-discount-pill');
    if (discountG > base.quotaG) {
      pill.textContent = `Excede cuota (+${fmtInt.format(Math.round(addedKcal - baseTotalKcal))} kcal)`;
      pill.className = 'pill pill-amber tabular';
    } else {
      pill.textContent = `Descontás ${fmtInt.format(discountG)} g`;
      pill.className = 'pill pill-green tabular';
    }

    document.getElementById('swap-out-explain').textContent =
      `Sumás ${qty} × ${addedName} (${fmtInt.format(addedKcal)} kcal) y pesás ${fmtInt.format(remainingG)} g de ${shortBaseName} (${fmtInt.format(remainingKcal)} kcal).`;
  }

  function handleSaveSwapAsEquivalence() {
    const titleMain = document.getElementById('swap-out-main').textContent;
    const pillTxt = document.getElementById('swap-discount-pill').textContent;
    const explain = document.getElementById('swap-out-explain').textContent;
    const title = `${pillTxt} → ${titleMain}`;
    customEquivalences.unshift({
      id: `eq_${Date.now()}`,
      title,
      detail: explain
    });
    writeJsonStorage(KEYS.customEq, customEquivalences);
    touchMetaTs('customEquivalences');
    renderCustomEquivalences();
    scheduleCloudPush();
    showToast('Guardado en Mis Equivalencias');
  }

  function renderOfficialMatrix() {
    const el = document.getElementById('official-matrix-list');
    el.innerHTML = OFFICIAL_MATRIX.map((row) => `
      <div class="inset-row">
        <div class="inset-row-top">
          <span class="inset-row-title">${escHtml(row.group)}</span>
        </div>
        <div class="inset-row-desc">${escHtml(row.text)}</div>
      </div>
    `).join('');
  }

  function renderCustomEquivalences() {
    const el = document.getElementById('custom-eq-list');
    if (!customEquivalences.length) {
      el.innerHTML = `<div class="inset-row"><div class="inset-row-desc">Todavía no guardaste equivalencias personalizadas.</div></div>`;
      return;
    }
    el.innerHTML = customEquivalences.map((eq) => `
      <div class="inset-row">
        <div class="inset-row-top">
          <span class="inset-row-title">${escHtml(eq.title)}</span>
          <button type="button" class="btn btn-sm btn-ghost-danger" data-del-eq="${escHtml(eq.id)}">Quitar</button>
        </div>
        ${eq.detail ? `<div class="inset-row-desc">${escHtml(eq.detail)}</div>` : ''}
      </div>
    `).join('');

    el.querySelectorAll('button[data-del-eq]').forEach((btn) => {
      btn.addEventListener('click', () => {
        customEquivalences = customEquivalences.filter((x) => x.id !== btn.dataset.delEq);
        writeJsonStorage(KEYS.customEq, customEquivalences);
        touchMetaTs('customEquivalences');
        renderCustomEquivalences();
        scheduleCloudPush();
      });
    });
  }

  // ==================== WEEKEND EXTRAS ====================
  function renderExtras() {
    const dateEl = document.getElementById('ex-date');
    const dateIso = dateEl.value || getTodayIso();
    document.getElementById('extras-date-label').textContent = formatShortDate(dateIso);

    const list = Array.isArray(mealExtras[dateIso]) ? mealExtras[dateIso] : [];
    const dayExtrasKcal = list.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
    const totalDay = PROTOCOL.baseKcal + dayExtrasKcal;
    document.getElementById('ex-day-total').textContent = `${fmtInt.format(totalDay)} kcal`;

    // Últimos 7 días extras vs déficit objetivo (-3.808 kcal/sem)
    const dtParts = dateIso.split('-').map(Number);
    const refDt = new Date(dtParts[0], dtParts[1] - 1, dtParts[2]);
    let weekExtrasKcal = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(refDt);
      d.setDate(refDt.getDate() - i);
      const iso = getTodayIso(d);
      const dayItems = Array.isArray(mealExtras[iso]) ? mealExtras[iso] : [];
      weekExtrasKcal += dayItems.reduce((s, x) => s + (Number(x.kcal) || 0), 0);
    }
    const netWeekBalance = PROTOCOL.weeklyDeficitTarget + weekExtrasKcal;
    const wkEl = document.getElementById('ex-week-deficit');
    wkEl.textContent = `${netWeekBalance > 0 ? '+' : ''}${fmtInt.format(Math.round(netWeekBalance))} kcal`;
    wkEl.style.color = netWeekBalance <= -1500 ? 'var(--green)' : (netWeekBalance <= 0 ? 'var(--amber)' : 'var(--red)');

    const listEl = document.getElementById('ex-list');
    if (!list.length) {
      listEl.innerHTML = `<div class="inset-row"><div class="inset-row-desc">Sin extras cargados para el ${formatShortDate(dateIso)}. Día al 100% del plan (${fmtInt.format(PROTOCOL.baseKcal)} kcal).</div></div>`;
      return;
    }

    listEl.innerHTML = list.map((item) => `
      <div class="inset-row">
        <div class="inset-row-top">
          <span class="inset-row-title">${escHtml(item.name)}</span>
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="pill pill-amber tabular">+${fmtInt.format(item.kcal)} kcal</span>
            <button type="button" class="btn btn-sm btn-ghost-danger" data-del-extra="${escHtml(item.id)}">✕</button>
          </div>
        </div>
        <div class="inset-row-desc tabular">P: ${item.prot || 0} g · C: ${item.carbs || 0} g · G: ${item.fat || 0} g</div>
      </div>
    `).join('');

    listEl.querySelectorAll('button[data-del-extra]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mealExtras[dateIso] = (mealExtras[dateIso] || []).filter((x) => x.id !== btn.dataset.delExtra);
        if (!mealExtras[dateIso].length) delete mealExtras[dateIso];
        writeJsonStorage(KEYS.mealExtras, mealExtras);
        touchMetaTs('mealExtras', dateIso);
        renderExtras();
        renderHome();
        scheduleCloudPush();
      });
    });
  }

  function renderFixedMenu() {
    const el = document.getElementById('fixed-menu-list');
    if (!el || el.children.length) return;
    el.innerHTML = FIXED_MENU.map((m) => `
      <div class="menu-meal-row">
        <div class="menu-meal-head">
          <span>${escHtml(m.time)} · ${escHtml(m.title)}</span>
          <span class="menu-meal-macros tabular">${escHtml(m.macros)}</span>
        </div>
        <div class="menu-meal-body">${escHtml(m.body)}</div>
      </div>
    `).join('');
  }

  function renderMealsAll() {
    renderQuotaChips();
    renderFactorsSelect();
    calcRawCooked();
    renderSwapSelects();
    calcPartialSwap();
    renderOfficialMatrix();
    renderCustomEquivalences();
    renderExtras();
    renderFixedMenu();
  }

  // ==================== SERVICE WORKER & CACHE RESET ====================
  async function clearCacheAndReload() {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch (_) {}
    location.replace(location.pathname.replace(/index\.html$/, '') + '?updated=' + Date.now());
  }

  function initServiceWorker() {
    if (new URLSearchParams(location.search).get('reset') === '1') {
      clearCacheAndReload();
      return;
    }
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js', { scope: './' })
        .then((reg) => {
          if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
          return navigator.serviceWorker.ready;
        })
        .then(() => {
          swReady = true;
          updateSyncStatusUI();
        })
        .catch(() => updateSyncStatusUI());
    } else {
      updateSyncStatusUI();
    }
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Bottom tabbar
    document.querySelectorAll('.tabbar-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Home chart range (14 / Todo)
    document.querySelectorAll('[data-chart-range]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.chartRange === 'recent' ? 'recent' : 'all';
        if (next === homeChartRange) return;
        homeChartRange = next;
        try { localStorage.setItem(KEYS.chartRange, next); } catch (_) {}
        renderHome();
      });
    });

    // Home log form
    document.getElementById('hl-date').addEventListener('change', (e) => {
      if (e.target.value) loadDateIntoHomeForm(e.target.value);
    });
    document.getElementById('btn-save-home-log').addEventListener('click', handleSaveHomeLog);
    document.getElementById('btn-new-home-log').addEventListener('click', () => {
      document.getElementById('hl-date').value = getTodayIso();
      document.getElementById('hl-steps').value = '';
      document.getElementById('hl-weight').value = '';
      document.getElementById('hl-waist').value = '';
      document.getElementById('hl-fat').value = '';
      document.getElementById('hl-note').value = '';
      document.getElementById('log-form-status').textContent = 'Campos limpiados';
      showToast('Campos limpiados para carga nueva');
    });

    // History filters
    document.querySelectorAll('[data-log-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        logFilter = btn.dataset.logFilter;
        historyExpanded = false;
        document.querySelectorAll('[data-log-filter]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        renderHistoryList(Object.keys(logs).sort().reverse());
      });
    });

    document.getElementById('btn-history-more').addEventListener('click', () => {
      historyExpanded = !historyExpanded;
      renderHistoryList(Object.keys(logs).sort().reverse());
    });

    const settingsView = document.getElementById('settings-view');
    const emailIn = document.getElementById('supa-email');
    const passIn = document.getElementById('supa-password');
    const togglePassBtn = document.getElementById('btn-supa-toggle-password');
    togglePassBtn.addEventListener('click', () => {
      const hidden = passIn.type === 'password';
      passIn.type = hidden ? 'text' : 'password';
      togglePassBtn.textContent = hidden ? 'Ocultar' : 'Ver';
    });

    const openSettings = () => {
      const s = getSupaSession();
      if (s && s.email) emailIn.value = s.email;
      passIn.value = '';
      updateSyncStatusUI();
      settingsView.classList.add('is-open');
      document.documentElement.classList.add('is-settings-open');
      document.body.classList.add('is-settings-open');
    };
    const closeSettings = () => {
      settingsView.classList.remove('is-open');
      document.documentElement.classList.remove('is-settings-open');
      document.body.classList.remove('is-settings-open');
    };
    document.getElementById('btn-open-settings').addEventListener('click', openSettings);
    document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && settingsView.classList.contains('is-open')) closeSettings();
    });

    document.getElementById('btn-supa-login').addEventListener('click', () => {
      const email = emailIn.value.trim();
      const password = passIn.value;
      if (!email || !password) {
        showToast('Ingresá mail y contraseña.');
        return;
      }
      supaLogin(email, password);
      passIn.value = '';
    });
    document.getElementById('btn-supa-sync-now').addEventListener('click', () => {
      updateSyncStatusUI();
      syncWithSupabase(true);
    });
    document.getElementById('btn-supa-logout').addEventListener('click', () => {
      supaLogout();
      emailIn.value = '';
      passIn.value = '';
      updateSyncStatusUI();
      notifyOtherModules('forma-cloud-synced');
      showToast('Sesión cerrada');
    });

    document.querySelectorAll('[data-theme-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cfg = readThemeConfig();
        cfg.mode = btn.dataset.themeMode;
        setTheme(cfg);
      });
    });
    document.querySelectorAll('[data-theme-accent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cfg = readThemeConfig();
        cfg.accent = btn.dataset.themeAccent;
        setTheme(cfg);
      });
    });

    document.getElementById('btn-export-all-json').addEventListener('click', exportJson);
    document.getElementById('btn-force-app-update').addEventListener('click', clearCacheAndReload);
    const topbarResetBtn = document.getElementById('btn-topbar-reset');
    if (topbarResetBtn) topbarResetBtn.addEventListener('click', clearCacheAndReload);

    // Meals: Raw <-> Cooked
    document.querySelectorAll('[data-rc-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        rcMode = btn.dataset.rcMode;
        document.querySelectorAll('[data-rc-mode]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        document.getElementById('rc-witness-panel').style.display = rcMode === 'witness' ? 'block' : 'none';
        document.getElementById('rc-saved-panel').style.display = rcMode === 'saved' ? 'block' : 'none';
        calcRawCooked();
      });
    });
    ['rc-target-grams', 'rc-direction', 'rc-witness-raw', 'rc-witness-cooked', 'rc-factor-select', 'rc-plate-check']
      .forEach((id) => {
        document.getElementById(id).addEventListener('input', calcRawCooked);
        document.getElementById(id).addEventListener('change', calcRawCooked);
      });
    document.getElementById('btn-save-factor').addEventListener('click', handleSaveFactor);

    // Meals: Partial Swap & Equivalences
    document.querySelectorAll('[data-eq-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.eqTab;
        document.querySelectorAll('[data-eq-tab]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        document.getElementById('eq-panel-calc').style.display = t === 'calc' ? 'block' : 'none';
        document.getElementById('eq-panel-matrix').style.display = t === 'matrix' ? 'block' : 'none';
        document.getElementById('eq-panel-custom').style.display = t === 'custom' ? 'block' : 'none';
      });
    });
    ['swap-base-select', 'swap-item-select', 'swap-qty', 'swap-mode', 'swap-custom-name', 'swap-custom-kcal']
      .forEach((id) => {
        document.getElementById(id).addEventListener('input', calcPartialSwap);
        document.getElementById(id).addEventListener('change', calcPartialSwap);
      });
    document.getElementById('btn-save-custom-eq').addEventListener('click', handleSaveSwapAsEquivalence);
    document.getElementById('btn-add-custom-eq').addEventListener('click', () => {
      const title = document.getElementById('new-eq-title').value.trim();
      const detail = document.getElementById('new-eq-detail').value.trim();
      if (!title) {
        showToast('Escribí el título de la equivalencia.');
        return;
      }
      customEquivalences.unshift({ id: `eq_${Date.now()}`, title, detail });
      writeJsonStorage(KEYS.customEq, customEquivalences);
      touchMetaTs('customEquivalences');
      document.getElementById('new-eq-title').value = '';
      document.getElementById('new-eq-detail').value = '';
      renderCustomEquivalences();
      scheduleCloudPush();
      showToast('Equivalencia agregada');
    });

    // Meals: Weekend Extras
    document.getElementById('ex-date').addEventListener('change', renderExtras);
    document.getElementById('ex-preset-select').addEventListener('change', (e) => {
      const val = e.target.value;
      if (!val) return;
      const [name, kcal, p, c, g] = val.split('|');
      document.getElementById('ex-name').value = name || '';
      document.getElementById('ex-kcal').value = kcal || '';
      document.getElementById('ex-prot').value = p || '';
      document.getElementById('ex-carbs').value = c || '';
      document.getElementById('ex-fat').value = g || '';
    });
    document.getElementById('btn-add-extra-food').addEventListener('click', () => {
      const dateIso = document.getElementById('ex-date').value || getTodayIso();
      const name = document.getElementById('ex-name').value.trim();
      const kcal = parseOptionalNum(document.getElementById('ex-kcal').value, 0);
      if (!name || !kcal) {
        showToast('Ingresá nombre y calorías del extra.');
        return;
      }
      const prot = parseOptionalNum(document.getElementById('ex-prot').value, 1) || 0;
      const carbs = parseOptionalNum(document.getElementById('ex-carbs').value, 1) || 0;
      const fat = parseOptionalNum(document.getElementById('ex-fat').value, 1) || 0;

      if (!Array.isArray(mealExtras[dateIso])) mealExtras[dateIso] = [];
      mealExtras[dateIso].unshift({
        id: `ex_${Date.now()}`,
        name,
        kcal,
        prot,
        carbs,
        fat
      });
      writeJsonStorage(KEYS.mealExtras, mealExtras);
      touchMetaTs('mealExtras', dateIso);

      document.getElementById('ex-preset-select').value = '';
      document.getElementById('ex-name').value = '';
      document.getElementById('ex-kcal').value = '';
      document.getElementById('ex-prot').value = '';
      document.getElementById('ex-carbs').value = '';
      document.getElementById('ex-fat').value = '';
      renderExtras();
      renderHome();
      scheduleCloudPush();
      showToast(`Extra sumado (+${fmtInt.format(kcal)} kcal)`);
    });

    

    // Online / Offline & cross-frame sync
    window.addEventListener('online', () => {
      updateSyncStatusUI();
      if (supaLoggedIn()) syncWithSupabase(false);
    });
    window.addEventListener('offline', updateSyncStatusUI);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine && supaLoggedIn()) {
        if (Date.now() - lastAutoPullMs > 15000) {
          syncWithSupabase(false);
        }
      }
    });

    window.addEventListener('storage', () => {
      loadAppData();
      if (activeTab === 'home') renderHome();
    });

    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data) return;
      if (e.data.type === 'forma-logs-updated') {
        loadAppData();
        renderHome();
        scheduleCloudPush(e.data.date || null);
      } else if (e.data.type === 'forma-gym-updated') {
        loadAppData();
        renderHome();
      }
    });
  }

  // ==================== INIT ====================
  function init() {
    loadAppData();
    try {
      homeChartRange = localStorage.getItem(KEYS.chartRange) === 'recent' ? 'recent' : 'all';
    } catch (_) {
      homeChartRange = 'all';
    }
    const themeCfg = readThemeConfig();
    applyTheme(themeCfg, true);
    const darkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (darkMq) {
      const onSchemeChange = () => {
        const cfg = readThemeConfig();
        if (cfg.mode === 'auto') applyTheme(cfg, true);
      };
      if (darkMq.addEventListener) darkMq.addEventListener('change', onSchemeChange);
      else if (darkMq.addListener) darkMq.addListener(onSchemeChange);
    }

    const todayIso = getTodayIso();
    document.getElementById('ex-date').value = todayIso;
    loadDateIntoHomeForm(todayIso);

    bindEvents();
    renderHome();
    renderMealsAll();
    initServiceWorker();

    const hashTab = (location.hash || '').replace('#', '').toLowerCase();
    if (['home', 'gym', 'neat', 'meals'].includes(hashTab) && hashTab !== 'home') {
      switchTab(hashTab);
    }

    if (navigator.onLine && supaLoggedIn()) {
      setTimeout(() => syncWithSupabase(false), 150);
    }
  }

  init();
})();
