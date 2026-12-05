'use strict';
/* Miembros: directorio, solicitudes pendientes, perfil propio, invitaciones,
   herramientas pastorales y panel de permisos del Super Admin. */
App.members = (function () {
  const { $, esc, avatar, toast, setBusy, timeAgo } = App.ui;
  let search = '';
  let ministry = '';
  let all = [];
  let families = [];

  const ROLE_BADGE = {
    superadmin: 'bg-rose-100 text-rose-700',
    pastor: 'bg-amber-100 text-amber-800',
    lider: 'bg-indigo-100 text-indigo-700',
    miembro: 'bg-slate-100 text-slate-600'
  };

  async function load() {
    try {
      all = await App.api.get('/api/members');
      // El resto de la app solo usa a los miembros activos.
      App.state.members = all.filter((m) => m.status === 'activo');
      render();
      App.agenda.renderBirthdays();
      App.home.renderSidebar();
    } catch (e) { toast(e.message, 'error'); }
  }

  const findMember = (id) => all.find((x) => x.id === id);

  // Puede administrar a esta persona? (nunca al Super Admin ni a si mismo;
  // a un pastor solo lo gestiona el Super Admin).
  function canManage(m) {
    if (m.id === App.state.me.id || m.role === 'superadmin') return false;
    if (App.isSuper()) return true;
    return App.can('miembros') && m.role !== 'pastor';
  }

  function renderPending() {
    const pending = all.filter((m) => m.status === 'pendiente');
    App.ui.$$('.pending-badge').forEach((b) => {
      b.textContent = pending.length;
      b.classList.toggle('hidden', !pending.length);
    });
    const box = $('#pending-members');
    box.classList.toggle('hidden', !pending.length);
    box.innerHTML = '<div class="card p-5 border-amber-300 bg-amber-50/50">' +
      '<h3 class="font-extrabold mb-3"><i class="fa-solid fa-user-clock text-amber-500 mr-2"></i>Solicitudes para unirse (' + pending.length + ')</h3>' +
      '<div class="space-y-3">' + pending.map((m) =>
        '<div class="flex flex-wrap items-center gap-3 bg-white rounded-2xl p-3 border border-amber-200" data-member="' + m.id + '">' + avatar(m, 44) +
        '<div class="min-w-0 flex-1"><p class="font-bold truncate">' + esc(m.name) + '</p>' +
        '<p class="text-xs text-slate-500">' + esc(m.phone) + (m.ministry ? ' · ' + esc(m.ministry) : '') + (m.created_at ? ' · ' + timeAgo(m.created_at) : '') + '</p></div>' +
        '<div class="flex gap-2 w-full sm:w-auto"><button type="button" data-approve class="btn-primary flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-700 py-2"><i class="fa-solid fa-check"></i>Aprobar</button>' +
        '<button type="button" data-reject class="btn-ghost flex-1 sm:flex-none border border-slate-200 py-2 text-rose-600">Rechazar</button></div></div>'
      ).join('') + '</div></div>';
  }

  function render() {
    renderPending();
    const q = search.toLowerCase();
    const list = all.filter((m) => m.status !== 'pendiente' &&
      (!q || m.name.toLowerCase().includes(q)) && (!ministry || m.ministry === ministry));
    const active = App.state.members.length;
    $('#members-count').textContent = active + (active === 1 ? ' hermano registrado' : ' hermanos registrados');
    $('#members').innerHTML = list.length ? list.map((m) => {
      const me = m.id === App.state.me.id;
      const online = App.state.online.has(m.id);
      const suspended = m.status === 'suspendido';
      return '<article class="card p-4 flex items-center gap-3 ' + (suspended ? 'opacity-60' : '') + '" data-member="' + m.id + '">' +
        '<span class="relative inline-flex">' + avatar(m, 52) +
          (online ? '<span class="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" title="En linea"></span>' : '') + '</span>' +
        '<div class="min-w-0 flex-1"><p class="font-bold truncate">' + esc(m.name) + (me ? ' <span class="text-xs text-slate-400">(tu)</span>' : '') + '</p>' +
          '<div class="flex flex-wrap gap-1 mt-1">' +
            (m.role !== 'miembro' ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full ' + ROLE_BADGE[m.role] + '">' +
              (m.role === 'superadmin' ? '<i class="fa-solid fa-crown mr-1"></i>' : '') + App.ROLE_LABELS[m.role] + '</span>' : '') +
            (suspended ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-white">Suspendido</span>' : '') +
            (m.ministry ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800">' + esc(m.ministry) + '</span>' : '') +
            (familyOf(m) ? '<button type="button" data-family="' + m.family_id + '" class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100"><i class="fa-solid fa-house mr-1"></i>' + esc(familyOf(m).name) + '</button>' : '') +
          '</div>' +
          (m.phone && !me ? '<a href="tel:' + esc(m.phone) + '" class="text-xs text-slate-500 hover:underline">' + esc(m.phone) + '</a>' : '') +
        '</div>' +
        (me ? '<button type="button" data-profile class="btn-ghost text-xs">Editar</button>' :
          '<div class="flex gap-1">' +
            (!suspended ? '<button type="button" data-message class="w-10 h-10 rounded-full bg-blue-50 text-blue-800 hover:bg-blue-100" aria-label="Enviar mensaje a ' + esc(m.name) + '"><i class="fa-solid fa-comment"></i></button>' : '') +
            (canManage(m) ? '<button type="button" data-admin class="w-10 h-10 rounded-full text-slate-500 hover:bg-slate-100" aria-label="Administrar a ' + esc(m.name) + '"><i class="fa-solid fa-ellipsis-vertical"></i></button>' : '') +
          '</div>') +
        '</article>';
    }).join('') : App.ui.empty('fa-users', 'No se encontraron hermanos.');
  }

  async function setStatus(m, status, okMsg) {
    try {
      await App.api.put('/api/members/' + m.id + '/status', { status });
      toast(okMsg);
      load();
      return true;
    } catch (err) { toast(err.message, 'error'); return false; }
  }

  async function onClick(e) {
    const card = e.target.closest('[data-member]');
    if (!card) return;
    const m = findMember(Number(card.dataset.member));
    if (!m) return;
    const fam = e.target.closest('[data-family]');
    if (fam) return openFamily(Number(fam.dataset.family));
    if (e.target.closest('[data-message]')) App.chat.openDirect(m.id);
    else if (e.target.closest('[data-profile]')) openProfile();
    else if (e.target.closest('[data-admin]')) openAdmin(m);
    else if (e.target.closest('[data-approve]')) setStatus(m, 'activo', m.name + ' ya es parte de la comunidad');
    else if (e.target.closest('[data-reject]')) {
      if (!await App.ui.confirmDialog('Rechazar la solicitud de ' + m.name + '? Se borrara su registro.', 'Rechazar')) return;
      try {
        await App.api.del('/api/members/' + m.id);
        toast('Solicitud rechazada');
        load();
      } catch (err) { toast(err.message, 'error'); }
    }
  }

  /* ---- perfil propio ---- */
  function openProfile() {
    const me = App.state.me;
    let newAvatar = me.avatar;
    App.ui.openModal(
      App.ui.modalHeader('Mi perfil', 'fa-user') +
      '<div class="p-5 space-y-5">' +
        '<form id="profile-form" class="space-y-3">' +
          '<div class="flex items-center gap-4"><span id="profile-avatar">' + avatar(me, 72) + '</span>' +
            '<div><button type="button" id="profile-photo" class="btn-ghost border border-slate-200"><i class="fa-solid fa-camera"></i>Cambiar foto</button>' +
            '<input type="file" id="profile-file" accept="image/*" class="hidden" />' +
            '<p class="text-xs text-slate-500 mt-1">' + App.ROLE_LABELS[me.role] + ' · ' + esc(me.phone) + '</p></div></div>' +
          '<label class="block"><span class="field-label">Nombre y apellido</span><input name="name" maxlength="80" class="field" value="' + esc(me.name) + '" /></label>' +
          '<div class="grid grid-cols-2 gap-3">' +
            '<label class="block"><span class="field-label">Cumpleanos</span><input name="birthdate" type="date" class="field" value="' + esc(me.birthdate) + '" /></label>' +
            (App.can('miembros') && App.MINISTRIES.length > 1
              ? '<label class="block"><span class="field-label">Ministerio</span><select name="ministry" class="field">' + App.ui.ministryOptions(me.ministry) + '</select></label>'
              : '<div><span class="field-label">Ministerio</span><p class="field bg-slate-50 text-slate-600">' + esc(me.ministry || 'Sin asignar') + '</p><p class="text-[11px] text-slate-400 mt-1">Lo asigna tu pastor.</p></div>') +
          '</div>' +
          '<button type="submit" class="btn-primary w-full">Guardar cambios</button>' +
        '</form>' +
        (me.role !== 'superadmin' && me.perms && me.perms.length
          ? '<div class="bg-blue-50 rounded-2xl p-4"><p class="font-bold text-sm mb-2"><i class="fa-solid fa-key text-amber-500 mr-1"></i>Mis permisos</p><ul class="text-sm space-y-1">' +
            App.PERMS.filter((p) => me.perms.includes(p[0])).map((p) => '<li><i class="fa-solid ' + p[1] + ' w-5 text-blue-800"></i>' + p[2] + '</li>').join('') + '</ul></div>'
          : '') +
        '<details class="bg-slate-50 rounded-2xl p-4"><summary class="font-bold text-sm cursor-pointer">Cambiar contrasena</summary>' +
          '<form id="password-form" class="space-y-2 mt-3">' +
            '<input name="current" type="password" autocomplete="current-password" placeholder="Contrasena actual" class="field" aria-label="Contrasena actual" />' +
            '<input name="password" type="password" autocomplete="new-password" minlength="6" placeholder="Nueva contrasena (min. 6)" class="field" aria-label="Nueva contrasena" />' +
            '<button type="submit" class="btn-primary w-full">Actualizar contrasena</button>' +
          '</form></details>' +
        '<div class="grid grid-cols-2 gap-2">' +
          '<button type="button" id="notify-btn" class="btn-ghost border border-slate-200"><i class="fa-solid fa-bell"></i>Notificaciones</button>' +
          '<button type="button" id="logout-btn" class="btn-ghost border border-rose-200 text-rose-600 hover:bg-rose-50"><i class="fa-solid fa-right-from-bracket"></i>Cerrar sesion</button>' +
        '</div>' +
      '</div>',
      (box) => {
        $('#profile-photo', box).addEventListener('click', () => $('#profile-file', box).click());
        $('#profile-file', box).addEventListener('change', async (e) => {
          const file = e.target.files[0];
          e.target.value = '';
          if (!file) return;
          try {
            newAvatar = await App.ui.uploadImage(file, 400);
            $('#profile-avatar', box).innerHTML = avatar({ avatar: newAvatar }, 72);
          } catch (err) { toast(err.message, 'error'); }
        });
        const pf = $('#profile-form', box);
        pf.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = pf.querySelector('[type=submit]');
          setBusy(btn, true);
          try {
            const r = await App.api.put('/api/me', {
              name: pf.elements.namedItem('name').value, birthdate: pf.elements.birthdate.value,
              ministry: pf.elements.ministry ? pf.elements.ministry.value : undefined, avatar: newAvatar
            });
            App.main.setMe(r.user);
            App.ui.closeModal();
            toast('Perfil actualizado');
            load();
          } catch (err) {
            toast(err.message, 'error');
            setBusy(btn, false);
          }
        });
        const pw = $('#password-form', box);
        pw.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await App.api.put('/api/me/password', { current: pw.elements.current.value, password: pw.elements.password.value });
            pw.reset();
            toast('Contrasena actualizada');
          } catch (err) { toast(err.message, 'error'); }
        });
        $('#notify-btn', box).addEventListener('click', App.main.askNotifications);
        $('#logout-btn', box).addEventListener('click', App.main.logout);
      }
    );
  }

  /* ---- administrar a un miembro ---- */
  function accessSection(m) {
    const roles = ['miembro', 'lider', 'pastor'].map((v) =>
      '<option value="' + v + '"' + (v === m.role ? ' selected' : '') + '>' + App.ROLE_LABELS[v] + '</option>').join('');
    const perms = m.perms || [];
    return '<form id="access-form" class="rounded-2xl p-4 space-y-3 border-2 border-rose-100 bg-rose-50/40">' +
      '<p class="font-extrabold text-sm"><i class="fa-solid fa-crown text-rose-500 mr-1"></i>Rol y permisos <span class="font-normal text-slate-500">(solo Super Admin)</span></p>' +
      '<label class="block"><span class="field-label">Rol</span><select name="role" class="field">' + roles + '</select></label>' +
      '<p class="text-xs text-slate-500">Al cambiar el rol se marcan sus permisos tipicos. Despues puedes ajustar cada uno.</p>' +
      '<div class="space-y-1">' + App.PERMS.map(([key, icon, label]) =>
        '<label class="flex items-center gap-3 p-2 rounded-xl hover:bg-white cursor-pointer">' +
        '<input type="checkbox" name="perm" value="' + key + '" class="w-4 h-4"' + (perms.includes(key) ? ' checked' : '') + ' />' +
        '<i class="fa-solid ' + icon + ' w-5 text-center text-blue-800"></i><span class="text-sm">' + label + '</span></label>').join('') + '</div>' +
      '<button type="submit" class="btn-primary w-full">Guardar rol y permisos</button></form>';
  }

  function openAdmin(m) {
    const superView = App.isSuper();
    const suspended = m.status === 'suspendido';
    App.ui.openModal(
      App.ui.modalHeader('Administrar miembro', 'fa-user-gear') +
      '<div class="p-5 space-y-4">' +
        '<div class="flex items-center gap-3">' + avatar(m, 52) + '<div><p class="font-bold">' + esc(m.name) + '</p>' +
          '<p class="text-sm text-slate-500">' + App.ROLE_LABELS[m.role] + ' · ' + esc(m.phone) + '</p></div></div>' +
        (superView ? accessSection(m) : '') +
        (App.MINISTRIES.length > 1
          ? '<form id="ministry-form" class="bg-slate-50 rounded-2xl p-4 space-y-2"><label class="block"><span class="field-label">Ministerio</span>' +
            '<select name="ministry" class="field">' + App.ui.ministryOptions(m.ministry, 'Sin asignar') + '</select></label>' +
            '<button type="submit" class="btn-primary w-full">Guardar ministerio</button></form>'
          : '<div class="bg-slate-50 rounded-2xl p-4 text-sm text-slate-500"><i class="fa-solid fa-circle-info mr-1"></i>Para asignarle un ministerio, primero crealos con el boton <b>Ministerios</b> en la seccion Miembros.</div>') +
        (families.length
          ? '<form id="family-form" class="bg-slate-50 rounded-2xl p-4 space-y-2"><label class="block"><span class="field-label">Familia</span>' +
            '<select name="family" class="field"><option value="">Sin familia</option>' + families.map((f) =>
              '<option value="' + f.id + '"' + (f.id === m.family_id ? ' selected' : '') + '>' + esc(f.name) + '</option>').join('') + '</select></label>' +
            '<button type="submit" class="btn-primary w-full">Guardar familia</button></form>'
          : '') +
        '<div class="bg-slate-50 rounded-2xl p-4 space-y-2">' +
          '<p class="font-bold text-sm">' + (suspended ? 'Esta cuenta esta suspendida' : 'Suspender cuenta') + '</p>' +
          '<p class="text-xs text-slate-500">' + (suspended ? 'No puede entrar a la app hasta que la reactives.' : 'No podra entrar a la app, pero no se borra nada.') + '</p>' +
          '<button type="button" id="toggle-status" class="btn-primary w-full ' + (suspended ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-800 hover:bg-slate-900') + '">' +
            (suspended ? '<i class="fa-solid fa-user-check"></i>Reactivar' : '<i class="fa-solid fa-user-lock"></i>Suspender') + '</button></div>' +
        '<form id="reset-form" class="bg-slate-50 rounded-2xl p-4 space-y-2"><label class="block"><span class="field-label">Clave temporal (si olvido su contrasena)</span>' +
          '<input name="password" type="text" minlength="6" autocomplete="off" class="field" placeholder="Ej: iglesia2026" /></label>' +
          '<button type="submit" class="btn-primary w-full">Asignar clave temporal</button></form>' +
        (superView && !suspended ? '<button type="button" id="transfer-btn" class="w-full btn-ghost border border-rose-200 text-rose-700 hover:bg-rose-50"><i class="fa-solid fa-crown"></i>Traspasar el cargo de Super Admin</button>' : '') +
        '<button type="button" id="remove-member" class="w-full btn-ghost text-rose-600 hover:bg-rose-50"><i class="fa-solid fa-user-xmark"></i>Eliminar de la app</button>' +
      '</div>',
      (box) => {
        const af = $('#access-form', box);
        if (af) {
          af.elements.role.addEventListener('change', (e) => {
            const preset = App.ROLE_PERMS[e.target.value] || [];
            af.querySelectorAll('[name=perm]').forEach((c) => { c.checked = preset.includes(c.value); });
          });
          af.addEventListener('submit', async (e) => {
            e.preventDefault();
            const perms = [...af.querySelectorAll('[name=perm]:checked')].map((c) => c.value);
            try {
              await App.api.put('/api/members/' + m.id + '/access', { role: af.elements.role.value, perms });
              toast('Rol y permisos de ' + m.name + ' actualizados');
              App.ui.closeModal();
              load();
            } catch (err) { toast(err.message, 'error'); }
          });
        }
        const mf = $('#ministry-form', box);
        if (mf) mf.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await App.api.put('/api/members/' + m.id + '/ministry', { ministry: mf.elements.ministry.value });
            toast('Ministerio de ' + m.name + ' actualizado');
            App.ui.closeModal();
            load();
          } catch (err) { toast(err.message, 'error'); }
        });
        const ff = $('#family-form', box);
        if (ff) ff.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await App.api.put('/api/members/' + m.id + '/family', { family_id: Number(ff.elements.family.value) || null });
            toast('Familia de ' + m.name + ' actualizada');
            App.ui.closeModal();
            load();
          } catch (err) { toast(err.message, 'error'); }
        });
        $('#toggle-status', box).addEventListener('click', async () => {
          if (!suspended && !await App.ui.confirmDialog('Suspender a ' + m.name + '? No podra entrar hasta que lo reactives.', 'Suspender')) return;
          if (await setStatus(m, suspended ? 'activo' : 'suspendido', suspended ? m.name + ' fue reactivado' : m.name + ' fue suspendido')) App.ui.closeModal();
        });
        const pf = $('#reset-form', box);
        pf.addEventListener('submit', async (e) => {
          e.preventDefault();
          const password = pf.elements.password.value;
          try {
            await App.api.post('/api/members/' + m.id + '/reset-password', { password });
            App.ui.closeModal();
            const text = 'Hola ' + m.name.split(' ')[0] + ', tu clave temporal para ' + App.state.churchName + ' es: ' + password + '\nEntra en ' + location.origin + ' y cambiala desde tu perfil.';
            App.ui.openModal(App.ui.modalHeader('Clave asignada', 'fa-key') +
              '<div class="p-5 space-y-3"><p class="text-sm">Envia la clave temporal a <b>' + esc(m.name) + '</b>:</p>' +
              '<pre class="bg-slate-100 rounded-xl p-3 text-sm whitespace-pre-wrap">' + esc(text) + '</pre>' +
              '<a target="_blank" rel="noopener" href="https://wa.me/' + esc(m.phone.replace(/\D/g, '')) + '?text=' + encodeURIComponent(text) + '" class="btn-primary w-full bg-[#25D366] hover:bg-[#1ebe5b]"><i class="fa-brands fa-whatsapp"></i>Enviar por WhatsApp</a></div>');
          } catch (err) { toast(err.message, 'error'); }
        });
        const tb = $('#transfer-btn', box);
        if (tb) tb.addEventListener('click', () => openTransfer(m));
        $('#remove-member', box).addEventListener('click', async () => {
          if (!await App.ui.confirmDialog('Eliminar a ' + m.name + '? Se borraran sus publicaciones y mensajes.', 'Eliminar')) return;
          try {
            await App.api.del('/api/members/' + m.id);
            toast('Miembro eliminado');
            load();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  function openTransfer(m) {
    App.ui.openModal(
      App.ui.modalHeader('Traspasar Super Admin', 'fa-crown') +
      '<form id="transfer-form" class="p-5 space-y-3">' +
        '<p class="text-sm"><b>' + esc(m.name) + '</b> pasara a ser el Super Admin y tu quedaras como <b>Pastor</b> con todos los permisos pastorales. Solo puede haber un Super Admin.</p>' +
        '<label class="block"><span class="field-label">Confirma con tu contrasena</span><input name="password" type="password" autocomplete="current-password" class="field" /></label>' +
        '<div class="flex justify-end gap-2"><button type="button" class="btn-ghost" data-close-modal>Cancelar</button>' +
        '<button type="submit" class="btn-primary bg-rose-600 hover:bg-rose-700">Traspasar cargo</button></div></form>',
      (box) => {
        const f = $('#transfer-form', box);
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await App.api.post('/api/members/' + m.id + '/transfer', { password: f.elements.password.value });
            App.ui.closeModal();
            toast(m.name + ' ahora es el Super Admin');
            await App.main.refreshMe();
            load();
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  function openInvite() {
    const link = location.origin + '/?invitacion=1';
    const text = 'Te invito a unirte a la app de ' + App.state.churchName + ' para recibir anuncios, pedir oracion y conversar con los hermanos: ' + link;
    App.ui.openModal(
      App.ui.modalHeader('Invitar a un hermano', 'fa-user-plus') +
      '<div class="p-5 space-y-3"><p class="text-sm text-slate-600">Comparte este enlace. Al registrarse, un pastor debe aprobar su cuenta.</p>' +
      '<div class="bg-slate-100 rounded-xl p-3 text-sm break-all font-mono">' + esc(link) + '</div>' +
      '<div class="grid grid-cols-2 gap-2"><button type="button" id="copy-link" class="btn-ghost border border-slate-200"><i class="fa-solid fa-copy"></i>Copiar</button>' +
      '<a target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text) + '" class="btn-primary bg-[#25D366] hover:bg-[#1ebe5b]"><i class="fa-brands fa-whatsapp"></i>WhatsApp</a></div></div>',
      (box) => {
        $('#copy-link', box).addEventListener('click', () => {
          navigator.clipboard.writeText(text).then(() => toast('Enlace copiado'), () => toast('No se pudo copiar', 'error'));
        });
      }
    );
  }

  /* ---- ministerios de la iglesia ---- */
  function fillMinistryFilter() {
    if (!App.MINISTRIES.includes(ministry)) ministry = '';
    const sel = $('#member-ministry');
    sel.innerHTML = App.ui.ministryOptions(ministry, 'Todos los ministerios');
    sel.classList.toggle('hidden', App.MINISTRIES.length < 2);
  }

  async function loadMinistries() {
    try {
      App.MINISTRIES = [''].concat(await App.api.get('/api/ministries'));
    } catch (e) { return; }
    fillMinistryFilter();
    render();
    const box = document.getElementById('ministries-list');
    if (box) box.innerHTML = ministriesListHtml();
  }

  function ministriesListHtml() {
    const names = App.MINISTRIES.filter(Boolean);
    if (!names.length) return '<p class="text-sm text-slate-500 text-center py-4">Todavia no hay ministerios. Crea el primero abajo.</p>';
    return names.map((n) => {
      const count = App.state.members.filter((m) => m.ministry === n && m.status === 'activo').length;
      return '<div class="flex items-center gap-3 py-2.5"><span class="w-9 h-9 rounded-xl bg-blue-50 text-blue-800 flex items-center justify-center shrink-0"><i class="fa-solid fa-users"></i></span>' +
        '<div class="min-w-0 flex-1"><p class="font-semibold truncate">' + esc(n) + '</p><p class="text-xs text-slate-500">' + count + (count === 1 ? ' miembro' : ' miembros') + '</p></div>' +
        '<button type="button" data-del-ministry="' + esc(n) + '" class="w-9 h-9 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Borrar ministerio ' + esc(n) + '"><i class="fa-solid fa-trash text-sm"></i></button></div>';
    }).join('');
  }

  function openMinistries() {
    App.ui.openModal(
      App.ui.modalHeader('Ministerios de la iglesia', 'fa-sitemap') +
      '<div class="p-5 space-y-4">' +
        '<p class="text-sm text-slate-500">Crea los ministerios que tiene tu iglesia. Despues asigna a cada hermano el suyo desde su tarjeta en Miembros.</p>' +
        '<div id="ministries-list" class="divide-y divide-slate-100">' + ministriesListHtml() + '</div>' +
        '<form id="ministry-new" class="bg-slate-50 rounded-2xl p-4 space-y-3">' +
          '<p class="font-bold text-sm">Nuevo ministerio</p>' +
          '<input name="name" maxlength="40" placeholder="Ej: Escuela dominical" class="field" aria-label="Nombre del ministerio" />' +
          '<label class="flex items-start gap-2 text-sm cursor-pointer"><input type="checkbox" name="group" class="mt-1 w-4 h-4" checked />' +
            '<span>Crear tambien su <b>grupo de chat</b> (solo lo veran los de este ministerio y los pastores)</span></label>' +
          '<button type="submit" class="btn-primary w-full"><i class="fa-solid fa-plus"></i>Agregar ministerio</button></form>' +
      '</div>',
      (box) => {
        const f = $('#ministry-new', box);
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = f.querySelector('[type=submit]');
          setBusy(btn, true, 'Creando...');
          try {
            const r = await App.api.post('/api/ministries', { name: f.elements.namedItem('name').value, group: f.elements.group.checked });
            f.elements.namedItem('name').value = '';
            await loadMinistries();
            if (r.group) App.chat.loadChannels();
            toast(r.group ? 'Ministerio y grupo de chat creados' : 'Ministerio creado');
          } catch (err) { toast(err.message, 'error'); }
          setBusy(btn, false);
        });
        $('#ministries-list', box).addEventListener('click', async (e) => {
          const b = e.target.closest('[data-del-ministry]');
          if (!b) return;
          const name = b.dataset.delMinistry;
          if (!await App.ui.confirmDialog('Borrar el ministerio "' + name + '"? Sus miembros quedaran sin ministerio. Si tiene grupo de chat, solo lo veran los pastores.', 'Borrar')) return;
          try {
            await App.api.del('/api/ministries/' + encodeURIComponent(name));
            await loadMinistries();
            toast('Ministerio borrado');
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  /* ---- familias ---- */
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const familyOf = (m) => m.family_id ? families.find((f) => f.id === m.family_id) : null;
  const familyMembers = (f) => App.state.members.filter((m) => m.family_id === f.id);
  const kidAge = (bd) => {
    if (!bd) return '';
    const b = new Date(bd + 'T12:00:00');
    const n = new Date();
    let y = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) y--;
    return y < 1 ? 'menos de 1 ano' : y + (y === 1 ? ' ano' : ' anos');
  };
  const fmtBday = (md) => md ? Number(md.slice(3)) + ' de ' + MONTHS[Number(md.slice(0, 2)) - 1] : '';

  async function loadFamilies() {
    try { families = await App.api.get('/api/families'); } catch (e) { return; }
    App.state.families = families;
    render();
    App.agenda.renderBirthdays();
    const box = document.getElementById('families-list');
    if (box) box.innerHTML = familiesListHtml();
  }

  function familyCardHtml(f, manage) {
    const people = familyMembers(f);
    return '<div class="rounded-2xl border border-slate-200 p-4" data-fam="' + f.id + '">' +
      '<div class="flex items-center gap-2 mb-3"><span class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0"><i class="fa-solid fa-house"></i></span>' +
        '<p class="font-bold flex-1 min-w-0 truncate">' + esc(f.name) + '</p>' +
        (manage ? '<button type="button" data-fam-rename class="w-8 h-8 rounded-lg text-slate-400 hover:text-blue-800 hover:bg-blue-50" aria-label="Cambiar nombre"><i class="fa-solid fa-pen text-xs"></i></button>' +
          '<button type="button" data-fam-del class="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Borrar familia"><i class="fa-solid fa-trash text-xs"></i></button>' : '') + '</div>' +
      (people.length ? '<div class="space-y-2">' + people.map((m) => '<div class="flex items-center gap-2">' + avatar(m, 32) + '<span class="text-sm font-semibold truncate">' + esc(m.name) + '</span></div>').join('') + '</div>'
        : (manage ? '<p class="text-xs text-slate-400">Asigna a los adultos desde la tarjeta de cada hermano (boton ⋮).</p>' : '')) +
      (f.children.length ? '<p class="text-xs font-bold uppercase tracking-wider text-slate-400 mt-3 mb-1">Hijos</p><div class="space-y-1">' + f.children.map((k) =>
        '<div class="flex items-center gap-2 text-sm"><i class="fa-solid fa-child text-amber-500 w-5 text-center"></i><span class="font-semibold flex-1 min-w-0 truncate">' + esc(k.name) + '</span>' +
        '<span class="text-xs text-slate-500">' + (manage && k.birthdate ? kidAge(k.birthdate) + ' · ' : '') + fmtBday(k.birthday) + '</span>' +
        (manage ? '<button type="button" data-kid-del="' + k.id + '" class="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600" aria-label="Quitar a ' + esc(k.name) + '"><i class="fa-solid fa-xmark text-xs"></i></button>' : '') + '</div>').join('') + '</div>' : '') +
      (manage ? '<form data-kid-form class="flex flex-wrap gap-2 mt-3"><input name="name" maxlength="80" class="field basis-full sm:basis-0 sm:flex-1 py-2" placeholder="Agregar hijo/a" aria-label="Nombre del hijo o hija" />' +
        '<input name="birthdate" type="date" class="field flex-1 sm:flex-none sm:w-auto py-2" aria-label="Fecha de nacimiento" /><button type="submit" class="btn-primary py-2" aria-label="Agregar"><i class="fa-solid fa-plus"></i></button></form>' : '') +
      '</div>';
  }

  function familiesListHtml() {
    if (!families.length) return '<p class="text-sm text-slate-500 text-center py-4">Todavia no hay familias. Crea la primera abajo.</p>';
    return families.map((f) => familyCardHtml(f, true)).join('');
  }

  function openFamily(id) {
    const f = families.find((x) => x.id === id);
    if (!f) return;
    App.ui.openModal(App.ui.modalHeader('Familia', 'fa-house') + '<div class="p-5">' + familyCardHtml(f, false) + '</div>');
  }

  function openFamilies() {
    App.ui.openModal(
      App.ui.modalHeader('Familias', 'fa-house') +
      '<div class="p-5 space-y-4">' +
        '<p class="text-sm text-slate-500">Agrupa a los hermanos de un mismo hogar y anota a sus hijos (aunque no tengan cuenta). Los cumpleanos de los ninos aparecen en la Agenda.</p>' +
        '<form id="family-new" class="flex gap-2"><input name="name" maxlength="80" class="field flex-1" placeholder="Ej: Familia Gonzalez Rojas" aria-label="Nombre de la familia" />' +
          '<button type="submit" class="btn-primary"><i class="fa-solid fa-plus"></i>Crear</button></form>' +
        '<div id="families-list" class="space-y-3">' + familiesListHtml() + '</div>' +
      '</div>',
      (box) => {
        const f = $('#family-new', box);
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await App.api.post('/api/families', { name: f.elements.namedItem('name').value });
            f.elements.namedItem('name').value = '';
            await loadFamilies();
            toast('Familia creada');
          } catch (err) { toast(err.message, 'error'); }
        });
        const list = $('#families-list', box);
        list.addEventListener('submit', async (e) => {
          const kf = e.target.closest('[data-kid-form]');
          if (!kf) return;
          e.preventDefault();
          const id = kf.closest('[data-fam]').dataset.fam;
          try {
            await App.api.post('/api/families/' + id + '/children', { name: kf.elements.namedItem('name').value, birthdate: kf.elements.birthdate.value });
            await loadFamilies();
          } catch (err) { toast(err.message, 'error'); }
        });
        list.addEventListener('click', async (e) => {
          const card = e.target.closest('[data-fam]');
          if (!card) return;
          const fam = families.find((x) => x.id === Number(card.dataset.fam));
          try {
            const kid = e.target.closest('[data-kid-del]');
            if (kid) {
              await App.api.del('/api/children/' + kid.dataset.kidDel);
              await loadFamilies();
            } else if (e.target.closest('[data-fam-rename]')) {
              const name = prompt('Nuevo nombre de la familia', fam.name);
              if (!name || name === fam.name) return;
              await App.api.put('/api/families/' + fam.id, { name });
              await loadFamilies();
            } else if (e.target.closest('[data-fam-del]')) {
              if (!await App.ui.confirmDialog('Borrar "' + fam.name + '"? Los hermanos no se borran, solo quedan sin familia.', 'Borrar')) return;
              await App.api.del('/api/families/' + fam.id);
              await loadFamilies();
              load();
            }
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  /* ---- exportar a Excel ---- */
  async function exportExcel(e) {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Preparando...');
    try {
      const res = await fetch('/api/members/export', { headers: { Authorization: 'Bearer ' + App.api.token() } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudo exportar.');
      const blob = await res.blob();
      const name = (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || 'miembros.csv';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast('Planilla descargada: abrela con Excel');
    } catch (err) { toast(err.message, 'error'); }
    setBusy(btn, false);
  }

  function init() {
    $('#members').addEventListener('click', onClick);
    $('#export-btn').addEventListener('click', exportExcel);
    $('#pending-members').addEventListener('click', onClick);
    $('#member-search').addEventListener('input', (e) => { search = e.target.value; render(); });
    $('#member-ministry').addEventListener('change', (e) => { ministry = e.target.value; render(); });
    $('#ministries-btn').addEventListener('click', openMinistries);
    $('#families-btn').addEventListener('click', openFamilies);
    fillMinistryFilter();
    $('#invite-btn').addEventListener('click', openInvite);
  }

  return { init, load, render, openProfile, loadMinistries, loadFamilies };
})();
