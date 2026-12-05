    const syncSheet = document.getElementById('sync-sheet');
    const emailIn = document.getElementById('supa-email');
    const passIn = document.getElementById('supa-password');
    const togglePassBtn = document.getElementById('btn-supa-toggle-password');
    togglePassBtn.addEventListener('click', () => {
      const hidden = passIn.type === 'password';
      passIn.type = hidden ? 'text' : 'password';
      togglePassBtn.textContent = hidden ? 'Ocultar' : 'Ver';
    });
    document.getElementById('btn-open-sync-sheet').addEventListener('click', () => {
      const s = getSupaSession();
      if (s && s.email) emailIn.value = s.email;
      passIn.value = '';
      updateSyncStatusUI();
      syncSheet.classList.add('is-open');
    });
    document.getElementById('btn-close-sync-sheet').addEventListener('click', () => {
      syncSheet.classList.remove('is-open');
    });
    syncSheet.addEventListener('click', (e) => {
      if (e.target === syncSheet) syncSheet.classList.remove('is-open');
    });
    document.getElementById('btn-supa-login').addEventListener('click', () => {
      const email = emailIn.value.trim();
      const password = passIn.value;
      if (!email || !password) {
        showToast('Ingresá mail y contraseña.');
        return;
      }
      supaLogin(email, password).then((ok) => {
        if (ok) syncSheet.classList.remove('is-open');
      });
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
      showToast('Sesión cerrada');
    });
    document.getElementById('btn-sheet-csv').addEventListener('click', exportCsv);
    document.getElementById('btn-sheet-copy').addEventListener('click', copySheetsRows);
    document.getElementById('btn-sheet-json-out').addEventListener('click', exportJson);
    document.getElementById('btn-sheet-json-in').addEventListener('click', () => {
      document.getElementById('in-sheet-import-json').click();
    });
    document.getElementById('in-sheet-import-json').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        importJson(e.target.files[0]);
        e.target.value = '';
      }
    });
    document.getElementById('btn-force-app-update').addEventListener('click', clearCacheAndReload);
