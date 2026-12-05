  // Forma Cloud (Supabase) — login y REST
  const SUPABASE_URL = 'https://eklxzvtujvisvjtblohf.supabase.co';
  const SUPABASE_PUB = 'sb_publishable_03Yk50XAz5ydyK5aBjwTSA_w5xtzSMP';
  const SUPA_SESSION_KEY = 'forma_supabase_session_v1';
  let PLAN_VERSION = (function () {
    try { return localStorage.getItem('forma_plan_version_v1') || ''; } catch (_) { return ''; }
  })();

  function getSupaSession() {
    try { return JSON.parse(localStorage.getItem(SUPA_SESSION_KEY) || 'null'); } catch (_) { return null; }
  }

  function supaLoggedIn() {
    const s = getSupaSession();
    return !!(s && s.access_token && (!s.expires_at || Date.now() < s.expires_at));
  }

  function supaLogout() {
    try { localStorage.removeItem(SUPA_SESSION_KEY); } catch (_) {}
  }

  async function supaFetch(path, options = {}) {
    const s = getSupaSession();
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
    const sheet = document.getElementById('sync-sheet');
    if (sheet) sheet.classList.add('is-open');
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
