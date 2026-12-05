'use strict';
/* Estadisticas de la iglesia: solo el Super Admin. Numeros clave y graficos simples. */
App.stats = (function () {
  const { $, esc, toast } = App.ui;
  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const BAR = '#1e40af'; // una sola serie: azul de la marca

  const fmtNum = (n) => Number(n || 0).toLocaleString('es-CL');
  const pct = (a, b) => b ? Math.round(a * 100 / b) + '%' : '—';

  function tile(label, value, sub, icon) {
    return '<div class="rounded-2xl border border-slate-200 bg-white p-4">' +
      '<p class="text-xs font-semibold text-slate-500"><i class="fa-solid ' + icon + ' mr-1 text-slate-400"></i>' + label + '</p>' +
      '<p class="text-2xl font-semibold text-slate-900 mt-1 leading-none">' + value + '</p>' +
      (sub ? '<p class="text-xs text-slate-500 mt-1.5">' + sub + '</p>' : '') + '</div>';
  }

  // Columnas verticales de una sola serie. Cada columna es un boton (zona de toque grande)
  // que muestra el valor exacto al pasar el mouse o tocarla; el ultimo valor va rotulado.
  function columns(id, rows, unit) {
    if (!rows.length) return '';
    const max = Math.max(1, ...rows.map((r) => r.value));
    return '<div class="relative" data-chart="' + id + '">' +
      '<div class="flex items-end gap-0.5 h-36 border-b border-slate-300">' + rows.map((r, i) => {
        const h = r.value ? Math.max(4, Math.round(r.value * 128 / max)) : 0;
        const last = i === rows.length - 1;
        return '<button type="button" data-tip="' + esc(r.tip + ': ' + fmtNum(r.value) + ' ' + unit) + '" class="group flex-1 h-full flex flex-col justify-end items-center px-1 focus:outline-none" aria-label="' + esc(r.tip + ': ' + r.value + ' ' + unit) + '">' +
          (last ? '<span class="text-xs font-semibold text-slate-700 mb-1">' + fmtNum(r.value) + '</span>' : '') +
          '<span class="block w-full max-w-[2.5rem] rounded-t group-hover:opacity-80 group-focus:opacity-80" style="height:' + h + 'px;background:' + BAR + '"></span></button>';
      }).join('') + '</div>' +
      '<div class="flex gap-0.5 mt-1">' + rows.map((r) => '<span class="flex-1 text-center text-[11px] text-slate-500 truncate">' + esc(r.label) + '</span>').join('') + '</div>' +
      '<div data-tooltip class="hidden absolute z-10 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap pointer-events-none"></div>' +
      '<details class="mt-2"><summary class="text-xs font-semibold text-slate-500 cursor-pointer">Ver como tabla</summary>' +
        '<table class="w-full text-sm mt-2"><tbody>' + rows.map((r) =>
          '<tr class="border-t border-slate-100"><td class="py-1">' + esc(r.tip) + '</td><td class="py-1 text-right font-semibold">' + fmtNum(r.value) + '</td></tr>').join('') +
      '</tbody></table></details></div>';
  }

  // Barras horizontales (cuantos hermanos hay en cada ministerio).
  function hbars(rows) {
    const max = Math.max(1, ...rows.map((r) => r.count));
    return '<div class="space-y-2">' + rows.map((r) =>
      '<div class="flex items-center gap-3 text-sm"><span class="w-28 shrink-0 truncate ' + (r.name ? 'text-slate-700' : 'text-slate-400 italic') + '">' + esc(r.name || 'Sin ministerio') + '</span>' +
      '<span class="flex-1 h-3"><span class="block h-3 rounded-r" style="width:' + Math.max(2, r.count * 100 / max) + '%;background:' + BAR + '"></span></span>' +
      '<span class="w-8 text-right font-semibold text-slate-700">' + fmtNum(r.count) + '</span></div>').join('') + '</div>';
  }

  function section(title, body, hint) {
    return '<section class="rounded-2xl border border-slate-200 bg-white p-4"><h3 class="font-bold text-sm mb-3">' + title + '</h3>' + body +
      (hint ? '<p class="text-xs text-slate-400 mt-2">' + hint + '</p>' : '') + '</section>';
  }

  function render(s) {
    const lastCulto = s.attendance[s.attendance.length - 1];
    const tiles = [
      tile('Hermanos activos', fmtNum(s.members.active), (s.members.new30 ? '+' + s.members.new30 : 'Ninguno nuevo') + ' en los ultimos 30 dias', 'fa-users'),
      tile('Por aprobar', fmtNum(s.members.pending), s.members.suspended ? s.members.suspended + (s.members.suspended === 1 ? ' suspendido' : ' suspendidos') : '', 'fa-user-clock'),
      tile('Ultimo culto', lastCulto ? fmtNum(lastCulto.count) : '—', lastCulto ? pct(lastCulto.count, s.members.active) + ' de los activos' : 'Aun sin asistencia registrada', 'fa-church'),
      tile('Con notificaciones', fmtNum(s.push), pct(s.push, s.members.active) + ' de los activos', 'fa-bell'),
      tile('Mensajes (7 dias)', fmtNum(s.activity.messages7), s.activity.activeChat7 + (s.activity.activeChat7 === 1 ? ' hermano escribio' : ' hermanos escribieron'), 'fa-comments'),
      tile('Peticiones (30 dias)', fmtNum(s.activity.prayers30), '', 'fa-hands-praying'),
      tile('Publicaciones (30 dias)', fmtNum(s.activity.posts30), '', 'fa-bullhorn'),
      tile('Familias', fmtNum(s.families), '', 'fa-house')
    ].join('');
    const att = s.attendance.map((c) => {
      const d = new Date(c.starts_at);
      return { label: d.getDate() + ' ' + MONTHS[d.getMonth()], tip: c.title + ' (' + d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }) + ')', value: c.count };
    });
    const mon = s.months.map((m) => {
      const i = Number(m.key.slice(5)) - 1;
      return { label: MONTHS[i], tip: MONTHS[i] + ' ' + m.key.slice(0, 4), value: m.count };
    });
    return '<div class="p-4 sm:p-5 space-y-4 bg-slate-50">' +
      '<div class="grid grid-cols-2 gap-2">' + tiles + '</div>' +
      section('Asistencia a los cultos', att.length ? columns('att', att, 'presentes') : '<p class="text-sm text-slate-400">Aun no hay asistencia registrada. Se cuenta cuando los hermanos marcan <b>Estoy aqui</b> en la Agenda o el pastor la anota.</p>', att.length ? 'Ultimos ' + att.length + ' cultos con asistencia registrada.' : '') +
      section('Hermanos nuevos por mes', columns('mon', mon, 'nuevos'), 'Cuentas aprobadas segun el mes en que se registraron.') +
      section('Hermanos por ministerio', s.ministries.length ? hbars(s.ministries) : '<p class="text-sm text-slate-400">Sin datos.</p>') +
      '</div>';
  }

  function bindTooltips(box) {
    box.querySelectorAll('[data-chart]').forEach((chart) => {
      const tip = chart.querySelector('[data-tooltip]');
      const show = (btn) => {
        tip.textContent = btn.dataset.tip;
        tip.classList.remove('hidden');
        const c = chart.getBoundingClientRect();
        const b = btn.getBoundingClientRect();
        const left = Math.min(Math.max(0, b.left - c.left + b.width / 2 - tip.offsetWidth / 2), c.width - tip.offsetWidth);
        tip.style.left = left + 'px';
        tip.style.top = '0px';
      };
      chart.querySelectorAll('[data-tip]').forEach((btn) => {
        btn.addEventListener('mouseenter', () => show(btn));
        btn.addEventListener('focus', () => show(btn));
        btn.addEventListener('click', () => show(btn));
        btn.addEventListener('mouseleave', () => tip.classList.add('hidden'));
        btn.addEventListener('blur', () => tip.classList.add('hidden'));
      });
    });
  }

  async function open() {
    let s;
    try { s = await App.api.get('/api/stats'); } catch (e) { return toast(e.message, 'error'); }
    App.ui.openModal(App.ui.modalHeader('Estadisticas', 'fa-chart-column') + render(s), (box) => bindTooltips(box));
  }

  function init() {
    $('#stats-btn').addEventListener('click', open);
  }

  return { init, open };
})();
