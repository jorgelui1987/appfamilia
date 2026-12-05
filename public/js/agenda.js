'use strict';
/* Agenda: cultos, actividades, reuniones y cumpleanos. */
App.agenda = (function () {
  const { $, esc, avatar, toast, time, dayLabel, setBusy } = App.ui;
  let events = [];
  let past = [];
  let showPast = false;
  let loaded = false;

  const KIND = {
    culto: { label: 'Culto', icon: 'fa-church', cls: 'bg-blue-900 text-amber-300' },
    actividad: { label: 'Actividad', icon: 'fa-people-roof', cls: 'bg-emerald-600 text-white' },
    reunion: { label: 'Reunion', icon: 'fa-book-bible', cls: 'bg-indigo-600 text-white' },
    especial: { label: 'Especial', icon: 'fa-star', cls: 'bg-amber-400 text-blue-950' }
  };
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function upcoming() {
    const now = Date.now();
    return events.filter((e) => new Date(e.starts_at).getTime() > now - 4 * 3600000);
  }

  function dateBox(iso) {
    const d = new Date(iso);
    return '<div class="w-14 shrink-0 text-center rounded-xl bg-slate-100 py-1.5"><p class="text-[10px] font-bold uppercase text-rose-600">' +
      MONTHS[d.getMonth()].slice(0, 3) + '</p><p class="text-xl font-extrabold leading-none">' + d.getDate() + '</p></div>';
  }

  function miniHtml(e) {
    const k = KIND[e.kind] || KIND.culto;
    return '<button type="button" data-goto="agenda" class="w-full flex items-center gap-3 text-left">' + dateBox(e.starts_at) +
      '<div class="min-w-0"><p class="font-bold truncate">' + esc(e.title) + '</p>' +
      '<p class="text-xs text-slate-500"><i class="fa-solid ' + k.icon + ' mr-1"></i>' + dayLabel(e.starts_at) + ' · ' + time(e.starts_at) + '</p></div></button>';
  }

  // Asistencia: se puede marcar desde 1 hora antes hasta 4 horas despues del inicio.
  function checkinOpen(e) {
    const diff = Date.now() - new Date(e.starts_at).getTime();
    return diff >= -3600000 && diff <= 4 * 3600000;
  }

  function actionsHtml(e) {
    let h = '';
    if (checkinOpen(e)) {
      h += e.here
        ? '<span class="px-3 py-2 rounded-xl text-sm font-bold bg-emerald-100 text-emerald-800"><i class="fa-solid fa-circle-check mr-1"></i>Asististe</span>'
        : '<button type="button" data-checkin class="px-3 py-2 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700"><i class="fa-solid fa-hand mr-1"></i>Estoy presente</button>';
    } else if (new Date(e.starts_at) > new Date() && e.kind !== 'culto') {
      const pill = (v, icon, label, on) => '<button type="button" data-rsvp="' + v + '" class="px-3 py-2 rounded-xl text-sm font-bold ' +
        (on ? (v === 'si' ? 'bg-blue-900 text-white' : 'bg-slate-700 text-white') : 'bg-slate-100 text-slate-700 hover:bg-slate-200') + '"><i class="fa-solid ' + icon + ' mr-1"></i>' + label + '</button>';
      h += pill('si', 'fa-check', 'Voy', e.myRsvp === 'si') + pill('no', 'fa-xmark', 'No puedo', e.myRsvp === 'no');
      if (e.going) h += '<span class="text-xs text-slate-500">' + e.going + (e.going === 1 ? ' va' : ' van') + '</span>';
    }
    return h;
  }

  function cardHtml(e) {
    const k = KIND[e.kind] || KIND.culto;
    const pastoral = App.can('miembros');
    return '<article class="card p-4 flex gap-4" data-event="' + e.id + '">' + dateBox(e.starts_at) +
      '<div class="min-w-0 flex-1">' +
        '<div class="flex items-start gap-2"><h3 class="font-bold text-lg leading-tight flex-1">' + esc(e.title) + '</h3>' +
        '<span class="text-[11px] font-bold px-2 py-1 rounded-full shrink-0 ' + k.cls + '"><i class="fa-solid ' + k.icon + ' mr-1"></i>' + k.label + '</span></div>' +
        '<p class="text-sm text-slate-600 mt-1"><i class="fa-regular fa-clock mr-1"></i>' + time(e.starts_at) +
          (e.place ? ' <span class="mx-1">·</span><i class="fa-solid fa-location-dot mr-1"></i>' + esc(e.place) : '') + '</p>' +
        (e.description ? '<p class="text-sm mt-2 whitespace-pre-wrap">' + esc(e.description) + '</p>' : '') +
        (actionsHtml(e) ? '<div class="mt-3 flex items-center gap-2 flex-wrap">' + actionsHtml(e) + '</div>' : '') +
        '<div class="mt-3 flex gap-3 flex-wrap items-center">' +
          (pastoral ? '<button type="button" data-people class="text-xs font-bold text-emerald-700 hover:underline"><i class="fa-solid fa-clipboard-user mr-1"></i>Asistencia' +
            (e.present ? ' (' + e.present + ')' : '') + (e.going ? ' · ' + e.going + ' van' : '') + '</button>' : '') +
          '<button type="button" data-share class="text-xs font-bold text-blue-800 hover:underline"><i class="fa-solid fa-share-nodes mr-1"></i>Invitar a alguien</button>' +
          (App.can('eventos') ? '<button type="button" data-delete class="ml-auto text-xs font-bold text-slate-400 hover:text-rose-600"><i class="fa-solid fa-trash mr-1"></i>Eliminar</button>' : '') +
        '</div>' +
      '</div></article>';
  }

  function render() {
    const list = upcoming();
    if (!loaded) {
      $('#events').innerHTML = '<div class="skeleton h-28"></div><div class="skeleton h-28"></div>';
    } else if (!list.length) {
      $('#events').innerHTML = App.ui.empty('fa-calendar', 'No hay eventos programados.');
    } else {
      // Agrupa por dia.
      const groups = [];
      list.forEach((e) => {
        const label = dayLabel(e.starts_at);
        const g = groups[groups.length - 1];
        if (g && g.label === label) g.items.push(e);
        else groups.push({ label, items: [e] });
      });
      $('#events').innerHTML = groups.map((g) =>
        '<div><h3 class="text-sm font-extrabold uppercase tracking-wider text-slate-500 mb-2">' + esc(g.label) + '</h3><div class="space-y-3">' +
        g.items.map(cardHtml).join('') + '</div></div>').join('');
    }
    if (showPast) {
      $('#events').insertAdjacentHTML('beforeend',
        '<div><h3 class="text-sm font-extrabold uppercase tracking-wider text-slate-500 mb-2 mt-2"><i class="fa-solid fa-clock-rotate-left mr-1"></i>Eventos pasados</h3><div class="space-y-3">' +
        (past.length ? past.map(cardHtml).join('') : '<p class="text-sm text-slate-400">No hay eventos pasados.</p>') + '</div></div>');
    }
    renderBirthdays();
    if (App.home) App.home.renderSidebar();
  }

  function renderBirthdays() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    // Hermanos con cuenta y tambien los hijos anotados en Familias.
    const kids = (App.state.families || []).flatMap((f) => f.children.map((k) => ({ name: k.name, birthday: k.birthday, kidOf: f.name })));
    const list = App.state.members.concat(kids)
      .filter((m) => m.birthday && m.birthday.slice(0, 2) === month)
      .sort((a, b) => a.birthday.localeCompare(b.birthday));
    $('#birthdays').innerHTML = list.length ? list.map((m) => {
      const day = Number(m.birthday.slice(3));
      const isToday = day === now.getDate();
      return '<div class="flex items-center gap-3 ' + (isToday ? 'bg-pink-50 -mx-2 px-2 py-1 rounded-xl' : '') + '">' + avatar(m, 36) +
        '<div class="min-w-0 flex-1"><p class="font-semibold text-sm truncate">' + esc(m.name) + (m.kidOf ? ' <span class="font-normal text-slate-400">· ' + esc(m.kidOf) + '</span>' : '') + '</p>' +
        '<p class="text-xs ' + (isToday ? 'text-pink-600 font-bold' : 'text-slate-500') + '">' + (isToday ? '¡Hoy! 🎉' : day + ' de ' + MONTHS[now.getMonth()]) + '</p></div></div>';
    }).join('') : '<p class="text-sm text-slate-400">Nadie cumple anos este mes.</p>';
  }

  async function load() {
    try {
      if (showPast) past = await App.api.get('/api/events?past=1');
      events = await App.api.get('/api/events');
      loaded = true;
      render();
    } catch (e) { toast(e.message, 'error'); }
  }

  function share(e) {
    const text = e.title + ' — ' + dayLabel(e.starts_at) + ' a las ' + time(e.starts_at) + (e.place ? ' en ' + e.place : '') +
      '. Te esperamos en ' + App.state.churchName + '!';
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }

  async function onClick(ev) {
    const card = ev.target.closest('[data-event]');
    if (!card) return;
    const e = events.concat(past).find((x) => x.id === Number(card.dataset.event));
    if (ev.target.closest('[data-share]')) share(e);
    if (ev.target.closest('[data-people]')) openPeople(e);
    try {
      const rv = ev.target.closest('[data-rsvp]');
      if (rv) {
        const answer = e.myRsvp === rv.dataset.rsvp ? '' : rv.dataset.rsvp;
        Object.assign(e, await App.api.post('/api/events/' + e.id + '/rsvp', { answer }));
        render();
        if (answer === 'si') toast('Te esperamos! Te recordaremos un dia antes.');
      }
      if (ev.target.closest('[data-checkin]')) {
        await App.api.post('/api/events/' + e.id + '/checkin');
        e.here = true;
        render();
        toast('🙌 Bienvenido! Quedo marcada tu asistencia.');
      }
    } catch (err) { toast(err.message, 'error'); }
    if (ev.target.closest('[data-delete]')) {
      if (!await App.ui.confirmDialog('Eliminar "' + e.title + '"?', 'Eliminar')) return;
      try {
        await App.api.del('/api/events/' + e.id);
        events = events.filter((x) => x !== e);
        render();
      } catch (err) { toast(err.message, 'error'); }
    }
  }

  function openNew() {
    const kinds = Object.entries(KIND).map(([v, k]) => '<option value="' + v + '">' + k.label + '</option>').join('');
    App.ui.openModal(
      App.ui.modalHeader('Nuevo evento', 'fa-calendar-plus') +
      '<form id="event-form" class="p-5 space-y-3">' +
        '<label class="block"><span class="field-label">Nombre</span><input name="title" maxlength="120" class="field" placeholder="Ej: Culto de oracion" required /></label>' +
        '<div class="grid grid-cols-2 gap-3">' +
          '<label class="block"><span class="field-label">Tipo</span><select name="kind" class="field">' + kinds + '</select></label>' +
          '<label class="block"><span class="field-label">Fecha y hora</span><input name="starts_at" type="datetime-local" class="field" required /></label>' +
        '</div>' +
        '<label class="block"><span class="field-label">Lugar</span><input name="place" maxlength="160" class="field" placeholder="Ej: Templo principal" /></label>' +
        '<label class="block"><span class="field-label">Descripcion</span><textarea name="description" rows="3" maxlength="2000" class="field"></textarea></label>' +
        '<label class="block"><span class="field-label">Repetir cada semana</span><select name="repeatWeeks" class="field">' +
          '<option value="1">No repetir</option><option value="4">Durante 4 semanas</option><option value="8">Durante 8 semanas</option><option value="12">Durante 12 semanas</option><option value="26">Durante 6 meses</option></select></label>' +
        '<div class="flex justify-end gap-2 pt-2"><button type="button" class="btn-ghost" data-close-modal>Cancelar</button><button type="submit" class="btn-primary">Guardar evento</button></div>' +
      '</form>',
      (box) => {
        const form = $('#event-form', box);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = form.elements;
          if (!f.starts_at.value) return toast('Elige la fecha y hora.', 'error');
          const btn = form.querySelector('[type=submit]');
          setBusy(btn, true);
          try {
            await App.api.post('/api/events', {
              title: f.title.value, kind: f.kind.value, place: f.place.value, description: f.description.value,
              starts_at: new Date(f.starts_at.value).toISOString(), repeatWeeks: Number(f.repeatWeeks.value)
            });
            App.ui.closeModal();
            toast('Evento guardado');
            load();
          } catch (err) {
            toast(err.message, 'error');
            setBusy(btn, false);
          }
        });
      }
    );
  }

  // Pastores: lista de hermanos con quien va y quien asistio (se puede marcar a mano).
  async function openPeople(e) {
    let data;
    try { data = await App.api.get('/api/events/' + e.id + '/people'); } catch (err) { return toast(err.message, 'error'); }
    const present = new Set(data.present);
    const rsvp = {};
    data.rsvps.forEach((r) => { rsvp[r.id] = r.answer; });
    const people = App.state.members.filter((m) => m.status === 'activo')
      .sort((a, b) => (present.has(b.id) - present.has(a.id)) || ((rsvp[b.id] === 'si') - (rsvp[a.id] === 'si')) || a.name.localeCompare(b.name));
    const count = () => '<b>' + present.size + '</b> asistieron · <b>' + data.rsvps.filter((r) => r.answer === 'si').length + '</b> dijeron que van';
    App.ui.openModal(
      App.ui.modalHeader('Asistencia · ' + e.title, 'fa-clipboard-user') +
      '<div class="p-5 space-y-3"><p id="att-count" class="text-sm text-slate-600">' + count() + '</p>' +
      '<input id="att-search" type="search" class="field" placeholder="Buscar hermano..." aria-label="Buscar hermano" />' +
      '<div id="att-list" class="divide-y divide-slate-100 max-h-[55vh] overflow-y-auto">' +
      people.map((m) => '<label class="flex items-center gap-3 py-2 cursor-pointer" data-name="' + esc(m.name.toLowerCase()) + '">' + avatar(m, 36) +
        '<span class="min-w-0 flex-1"><span class="block font-semibold truncate">' + esc(m.name) + '</span>' +
        (rsvp[m.id] ? '<span class="text-xs ' + (rsvp[m.id] === 'si' ? 'text-blue-800' : 'text-slate-400') + '">' + (rsvp[m.id] === 'si' ? 'Dijo que va' : 'No puede') + '</span>' : '') + '</span>' +
        '<input type="checkbox" data-att="' + m.id + '" class="w-5 h-5 accent-emerald-600"' + (present.has(m.id) ? ' checked' : '') + ' aria-label="Asistio" /></label>').join('') +
      '</div><p class="text-xs text-slate-400">Marca a quienes vinieron aunque no lo hayan marcado en su celular.</p></div>',
      (box) => {
        $('#att-search', box).addEventListener('input', (x) => {
          const q = x.target.value.toLowerCase();
          box.querySelectorAll('[data-name]').forEach((el) => el.classList.toggle('hidden', !el.dataset.name.includes(q)));
        });
        $('#att-list', box).addEventListener('change', async (x) => {
          const cb = x.target.closest('[data-att]');
          if (!cb) return;
          const uid = Number(cb.dataset.att);
          try {
            await App.api.put('/api/events/' + e.id + '/attendance/' + uid, { present: cb.checked });
            if (cb.checked) present.add(uid); else present.delete(uid);
            e.present = present.size;
            $('#att-count', box).innerHTML = count();
            render();
          } catch (err) { cb.checked = !cb.checked; toast(err.message, 'error'); }
        });
      }
    );
  }

  // Pastores: quienes no vienen al culto hace 3 semanas o mas, para llamarlos.
  async function openAbsent() {
    let data;
    try { data = await App.api.get('/api/attendance/absent'); } catch (err) { return toast(err.message, 'error'); }
    const fmt = (d) => d ? 'Ultima vez: ' + new Date(d).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' }) : 'Nunca marco asistencia';
    App.ui.openModal(
      App.ui.modalHeader('Hermanos ausentes', 'fa-user-clock') +
      '<div class="p-5 space-y-3">' +
      (data.cultosConAsistencia
        ? '<p class="text-sm text-slate-600">No vienen al culto hace <b>3 semanas o mas</b>. Un mensaje o una llamada puede hacer la diferencia.</p>' +
          (data.absent.length ? '<div class="divide-y divide-slate-100 max-h-[60vh] overflow-y-auto">' + data.absent.map((m) =>
            '<div class="flex items-center gap-3 py-2">' + avatar(m, 36) + '<div class="min-w-0 flex-1"><p class="font-semibold truncate">' + esc(m.name) + '</p><p class="text-xs text-slate-500">' + fmt(m.last_at) + '</p></div>' +
            (m.phone ? '<a href="https://wa.me/' + esc(m.phone.replace(/\D/g, '')) + '?text=' + encodeURIComponent('Hola ' + m.name.split(' ')[0] + ', te extranamos en la iglesia. Como estas?') + '" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold"><i class="fa-brands fa-whatsapp mr-1"></i>Escribirle</a>' : '') +
            '</div>').join('') + '</div>' : '<p class="text-center text-emerald-700 font-semibold py-4">🙌 Todos han venido en las ultimas 3 semanas.</p>')
        : '<p class="text-sm text-slate-600">Aun no hay asistencia registrada en los cultos de las ultimas 3 semanas.</p><p class="text-sm text-slate-500">Durante el culto, cada hermano toca <b>"Estoy presente"</b> en la Agenda, o tu lo marcas en <b>Asistencia</b> dentro de cada culto.</p>') +
      '</div>');
  }

  function init() {
    $('#absent-btn').addEventListener('click', openAbsent);
    $('#past-btn').addEventListener('click', () => {
      showPast = !showPast;
      $('#past-btn').classList.toggle('chip-active', showPast);
      load();
    });
    $('#events').addEventListener('click', onClick);
    $('#event-new').addEventListener('click', openNew);
  }

  return { init, load, render, upcoming, miniHtml, renderBirthdays };
})();
