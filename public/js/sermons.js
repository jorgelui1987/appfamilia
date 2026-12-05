'use strict';
/* Predicas: videos de YouTube con notas y cita biblica. */
App.sermons = (function () {
  const { $, esc, linkify, toast, setBusy } = App.ui;
  let sermons = [];
  let search = '';
  let loaded = false;

  function fmtDate(s) {
    if (!s) return '';
    const d = new Date(s + 'T12:00:00');
    return d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function cardHtml(s) {
    const thumb = s.youtube_id
      ? '<button type="button" data-play class="relative block w-full aspect-video bg-slate-900 group" aria-label="Ver predica">' +
        '<img src="https://i.ytimg.com/vi/' + esc(s.youtube_id) + '/hqdefault.jpg" alt="" class="w-full h-full object-cover opacity-90 group-hover:opacity-100" loading="lazy" />' +
        '<span class="absolute inset-0 flex items-center justify-center"><span class="w-14 h-14 rounded-full bg-amber-400 text-blue-950 flex items-center justify-center text-xl shadow-lg"><i class="fa-solid fa-play ml-1"></i></span></span></button>'
      : '<div class="aspect-video bg-gradient-to-br from-blue-900 to-indigo-800 flex items-center justify-center text-amber-300 text-4xl"><i class="fa-solid fa-book-bible"></i></div>';
    return '<article class="card overflow-hidden flex flex-col" data-sermon="' + s.id + '">' + thumb +
      '<div class="p-4 flex-1 flex flex-col">' +
        '<h3 class="font-bold text-lg leading-tight">' + esc(s.title) + '</h3>' +
        '<p class="text-sm text-slate-500 mt-1">' + [s.preacher && '<i class="fa-solid fa-user mr-1"></i>' + esc(s.preacher), s.preached_on && fmtDate(s.preached_on)].filter(Boolean).join(' · ') + '</p>' +
        (s.bible_ref ? '<p class="mt-2 inline-flex self-start text-xs font-bold px-2 py-1 rounded-full bg-amber-100 text-amber-800"><i class="fa-solid fa-book-open mr-1"></i>' + esc(s.bible_ref) + '</p>' : '') +
        (s.notes ? '<details class="mt-3 text-sm"><summary class="cursor-pointer font-bold text-blue-800">Ver notas del predicador</summary><p class="mt-2 whitespace-pre-wrap">' + linkify(s.notes) + '</p></details>' : '') +
        '<button type="button" data-mynote class="mt-3 self-start text-sm font-bold px-3 py-2 rounded-xl ' + (s.myNote ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700 hover:bg-slate-200') + '">' +
          '<i class="fa-solid fa-pen-to-square mr-1"></i>' + (s.myNote ? 'Mis apuntes' : 'Tomar apuntes') + '</button>' +
        (App.can('predicas') ? '<button type="button" data-delete class="mt-auto pt-3 self-end text-xs font-bold text-slate-400 hover:text-rose-600"><i class="fa-solid fa-trash mr-1"></i>Eliminar</button>' : '') +
      '</div></article>';
  }

  function render() {
    const q = search.toLowerCase();
    const list = sermons.filter((s) => !q || [s.title, s.preacher, s.bible_ref, s.notes].join(' ').toLowerCase().includes(q));
    $('#sermons').innerHTML = list.length ? list.map(cardHtml).join('') :
      (loaded ? App.ui.empty('fa-book-bible', q ? 'Sin resultados.' : 'Aun no hay predicas publicadas.') : '<div class="skeleton h-64"></div><div class="skeleton h-64"></div>');
  }

  async function load() {
    try {
      sermons = await App.api.get('/api/sermons');
      loaded = true;
      render();
    } catch (e) { toast(e.message, 'error'); }
  }

  // Apuntes personales: se guardan solos mientras escribes.
  function openNote(s) {
    let timer = null;
    let saved = s.myNote;
    App.ui.openModal(App.ui.modalHeader('Mis apuntes', 'fa-pen-to-square') +
      '<div class="p-5 space-y-3"><p class="text-sm font-bold">' + esc(s.title) + '</p>' +
      '<textarea id="note-text" rows="12" maxlength="20000" class="field font-serif text-[16px] leading-relaxed" placeholder="Escribe lo que Dios te habla en esta predica...">' + esc(s.myNote) + '</textarea>' +
      '<p id="note-status" class="text-xs text-slate-400"><i class="fa-solid fa-lock mr-1"></i>Solo tu puedes ver estos apuntes.</p></div>',
      (box) => {
        const ta = $('#note-text', box);
        const status = $('#note-status', box);
        const save = async () => {
          const text = ta.value;
          if (text === saved) { status.innerHTML = '<i class="fa-solid fa-check text-emerald-600 mr-1"></i>Guardado'; return; }
          try {
            await App.api.put('/api/sermons/' + s.id + '/note', { text });
            saved = text;
            s.myNote = text.trim() ? text : '';
            status.innerHTML = '<i class="fa-solid fa-check text-emerald-600 mr-1"></i>Guardado';
            render();
          } catch (err) { status.textContent = err.message; }
        };
        ta.addEventListener('input', () => {
          status.textContent = 'Escribiendo...';
          clearTimeout(timer);
          timer = setTimeout(save, 800);
        });
        ta.addEventListener('blur', save);
        setTimeout(() => ta.focus(), 50);
      });
  }

  async function onClick(e) {
    const card = e.target.closest('[data-sermon]');
    if (!card) return;
    const s = sermons.find((x) => x.id === Number(card.dataset.sermon));
    if (e.target.closest('[data-play]')) {
      const btn = e.target.closest('[data-play]');
      btn.outerHTML = '<iframe class="w-full aspect-video" src="https://www.youtube-nocookie.com/embed/' + esc(s.youtube_id) + '?autoplay=1" title="' + esc(s.title) + '" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    } else if (e.target.closest('[data-mynote]')) {
      openNote(s);
    } else if (e.target.closest('[data-delete]')) {
      if (!await App.ui.confirmDialog('Eliminar la predica "' + s.title + '"?', 'Eliminar')) return;
      try {
        await App.api.del('/api/sermons/' + s.id);
        sermons = sermons.filter((x) => x !== s);
        render();
      } catch (err) { toast(err.message, 'error'); }
    }
  }

  function openNew() {
    App.ui.openModal(
      App.ui.modalHeader('Agregar predica', 'fa-book-bible') +
      '<form id="sermon-form" class="p-5 space-y-3">' +
        '<label class="block"><span class="field-label">Titulo</span><input name="title" maxlength="160" class="field" placeholder="Ej: El poder de la fe" required /></label>' +
        '<div class="grid grid-cols-2 gap-3">' +
          '<label class="block"><span class="field-label">Predicador</span><input name="preacher" maxlength="80" class="field" placeholder="Ej: Pastor Juan" /></label>' +
          '<label class="block"><span class="field-label">Fecha</span><input name="preached_on" type="date" class="field" /></label>' +
        '</div>' +
        '<label class="block"><span class="field-label">Cita biblica</span><input name="bible_ref" maxlength="80" class="field" placeholder="Ej: Hebreos 11:1-6" /></label>' +
        '<label class="block"><span class="field-label">Enlace de YouTube (opcional)</span><input name="youtube" type="url" class="field" placeholder="https://www.youtube.com/watch?v=..." /></label>' +
        '<label class="block"><span class="field-label">Notas o resumen</span><textarea name="notes" rows="4" maxlength="5000" class="field" placeholder="Puntos principales del mensaje..."></textarea></label>' +
        '<div class="flex justify-end gap-2 pt-2"><button type="button" class="btn-ghost" data-close-modal>Cancelar</button><button type="submit" class="btn-primary">Guardar</button></div>' +
      '</form>',
      (box) => {
        const form = $('#sermon-form', box);
        form.elements.preached_on.value = new Date().toISOString().slice(0, 10);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = form.elements;
          const btn = form.querySelector('[type=submit]');
          setBusy(btn, true);
          try {
            await App.api.post('/api/sermons', {
              title: f.title.value, preacher: f.preacher.value, preached_on: f.preached_on.value,
              bible_ref: f.bible_ref.value, youtube: f.youtube.value, notes: f.notes.value
            });
            App.ui.closeModal();
            toast('Predica publicada');
            load();
          } catch (err) {
            toast(err.message, 'error');
            setBusy(btn, false);
          }
        });
      }
    );
  }

  function init() {
    $('#sermons').addEventListener('click', onClick);
    $('#sermon-new').addEventListener('click', openNew);
    $('#sermon-search').addEventListener('input', (e) => { search = e.target.value; render(); });
  }

  return { init, load };
})();
