'use strict';
/* Transmision en vivo: aviso rojo en Inicio mientras la iglesia transmite el culto. */
App.live = (function () {
  const { $, esc, toast, setBusy } = App.ui;
  let live = { on: false, url: '', title: '' };

  function youtubeId(url) {
    const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(url || '');
    return m ? m[1] : '';
  }

  function render() {
    const el = $('#live-banner');
    el.classList.toggle('hidden', !live.on);
    if (!live.on) return;
    el.innerHTML = '<div class="rounded-2xl p-4 bg-gradient-to-r from-rose-600 to-red-500 text-white shadow flex items-center gap-3">' +
      '<span class="relative flex w-3 h-3 shrink-0"><span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span><span class="relative inline-flex rounded-full w-3 h-3 bg-white"></span></span>' +
      '<div class="flex-1 min-w-0"><p class="text-xs font-extrabold uppercase tracking-wider">En vivo ahora</p><p class="font-bold truncate">' + esc(live.title) + '</p></div>' +
      '<button type="button" data-live-watch class="shrink-0 px-4 py-2 rounded-xl bg-white text-rose-600 font-bold text-sm"><i class="fa-solid fa-play mr-1"></i>Ver</button></div>';
  }

  async function load() {
    try { live = await App.api.get('/api/live'); } catch (e) { return; }
    render();
  }

  function watch() {
    const yt = youtubeId(live.url);
    if (!yt) return window.open(live.url, '_blank', 'noopener');
    App.ui.openModal(App.ui.modalHeader(live.title, 'fa-tower-broadcast') +
      '<div class="p-3"><iframe class="w-full aspect-video rounded-xl" src="https://www.youtube-nocookie.com/embed/' + esc(yt) + '?autoplay=1" title="' + esc(live.title) + '" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>' +
      '<a href="' + esc(live.url) + '" target="_blank" rel="noopener" class="block text-center text-sm font-bold text-blue-800 hover:underline mt-3">Abrir en YouTube</a></div>');
  }

  // Pastores: avisar que empezo o termino la transmision.
  function openAdmin() {
    App.ui.openModal(App.ui.modalHeader('Transmision en vivo', 'fa-tower-broadcast') +
      '<form id="live-form" class="p-5 space-y-3">' +
        '<p class="text-sm text-slate-600">Cuando empiecen a transmitir, pega el enlace y toca <b>Avisar que estamos en vivo</b>. A todos les llega una notificacion.</p>' +
        '<label class="block"><span class="field-label">Titulo</span><input name="title" maxlength="100" class="field" value="' + esc(live.title || 'Culto dominical') + '" /></label>' +
        '<label class="block"><span class="field-label">Enlace de YouTube, Facebook u otro</span><input name="url" type="url" class="field" placeholder="https://youtube.com/live/..." value="' + esc(live.url) + '" /></label>' +
        (live.on
          ? '<button type="button" data-live-stop class="w-full btn-primary bg-slate-800 hover:bg-slate-900"><i class="fa-solid fa-stop"></i>Terminar transmision</button>'
          : '<button type="submit" class="w-full btn-primary bg-rose-600 hover:bg-rose-700"><i class="fa-solid fa-tower-broadcast"></i>Avisar que estamos en vivo</button>') +
      '</form>',
      (box) => {
        const f = $('#live-form', box);
        const send = async (on, btn) => {
          setBusy(btn, true);
          try {
            await App.api.put('/api/live', { on, url: f.elements.url.value, title: f.elements.title.value });
            App.ui.closeModal();
            toast(on ? '🔴 Aviso enviado: estamos en vivo' : 'Transmision terminada');
            load();
          } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
        };
        f.addEventListener('submit', (e) => { e.preventDefault(); send(true, f.querySelector('[type=submit]')); });
        const stop = $('[data-live-stop]', box);
        if (stop) stop.addEventListener('click', () => send(false, stop));
      });
  }

  function init() {
    $('#live-banner').addEventListener('click', (e) => { if (e.target.closest('[data-live-watch]')) watch(); });
    $('#live-admin').addEventListener('click', openAdmin);
  }

  return { init, load };
})();
