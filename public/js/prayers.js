'use strict';
/* Peticiones de oracion: los hermanos marcan "Estoy orando".
   Las de los miembros esperan que un pastor las publique; las privadas solo las ven los pastores. */
App.prayers = (function () {
  const { $, $$, esc, linkify, avatar, toast, timeAgo, setBusy } = App.ui;
  let prayers = [];
  let filter = 'open';
  let loaded = false;

  const isAdmin = () => App.can('oracion');

  function statusLabel(p) {
    if (p.status === 'pendiente') return '<span class="ml-auto text-[11px] font-bold px-2 py-1 rounded-full bg-amber-100 text-amber-800 shrink-0"><i class="fa-solid fa-hourglass-half mr-1"></i>' + (isAdmin() ? 'Por revisar' : 'Esperando aprobacion') + '</span>';
    if (p.status === 'privada') return '<span class="ml-auto text-[11px] font-bold px-2 py-1 rounded-full bg-slate-200 text-slate-700 shrink-0"><i class="fa-solid fa-lock mr-1"></i>Solo pastores</span>';
    return '';
  }

  function reviewButtons(p) {
    if (p.status !== 'pendiente' || !isAdmin()) return '';
    return '<div class="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-2">' +
      '<button type="button" data-approve class="btn-primary text-sm"><i class="fa-solid fa-check mr-1"></i>Publicar</button>' +
      '<button type="button" data-private class="btn-ghost border border-slate-200 text-sm"><i class="fa-solid fa-lock"></i>Solo pastores</button>' +
      '<button type="button" data-reject class="btn-ghost text-sm text-rose-600 hover:bg-rose-50"><i class="fa-solid fa-xmark"></i>Rechazar</button></div>';
  }

  function cardHtml(p) {
    const author = p.author
      ? avatar(p.author, 40) + '<div class="min-w-0"><p class="font-bold leading-tight truncate">' + esc(p.author.name) + (p.anonymous ? ' <span class="text-xs font-normal text-slate-400">(anonima)</span>' : '') + '</p>'
      : '<span class="avatar bg-slate-200 text-slate-500" style="width:40px;height:40px"><i class="fa-solid fa-user-secret"></i></span><div class="min-w-0"><p class="font-bold leading-tight">Peticion anonima</p>';
    return '<article class="card p-5 flex flex-col ' + (p.answered ? 'bg-emerald-50/60 border-emerald-200' : '') + '" data-prayer="' + p.id + '">' +
      '<div class="flex items-center gap-3">' + author + '<p class="text-xs text-slate-500">' + timeAgo(p.created_at) + '</p></div>' +
      statusLabel(p) +
      (p.answered ? '<span class="ml-auto text-[11px] font-bold px-2 py-1 rounded-full bg-emerald-100 text-emerald-700 shrink-0"><i class="fa-solid fa-check mr-1"></i>Respondida</span>' : '') +
      '</div>' +
      '<p class="mt-3 flex-1 whitespace-pre-wrap break-words">' + linkify(p.text) + '</p>' +
      (p.status === 'pendiente' ? (p.mine && !isAdmin() ? '<p class="mt-3 text-xs text-slate-500"><i class="fa-solid fa-circle-info mr-1"></i>Un pastor la revisara antes de publicarla para toda la iglesia.</p>' : '') :
      '<div class="mt-4 flex items-center gap-2 flex-wrap">' +
        '<button type="button" data-pray class="px-4 py-2 rounded-xl text-sm font-bold ' +
          (p.supported ? 'bg-indigo-900 text-white' : 'bg-indigo-50 text-indigo-900 hover:bg-indigo-100') + '">' +
          '<i class="fa-solid fa-hands-praying mr-1"></i>' + (p.supported ? 'Estoy orando' : 'Orare por esto') + '</button>' +
        '<span class="text-sm text-slate-500">' + (p.supports ? p.supports + (p.supports === 1 ? ' hermano orando' : ' hermanos orando') : 'Se el primero en orar') + '</span>' +
        (p.canManage ? '<span class="ml-auto flex gap-1">' +
          '<button type="button" data-answered class="text-xs font-bold px-2 py-1.5 rounded-lg hover:bg-slate-100 ' + (p.answered ? 'text-slate-500' : 'text-emerald-700') + '">' +
            (p.answered ? 'Reabrir' : '<i class="fa-solid fa-check mr-1"></i>Dios respondio') + '</button>' +
          '<button type="button" data-delete class="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Eliminar peticion"><i class="fa-solid fa-trash text-sm"></i></button></span>' : '') +
      '</div>') +
      (p.answered && p.canManage && p.status !== 'privada' ? '<button type="button" data-testimony class="mt-3 self-start text-sm font-bold px-3 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"><i class="fa-solid fa-bullhorn mr-1"></i>Compartir testimonio en el muro</button>' : '') +
      (p.status === 'pendiente' && p.mine && !isAdmin() ? '<div class="mt-3 flex justify-end"><button type="button" data-delete class="text-xs font-bold text-slate-500 hover:text-rose-600"><i class="fa-solid fa-trash mr-1"></i>Retirar</button></div>' : '') +
      reviewButtons(p) +
      '</article>';
  }

  function render() {
    const admin = isAdmin();
    const pub = (p) => p.status === 'aprobada';
    let list = prayers;
    // Activas: las publicadas, mas las mias que aun no se publican (el pastor las ve en "Para pastores").
    if (filter === 'open') list = prayers.filter((p) => !p.answered && (pub(p) || (p.mine && !admin)));
    if (filter === 'answered') list = prayers.filter((p) => p.answered && (pub(p) || p.mine));
    if (filter === 'mine') list = prayers.filter((p) => p.mine);
    if (filter === 'review') list = prayers.filter((p) => !pub(p)).sort((a, b) => (a.status === 'pendiente' ? 0 : 1) - (b.status === 'pendiente' ? 0 : 1));
    const pending = prayers.filter((p) => p.status === 'pendiente').length;
    const badge = $('#prayer-review-count');
    badge.textContent = pending;
    badge.classList.toggle('hidden', !admin || !pending);
    badge.classList.toggle('inline-flex', admin && !!pending);
    const emptyText = filter === 'answered' ? 'Aun no hay peticiones marcadas como respondidas.' :
      filter === 'review' ? 'No hay peticiones por revisar ni privadas.' : 'No hay peticiones por ahora. Comparte la tuya y oraremos contigo.';
    $('#prayers').innerHTML = list.length ? list.map(cardHtml).join('') :
      (loaded ? App.ui.empty('fa-dove', emptyText) : '<div class="skeleton h-40"></div><div class="skeleton h-40"></div>');
  }

  async function load() {
    try {
      prayers = await App.api.get('/api/prayers');
      loaded = true;
      render();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function onClick(e) {
    const card = e.target.closest('[data-prayer]');
    if (!card) return;
    const p = prayers.find((x) => x.id === Number(card.dataset.prayer));
    try {
      if (e.target.closest('[data-pray]')) {
        Object.assign(p, await App.api.post('/api/prayers/' + p.id + '/pray'));
        render();
        if (p.supported) {
          const btn = $('[data-prayer="' + p.id + '"] [data-pray]');
          if (btn) btn.classList.add('prayed');
          toast('🙏 Gracias por orar por esta peticion');
        }
      } else if (e.target.closest('[data-answered]')) {
        await App.api.put('/api/prayers/' + p.id + '/answered', { answered: !p.answered });
        p.answered = !p.answered;
        render();
        if (p.answered) {
          toast('Gloria a Dios! 🙌');
          if (p.status !== 'privada' && await App.ui.confirmDialog('Quieres contarle a la iglesia como Dios respondio? Se publicara como testimonio en el muro.', 'Escribir testimonio')) shareTestimony(p);
        }
      } else if (e.target.closest('[data-testimony]')) {
        shareTestimony(p);
      } else if (e.target.closest('[data-approve]') || e.target.closest('[data-private]')) {
        const status = e.target.closest('[data-approve]') ? 'aprobada' : 'privada';
        await App.api.put('/api/prayers/' + p.id + '/status', { status });
        p.status = status;
        render();
        toast(status === 'aprobada' ? 'Peticion publicada para toda la iglesia' : 'Quedo solo para los pastores');
      } else if (e.target.closest('[data-reject]')) {
        if (!await App.ui.confirmDialog('Rechazar esta peticion? Se eliminara y no se publicara.', 'Rechazar')) return;
        await App.api.del('/api/prayers/' + p.id);
        prayers = prayers.filter((x) => x !== p);
        render();
      } else if (e.target.closest('[data-delete]')) {
        if (!await App.ui.confirmDialog('Eliminar esta peticion de oracion?', 'Eliminar')) return;
        await App.api.del('/api/prayers/' + p.id);
        prayers = prayers.filter((x) => x !== p);
        render();
      }
    } catch (err) { toast(err.message, 'error'); }
  }

  // Abre el formulario del muro con el testimonio ya empezado.
  function shareTestimony(p) {
    App.main.go('inicio');
    App.home.openComposer('🙌 Dios respondio!\n\nHabiamos orado por: "' + p.text + '"\n\n');
  }

  function openNew() {
    App.ui.openModal(
      App.ui.modalHeader('Pedir oracion', 'fa-hands-praying') +
      '<form id="prayer-form" class="p-5 space-y-4">' +
        '<textarea name="text" rows="5" maxlength="1000" class="field" placeholder="Por que quieres que oremos? (salud, familia, trabajo, gratitud...)" aria-label="Peticion"></textarea>' +
        '<label class="flex items-start gap-3 bg-slate-50 rounded-xl p-3 cursor-pointer"><input type="checkbox" name="private" class="mt-1 w-4 h-4" />' +
          '<span class="text-sm"><b><i class="fa-solid fa-lock mr-1 text-slate-500"></i>Solo para los pastores</b><br><span class="text-slate-500">No se publica: solo la leen los pastores. Para temas delicados.</span></span></label>' +
        '<label class="flex items-start gap-3 bg-slate-50 rounded-xl p-3 cursor-pointer"><input type="checkbox" name="anonymous" class="mt-1 w-4 h-4" />' +
          '<span class="text-sm"><b>Publicar de forma anonima</b><br><span class="text-slate-500">Los hermanos no veran tu nombre (los pastores si).</span></span></label>' +
        (isAdmin() ? '' : '<p class="text-xs text-slate-500"><i class="fa-solid fa-circle-info mr-1"></i>Un pastor revisara tu peticion antes de publicarla para toda la iglesia.</p>') +
        '<div class="flex justify-end gap-2"><button type="button" class="btn-ghost" data-close-modal>Cancelar</button><button type="submit" class="btn-primary">Compartir peticion</button></div>' +
      '</form>',
      (box) => {
        const form = $('#prayer-form', box);
        form.elements.private.addEventListener('change', (e) => {
          form.elements.anonymous.closest('label').classList.toggle('hidden', e.target.checked);
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = form.querySelector('[type=submit]');
          setBusy(btn, true, 'Enviando...');
          try {
            const r = await App.api.post('/api/prayers', { text: form.elements.text.value, anonymous: form.elements.anonymous.checked, private: form.elements.private.checked });
            App.ui.closeModal();
            toast(r.status === 'privada' ? 'Tu peticion llego a los pastores. Estan orando contigo.' :
              r.status === 'pendiente' ? 'Gracias! Un pastor la revisara y la publicara pronto.' : 'Tu peticion fue publicada. Estamos orando contigo.');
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
    $('#prayers').addEventListener('click', onClick);
    $('#prayer-new').addEventListener('click', openNew);
    $$('[data-prayer-filter]').forEach((b) => b.addEventListener('click', () => {
      filter = b.dataset.prayerFilter;
      $$('[data-prayer-filter]').forEach((x) => x.classList.toggle('chip-active', x === b));
      render();
    }));
  }

  return { init, load };
})();
