'use strict';
/* Devocional diario: los pastores lo escriben con anticipacion y aparece en Inicio cada dia. */
App.devotional = (function () {
  const { $, esc, toast, setBusy, linkify } = App.ui;
  let today = null;

  const canWrite = () => App.can('predicas');

  function render() {
    const card = $('#devotional-card');
    if (!today && !canWrite()) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    if (!today) {
      card.innerHTML = '<p class="text-xs font-bold uppercase tracking-wider text-amber-600 mb-2"><i class="fa-solid fa-mug-hot mr-1"></i>Devocional de hoy</p>' +
        '<p class="text-sm text-slate-500">Aun no hay devocional para hoy.</p>' +
        '<button type="button" data-devo-admin class="btn-gold mt-3 text-sm"><i class="fa-solid fa-pen"></i>Escribir devocionales</button>';
      return;
    }
    const long = today.text.length > 280;
    card.innerHTML = '<div class="flex items-center justify-between gap-2 mb-2"><p class="text-xs font-bold uppercase tracking-wider text-amber-600"><i class="fa-solid fa-mug-hot mr-1"></i>Devocional de hoy</p>' +
        (canWrite() ? '<button type="button" data-devo-admin class="text-xs font-bold text-slate-500 hover:underline">Administrar</button>' : '') + '</div>' +
      '<h3 class="font-serif text-lg font-semibold text-blue-950 leading-snug">' + esc(today.title) + '</h3>' +
      (today.verse_ref ? '<button type="button" data-devo-ref class="text-sm font-bold text-blue-800 hover:underline mt-1"><i class="fa-solid fa-book-open mr-1"></i>' + esc(today.verse_ref) + '</button>' : '') +
      '<p class="text-sm text-slate-700 mt-2 whitespace-pre-wrap break-words">' + linkify(long ? today.text.slice(0, 260) + '…' : today.text) + '</p>' +
      (long ? '<button type="button" data-devo-more class="text-sm font-bold text-blue-800 hover:underline mt-1">Leer completo</button>' : '') +
      (today.author ? '<p class="text-xs text-slate-400 mt-2">— ' + esc(today.author) + '</p>' : '');
  }

  async function load() {
    try {
      today = await App.api.get('/api/devotionals/today');
    } catch (e) { today = null; }
    render();
  }

  function openFull() {
    App.ui.openModal(App.ui.modalHeader(today.title, 'fa-mug-hot') +
      '<div class="p-5 space-y-3">' +
        (today.verse_ref ? '<button type="button" data-devo-ref class="text-sm font-bold text-blue-800 hover:underline"><i class="fa-solid fa-book-open mr-1"></i>' + esc(today.verse_ref) + '</button>' : '') +
        '<p class="font-serif text-[17px] leading-relaxed whitespace-pre-wrap break-words">' + linkify(today.text) + '</p>' +
        (today.author ? '<p class="text-sm text-slate-400">— ' + esc(today.author) + '</p>' : '') +
      '</div>', (box) => box.addEventListener('click', (e) => { if (e.target.closest('[data-devo-ref]')) { App.ui.closeModal(); App.bible.openRef(today.verse_ref); } }));
  }

  // Pastores: lista de los proximos devocionales y formulario para agregar.
  async function openAdmin() {
    let data;
    try { data = await App.api.get('/api/devotionals'); } catch (e) { return toast(e.message, 'error'); }
    const taken = new Set(data.items.map((d) => d.day));
    // Sugiere el primer dia libre desde hoy.
    let next = new Date(data.today + 'T12:00:00');
    while (taken.has(next.toLocaleDateString('en-CA'))) next = new Date(next.getTime() + 86400000);
    const fmt = (day) => new Date(day + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' });
    App.ui.openModal(App.ui.modalHeader('Devocionales', 'fa-mug-hot') +
      '<div class="p-5 space-y-4">' +
        '<form id="devo-form" class="bg-slate-50 rounded-2xl p-4 space-y-3">' +
          '<p class="font-bold text-sm">Nuevo devocional</p>' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<label class="block"><span class="field-label">Dia</span><input name="day" type="date" class="field" value="' + next.toLocaleDateString('en-CA') + '" /></label>' +
            '<label class="block"><span class="field-label">Cita biblica</span><input name="verse_ref" maxlength="80" class="field" placeholder="Ej: Salmos 23:1" /></label>' +
          '</div>' +
          '<input name="title" maxlength="160" class="field" placeholder="Titulo (ej: El Senor es mi pastor)" aria-label="Titulo" />' +
          '<textarea name="text" rows="6" maxlength="8000" class="field" placeholder="Reflexion del dia..." aria-label="Reflexion"></textarea>' +
          '<button type="submit" class="btn-primary w-full">Guardar devocional</button>' +
        '</form>' +
        '<div><p class="font-bold text-sm mb-2">Programados</p>' +
        (data.items.length ? '<div class="divide-y divide-slate-100">' + data.items.map((d) =>
          '<div class="flex items-center gap-3 py-2"><span class="w-20 shrink-0 text-xs font-bold ' + (d.day === data.today ? 'text-amber-600' : 'text-slate-500') + '">' + (d.day === data.today ? 'HOY' : fmt(d.day)) + '</span>' +
          '<p class="flex-1 min-w-0 truncate text-sm font-semibold">' + esc(d.title) + '</p>' +
          '<button type="button" data-devo-del="' + d.id + '" class="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Borrar"><i class="fa-solid fa-trash text-sm"></i></button></div>').join('') + '</div>'
          : '<p class="text-sm text-slate-400">Todavia no hay devocionales programados.</p>') +
        '</div></div>',
      (box) => {
        const f = $('#devo-form', box);
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = f.querySelector('[type=submit]');
          setBusy(btn, true);
          try {
            await App.api.post('/api/devotionals', { day: f.elements.day.value, verse_ref: f.elements.verse_ref.value, title: f.elements.title.value, text: f.elements.text.value });
            toast('Devocional guardado');
            await load();
            openAdmin();
          } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
        });
        box.addEventListener('click', async (e) => {
          const del = e.target.closest('[data-devo-del]');
          if (!del || !await App.ui.confirmDialog('Borrar este devocional?', 'Borrar')) return;
          try {
            await App.api.del('/api/devotionals/' + del.dataset.devoDel);
            await load();
            openAdmin();
          } catch (err) { toast(err.message, 'error'); }
        });
      });
  }

  function init() {
    $('#devotional-card').addEventListener('click', (e) => {
      if (e.target.closest('[data-devo-admin]')) openAdmin();
      else if (e.target.closest('[data-devo-more]')) openFull();
      else if (e.target.closest('[data-devo-ref]')) App.bible.openRef(today.verse_ref);
    });
  }

  return { init, load };
})();
