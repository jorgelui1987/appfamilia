'use strict';
/* Encuestas: el pastor pregunta y los hermanos votan desde Inicio. */
App.polls = (function () {
  const { $, esc, toast, setBusy, timeAgo } = App.ui;
  let polls = [];

  const canManage = () => App.can('anuncios');

  function pollHtml(p) {
    const voted = p.options.some((o) => o.mine);
    const showResults = voted || !p.open;
    const total = p.options.reduce((s, o) => s + o.votes, 0) || 1;
    const max = Math.max(...p.options.map((o) => o.votes));
    const closes = p.open && p.closes_at ? ' · cierra ' + new Date(p.closes_at).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'short' }) : '';
    return '<article class="card p-5" data-poll="' + p.id + '">' +
      '<div class="flex items-center justify-between gap-2 mb-2"><p class="text-xs font-bold uppercase tracking-wider text-indigo-700"><i class="fa-solid fa-square-poll-vertical mr-1"></i>Encuesta' + (p.open ? '' : ' cerrada') + '</p>' +
        (canManage() ? '<span class="flex gap-1">' + (p.open ? '<button type="button" data-poll-close class="text-xs font-bold text-slate-500 hover:underline">Cerrar</button>' : '') +
          '<button type="button" data-poll-del class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Borrar encuesta"><i class="fa-solid fa-trash text-xs"></i></button></span>' : '') + '</div>' +
      '<h3 class="font-bold text-lg leading-snug">' + esc(p.question) + '</h3>' +
      '<p class="text-xs text-slate-500 mb-3">' + (p.multi ? 'Puedes elegir varias' : 'Elige una opcion') + closes + '</p>' +
      '<div class="space-y-2">' + p.options.map((o) => {
        const pct = Math.round(o.votes * 100 / total);
        if (!showResults) {
          return '<button type="button" data-vote="' + o.id + '" class="w-full text-left px-4 py-2.5 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50 font-semibold text-sm">' + esc(o.text) + '</button>';
        }
        return '<button type="button" ' + (p.open ? 'data-vote="' + o.id + '"' : 'disabled') + ' class="relative w-full text-left px-4 py-2.5 rounded-xl overflow-hidden border ' + (o.mine ? 'border-indigo-500' : 'border-slate-200') + '">' +
          '<span class="absolute inset-y-0 left-0 ' + (o.votes === max && o.votes ? 'bg-indigo-100' : 'bg-slate-100') + '" style="width:' + pct + '%"></span>' +
          '<span class="relative flex justify-between gap-2 text-sm"><span class="font-semibold">' + (o.mine ? '<i class="fa-solid fa-circle-check text-indigo-600 mr-1"></i>' : '') + esc(o.text) + '</span><span class="font-bold">' + pct + '%</span></span></button>';
      }).join('') + '</div>' +
      '<p class="text-xs text-slate-400 mt-3">' + p.voters + (p.voters === 1 ? ' voto' : ' votos') + ' · ' + timeAgo(p.created_at) + (showResults && p.open ? ' · toca otra opcion para cambiar tu voto' : '') + '</p>' +
      '</article>';
  }

  function render() {
    $('#polls').innerHTML = polls.map(pollHtml).join('');
  }

  async function load() {
    try { polls = await App.api.get('/api/polls'); } catch (e) { return; }
    render();
  }

  async function onClick(e) {
    const card = e.target.closest('[data-poll]');
    if (!card) return;
    const p = polls.find((x) => x.id === Number(card.dataset.poll));
    try {
      const v = e.target.closest('[data-vote]');
      if (v) {
        const id = Number(v.dataset.vote);
        let chosen = p.options.filter((o) => o.mine).map((o) => o.id);
        if (p.multi) chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : chosen.concat(id);
        else chosen = [id];
        const upd = await App.api.post('/api/polls/' + p.id + '/vote', { options: chosen });
        Object.assign(p, upd);
        render();
      } else if (e.target.closest('[data-poll-close]')) {
        await App.api.put('/api/polls/' + p.id + '/close');
        load();
      } else if (e.target.closest('[data-poll-del]')) {
        if (!await App.ui.confirmDialog('Borrar esta encuesta y sus votos?', 'Borrar')) return;
        await App.api.del('/api/polls/' + p.id);
        load();
      }
    } catch (err) { toast(err.message, 'error'); }
  }

  function openNew() {
    App.ui.openModal(App.ui.modalHeader('Nueva encuesta', 'fa-square-poll-vertical') +
      '<form id="poll-form" class="p-5 space-y-3">' +
        '<label class="block"><span class="field-label">Pregunta</span><input name="question" maxlength="200" class="field" placeholder="Ej: Que dia prefieren el estudio biblico?" /></label>' +
        '<div><span class="field-label">Opciones</span><div id="poll-opts" class="space-y-2">' +
          [1, 2, 3].map((n) => '<input name="opt" maxlength="100" class="field" placeholder="Opcion ' + n + '" />').join('') + '</div>' +
          '<button type="button" id="poll-add" class="text-sm font-bold text-blue-800 hover:underline mt-2"><i class="fa-solid fa-plus mr-1"></i>Agregar opcion</button></div>' +
        '<div class="grid grid-cols-2 gap-3">' +
          '<label class="block"><span class="field-label">Cierra en</span><select name="days" class="field"><option value="0">Sin fecha</option><option value="1">1 dia</option><option value="3">3 dias</option><option value="7" selected>1 semana</option><option value="14">2 semanas</option></select></label>' +
          '<label class="flex items-center gap-2 text-sm mt-5 cursor-pointer"><input type="checkbox" name="multi" class="w-4 h-4" />Permitir varias</label>' +
        '</div>' +
        '<button type="submit" class="btn-primary w-full">Publicar encuesta</button>' +
      '</form>',
      (box) => {
        const f = $('#poll-form', box);
        $('#poll-add', box).addEventListener('click', () => {
          const n = $('#poll-opts', box).children.length;
          if (n >= 8) return toast('Maximo 8 opciones', 'error');
          $('#poll-opts', box).insertAdjacentHTML('beforeend', '<input name="opt" maxlength="100" class="field" placeholder="Opcion ' + (n + 1) + '" />');
        });
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = f.querySelector('[type=submit]');
          setBusy(btn, true);
          try {
            await App.api.post('/api/polls', {
              question: f.elements.question.value,
              options: Array.from(box.querySelectorAll('[name=opt]')).map((i) => i.value),
              days: Number(f.elements.days.value), multi: f.elements.multi.checked
            });
            App.ui.closeModal();
            toast('Encuesta publicada');
            load();
          } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
        });
      });
  }

  function init() {
    $('#polls').addEventListener('click', onClick);
    $('#poll-new').addEventListener('click', openNew);
  }

  return { init, load };
})();
