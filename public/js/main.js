'use strict';
/* Arranque: sesion, navegacion entre secciones y tiempo real. */
App.main = (function () {
  const { $, $$, avatar, toast } = App.ui;
  const TABS = ['inicio', 'chat', 'biblia', 'oracion', 'agenda', 'predicas', 'miembros'];
  let tab = 'inicio';
  let stream = null;
  let started = false;

  function currentTab() { return tab; }

  function go(name) {
    if (!TABS.includes(name)) name = 'inicio';
    tab = name;
    TABS.forEach((t) => $('#view-' + t).classList.toggle('hidden', t !== name));
    $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    window.scrollTo(0, 0);
    if (name === 'chat') App.chat.onVisible();
    if (name === 'biblia') App.bible.show();
  }

  function setMe(user) {
    App.state.me = user;
    $('#me-avatar').innerHTML = avatar(user, 34);
    $('#me-name').textContent = user.name;
    $$('[data-perm]').forEach((el) => el.classList.toggle('hidden', !App.can(el.dataset.perm)));
    App.home.refreshMe();
  }

  function showScreen(id) {
    ['auth-screen', 'pending-screen'].forEach((s) => {
      $('#' + s).classList.toggle('hidden', s !== id);
      $('#' + s).classList.toggle('flex', s === id);
    });
    $('#app').classList.toggle('hidden', id !== 'app');
  }

  function showAuth() {
    if (stream) { stream.close(); stream = null; }
    clearInterval(pendingTimer);
    // Si ya se habia cargado la app, recarga limpia para no dejar datos de otra sesion.
    if (started) { location.href = '/'; return; }
    showScreen('auth-screen');
  }

  // Cuenta registrada pero aun no aprobada: pantalla de espera que se revisa sola.
  let pendingTimer = null;
  function showPending(user) {
    if (stream) { stream.close(); stream = null; }
    if (user) $('#pending-name').textContent = user.name.split(' ')[0];
    showScreen('pending-screen');
    clearInterval(pendingTimer);
    pendingTimer = setInterval(async () => {
      try {
        const r = await App.api.get('/api/me');
        if (r.user.status === 'activo') {
          clearInterval(pendingTimer);
          toast('Tu cuenta fue aprobada. Bienvenido!');
          start(r.user);
        }
      } catch (e) { /* api.js se encarga si la sesion termino */ }
    }, 15000);
  }

  // Vuelve a leer mis datos (por ejemplo, si el Super Admin cambio mis permisos).
  async function refreshMe() {
    try {
      const r = await App.api.get('/api/me');
      if (r.user.status !== 'activo') return showPending(r.user);
      const before = JSON.stringify([App.state.me.role, App.state.me.perms]);
      setMe(r.user);
      if (before !== JSON.stringify([r.user.role, r.user.perms])) {
        toast('Tus permisos fueron actualizados: ahora eres ' + App.ROLE_LABELS[r.user.role]);
        App.home.render();
        App.agenda.render();
        App.sermons.load();
        App.prayers.load();
        App.members.load();
        App.chat.renderList();
      }
    } catch (e) { /* api.js se encarga */ }
  }

  async function start(user) {
    if (user.status !== 'activo') return showPending(user);
    clearInterval(pendingTimer);
    setMe(user);
    showScreen('app');
    if (location.search.includes('invitacion')) history.replaceState(null, '', '/' + location.hash);
    go((location.hash || '#inicio').slice(1));
    if (started) return;
    started = true;
    App.verses.render();
    App.home.render();
    App.prayers.load();
    App.sermons.load();
    App.home.load();
    await Promise.all([App.members.loadMinistries(), App.members.load(), App.agenda.load(), App.chat.loadChannels()]);
    connect();
  }

  /* ---- tiempo real ---- */
  function connect() {
    if (stream) stream.close();
    stream = new EventSource('/api/stream?token=' + encodeURIComponent(App.api.token()));
    stream.onmessage = (e) => {
      let ev;
      try { ev = JSON.parse(e.data); } catch (err) { return; }
      const mine = ev.by && ev.by === App.state.me.id;
      switch (ev.type) {
        case 'message': App.chat.onMessage(ev); break;
        case 'channels': App.chat.loadChannels(); break;
        case 'posts': if (!mine) App.home.load(); break;
        case 'prayers':
          if (!mine) App.prayers.load();
          if (ev.review && !mine) { toast('Hay una nueva peticion de oracion por revisar'); notify('Peticion de oracion', 'Hay una nueva peticion por revisar'); }
          break;
        case 'events': if (!mine) App.agenda.load(); break;
        case 'sermons': if (!mine) App.sermons.load(); break;
        case 'members': App.members.load(); break;
        case 'ministries': App.members.loadMinistries(); break;
        case 'me': refreshMe(); break;
        case 'pending':
          App.members.load();
          toast('🙋 ' + ev.name + ' pidio unirse a la comunidad. Revisalo en Miembros.');
          notify('Nueva solicitud', ev.name + ' pidio unirse a la comunidad');
          break;
        case 'logout':
          // El servidor cerro esta sesion (cuenta suspendida o clave cambiada).
          stream.close();
          App.api.setToken('');
          location.href = '/';
          break;
        case 'online':
          App.state.online = new Set(ev.ids);
          App.members.render();
          App.chat.renderList();
          App.chat.updateHeadSub();
          break;
      }
    };
    stream.onerror = async () => {
      // Si la sesion caduco, vuelve a la pantalla de acceso.
      if (stream.readyState === EventSource.CLOSED) {
        try { await App.api.get('/api/me'); setTimeout(connect, 5000); } catch (err) { /* api.js muestra login */ }
      }
    };
  }

  /* ---- notificaciones del sistema (cuando la app esta en segundo plano) ---- */
  function notify(title, body) {
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    try { new Notification(title, { body, icon: '/icons/icon-192.png', tag: 'chat' }); } catch (e) { /* algunos moviles no lo permiten */ }
  }
  async function askNotifications() {
    if (!('Notification' in window)) return toast('Tu navegador no permite notificaciones', 'error');
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Notificaciones activadas' : 'Notificaciones bloqueadas en el navegador', p === 'granted' ? '' : 'error');
  }

  async function logout() {
    try { await App.api.post('/api/auth/logout'); } catch (e) { /* igual se cierra */ }
    App.api.setToken('');
    App.ui.closeModal();
    location.href = '/';
  }

  /* ---- instalar como app ---- */
  function setupPwa() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    let deferred = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferred = e;
      $('#install-btn').classList.remove('hidden');
    });
    $('#install-btn').addEventListener('click', async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      $('#install-btn').classList.add('hidden');
    });
  }

  async function boot() {
    App.auth.init();
    App.home.init();
    App.chat.init();
    App.prayers.init();
    App.agenda.init();
    App.sermons.init();
    App.members.init();
    App.bible.init();
    setupPwa();

    $$('[data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
    document.addEventListener('click', (e) => {
      const g = e.target.closest('[data-goto]');
      if (g) go(g.dataset.goto);
    });
    $('#me-btn').addEventListener('click', App.members.openProfile);
    $('#pending-logout').addEventListener('click', logout);
    window.addEventListener('hashchange', () => { if (App.state.me) go(location.hash.slice(1)); });

    try {
      const cfg = await App.api.get('/api/config');
      App.state.churchName = cfg.churchName;
      App.state.phoneVerify = !!cfg.phoneVerify;
      document.title = cfg.churchName;
      $$('.church-name').forEach((el) => { el.textContent = cfg.churchName; });
    } catch (e) { /* se usa el nombre por defecto */ }

    try {
      const res = await fetch('/api/health');
      const h = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAuth();
        $('#auth-error').textContent = 'Sin conexion a la base de datos (' + (h.connection || '?') + '). ' +
          (h.error || '') + '. ' + (h.hint || 'Intenta en unos minutos o avisa al administrador.');
        return;
      }
    } catch (e) { /* sin red: se sigue y la app mostrara el error */ }

    if (!App.api.token()) return showAuth();
    try {
      const r = await App.api.get('/api/me');
      start(r.user);
    } catch (e) {
      if (App.api.token()) {
        // Sin conexion pero con sesion guardada: muestra el error.
        showAuth();
        $('#auth-error').textContent = e.message;
      }
    }
  }

  document.addEventListener('DOMContentLoaded', boot);

  return { go, currentTab, start, showAuth, showPending, refreshMe, setMe, logout, notify, askNotifications };
})();
