'use strict';
/* Biblia: lectura de la Reina-Valera 1909 por libro y capitulo. */
App.bible = (function () {
  const { $, esc, toast } = App.ui;
  const POS_KEY = 'iglesia_biblia';
  const SIZE_KEY = 'iglesia_biblia_letra';

  // [numero, nombre, capitulos]
  const BOOKS = [
    [1, 'Génesis', 50], [2, 'Éxodo', 40], [3, 'Levítico', 27], [4, 'Números', 36], [5, 'Deuteronomio', 34],
    [6, 'Josué', 24], [7, 'Jueces', 21], [8, 'Rut', 4], [9, '1 Samuel', 31], [10, '2 Samuel', 24],
    [11, '1 Reyes', 22], [12, '2 Reyes', 25], [13, '1 Crónicas', 29], [14, '2 Crónicas', 36], [15, 'Esdras', 10],
    [16, 'Nehemías', 13], [17, 'Ester', 10], [18, 'Job', 42], [19, 'Salmos', 150], [20, 'Proverbios', 31],
    [21, 'Eclesiastés', 12], [22, 'Cantares', 8], [23, 'Isaías', 66], [24, 'Jeremías', 52], [25, 'Lamentaciones', 5],
    [26, 'Ezequiel', 48], [27, 'Daniel', 12], [28, 'Oseas', 14], [29, 'Joel', 3], [30, 'Amós', 9],
    [31, 'Abdías', 1], [32, 'Jonás', 4], [33, 'Miqueas', 7], [34, 'Nahúm', 3], [35, 'Habacuc', 3],
    [36, 'Sofonías', 3], [37, 'Hageo', 2], [38, 'Zacarías', 14], [39, 'Malaquías', 4],
    [40, 'Mateo', 28], [41, 'Marcos', 16], [42, 'Lucas', 24], [43, 'Juan', 21], [44, 'Hechos', 28],
    [45, 'Romanos', 16], [46, '1 Corintios', 16], [47, '2 Corintios', 13], [48, 'Gálatas', 6], [49, 'Efesios', 6],
    [50, 'Filipenses', 4], [51, 'Colosenses', 4], [52, '1 Tesalonicenses', 5], [53, '2 Tesalonicenses', 3],
    [54, '1 Timoteo', 6], [55, '2 Timoteo', 4], [56, 'Tito', 3], [57, 'Filemón', 1], [58, 'Hebreos', 13],
    [59, 'Santiago', 5], [60, '1 Pedro', 5], [61, '2 Pedro', 3], [62, '1 Juan', 5], [63, '2 Juan', 1],
    [64, '3 Juan', 1], [65, 'Judas', 1], [66, 'Apocalipsis', 22]
  ];
  const SIZES = [16, 18, 20, 23, 26];

  let pos = JSON.parse(localStorage.getItem(POS_KEY) || '{"book":43,"chapter":1}');
  let size = Number(localStorage.getItem(SIZE_KEY) || 1);
  let current = null;
  let selected = new Set();
  let highlight = null;
  let opened = false;
  let loadId = 0;

  const book = (nr) => BOOKS.find((b) => b[0] === nr);
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  function fillSelectors() {
    const b = book(pos.book);
    $('#bible-chapter').innerHTML = Array.from({ length: b[2] }, (_, i) =>
      '<option value="' + (i + 1) + '"' + (i + 1 === pos.chapter ? ' selected' : '') + '>' + (i + 1) + '</option>').join('');
    $('#bible-book').value = String(pos.book);
  }

  function applySize() {
    $('#bible-text').style.fontSize = SIZES[size] + 'px';
  }

  function renderSelection() {
    $$verses().forEach((el) => el.classList.toggle('verse-selected', selected.has(Number(el.dataset.v))));
    const bar = $('#bible-bar');
    bar.classList.toggle('hidden', !selected.size);
    bar.classList.toggle('flex', !!selected.size);
    if (selected.size) $('#bible-bar-ref').textContent = refText();
  }
  const $$verses = () => Array.from(document.querySelectorAll('#bible-text [data-v]'));

  // "Juan 3:16-18" o "Juan 3:16, 18"
  function refText() {
    const nums = [...selected].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      parts.push(i === j ? String(nums[i]) : nums[i] + '-' + nums[j]);
      i = j;
    }
    return current.book + ' ' + current.chapter + ':' + parts.join(', ');
  }
  function selectedText() {
    const nums = [...selected].sort((a, b) => a - b);
    const text = nums.map((n) => current.verses.find((v) => v.n === n)).filter(Boolean).map((v) => v.t).join(' ');
    return '"' + text + '" — ' + refText() + ' (RV1909)';
  }

  async function load() {
    const id = ++loadId;
    localStorage.setItem(POS_KEY, JSON.stringify(pos));
    fillSelectors();
    selected = new Set();
    renderSelectionSafe();
    const b = book(pos.book);
    $('#bible-prev').disabled = pos.book === 1 && pos.chapter === 1;
    $('#bible-next').disabled = pos.book === 66 && pos.chapter === b[2];
    $('#bible-text').innerHTML = '<div class="space-y-3"><div class="skeleton h-8 w-40"></div><div class="skeleton h-4"></div><div class="skeleton h-4"></div><div class="skeleton h-4 w-2/3"></div></div>';
    try {
      const data = await App.api.get('/api/bible/' + pos.book + '/' + pos.chapter);
      if (id !== loadId) return;
      current = data;
      $('#bible-text').innerHTML =
        '<h2 class="font-serif text-[1.6em] font-semibold text-blue-950 mb-4">' + esc(data.book) + ' ' + data.chapter + '</h2>' +
        '<p class="font-serif leading-[1.9] text-slate-800">' + data.verses.map((v) =>
          '<span data-v="' + v.n + '" class="verse cursor-pointer rounded px-0.5"><sup class="text-[0.6em] font-sans font-bold text-amber-600 mr-0.5">' + v.n + '</sup>' + esc(v.t) + ' </span>').join('') + '</p>';
      if (highlight) {
        highlight.forEach((n) => selected.add(n));
        renderSelection();
        const el = $('#bible-text [data-v="' + highlight[0] + '"]');
        if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        highlight = null;
      } else {
        window.scrollTo(0, 0);
      }
    } catch (e) {
      if (id !== loadId) return;
      $('#bible-text').innerHTML = App.ui.empty('fa-triangle-exclamation', e.message) +
        '<div class="text-center mt-3"><button type="button" id="bible-retry" class="btn-primary">Reintentar</button></div>';
      $('#bible-retry').addEventListener('click', load);
    }
  }
  function renderSelectionSafe() { if (document.getElementById('bible-bar')) renderSelection(); }

  function step(dir) {
    const b = book(pos.book);
    if (dir > 0) {
      if (pos.chapter < b[2]) pos.chapter++;
      else if (pos.book < 66) pos = { book: pos.book + 1, chapter: 1 };
    } else if (pos.chapter > 1) {
      pos.chapter--;
    } else if (pos.book > 1) {
      pos = { book: pos.book - 1, chapter: book(pos.book - 1)[2] };
    }
    load();
  }

  // Abre una cita como "Juan 3:16" o "1 Tesalonicenses 5:16-18".
  function openRef(ref) {
    const m = /^(.+?)\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/.exec(String(ref).trim());
    if (!m) return;
    const b = BOOKS.find((x) => norm(x[1]) === norm(m[1]));
    if (!b) return;
    pos = { book: b[0], chapter: Math.min(Number(m[2]), b[2]) };
    if (m[3]) {
      const from = Number(m[3]);
      const to = Number(m[4] || m[3]);
      highlight = Array.from({ length: Math.max(1, to - from + 1) }, (_, i) => from + i);
    }
    opened = true;
    App.main.go('biblia');
    load();
  }

  // Se llama al entrar a la seccion: carga la primera vez.
  function show() {
    renderPlan();
    if (opened) return;
    opened = true;
    load();
  }

  /* ---- plan de lectura ---- */
  const PLANS = {
    evangelios30: { name: 'Los Evangelios en 30 dias', days: 30, books: [40, 43], desc: 'Mateo, Marcos, Lucas y Juan. Unos 3 capitulos al dia.' },
    salmos60: { name: 'Salmos y Proverbios en 60 dias', days: 60, books: [19, 20], desc: 'Oracion y sabiduria para cada dia.' },
    nt90: { name: 'Nuevo Testamento en 90 dias', days: 90, books: [40, 66], desc: 'De Mateo a Apocalipsis. Unos 3 capitulos al dia.' },
    biblia365: { name: 'La Biblia completa en un ano', days: 365, books: [1, 66], desc: 'De Genesis a Apocalipsis. Unos 3 a 4 capitulos al dia.' }
  };
  let reading = { plan: null, done: [] };
  let planLoaded = false;

  function planChapters(id) {
    const [from, to] = PLANS[id].books;
    const list = [];
    BOOKS.filter((b) => b[0] >= from && b[0] <= to).forEach((b) => { for (let c = 1; c <= b[2]; c++) list.push([b[0], c]); });
    return list;
  }
  // Capitulos del dia "day" (1..dias), repartidos en partes iguales.
  function dayChapters(id, day) {
    const all = planChapters(id);
    const D = PLANS[id].days;
    return all.slice(Math.floor((day - 1) * all.length / D), Math.floor(day * all.length / D));
  }
  function chaptersLabel(list) {
    const parts = [];
    list.forEach(([b, c]) => {
      const last = parts[parts.length - 1];
      if (last && last.b === b && last.to === c - 1) last.to = c;
      else parts.push({ b, from: c, to: c });
    });
    return parts.map((p) => book(p.b)[1] + ' ' + p.from + (p.to > p.from ? '-' + p.to : '')).join('; ');
  }
  function nextDay() {
    const done = new Set(reading.done);
    for (let d = 1; d <= PLANS[reading.plan].days; d++) if (!done.has(d)) return d;
    return 0;
  }

  async function loadPlan() {
    try {
      reading = await App.api.get('/api/reading');
      if (!reading.plan || !PLANS[reading.plan]) reading = { plan: null, done: [] };
      planLoaded = true;
      renderPlan();
    } catch (e) { /* sin plan */ }
  }

  function planCardHtml(compact) {
    if (!reading.plan) {
      return compact ? '' : '<div class="flex items-center gap-3"><span class="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><i class="fa-solid fa-list-check"></i></span>' +
        '<p class="flex-1 text-sm"><b>Plan de lectura</b><br><span class="text-slate-500">Lee la Biblia con un plan y marca tu avance cada dia.</span></p>' +
        '<button type="button" data-plan-choose class="btn-gold shrink-0">Elegir plan</button></div>';
    }
    const p = PLANS[reading.plan];
    const day = nextDay();
    const pct = Math.round(reading.done.length * 100 / p.days);
    const bar = '<div class="h-2 rounded-full bg-slate-200 overflow-hidden"><div class="h-full bg-amber-400" style="width:' + pct + '%"></div></div>';
    if (!day) {
      return '<p class="font-bold"><i class="fa-solid fa-trophy text-amber-500 mr-1"></i>Terminaste: ' + esc(p.name) + '!</p>' +
        '<p class="text-sm text-slate-500 mt-1">Gloria a Dios por tu constancia.</p>' + (compact ? '' : '<button type="button" data-plan-choose class="btn-gold mt-3">Empezar otro plan</button>');
    }
    const ch = dayChapters(reading.plan, day);
    return '<div class="flex items-center justify-between gap-2 mb-2"><p class="text-xs font-bold uppercase tracking-wider text-amber-600"><i class="fa-solid fa-list-check mr-1"></i>' + esc(p.name) + '</p>' +
        (compact ? '' : '<button type="button" data-plan-choose class="text-xs font-bold text-slate-500 hover:underline shrink-0">Cambiar</button>') + '</div>' +
      '<p class="font-bold">Dia ' + day + ' de ' + p.days + ': <span class="text-blue-900">' + esc(chaptersLabel(ch)) + '</span></p>' +
      '<div class="mt-2 flex items-center gap-2">' + '<div class="flex-1">' + bar + '</div><span class="text-xs text-slate-500">' + pct + '%</span></div>' +
      '<div class="mt-3 flex gap-2"><button type="button" data-plan-read="' + ch[0][0] + ':' + ch[0][1] + '" class="btn-primary text-sm"><i class="fa-solid fa-book-open"></i>Leer</button>' +
      '<button type="button" data-plan-done="' + day + '" class="btn-ghost border border-slate-200 text-sm bg-white"><i class="fa-solid fa-check text-emerald-600"></i>Ya lo lei</button></div>';
  }

  function renderPlan() {
    const card = document.getElementById('reading-card');
    if (card) card.innerHTML = planLoaded ? planCardHtml(false) : '';
    const home = document.getElementById('home-reading');
    if (home) {
      const html = planLoaded ? planCardHtml(true) : '';
      home.innerHTML = html;
      home.classList.toggle('hidden', !html);
    }
  }

  function choosePlan() {
    App.ui.openModal(App.ui.modalHeader('Plan de lectura', 'fa-list-check') +
      '<div class="p-5 space-y-2">' + Object.entries(PLANS).map(([id, p]) =>
        '<button type="button" data-pick="' + id + '" class="w-full text-left rounded-2xl border p-4 hover:bg-slate-50 ' + (reading.plan === id ? 'border-amber-400 bg-amber-50' : 'border-slate-200') + '">' +
        '<p class="font-bold">' + esc(p.name) + (reading.plan === id ? ' <span class="text-xs text-amber-700">(actual)</span>' : '') + '</p><p class="text-sm text-slate-500">' + esc(p.desc) + '</p></button>').join('') +
      (reading.plan ? '<button type="button" data-leave class="w-full btn-ghost text-rose-600 hover:bg-rose-50 mt-2">Dejar el plan</button>' : '') + '</div>',
      (box) => box.addEventListener('click', async (e) => {
        const pick = e.target.closest('[data-pick]');
        try {
          if (pick) {
            if (reading.plan && reading.plan !== pick.dataset.pick && !await App.ui.confirmDialog('Cambiar de plan? Se reinicia tu avance.', 'Cambiar')) return;
            if (reading.plan === pick.dataset.pick) return App.ui.closeModal();
            reading = await App.api.put('/api/reading', { plan: pick.dataset.pick });
            App.ui.closeModal();
            renderPlan();
            toast('Plan iniciado. Dios te bendiga en tu lectura!');
          } else if (e.target.closest('[data-leave]')) {
            await App.api.del('/api/reading');
            reading = { plan: null, done: [] };
            App.ui.closeModal();
            renderPlan();
          }
        } catch (err) { toast(err.message, 'error'); }
      }));
  }

  async function onPlanClick(e) {
    if (e.target.closest('[data-plan-choose]')) return choosePlan();
    const r = e.target.closest('[data-plan-read]');
    if (r) {
      const [b, c] = r.dataset.planRead.split(':').map(Number);
      pos = { book: b, chapter: c };
      opened = true;
      App.main.go('biblia');
      load();
      return;
    }
    const d = e.target.closest('[data-plan-done]');
    if (d) {
      const day = Number(d.dataset.planDone);
      try {
        await App.api.post('/api/reading/day', { day, done: true });
        reading.done.push(day);
        renderPlan();
        toast(nextDay() ? '✅ Dia ' + day + ' completado' : '🏆 Terminaste el plan!');
      } catch (err) { toast(err.message, 'error'); }
    }
  }

  function init() {
    document.addEventListener('click', (e) => { if (e.target.closest('#reading-card, #home-reading')) onPlanClick(e); });
    $('#bible-book').innerHTML =
      '<optgroup label="Antiguo Testamento">' + BOOKS.slice(0, 39).map((b) => '<option value="' + b[0] + '">' + b[1] + '</option>').join('') + '</optgroup>' +
      '<optgroup label="Nuevo Testamento">' + BOOKS.slice(39).map((b) => '<option value="' + b[0] + '">' + b[1] + '</option>').join('') + '</optgroup>';
    applySize();
    $('#bible-book').addEventListener('change', (e) => { pos = { book: Number(e.target.value), chapter: 1 }; load(); });
    $('#bible-chapter').addEventListener('change', (e) => { pos.chapter = Number(e.target.value); load(); });
    $('#bible-prev').addEventListener('click', () => step(-1));
    $('#bible-next').addEventListener('click', () => step(1));
    $('#bible-smaller').addEventListener('click', () => { size = Math.max(0, size - 1); localStorage.setItem(SIZE_KEY, size); applySize(); });
    $('#bible-bigger').addEventListener('click', () => { size = Math.min(SIZES.length - 1, size + 1); localStorage.setItem(SIZE_KEY, size); applySize(); });
    $('#bible-text').addEventListener('click', (e) => {
      const v = e.target.closest('[data-v]');
      if (!v) return;
      const n = Number(v.dataset.v);
      if (selected.has(n)) selected.delete(n); else selected.add(n);
      renderSelection();
    });
    $('#bible-clear').addEventListener('click', () => { selected = new Set(); renderSelection(); });
    $('#bible-copy').addEventListener('click', () => {
      navigator.clipboard.writeText(selectedText()).then(() => toast('Versiculos copiados'), () => toast('No se pudo copiar', 'error'));
    });
    $('#bible-share').addEventListener('click', () => {
      const text = selectedText();
      if (navigator.share) navigator.share({ text }).catch(() => {});
      else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
    });
    $('#bible-post').addEventListener('click', () => App.home.openComposer(selectedText()));
  }

  return { init, show, openRef, loadPlan };
})();
