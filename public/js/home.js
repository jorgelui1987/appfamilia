'use strict';
/* Inicio: muro de anuncios, testimonios y fotos. */
App.home = (function () {
  const { $, $$, esc, linkify, avatar, toast, timeAgo, setBusy } = App.ui;
  let posts = [];
  let filter = 'all';
  let hasMore = false;
  let loaded = false;

  const KIND = {
    anuncio: { label: 'Anuncio', icon: 'fa-bullhorn', cls: 'bg-amber-100 text-amber-800' },
    testimonio: { label: 'Testimonio', icon: 'fa-heart', cls: 'bg-rose-100 text-rose-700' },
    foto: { label: 'Foto', icon: 'fa-image', cls: 'bg-sky-100 text-sky-700' }
  };

  function canDelete(p) {
    return p.author.id === App.state.me.id || App.can('moderar');
  }

  function commentHtml(c) {
    return '<div class="flex gap-2">' + avatar(c.author, 28) +
      '<div class="bg-slate-100 rounded-2xl px-3 py-2 min-w-0"><p class="text-xs font-bold">' + esc(c.author.name) +
      ' <span class="font-normal text-slate-400">· ' + timeAgo(c.created_at) + '</span></p>' +
      '<p class="text-sm break-words">' + linkify(c.text) + '</p></div>' +
      (c.author.id === App.state.me.id || App.can('moderar')
        ? '<button type="button" data-delete-comment="' + c.id + '" class="self-center w-7 h-7 rounded-full text-slate-300 hover:text-rose-600 hover:bg-rose-50" aria-label="Borrar comentario"><i class="fa-solid fa-xmark text-xs"></i></button>'
        : '') + '</div>';
  }

  function postHtml(p) {
    const k = KIND[p.kind] || KIND.foto;
    const isAnnouncement = p.kind === 'anuncio';
    const shown = p.expanded ? p.comments : p.comments.slice(-2);
    return '<article class="card overflow-hidden ' + (isAnnouncement ? 'ring-2 ring-amber-300' : '') + '" data-post="' + p.id + '">' +
      '<div class="p-4 flex items-center gap-3">' + avatar(p.author, 44) +
        '<div class="min-w-0 flex-1"><p class="font-bold leading-tight truncate">' + esc(p.author.name) + '</p>' +
        '<p class="text-xs text-slate-500">' + (p.author.ministry ? esc(p.author.ministry) + ' · ' : '') + timeAgo(p.created_at) + '</p></div>' +
        '<span class="text-[11px] font-bold px-2 py-1 rounded-full ' + k.cls + '"><i class="fa-solid ' + k.icon + ' mr-1"></i>' + k.label + '</span>' +
        (canDelete(p) ? '<button type="button" data-delete-post class="w-8 h-8 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label="Eliminar publicacion"><i class="fa-solid fa-trash text-sm"></i></button>' : '') +
      '</div>' +
      (p.text ? '<p class="px-4 pb-3 whitespace-pre-wrap break-words ' + (isAnnouncement && !p.image ? 'text-lg font-semibold' : '') + '">' + linkify(p.text) + '</p>' : '') +
      (p.image ? '<button type="button" class="block w-full bg-slate-900" data-zoom="' + esc(p.image) + '"><img src="' + esc(p.image) + '" alt="Foto de ' + esc(p.author.name) + '" class="w-full max-h-[32rem] object-contain" loading="lazy" /></button>' : '') +
      '<div class="px-4 py-2 flex items-center gap-1 border-t border-slate-100 text-sm">' +
        '<button type="button" data-like class="flex-1 py-2 rounded-xl font-bold hover:bg-slate-50 ' + (p.liked ? 'text-amber-600' : 'text-slate-500') + '">' +
          '<i class="fa-solid fa-hands-praying mr-1"></i>Amen' + (p.likes ? ' · ' + p.likes : '') + '</button>' +
        '<button type="button" data-focus-comment class="flex-1 py-2 rounded-xl font-bold text-slate-500 hover:bg-slate-50"><i class="fa-regular fa-comment mr-1"></i>Comentar' + (p.comments.length ? ' · ' + p.comments.length : '') + '</button>' +
      '</div>' +
      '<div class="px-4 pb-4 space-y-2">' +
        (p.comments.length > 2 && !p.expanded ? '<button type="button" data-expand class="text-xs font-bold text-slate-500 hover:underline">Ver los ' + p.comments.length + ' comentarios</button>' : '') +
        shown.map(commentHtml).join('') +
        '<form data-comment-form class="flex gap-2 pt-1">' + avatar(App.state.me, 32) +
          '<input name="text" maxlength="500" autocomplete="off" placeholder="Escribe un comentario..." class="field rounded-full py-1.5" aria-label="Comentario" />' +
          '<button type="submit" class="w-9 h-9 shrink-0 rounded-full text-blue-800 hover:bg-blue-50" aria-label="Enviar comentario"><i class="fa-solid fa-paper-plane"></i></button></form>' +
      '</div></article>';
  }

  function render() {
    const list = filter === 'all' ? posts : posts.filter((p) => p.kind === filter);
    $('#feed').innerHTML = list.length ? list.map(postHtml).join('') :
      (loaded ? App.ui.empty('fa-dove', 'Aun no hay publicaciones aqui. Se el primero en compartir!') : '<div class="skeleton h-64"></div><div class="skeleton h-48"></div>');
    $('#feed-more').classList.toggle('hidden', !hasMore);
  }

  async function load(more) {
    try {
      const before = more && posts.length ? posts[posts.length - 1].id : '';
      const page = await App.api.get('/api/posts' + (before ? '?before=' + before : ''));
      posts = more ? posts.concat(page) : page;
      hasMore = page.length === 15;
      loaded = true;
      render();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function find(el) {
    const card = el.closest('[data-post]');
    return card ? posts.find((p) => p.id === Number(card.dataset.post)) : null;
  }

  async function onFeedClick(e) {
    const p = find(e.target);
    if (!p) return;
    if (e.target.closest('[data-like]')) {
      const r = await App.api.post('/api/posts/' + p.id + '/like').catch((err) => toast(err.message, 'error'));
      if (!r) return;
      Object.assign(p, r);
      render();
    } else if (e.target.closest('[data-delete-comment]')) {
      const id = Number(e.target.closest('[data-delete-comment]').dataset.deleteComment);
      if (!await App.ui.confirmDialog('Borrar este comentario?', 'Borrar')) return;
      try {
        await App.api.del('/api/comments/' + id);
        p.comments = p.comments.filter((c) => c.id !== id);
        render();
      } catch (err) { toast(err.message, 'error'); }
    } else if (e.target.closest('[data-expand]')) {
      p.expanded = true;
      render();
    } else if (e.target.closest('[data-focus-comment]')) {
      e.target.closest('[data-post]').querySelector('[data-comment-form] input').focus();
    } else if (e.target.closest('[data-delete-post]')) {
      if (!await App.ui.confirmDialog('Eliminar esta publicacion?', 'Eliminar')) return;
      try {
        await App.api.del('/api/posts/' + p.id);
        posts = posts.filter((x) => x !== p);
        render();
        toast('Publicacion eliminada');
      } catch (err) { toast(err.message, 'error'); }
    }
  }

  async function onCommentSubmit(e) {
    if (!e.target.matches('[data-comment-form]')) return;
    e.preventDefault();
    const p = find(e.target);
    const input = e.target.elements.text;
    const text = input.value.trim();
    if (!p || !text) return;
    input.disabled = true;
    try {
      const r = await App.api.post('/api/posts/' + p.id + '/comments', { text });
      p.comments.push({ id: r.id, text, created_at: new Date().toISOString(), author: App.state.me });
      render();
    } catch (err) {
      toast(err.message, 'error');
      input.disabled = false;
    }
  }

  function openComposer(prefill) {
    const leader = App.can('anuncios');
    // Solo pastores, Super Admin o quien tenga el permiso pueden subir fotos.
    const photos = App.can('fotos');
    const kinds = (leader ? 1 : 0) + 1 + (photos ? 1 : 0);
    let image = '';
    App.ui.openModal(
      App.ui.modalHeader('Nueva publicacion', 'fa-pen-to-square') +
      '<form id="composer" class="p-5 space-y-4">' +
        '<div class="grid grid-cols-' + kinds + ' gap-2' + (kinds === 1 ? ' hidden' : '') + '">' +
          (leader ? '<label class="kind-opt"><input type="radio" name="kind" value="anuncio" class="peer sr-only" /><span class="kind-pill"><i class="fa-solid fa-bullhorn"></i>Anuncio</span></label>' : '') +
          '<label class="kind-opt"><input type="radio" name="kind" value="testimonio" class="peer sr-only" checked /><span class="kind-pill"><i class="fa-solid fa-heart"></i>Testimonio</span></label>' +
          (photos ? '<label class="kind-opt"><input type="radio" name="kind" value="foto" class="peer sr-only" /><span class="kind-pill"><i class="fa-solid fa-image"></i>Foto</span></label>' : '') +
        '</div>' +
        '<textarea name="text" rows="4" maxlength="2000" class="field" placeholder="Que quieres compartir con la iglesia?" aria-label="Texto de la publicacion"></textarea>' +
        '<div id="composer-preview" class="hidden relative rounded-2xl overflow-hidden bg-slate-900"><img alt="Vista previa" class="w-full max-h-72 object-contain" />' +
          '<button type="button" id="composer-remove" class="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white" aria-label="Quitar foto"><i class="fa-solid fa-xmark"></i></button></div>' +
        '<div class="flex items-center justify-between gap-2">' +
          (photos
            ? '<button type="button" id="composer-photo" class="btn-ghost"><i class="fa-solid fa-image text-emerald-600"></i>Agregar foto</button>' +
              '<input type="file" id="composer-file" accept="image/*" class="hidden" />'
            : '<p class="text-xs text-slate-400"><i class="fa-solid fa-circle-info mr-1"></i>Las fotos del muro las publican los pastores.</p>') +
          '<button type="submit" class="btn-primary">Publicar</button>' +
        '</div></form>',
      (box) => {
        const form = $('#composer', box);
        if (typeof prefill === 'string' && prefill) form.text.value = prefill;
        if (photos) $('#composer-photo', box).addEventListener('click', () => $('#composer-file', box).click());
        if (photos) $('#composer-file', box).addEventListener('change', async (e) => {
          const file = e.target.files[0];
          e.target.value = '';
          if (!file) return;
          const btn = $('#composer-photo', box);
          setBusy(btn, true, 'Subiendo...');
          try {
            image = await App.ui.uploadImage(file, 1600);
            $('#composer-preview img', box).src = image;
            $('#composer-preview', box).classList.remove('hidden');
            if (!form.elements.text.value.trim() && form.kind.value === 'testimonio') form.querySelector('[value=foto]').checked = true;
          } catch (err) { toast(err.message, 'error'); }
          setBusy(btn, false);
        });
        $('#composer-remove', box).addEventListener('click', () => {
          image = '';
          $('#composer-preview', box).classList.add('hidden');
        });
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const text = form.elements.text.value.trim();
          if (!text && !image) return toast('Escribe algo o agrega una foto.', 'error');
          const btn = form.querySelector('[type=submit]');
          setBusy(btn, true, 'Publicando...');
          try {
            await App.api.post('/api/posts', { kind: form.kind.value, text, image });
            App.ui.closeModal();
            toast('Publicado. Dios te bendiga!');
            load();
          } catch (err) {
            toast(err.message, 'error');
            setBusy(btn, false);
          }
        });
      }
    );
  }

  function renderSidebar() {
    const events = App.agenda.upcoming().slice(0, 3);
    $('#home-events').innerHTML = events.length ? events.map(App.agenda.miniHtml).join('') :
      '<p class="text-sm text-slate-400">No hay eventos programados.</p>';

    const today = new Date();
    const md = String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    const bdays = App.state.members.filter((m) => m.birthday === md);
    const box = $('#home-birthdays');
    box.classList.toggle('hidden', !bdays.length);
    box.innerHTML = '<h2 class="font-bold mb-3"><i class="fa-solid fa-cake-candles text-pink-500 mr-1"></i>Hoy esta de cumpleanos</h2>' +
      bdays.map((m) => '<div class="flex items-center gap-3 py-1">' + avatar(m, 36) + '<p class="flex-1 font-semibold text-sm">' + esc(m.name) + '</p>' +
        (m.id !== App.state.me.id ? '<button type="button" class="text-xs font-bold text-pink-600 hover:underline" data-greet="' + m.id + '">Saludar</button>' : '<span class="text-xs">🎉</span>') + '</div>').join('');
  }

  function init() {
    $('#composer-open').addEventListener('click', openComposer);
    $('#feed').addEventListener('click', onFeedClick);
    $('#feed').addEventListener('submit', onCommentSubmit);
    $('#feed-more').addEventListener('click', () => load(true));
    $('#home-birthdays').addEventListener('click', (e) => {
      const b = e.target.closest('[data-greet]');
      if (b) App.chat.openDirect(Number(b.dataset.greet), 'Feliz cumpleanos! Que Dios te bendiga grandemente 🎉');
    });
    $$('[data-feed-filter]').forEach((b) => b.addEventListener('click', () => {
      filter = b.dataset.feedFilter;
      $$('[data-feed-filter]').forEach((x) => x.classList.toggle('chip-active', x === b));
      render();
    }));
  }

  function refreshMe() {
    $('#composer-avatar').innerHTML = avatar(App.state.me, 40);
  }

  return { init, load, render, renderSidebar, refreshMe, openComposer };
})();
