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
          if (Number(c.goal_weight_max_kg)) PROTOCOL.goalWeightKg = Number(c.goal_weight_max_kg);
          if (Number(c.goal_waist_max_cm)) PROTOCOL.goalWaistCm = Number(c.goal_waist_max_cm);
        }
      } catch (_) {}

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

      // 3) Pull remoto (merge por updated_at)
      const pull = await supaFetch('/rest/v1/body_logs?select=date,weight_kg,waist_cm,bodyfat_pct,steps,notes,updated_at&order=date.asc');
      if (pull.ok && Array.isArray(pull.data)) {
        for (const r of pull.data) {
          const local = logs[r.date];
          const remTs = r.updated_at ? toEpochMs(r.updated_at) : 0;
          const localTs = local && local.updatedAt ? toEpochMs(local.updatedAt) : 0;
          if (local && localTs >= remTs) continue;
          logs[r.date] = Object.assign({}, local || {
            date: r.date, items: [], totalSteps: 0, totalKcalGross: 0, totalKcalNet: 0, totalMinutes: 0, totalKm: 0
          }, {
            weightKg: r.weight_kg !== null && r.weight_kg !== undefined ? Number(r.weight_kg) : ((local && local.weightKg) || null),
            waistCm: r.waist_cm !== null && r.waist_cm !== undefined ? Number(r.waist_cm) : ((local && local.waistCm) || null),
            bodyFatPct: r.bodyfat_pct !== null && r.bodyfat_pct !== undefined ? Number(r.bodyfat_pct) : ((local && local.bodyFatPct) || null),
            totalSteps: r.steps !== null && r.steps !== undefined ? Number(r.steps) : ((local && local.totalSteps) || 0),
            note: r.notes || ((local && local.note) || ''),
            updatedAt: r.updated_at || ((local && local.updatedAt) || new Date().toISOString())
          });
        }
        writeJsonStorage(KEYS.logs, logs);
      }

      clearCloudDirty();
      try { localStorage.removeItem(KEYS.lastSyncError); } catch (_) {}
      try { localStorage.setItem(KEYS.lastSync, new Date().toISOString()); } catch (_) {}
      loadDateIntoHomeForm(document.getElementById('hl-date').value || getTodayIso());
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
