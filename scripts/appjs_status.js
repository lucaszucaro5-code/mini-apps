  function updateSyncStatusUI() {
    const dot = document.getElementById('topbar-sync-dot');
    const label = document.getElementById('topbar-sync-label');
    const pendingCount = Object.keys(syncQueue).length;
    const dirty = isCloudDirty();
    const logged = supaLoggedIn();
    const lastErr = String(localStorage.getItem(KEYS.lastSyncError) || '');
    const qBadge = document.getElementById('sync-queue-badge');
    const summary = document.getElementById('home-sync-summary');
    const sheetDetail = document.getElementById('sheet-sync-detail');

    const pendTotal = dirty ? Math.max(1, pendingCount) : pendingCount;
    qBadge.textContent = pendTotal === 1 ? '1 pendiente' : `${pendTotal} pendientes`;

    if (!navigator.onLine) {
      dot.className = 'sync-dot is-offline';
      label.textContent = pendTotal > 0 ? `Offline (${pendTotal})` : 'Sin conexión';
      summary.textContent = `Modo offline activo. Tus ${Object.keys(logs).length} días están a salvo en este dispositivo${pendTotal ? ' (hay cambios esperando señal)' : ''}.`;
    } else if (!logged) {
      dot.className = 'sync-dot is-pending';
      label.textContent = 'Conectar cuenta';
      summary.textContent = 'Guardado local activo. Tocá la píldora superior derecha para entrar con tu cuenta y sincronizar con Forma Cloud.';
    } else if (pendTotal > 0) {
      dot.className = 'sync-dot is-pending';
      label.textContent = `Pendiente (${pendTotal})`;
      summary.textContent = lastErr
        ? `Pendiente de sync (${lastErr}). Tocá Sincronizar para reintentar.`
        : 'Cambios listos para sincronizar con Forma Cloud.';
    } else {
      dot.className = 'sync-dot';
      label.textContent = swReady ? 'Sincronizado' : 'En línea';
      const lastIso = localStorage.getItem(KEYS.lastSync);
      summary.textContent = lastIso
        ? `Cuenta conectada · Último sync: ${new Date(lastIso).toLocaleString('es-AR')}.`
        : 'Cuenta conectada · Listo para sincronizar.';
    }

    if (sheetDetail) {
      sheetDetail.textContent = logged
        ? `Plan ${PLAN_VERSION ? PLAN_VERSION : 'local'} · Sincronización automática al abrir con internet.`
        : 'Entrá con tu mail y contraseña de Forma Cloud (una sola vez por dispositivo).';
    }
  }
