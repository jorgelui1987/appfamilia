'use strict';
/* Chat: grupos de ministerios y mensajes privados entre hermanos. */
App.chat = (function () {
  const { $, esc, linkify, avatar, toast, time, dayLabel, sameDay } = App.ui;
  const READ_KEY = 'iglesia_leidos';
  let channels = [];
  let current = null;
  let messages = [];
  let search = '';
  let loadingMessages = false;

  const readState = () => JSON.parse(localStorage.getItem(READ_KEY) || '{}');
  function markRead(ch) {
    if (!ch || !ch.last) return;
    const s = readState();
    s[ch.id] = Math.max(s[ch.id] || 0, ch.last.id);
    localStorage.setItem(READ_KEY, JSON.stringify(s));
  }
  function isUnread(ch) {
    return !!ch.last && ch.last.id > (readState()[ch.id] || 0) && ch.last.name !== App.state.me.name;
  }

  function updateBadge() {
    const n = channels.filter(isUnread).length;
    App.ui.$$('.chat-badge').forEach((b) => {
      b.textContent = n;
      b.classList.toggle('hidden', !n);
    });
    document.title = (n ? '(' + n + ') ' : '') + App.state.churchName;
  }

  function channelIcon(ch, size) {
    if (ch.kind === 'direct') {
      const online = App.state.online.has(ch.peerId);
      return '<span class="relative inline-flex">' + avatar({ id: ch.peerId, name: ch.name, avatar: ch.avatar }, size) +
        (online ? '<span class="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white"></span>' : '') + '</span>';
    }
    return '<span class="avatar bg-blue-900 text-amber-300" style="width:' + size + 'px;height:' + size + 'px"><i class="fa-solid ' + esc(ch.icon || 'fa-users') + '"></i></span>';
  }

  // Pastores y Super Admin ven todos los grupos; el resto, General y el de su ministerio.
  const seesAll = () => App.isSuper() || App.state.me.role === 'pastor';

  function renderList() {
    const q = search.toLowerCase();
    const list = channels.filter((c) => !q || c.name.toLowerCase().includes(q));
    const groups = list.filter((c) => c.kind === 'group');
    const dms = list.filter((c) => c.kind === 'direct');
    const item = (c) => {
      const unread = isUnread(c);
      const preview = c.last ? (c.kind === 'group' ? esc(c.last.name.split(' ')[0]) + ': ' : '') + esc(c.last.image && !c.last.text ? '📷 Foto' : c.last.text) : esc(c.description);
      return '<button type="button" data-channel="' + esc(c.id) + '" class="w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-slate-50 ' +
        (current && current.id === c.id ? 'bg-blue-50' : '') + '">' + channelIcon(c, 44) +
        '<span class="min-w-0 flex-1"><span class="flex justify-between gap-2"><span class="font-bold truncate">' + esc(c.name) +
          (c.ministry && seesAll() ? ' <i class="fa-solid fa-lock text-[10px] text-slate-400" title="Solo ' + esc(c.ministry) + '"></i>' : '') + '</span>' +
        (c.last ? '<span class="text-[11px] shrink-0 ' + (unread ? 'text-emerald-600 font-bold' : 'text-slate-400') + '">' + time(c.last.at) + '</span>' : '') + '</span>' +
        '<span class="flex justify-between gap-2"><span class="text-sm text-slate-500 truncate">' + preview + '</span>' +
        (unread ? '<span class="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 mt-1.5"></span>' : '') + '</span></span></button>';
    };
    let html = '';
    if (groups.length) html += '<p class="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Grupos</p>' + groups.map(item).join('');
    if (!q && !seesAll()) {
      const m = App.state.me.ministry;
      html += '<p class="px-3 py-2 text-xs text-slate-400"><i class="fa-solid fa-circle-info mr-1"></i>' +
        (m ? 'Ves los grupos de toda la iglesia y de tu ministerio (' + esc(m) + ').' : 'Cuando tu pastor te asigne un ministerio, aqui aparecera su grupo.') + '</p>';
    }
    if (dms.length) html += '<p class="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Mensajes privados</p>' + dms.map(item).join('');
    // Al buscar, tambien muestra hermanos sin conversacion para escribirles.
    if (q) {
      const withDm = new Set(channels.filter((c) => c.kind === 'direct').map((c) => c.peerId));
      const people = App.state.members.filter((m) => m.id !== App.state.me.id && !withDm.has(m.id) && m.name.toLowerCase().includes(q));
      if (people.length) {
        html += '<p class="px-3 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Hermanos</p>' +
          people.map((m) => '<button type="button" data-dm="' + m.id + '" class="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50">' +
            avatar(m, 40) + '<span class="font-semibold">' + esc(m.name) + '</span></button>').join('');
      }
    }
    $('#chat-list').innerHTML = html || '<p class="p-6 text-center text-sm text-slate-400">Sin resultados</p>';
    updateBadge();
  }

  async function loadChannels() {
    try {
      channels = await App.api.get('/api/channels');
      if (current) current = channels.find((c) => c.id === current.id) || current;
      renderList();
    } catch (e) { toast(e.message, 'error'); }
  }

  function messageHtml(m, i) {
    const mine = m.author.id === App.state.me.id;
    const prev = messages[i - 1];
    const d = new Date(m.created_at);
    let html = '';
    if (!prev || !sameDay(new Date(prev.created_at), d)) {
      html += '<div class="text-center my-3"><span class="text-[11px] font-bold bg-white/80 text-slate-500 px-3 py-1 rounded-full shadow-sm">' + dayLabel(m.created_at) + '</span></div>';
    }
    const grouped = prev && prev.author.id === m.author.id && sameDay(new Date(prev.created_at), d) && (d - new Date(prev.created_at)) < 5 * 60000;
    html += '<div class="flex ' + (mine ? 'justify-end' : 'justify-start') + ' gap-2 ' + (grouped ? '' : 'pt-2') + '">';
    if (!mine && current.kind === 'group') html += grouped ? '<span class="w-8 shrink-0"></span>' : avatar(m.author, 32);
    html += '<div class="msg-bubble rounded-2xl px-3 py-2 shadow-sm ' + (mine ? 'bg-blue-900 text-white rounded-br-md' : 'bg-white rounded-bl-md') + '">';
    if (!mine && current.kind === 'group' && !grouped) html += '<p class="text-xs font-bold text-blue-800 mb-0.5">' + esc(m.author.name) + '</p>';
    if (m.image) html += '<button type="button" data-zoom="' + esc(m.image) + '" class="block mb-1"><img src="' + esc(m.image) + '" alt="Foto" class="rounded-xl max-h-64" loading="lazy" /></button>';
    if (m.text) html += '<span class="text-[15px]">' + linkify(m.text) + '</span>';
    html += '<span class="block text-right text-[10px] mt-0.5 ' + (mine ? 'text-blue-200' : 'text-slate-400') + '">' + time(m.created_at) + '</span></div></div>';
    return html;
  }

  function renderMessages(stick) {
    const box = $('#chat-messages');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.innerHTML = messages.length ? messages.map(messageHtml).join('') :
      '<div class="h-full flex flex-col items-center justify-center text-slate-400 text-center"><i class="fa-solid fa-hand-sparkles text-4xl mb-2"></i><p class="text-sm font-semibold">Se el primero en saludar</p></div>';
    if (stick || nearBottom) box.scrollTop = box.scrollHeight;
  }

  // Si llega otro aviso mientras se carga, se repite al terminar.
  let pendingFetch = null;
  async function fetchNew() {
    if (!current) return;
    if (loadingMessages) { pendingFetch = pendingFetch || new Promise((r) => { pendingResolve = r; }); return pendingFetch; }
    loadingMessages = true;
    const ch = current;
    try {
      const after = messages.length ? messages[messages.length - 1].id : 0;
      const fresh = await App.api.get('/api/channels/' + encodeURIComponent(ch.id) + '/messages?after=' + after);
      const known = new Set(messages.map((m) => m.id));
      const add = fresh.filter((m) => !known.has(m.id));
      if (ch === current && add.length) {
        messages = messages.concat(add);
        renderMessages(false);
      }
    } catch (e) { toast(e.message, 'error'); }
    loadingMessages = false;
    if (pendingFetch) {
      const resolve = pendingResolve;
      pendingFetch = null;
      await fetchNew();
      resolve();
    }
  }
  let pendingResolve = null;

  async function open(id) {
    const ch = channels.find((c) => c.id === id);
    if (!ch) return;
    current = ch;
    messages = [];
    $('#chat-empty').classList.add('hidden');
    $('#chat-active').classList.remove('hidden');
    $('#chat-active').classList.add('flex');
    $('#chat-list-pane').classList.add('hidden', 'md:flex');
    $('#chat-pane').classList.remove('hidden');
    $('#chat-pane').classList.add('flex');
    $('#chat-head-icon').innerHTML = channelIcon(ch, 40);
    $('#chat-head-name').textContent = ch.name;
    updateHeadSub();
    $('#chat-delete').classList.toggle('hidden', !(ch.kind === 'group' && ch.id !== 'general' && App.can('grupos')));
    $('#chat-messages').innerHTML = '<div class="h-full flex items-center justify-center text-slate-400"><i class="fa-solid fa-spinner fa-spin text-2xl"></i></div>';
    renderList();
    try {
      messages = await App.api.get('/api/channels/' + encodeURIComponent(ch.id) + '/messages');
      if (current !== ch) return;
      renderMessages(true);
      markRead(ch);
      renderList();
    } catch (e) { toast(e.message, 'error'); }
    if (window.matchMedia('(min-width: 768px)').matches) $('#chat-input').focus();
  }

  function updateHeadSub() {
    if (!current) return;
    $('#chat-head-sub').textContent = current.kind === 'direct'
      ? (App.state.online.has(current.peerId) ? 'En linea' : 'Mensaje privado')
      : current.description;
  }

  function close() {
    current = null;
    $('#chat-list-pane').classList.remove('hidden');
    $('#chat-pane').classList.add('hidden');
    $('#chat-pane').classList.remove('flex');
    renderList();
  }

  async function send(text, image) {
    if (!current) return;
    try {
      const ch = current;
      const r = await App.api.post('/api/channels/' + encodeURIComponent(ch.id) + '/messages', { text, image });
      await fetchNew();
      renderMessages(true);
      ch.last = { id: r.id, text, image: !!image, at: new Date().toISOString(), name: App.state.me.name };
      markRead(ch);
      channels = [ch].concat(channels.filter((c) => c !== ch)).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'group' ? -1 : 1));
      renderList();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function openDirect(userId, prefill) {
    try {
      const r = await App.api.post('/api/channels/dm', { userId });
      App.main.go('chat');
      if (!channels.some((c) => c.id === r.id)) await loadChannels();
      await open(r.id);
      if (prefill) {
        $('#chat-input').value = prefill;
        $('#chat-input').focus();
      }
    } catch (e) { toast(e.message, 'error'); }
  }

  function openNew() {
    const leader = App.can('grupos');
    const people = App.state.members.filter((m) => m.id !== App.state.me.id);
    App.ui.openModal(
      App.ui.modalHeader('Nuevo chat', 'fa-comments') +
      '<div class="p-5 space-y-4">' +
      (leader ? '<form id="group-form" class="bg-slate-50 rounded-2xl p-4 space-y-2"><p class="font-bold text-sm">Crear grupo</p>' +
        '<input name="name" maxlength="80" placeholder="Nombre del grupo (ej: Celula Norte)" class="field" aria-label="Nombre del grupo" />' +
        '<input name="description" maxlength="160" placeholder="Descripcion (opcional)" class="field" aria-label="Descripcion del grupo" />' +
        '<label class="block"><span class="field-label">Quien puede verlo</span><select name="ministry" class="field">' +
          App.MINISTRIES.map((m) => '<option value="' + esc(m) + '">' + (m ? 'Solo ministerio ' + esc(m) : 'Toda la iglesia') + '</option>').join('') + '</select></label>' +
        '<button type="submit" class="btn-primary w-full">Crear grupo</button></form>' : '') +
      '<div><p class="font-bold text-sm mb-2">Mensaje privado a...</p>' +
      '<input id="dm-search" type="search" placeholder="Buscar hermano..." class="field mb-2" aria-label="Buscar hermano" />' +
      '<div id="dm-people" class="max-h-72 overflow-y-auto divide-y divide-slate-100"></div></div></div>',
      (box) => {
        const draw = (q) => {
          q = (q || '').toLowerCase();
          $('#dm-people', box).innerHTML = people.filter((m) => m.name.toLowerCase().includes(q)).map((m) =>
            '<button type="button" data-dm="' + m.id + '" class="w-full flex items-center gap-3 py-2 text-left hover:bg-slate-50 rounded-xl px-2">' + avatar(m, 40) +
            '<span class="min-w-0"><span class="block font-semibold truncate">' + esc(m.name) + '</span><span class="block text-xs text-slate-500">' + esc(m.ministry || App.ROLE_LABELS[m.role]) + '</span></span></button>').join('') ||
            '<p class="text-sm text-slate-400 p-3">No hay otros miembros todavia. Invita a tus hermanos!</p>';
        };
        draw('');
        $('#dm-search', box).addEventListener('input', (e) => draw(e.target.value));
        $('#dm-people', box).addEventListener('click', (e) => {
          const b = e.target.closest('[data-dm]');
          if (!b) return;
          App.ui.closeModal();
          openDirect(Number(b.dataset.dm));
        });
        const gf = $('#group-form', box);
        if (gf) gf.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const r = await App.api.post('/api/channels', { name: gf.elements.namedItem('name').value, description: gf.elements.description.value, ministry: gf.elements.ministry.value });
            App.ui.closeModal();
            await loadChannels();
            open(r.id);
            toast('Grupo creado');
          } catch (err) { toast(err.message, 'error'); }
        });
      }
    );
  }

  // Llamado por el tiempo real cuando llega un mensaje.
  function onMessage(ev) {
    const ch = channels.find((c) => c.id === ev.channel);
    if (!ch) { loadChannels(); return; }
    ch.last = { id: ev.id, text: ev.text, image: false, at: new Date().toISOString(), name: ev.name };
    const viewing = current && current.id === ev.channel && App.main.currentTab() === 'chat' && !document.hidden;
    if (current && current.id === ev.channel) fetchNew();
    if (viewing) markRead(ch);
    else if (ev.by !== App.state.me.id) {
      if (App.main.currentTab() !== 'chat') toast('💬 ' + ev.name + ' en ' + ch.name + ': ' + ev.text.slice(0, 60));
      App.main.notify(ch.kind === 'group' ? ev.name + ' · ' + ch.name : ev.name, ev.text);
    }
    channels = [ch].concat(channels.filter((c) => c !== ch)).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'group' ? -1 : 1));
    renderList();
  }

  function onVisible() {
    if (current && App.main.currentTab() === 'chat') { markRead(current); renderList(); }
  }

  function init() {
    $('#chat-list').addEventListener('click', (e) => {
      const c = e.target.closest('[data-channel]');
      if (c) return open(c.dataset.channel);
      const d = e.target.closest('[data-dm]');
      if (d) { $('#chat-search').value = ''; search = ''; openDirect(Number(d.dataset.dm)); }
    });
    $('#chat-search').addEventListener('input', (e) => { search = e.target.value; renderList(); });
    $('#chat-back').addEventListener('click', close);
    $('#chat-new').addEventListener('click', openNew);
    $('#chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#chat-input');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      send(text, '');
    });
    $('#chat-photo').addEventListener('click', () => $('#chat-photo-file').click());
    $('#chat-photo-file').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      toast('Enviando foto...');
      try { await send('', await App.ui.uploadImage(file, 1280)); }
      catch (err) { toast(err.message, 'error'); }
    });
    $('#chat-delete').addEventListener('click', async () => {
      if (!current || !await App.ui.confirmDialog('Eliminar el grupo "' + current.name + '" y todos sus mensajes?', 'Eliminar')) return;
      try {
        await App.api.del('/api/channels/' + encodeURIComponent(current.id));
        close();
        $('#chat-active').classList.add('hidden');
        $('#chat-empty').classList.remove('hidden');
        loadChannels();
      } catch (err) { toast(err.message, 'error'); }
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) onVisible(); });
  }

  return { init, loadChannels, onMessage, onVisible, openDirect, renderList, updateHeadSub };
})();
