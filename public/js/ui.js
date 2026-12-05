'use strict';
/* Utilidades de interfaz compartidas por todos los modulos. */
window.App = window.App || {};

App.state = {
  me: null,
  members: [],
  online: new Set(),
  churchName: 'Dios es Amor'
};

App.MINISTRIES = ['', 'Pastoral', 'Alabanza', 'Jovenes', 'Ninos', 'Damas', 'Varones', 'Intercesion', 'Diaconado', 'Evangelismo', 'Multimedia', 'Ujieres'];
App.ROLE_LABELS = { miembro: 'Miembro', lider: 'Lider', pastor: 'Pastor', superadmin: 'Super Admin' };
App.PERMS = [
  ['anuncios', 'fa-bullhorn', 'Publicar anuncios'],
  ['eventos', 'fa-calendar-days', 'Crear y borrar eventos'],
  ['predicas', 'fa-book-bible', 'Subir y borrar predicas'],
  ['grupos', 'fa-comments', 'Crear y borrar grupos de chat'],
  ['moderar', 'fa-shield-halved', 'Moderar el muro (borrar publicaciones y comentarios)'],
  ['oracion', 'fa-hands-praying', 'Gestionar todas las peticiones de oracion'],
  ['telefonos', 'fa-phone', 'Ver telefonos de los miembros'],
  ['miembros', 'fa-user-check', 'Aprobar, suspender y gestionar miembros'],
  ['fotos', 'fa-image', 'Subir fotos al muro']
];
App.ROLE_PERMS = {
  pastor: App.PERMS.map((p) => p[0]),
  lider: ['anuncios', 'eventos', 'predicas', 'grupos'],
  miembro: []
};
App.can = (perm) => {
  const me = App.state.me;
  return !!me && (me.role === 'superadmin' || (me.perms || []).includes(perm));
};
App.isSuper = () => !!App.state.me && App.state.me.role === 'superadmin';
App.COUNTRIES = [
  ['+56', 'CL'], ['+54', 'AR'], ['+591', 'BO'], ['+55', 'BR'], ['+57', 'CO'], ['+506', 'CR'], ['+593', 'EC'],
  ['+503', 'SV'], ['+34', 'ES'], ['+1', 'US'], ['+502', 'GT'], ['+504', 'HN'], ['+52', 'MX'], ['+505', 'NI'],
  ['+507', 'PA'], ['+595', 'PY'], ['+51', 'PE'], ['+1', 'PR'], ['+1', 'DO'], ['+598', 'UY'], ['+58', 'VE']
];

