      // ============================================================
      // 13. FORMA CLOUD (SUPABASE) — PLAN OFICIAL + REVISIÓN SEMANAL + SESIONES
      // ============================================================
      const SUPABASE_URL = 'https://eklxzvtujvisvjtblohf.supabase.co';
      const SUPABASE_PUB = 'sb_publishable_03Yk50XAz5ydyK5aBjwTSA_w5xtzSMP';
      const SUPA_SESSION_KEY = 'forma_supabase_session_v1';
      const PLAN_CACHE_KEY = 'forma_plan_cache_v3';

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

      // --- PLAN (estructura oficial, independiente de la sesión real) ---
      let PLAN = (function () {
        try { return JSON.parse(localStorage.getItem(PLAN_CACHE_KEY) || 'null'); } catch (_) { return null; }
      })();
      if (!PLAN) PLAN = { version: '', updatedAt: '', constants: null, days: {} };

      function planVersionLabel() {
        return (PLAN && PLAN.version) ? PLAN.version : '';
      }

      function mapSupabaseExercise(row) {
        const cat = matchCatalogForSheetRow(row.name || '');
        const base = cat ? createExerciseInstance({ order: row.order_key, catId: cat.id }) : {
          uid: 'sp_' + Math.random().toString(36).slice(2, 8),
          catId: '__plan__',
          order: row.order_key || '•',
          name: row.name || '',
          isPosture: false,
          variant: 'Estándar',
          variants: ['Estándar'],
          weight: 0,
          weightMode: 'total',
          weightEdited: false,
          perSetWeight: false,
          step: 2.5,
          equipType: 'libre',
          repMin: 8,
          repMax: 12,
          sets: [{ reps: 10, weight: 0, done: false, doneL: false, doneR: false }],
          rir: '1-2',
          restSec: 90,
          badges: [],
          cue: '',
          refS7: '',
          notes: ''
        };
        base.order = row.order_key || base.order;
        base.name = row.name || base.name;
        base.rir = row.rir || base.rir;
        base.notes = row.notes || base.notes;
        base.refS7 = row.target_weight_expr || base.refS7;
        const wNum = row.target_weight_kg !== null && row.target_weight_kg !== undefined ? Number(row.target_weight_kg) : NaN;
        if (!isNaN(wNum)) {
          base.weight = wNum;
          if (row.weight_mode) base.weightMode = row.weight_mode;
        } else if (row.weight_mode === 'bodyweight') {
          base.weight = 0;
          base.weightMode = 'bodyweight';
        } else if (row.weight_mode) {
          base.weightMode = row.weight_mode;
        }
        const rMin = row.target_reps_min !== null && row.target_reps_min !== undefined ? Number(row.target_reps_min) : null;
        const rMax = row.target_reps_max !== null && row.target_reps_max !== undefined ? Number(row.target_reps_max) : null;
        if (rMin !== null && rMax !== null && !isNaN(rMin) && !isNaN(rMax)) { base.repMin = rMin; base.repMax = rMax; }
        const nSets = row.target_sets ? Number(row.target_sets) : null;
        if (nSets && !isNaN(nSets)) {
          base.sets = Array.from({ length: nSets }, () => ({ reps: (rMax && !isNaN(rMax)) ? rMax : 10, weight: base.weight, done: false, doneL: false, doneR: false }));
        } else {
          base.sets.forEach((s) => { s.weight = base.weight; });
        }
        return base;
      }

      function planBaselineFor(ex) {
        const list = (PLAN && PLAN.days && PLAN.days[state.activeDay]) || [];
        return list.find((p) =>
          p.catId === ex.catId ||
          (p.name && ex.name && normalizeTxt(p.name) === normalizeTxt(ex.name))
        ) || null;
      }

      async function fetchPlanFromSupabase() {
        if (!supaLoggedIn()) return false;
        const daysRes = await supaFetch('/rest/v1/routine_days?select=id,day_key,label&order=day_key.asc');
        if (!daysRes.ok || !Array.isArray(daysRes.data)) return false;
        const exRes = await supaFetch('/rest/v1/routine_exercises?select=day_id,order_key,name,sets_expr,target_sets,target_reps_min,target_reps_max,rir,target_weight_expr,target_weight_kg,weight_mode,notes&order=order_key.asc');
        const verRes = await supaFetch('/rest/v1/plan_versions?select=version,constants&active=eq.true&order=created_at.desc&limit=1');
        const verRow = (Array.isArray(verRes.data) && verRes.data[0]) ? verRes.data[0] : null;
        const dayIdToKey = {};
        for (const d of daysRes.data) dayIdToKey[d.id] = d.day_key;
        const byDay = {};
        for (const row of (Array.isArray(exRes.data) ? exRes.data : [])) {
          const dk = dayIdToKey[row.day_id];
          if (!dk) continue;
          if (!byDay[dk]) byDay[dk] = [];
          byDay[dk].push(row);
        }
        PLAN.version = verRow ? verRow.version : (PLAN.version || '');
        PLAN.constants = verRow ? verRow.constants : (PLAN.constants || null);
        PLAN.days = byDay;
        PLAN.updatedAt = new Date().toISOString();
        try { localStorage.setItem(PLAN_CACHE_KEY, JSON.stringify(PLAN)); } catch (_) {}
        try { localStorage.setItem('forma_plan_version_v1', PLAN.version); } catch (_) {}
        updateSyncStatusUI();
        return true;
      }

      function applyPlanToState() {
        let changed = false;
        ['torso_a', 'pierna_a', 'torso_b', 'pierna_b'].forEach((dk) => {
          const planRows = (PLAN.days && PLAN.days[dk]) || [];
          if (!planRows.length) return;
          const current = (state.days && state.days[dk]) || [];
          const anyDone = current.some((ex) => (ex.sets || []).some((s) => s.done || s.doneL || s.doneR));
          if (anyDone) return; // nunca pisar una sesión en curso
          const prevNotes = {};
          current.forEach((ex) => { if (ex.notes && ex.notes.trim()) prevNotes[ex.catId] = ex.notes; });
          const next = planRows.map(mapSupabaseExercise);
          next.forEach((ex) => { if (prevNotes[ex.catId]) ex.notes = prevNotes[ex.catId]; });
          state.days[dk] = next;
          changed = true;
        });
        if (changed) { saveState(); renderActiveView(true); }
      }

      // --- REVISIÓN SEMANAL (propuestas con aceptar/rechazar) ---
      async function fetchWeeklyReviews() {
        if (!supaLoggedIn()) return;
        const res = await supaFetch('/rest/v1/weekly_reviews?select=id,week_label,analysis,status,review_changes(id,day_key,exercise_ref,field,from_value,to_value,rationale,status)&status=eq.proposed&order=created_at.desc&limit=3');
        if (!res.ok || !Array.isArray(res.data)) return;
        renderReviewBanner(res.data);
      }

      function renderReviewBanner(reviews) {
        let box = document.getElementById('review-banner');
        if (!box) {
          box = document.createElement('div');
          box.id = 'review-banner';
          const view = document.getElementById('workout-view');
          view.insertBefore(box, view.firstChild);
        }
        const active = reviews.filter((r) => (r.review_changes || []).some((c) => c.status === 'proposed'));
        if (!active.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
        box.style.display = 'block';
        box.innerHTML = '';
        const DAY_LBL = { torso_a: 'Torso A', pierna_a: 'Pierna A', torso_b: 'Torso B', pierna_b: 'Pierna B' };
        active.forEach((review) => {
          const card = document.createElement('div');
          card.className = 'review-card';
          const title = document.createElement('div');
          title.className = 'review-title';
          title.textContent = '📋 Revisión semanal — ' + (review.week_label || 'propuestas del Sistema Maestro');
          card.appendChild(title);
          if (review.analysis) {
            const a = document.createElement('p');
            a.className = 'review-analysis';
            a.textContent = review.analysis;
            card.appendChild(a);
          }
          (review.review_changes || []).forEach((ch) => {
            if (ch.status !== 'proposed') return;
            const row = document.createElement('div');
            row.className = 'review-row';
            const txt = document.createElement('span');
            txt.className = 'review-text';
            txt.textContent = (ch.day_key ? (DAY_LBL[ch.day_key] || ch.day_key) + ' · ' : '') +
              (ch.exercise_ref || '') + ': ' + ch.field + ' ' + (ch.from_value || '—') + ' → ' + (ch.to_value || '—');
            row.appendChild(txt);
            const okBtn = document.createElement('button');
            okBtn.type = 'button';
            okBtn.className = 'hud-btn positive';
            okBtn.textContent = 'Aceptar';
            okBtn.addEventListener('click', () => decideReviewChange(review, ch, 'accepted'));
            const noBtn = document.createElement('button');
            noBtn.type = 'button';
            noBtn.className = 'hud-btn';
            noBtn.textContent = 'Rechazar';
            noBtn.addEventListener('click', () => decideReviewChange(review, ch, 'rejected'));
            row.appendChild(okBtn);
            row.appendChild(noBtn);
            card.appendChild(row);
          });
          box.appendChild(card);
        });
      }

      async function decideReviewChange(review, ch, decision) {
        const upd = await supaFetch('/rest/v1/review_changes?id=eq.' + encodeURIComponent(ch.id), {
          method: 'PATCH',
          body: JSON.stringify({ status: decision })
        });
        if (!upd.ok) { showToast('No se pudo guardar la decisión (reintentá)'); return; }
        if (decision === 'accepted') {
          await applyReviewChangeToPlan(ch);
        }
        const still = await supaFetch('/rest/v1/review_changes?select=id&review_id=eq.' + encodeURIComponent(review.id) + '&status=eq.proposed');
        if (still.ok && Array.isArray(still.data) && still.data.length === 0) {
          await supaFetch('/rest/v1/weekly_reviews?id=eq.' + encodeURIComponent(review.id), {
            method: 'PATCH',
            body: JSON.stringify({ status: decision === 'accepted' ? 'accepted' : 'rejected' })
          });
        }
        showToast(decision === 'accepted' ? '✅ Sobre carga aceptada — plan actualizado' : 'Cambio rechazado');
        fetchPlanFromSupabase().then(() => { applyPlanToState(); fetchWeeklyReviews(); });
      }

      async function applyReviewChangeToPlan(ch) {
        const fieldMap = { target_weight_kg: 'target_weight_kg', target_reps_min: 'target_reps_min', target_reps_max: 'target_reps_max', target_sets: 'target_sets' };
        const field = fieldMap[ch.field] || null;
        if (!field || ch.to_value === null || ch.to_value === undefined || ch.to_value === '') return;
        const dayRes = await supaFetch('/rest/v1/routine_days?select=id&day_key=eq.' + encodeURIComponent(ch.day_key || ''));
        if (!dayRes.ok || !Array.isArray(dayRes.data) || !dayRes.data.length) return;
        const dayId = dayRes.data[0].id;
        const exRes = await supaFetch('/rest/v1/routine_exercises?select=id&day_id=eq.' + encodeURIComponent(dayId) + '&name=eq.' + encodeURIComponent(ch.exercise_ref || ''));
        if (!exRes.ok || !Array.isArray(exRes.data)) return;
        for (const row of exRes.data) {
          const val = Number(String(ch.to_value).replace(',', '.'));
          await supaFetch('/rest/v1/routine_exercises?id=eq.' + encodeURIComponent(row.id), {
            method: 'PATCH',
            body: JSON.stringify({ [field]: isNaN(val) ? ch.to_value : val })
          });
        }
      }

      // --- SESIONES → FORMA CLOUD ---
      async function pushSessionToSupabase(record) {
        if (!supaLoggedIn() || !navigator.onLine) return;
        try {
          const dateIso = (record.isoDate || new Date().toISOString()).slice(0, 10);
          const sessRes = await supaFetch('/rest/v1/sessions?on_conflict=user_id,date,day_key', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
            body: JSON.stringify({
              day_key: record.dayId,
              date: dateIso,
              duration_min: record.durationSec ? Math.max(1, Math.round(record.durationSec / 60)) : null,
              notes: record.notes ? String(record.notes).slice(0, 500) : null,
              source: 'forma'
            })
          });
          if (!sessRes.ok || !Array.isArray(sessRes.data) || !sessRes.data.length) return;
          const sessionId = sessRes.data[0].id;
          const rows = [];
          (record.exercises || []).forEach((ex) => {
            (ex.sets || []).forEach((s, i) => {
              const wNum = (s.weight !== undefined && s.weight !== null) ? Number(s.weight) : NaN;
              rows.push({
                session_id: sessionId,
                exercise_ref: String(ex.name || ex.catId).slice(0, 120),
                set_index: i + 1,
                reps: s.reps || null,
                weight_kg: isNaN(wNum) ? null : wNum,
                rir: ex.rir || null,
                done: true
              });
            });
          });
          if (rows.length) {
            await supaFetch('/rest/v1/session_sets', { method: 'POST', body: JSON.stringify(rows) });
          }
          showToast('✅ Sesión sincronizada con Forma Cloud');
        } catch (_) {
          showToast('Sesión guardada local · cloud pendiente');
        }
      }
