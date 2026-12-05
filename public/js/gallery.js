'use strict';
/* Galeria: albumes de fotos por evento (bautizos, retiros...). Suben los pastores. */
App.gallery = (function () {
  const { $, esc, toast, setBusy } = App.ui;
  let albums = [];
  let current = null;
  let loaded = false;

  const canUpload = () => App.can('fotos');
  const fmtDay = (d) => d ? new Date(d + 'T12:00:00').toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

  function renderList() {
    $('#gallery-head').classList.remove('hidden');
    $('#gallery-new').classList.toggle('hidden', !canUpload());
    if (!loaded) { $('#gallery').innerHTML = '<div class="skeleton aspect-[4/3]"></div><div class="skeleton aspect-[4/3]"></div>'; return; }
    if (!albums.length) {
      $('#gallery').innerHTML = '<div class="col-span-full">' + App.ui.empty('fa-images', canUpload() ? 'Crea el primer album con el boton Nuevo album.' : 'Aun no hay albumes de fotos.') + '</div>';
      return;
    }
    $('#gallery').innerHTML = albums.map((a) =>
      '<button type="button" data-album="' + a.id + '" class="card overflow-hidden text-left group">' +
        (a.cover ? '<img src="' + esc(a.cover) + '" alt="" class="w-full aspect-[4/3] object-cover group-hover:opacity-90" loading="lazy" />'
          : '<div class="w-full aspect-[4/3] bg-gradient-to-br from-blue-900 to-indigo-800 flex items-center justify-center text-amber-300 text-4xl"><i class="fa-solid fa-images"></i></div>') +
        '<div class="p-3"><p class="font-bold truncate">' + esc(a.title) + '</p><p class="text-xs text-slate-500">' +
          [fmtDay(a.day), a.count + (a.count === 1 ? ' foto' : ' fotos')].filter(Boolean).join(' · ') + '</p></div></button>').join('');
  }

  function renderAlbum() {
    $('#gallery-head').classList.add('hidden');
    const a = current;
    $('#gallery').innerHTML = '<div class="col-span-full space-y-4">' +
      '<div class="card p-4 flex flex-wrap items-center gap-3">' +
        '<button type="button" data-back class="w-10 h-10 rounded-full hover:bg-slate-100" aria-label="Volver a los albumes"><i class="fa-solid fa-arrow-left"></i></button>' +
        '<div class="flex-1 min-w-[12rem]"><h2 class="text-xl font-extrabold leading-tight">' + esc(a.title) + '</h2><p class="text-sm text-slate-500">' +
          [fmtDay(a.day), a.photos.length + (a.photos.length === 1 ? ' foto' : ' fotos')].filter(Boolean).join(' · ') + '</p></div>' +
        (canUpload() ? '<div class="flex gap-2 w-full sm:w-auto"><button type="button" data-add-photos class="btn-primary flex-1 sm:flex-none"><i class="fa-solid fa-plus"></i>Agregar fotos</button>' +
          '<button type="button" data-del-album class="w-10 h-10 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Borrar album"><i class="fa-solid fa-trash"></i></button></div>' +
          '<input type="file" id="gallery-files" accept="image/*" multiple class="hidden" />' : '') +
      '</div>' +
      (a.description ? '<p class="text-sm text-slate-600 px-1">' + esc(a.description) + '</p>' : '') +
      '<div id="gallery-progress" class="hidden card p-3 text-sm font-semibold text-blue-900"></div>' +
      (a.photos.length ? '<div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-1.5">' + a.photos.map((p) =>
        '<div class="relative group" data-photo="' + p.id + '"><img src="' + esc(p.image) + '" data-zoom="' + esc(p.image) + '" alt="" class="w-full aspect-square object-cover rounded-lg cursor-zoom-in" loading="lazy" />' +
        (canUpload() ? '<button type="button" data-del-photo class="absolute top-1 right-1 w-7 h-7 rounded-full bg-black/60 text-white text-xs opacity-80 sm:opacity-0 group-hover:opacity-100" aria-label="Borrar foto"><i class="fa-solid fa-xmark"></i></button>' : '') +
        '</div>').join('') + '</div>'
        : App.ui.empty('fa-image', canUpload() ? 'Toca Agregar fotos para subir las del evento.' : 'Este album aun no tiene fotos.')) +
      '</div>';
    const input = document.getElementById('gallery-files');
    if (input) input.addEventListener('change', upload);
  }

  function render() { if (current) renderAlbum(); else renderList(); }

  async function load() {
    try {
      albums = await App.api.get('/api/albums');
      loaded = true;
      if (current) current = await App.api.get('/api/albums/' + current.id).catch(() => null);
      render();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function openAlbum(id) {
    try {
      current = await App.api.get('/api/albums/' + id);
      renderAlbum();
      window.scrollTo(0, 0);
    } catch (e) { toast(e.message, 'error'); }
  }

  // Sube las fotos una por una (achicadas en el celular) y luego las agrega al album.
  async function upload(e) {
    const files = Array.from(e.target.files || []).slice(0, 50);
    e.target.value = '';
    if (!files.length) return;
    const bar = $('#gallery-progress');
    bar.classList.remove('hidden');
    const urls = [];
    for (let i = 0; i < files.length; i++) {
      bar.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>Subiendo foto ' + (i + 1) + ' de ' + files.length + '...';
      try { urls.push(await App.ui.uploadImage(files[i], 1600)); } catch (err) { toast(files[i].name + ': ' + err.message, 'error'); }
    }
    try {
      if (urls.length) await App.api.post('/api/albums/' + current.id + '/photos', { images: urls });
      toast(urls.length + (urls.length === 1 ? ' foto agregada' : ' fotos agregadas'));
    } catch (err) { toast(err.message, 'error'); }
    load();
  }

  function openNew() {
    App.ui.openModal(App.ui.modalHeader('Nuevo album', 'fa-images') +
      '<form id="album-form" class="p-5 space-y-3">' +
        '<label class="block"><span class="field-label">Nombre</span><input name="title" maxlength="120" class="field" placeholder="Ej: Bautizos diciembre 2026" /></label>' +
        '<label class="block"><span class="field-label">Fecha del evento</span><input name="day" type="date" class="field" value="' + new Date().toLocaleDateString('en-CA') + '" /></label>' +
        '<label class="block"><span class="field-label">Descripcion (opcional)</span><textarea name="description" rows="2" maxlength="500" class="field"></textarea></label>' +
        '<button type="submit" class="btn-primary w-full">Crear album</button>' +
      '</form>',
      (box) => {
        const f = $('#album-form', box);
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = f.querySelector('[type=submit]');
          setBusy(btn, true);
          try {
            const r = await App.api.post('/api/albums', { title: f.elements.title.value, day: f.elements.day.value, description: f.elements.description.value });
            App.ui.closeModal();
            await load();
            openAlbum(r.id);
          } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
        });
      });
  }

  async function onClick(e) {
    const al = e.target.closest('[data-album]');
    if (al) return openAlbum(Number(al.dataset.album));
    if (e.target.closest('[data-back]')) { current = null; renderList(); return; }
    if (e.target.closest('[data-add-photos]')) return $('#gallery-files').click();
    try {
      if (e.target.closest('[data-del-photo]')) {
        const id = Number(e.target.closest('[data-photo]').dataset.photo);
        if (!await App.ui.confirmDialog('Borrar esta foto?', 'Borrar')) return;
        await App.api.del('/api/photos/' + id);
        current.photos = current.photos.filter((p) => p.id !== id);
        renderAlbum();
        load();
      } else if (e.target.closest('[data-del-album]')) {
        if (!await App.ui.confirmDialog('Borrar el album "' + current.title + '" con todas sus fotos?', 'Borrar')) return;
        await App.api.del('/api/albums/' + current.id);
        current = null;
        load();
      }
    } catch (err) { toast(err.message, 'error'); }
  }

  function show() { if (!loaded) load(); else render(); }

  function init() {
    $('#gallery').addEventListener('click', onClick);
    $('#gallery-new').addEventListener('click', openNew);
  }

  return { init, load, show };
})();