App.ui = (function () {
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Convierte enlaces en clicables (despues de escapar).
  function linkify(s) {
    return esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline break-all">$1</a>');
  }

  const COLORS = ['#1e3a8a', '#7c3aed', '#be185d', '#0f766e', '#b45309', '#4338ca', '#15803d', '#9f1239'];
  function avatar(user, size) {
    size = size || 40;
    const u = user || {};
    const style = 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.4) + 'px';
    if (u.avatar) return '<img src="' + esc(u.avatar) + '" alt="" class="avatar" style="' + style + '" loading="lazy" />';
    const initials = String(u.name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const bg = COLORS[(Number(u.id) || 0) % COLORS.length];
    return '<span class="avatar" style="' + style + ';background:' + bg + '" aria-hidden="true">' + esc(initials) + '</span>';
  }

  function toast(msg, kind) {
    const box = $('#toasts');
    const el = document.createElement('div');
    const color = kind === 'error' ? 'bg-rose-600' : 'bg-slate-900';
    el.className = 'toast ' + color + ' text-white text-sm font-semibold px-4 py-3 rounded-xl shadow-xl sm:max-w-sm';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  /* ---- modal ---- */
  let onClose = null;
  function openModal(html, mount) {
    const modal = $('#modal');
    $('#modal-box').innerHTML = html;
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';
    onClose = null;
    if (mount) onClose = mount($('#modal-box')) || null;
    const first = $('#modal-box input:not([type=file]), #modal-box textarea, #modal-box select');
    if (first && window.matchMedia('(min-width: 640px)').matches) first.focus();
  }
  function closeModal() {
    const modal = $('#modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    $('#modal-box').innerHTML = '';
    document.body.style.overflow = '';
    if (typeof onClose === 'function') onClose();
    onClose = null;
  }
  function modalHeader(title, icon) {
    return '<div class="sticky top-0 bg-white px-5 py-4 border-b border-slate-100 flex items-center justify-between rounded-t-3xl z-10">' +
      '<h3 class="font-extrabold text-lg">' + (icon ? '<i class="fa-solid ' + icon + ' text-amber-500 mr-2"></i>' : '') + esc(title) + '</h3>' +
      '<button type="button" data-close-modal class="w-9 h-9 rounded-full hover:bg-slate-100 text-slate-500" aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div>';
  }

  function confirmDialog(text, okLabel) {
    return new Promise((resolve) => {
      let answered = false;
      openModal(
        '<div class="p-6 text-center"><div class="w-14 h-14 mx-auto rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-xl mb-3"><i class="fa-solid fa-circle-question"></i></div>' +
        '<p class="font-semibold">' + esc(text) + '</p><div class="mt-5 flex gap-2 justify-center">' +
        '<button type="button" class="btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="button" class="btn-primary bg-rose-600 hover:bg-rose-700" data-ok>' + esc(okLabel || 'Si, continuar') + '</button></div></div>',
        (box) => {
          $('[data-ok]', box).addEventListener('click', () => { answered = true; closeModal(); resolve(true); });
          return () => { if (!answered) resolve(false); };
        }
      );
    });
  }

  function lightbox(src) {
    $('#lightbox-img').src = src;
    $('#lightbox').classList.remove('hidden');
    $('#lightbox').classList.add('flex');
  }
  function closeLightbox() {
    $('#lightbox').classList.add('hidden');
    $('#lightbox').classList.remove('flex');
  }

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-modal]') || e.target.id === 'modal') closeModal();
    if (e.target.closest('[data-close-lightbox]') || e.target.id === 'lightbox') closeLightbox();
    const img = e.target.closest('[data-zoom]');
    if (img) lightbox(img.getAttribute('data-zoom'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#lightbox').classList.contains('hidden')) closeLightbox();
    else if (!$('#modal').classList.contains('hidden')) closeModal();
  });

  /* ---- fechas ---- */
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  function timeAgo(iso) {
    const diff = (new Date(iso).getTime() - Date.now()) / 1000;
    const abs = Math.abs(diff);
    if (abs < 60) return 'hace un momento';
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), 'day');
    return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function time(iso) {
    return new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  }
  function longDate(iso) {
    const s = new Date(iso).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function dayLabel(iso) {
    const d = new Date(iso);
    const today = new Date();
    const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
    const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
    if (sameDay(d, today)) return 'Hoy';
    if (sameDay(d, tomorrow)) return 'Manana';
    if (sameDay(d, yesterday)) return 'Ayer';
    return longDate(iso);
  }

  /* ---- imagenes: se reducen en el telefono antes de subir ---- */
  function resizeImage(file, maxSize) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) return reject(new Error('El archivo no es una imagen.'));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen.')); };
      img.src = url;
    });
  }
  async function uploadImage(file, maxSize) {
    const data = await resizeImage(file, maxSize || 1600);
    const r = await App.api.post('/api/images', { data });
    return r.url;
  }

  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + esc(label || 'Guardando...');
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  }

  function empty(icon, text) {
    return '<div class="card p-10 text-center text-slate-400 col-span-full"><i class="fa-solid ' + icon + ' text-4xl mb-3"></i><p class="font-semibold">' + esc(text) + '</p></div>';
  }

  function countryOptions(selected) {
    return App.COUNTRIES.map(([code, iso]) =>
      '<option value="' + code + '"' + (code === selected ? ' selected' : '') + '>' + iso + ' ' + code + '</option>').join('');
  }
  function ministryOptions(selected, emptyLabel) {
    return App.MINISTRIES.map((m) =>
      '<option value="' + esc(m) + '"' + (m === (selected || '') ? ' selected' : '') + '>' + esc(m || emptyLabel || 'Ninguno') + '</option>').join('');
  }

  return {
    $, $$, esc, linkify, avatar, toast, openModal, closeModal, modalHeader, confirmDialog,
    lightbox, timeAgo, time, longDate, dayLabel, sameDay, resizeImage, uploadImage, setBusy,
    empty, countryOptions, ministryOptions
  };
})();
