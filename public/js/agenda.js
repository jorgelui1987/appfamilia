'use strict';
/* Agenda: cultos, actividades, reuniones y cumpleanos. */
App.agenda = (function () {
  const { $, esc, avatar, toast, time, dayLabel, setBusy } = App.ui;
  let events = [];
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
    return events.filter((e) => new Date(e.starts_at).getTime() > now - 3 * 3600000);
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

  function cardHtml(e) {
    const k = KIND[e.kind] || KIND.culto;
    return '<article class="card p-4 flex gap-4" data-event="' + e.id + '">' + dateBox(e.starts_at) +
      '<div class="min-w-0 flex-1">' +
        '<div class="flex items-start gap-2"><h3 class="font-bold text-lg leading-tight flex-1">' + esc(e.title) + '</h3>' +
        '<span class="text-[11px] font-bold px-2 py-1 rounded-full shrink-0 ' + k.cls + '"><i class="fa-solid ' + k.icon + ' mr-1"></i>' + k.label + '</span></div>' +
        '<p class="text-sm text-slate-600 mt-1"><i class="fa-regular fa-clock mr-1"></i>' + time(e.starts_at) +
          (e.place ? ' <span class="mx-1">·</span><i class="fa-solid fa-location-dot mr-1"></i>' + esc(e.place) : '') + '</p>' +
        (e.description ? '<p class="text-sm mt-2 whitespace-pre-wrap">' + esc(e.description) + '</p>' : '') +
        '<div class="mt-3 flex gap-2">' +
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
    renderBirthdays();
    if (App.home) App.home.renderSidebar();
  }

  function renderBirthdays() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const list = App.state.members
      .filter((m) => m.birthday && m.birthday.slice(0, 2) === month)
      .sort((a, b) => a.birthday.localeCompare(b.birthday));
    $('#birthdays').innerHTML = list.length ? list.map((m) => {
      const day = Number(m.birthday.slice(3));
      const isToday = day === now.getDate();
      return '<div class="flex items-center gap-3 ' + (isToday ? 'bg-pink-50 -mx-2 px-2 py-1 rounded-xl' : '') + '">' + avatar(m, 36) +
        '<div class="min-w-0 flex-1"><p class="font-semibold text-sm truncate">' + esc(m.name) + '</p>' +
        '<p class="text-xs ' + (isToday ? 'text-pink-600 font-bold' : 'text-slate-500') + '">' + (isToday ? '¡Hoy! 🎉' : day + ' de ' + MONTHS[now.getMonth()]) + '</p></div></div>';
    }).join('') : '<p class="text-sm text-slate-400">Nadie cumple anos este mes.</p>';
  }

  async function load() {
    try {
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
    const e = events.find((x) => x.id === Number(card.dataset.event));
    if (ev.target.closest('[data-share]')) share(e);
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

  function init() {
    $('#events').addEventListener('click', onClick);
    $('#event-new').addEventListener('click', openNew);
  }

  return { init, load, render, upcoming, miniHtml, renderBirthdays };
})();
