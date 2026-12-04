'use strict';
/* Miembros: directorio, perfil propio, invitaciones y herramientas del admin. */
App.members = (function () {
  const { $, esc, avatar, toast, setBusy } = App.ui;
  let search = '';
  let ministry = '';

  const ROLE_BADGE = {
    admin: 'bg-rose-100 text-rose-700',
    pastor: 'bg-amber-100 text-amber-800',
    lider: 'bg-indigo-100 text-indigo-700',
    miembro: 'bg-slate-100 text-slate-600'
  };

  async function load() {
    try {
      App.state.members = await App.api.get('/api/members');
      render();
      App.agenda.renderBirthdays();
      App.home.renderSidebar();
    } catch (e) { toast(e.message, 'error'); }
  }

  function render() {
    const q = search.toLowerCase();
    const list = App.state.members.filter((m) =>
      (!q || m.name.toLowerCase().includes(q)) && (!ministry || m.ministry === ministry));
    $('#members-count').textContent = App.state.members.length + (App.state.members.length === 1 ? ' hermano registrado' : ' hermanos registrados');
    $('#members').innerHTML = list.length ? list.map((m) => {
      const me = m.id === App.state.me.id;
      const online = App.state.online.has(m.id);
      return '<article class="card p-4 flex items-center gap-3" data-member="' + m.id + '">' +
        '<span class="relative inline-flex">' + avatar(m, 52) +
          (online ? '<span class="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" title="En linea"></span>' : '') + '</span>' +
        '<div class="min-w-0 flex-1"><p class="font-bold truncate">' + esc(m.name) + (me ? ' <span class="text-xs text-slate-400">(tu)</span>' : '') + '</p>' +
          '<div class="flex flex-wrap gap-1 mt-1">' +
            (m.role !== 'miembro' ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full ' + ROLE_BADGE[m.role] + '">' + App.ROLE_LABELS[m.role] + '</span>' : '') +
            (m.ministry ? '<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800">' + esc(m.ministry) + '</span>' : '') +
          '</div>' +
          (m.phone && !me ? '<a href="tel:' + esc(m.phone) + '" class="text-xs text-slate-500 hover:underline">' + esc(m.phone) + '</a>' : '') +
        '</div>' +
        (me ? '<button type="button" data-profile class="btn-ghost text-xs">Editar</button>' :
          '<div class="flex gap-1">' +
            '<button type="button" data-message class="w-10 h-10 rounded-full bg-blue-50 text-blue-800 hover:bg-blue-100" aria-label="Enviar mensaje a ' + esc(m.name) + '"><i class="fa-solid fa-comment"></i></button>' +
            (App.state.me.role === 'admin' ? '<button type="button" data-admin class="w-10 h-10 rounded-full text-slate-500 hover:bg-slate-100" aria-label="Administrar a ' + esc(m.name) + '"><i class="fa-solid fa-ellipsis-vertical"></i></button>' : '') +
          '</div>') +
        '</article>';
    }).join('') : App.ui.empty('fa-users', 'No se encontraron hermanos.');
  }

  function onClick(e) {
    const card = e.target.closest('[data-member]');
    if (!card) return;
    const m = App.state.members.find((x) => x.id === Number(card.dataset.member));
    if (e.target.closest('[data-message]')) App.chat.openDirect(m.id);
    else if (e.target.closest('[data-profile]')) openProfile();
    else if (e.target.closest('[data-admin]')) openAdmin(m);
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
            '<label class="block"><span class="field-label">Ministerio</span><select name="ministry" class="field">' + App.ui.ministryOptions(me.ministry) + '</select></label>' +
          '</div>' +
          '<button type="submit" class="btn-primary w-full">Guardar cambios</button>' +
        '</form>' +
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
              ministry: pf.elements.ministry.value, avatar: newAvatar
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

  /* ---- herramientas del administrador ---- */
  function openAdmin(m) {
    const roles = Object.entries(App.ROLE_LABELS).map(([v, l]) =>
      '<option value="' + v + '"' + (v === m.role ? ' selected' : '') + '>' + l + '</option>').join('');
    App.ui.openModal(
      App.ui.modalHeader('Administrar miembro', 'fa-user-gear') +
      '<div class="p-5 space-y-4">' +
        '<div class="flex items-center gap-3">' + avatar(m, 52) + '<div><p class="font-bold">' + esc(m.name) + '</p><p class="text-sm text-slate-500">' + esc(m.phone) + '</p></div></div>' +
        '<form id="role-form" class="bg-slate-50 rounded-2xl p-4 space-y-2"><label class="block"><span class="field-label">Rol</span><select name="role" class="field">' + roles + '</select></label>' +
          '<p class="text-xs text-slate-500">Lideres y pastores pueden publicar anuncios, eventos y predicas. Pastores ven telefonos y gestionan peticiones. El administrador gestiona miembros.</p>' +
          '<button type="submit" class="btn-primary w-full">Guardar rol</button></form>' +
        '<form id="reset-form" class="bg-slate-50 rounded-2xl p-4 space-y-2"><label class="block"><span class="field-label">Clave temporal (si olvido su contrasena)</span>' +
          '<input name="password" type="text" minlength="6" autocomplete="off" class="field" placeholder="Ej: iglesia2026" /></label>' +
          '<button type="submit" class="btn-primary w-full">Asignar clave temporal</button></form>' +
        '<button type="button" id="remove-member" class="w-full btn-ghost text-rose-600 hover:bg-rose-50"><i class="fa-solid fa-user-xmark"></i>Eliminar de la app</button>' +
      '</div>',
      (box) => {
        const rf = $('#role-form', box);
        rf.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await App.api.put('/api/members/' + m.id + '/role', { role: rf.elements.role.value });
            toast('Rol actualizado');
            App.ui.closeModal();
            load();
          } catch (err) { toast(err.message, 'error'); }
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

  function openInvite() {
    const link = location.origin + '/?invitacion=1';
    const text = 'Te invito a unirte a la app de ' + App.state.churchName + ' para recibir anuncios, pedir oracion y conversar con los hermanos: ' + link;
    App.ui.openModal(
      App.ui.modalHeader('Invitar a un hermano', 'fa-user-plus') +
      '<div class="p-5 space-y-3"><p class="text-sm text-slate-600">Comparte este enlace. Al abrirlo podra registrarse con su numero de telefono.</p>' +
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

  function init() {
    $('#members').addEventListener('click', onClick);
    $('#member-search').addEventListener('input', (e) => { search = e.target.value; render(); });
    $('#member-ministry').innerHTML = App.ui.ministryOptions('', 'Todos los ministerios');
    $('#member-ministry').addEventListener('change', (e) => { ministry = e.target.value; render(); });
    $('#invite-btn').addEventListener('click', openInvite);
  }

  return { init, load, render, openProfile };
})();
