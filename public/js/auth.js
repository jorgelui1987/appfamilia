'use strict';
/* Pantalla de acceso: entrar y registrarse con telefono + contrasena. */
App.auth = (function () {
  const { $, $$, toast, setBusy } = App.ui;
  let mode = 'login';
  let avatarUrl = '';
  let codeFor = ''; // telefono al que ya se envio el codigo

  function setMode(m) {
    mode = m;
    $$('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.authMode === m));
    $$('[data-register-only]').forEach((el) => el.classList.toggle('hidden', m !== 'register'));
    $('#auth-submit').textContent = m === 'login' ? 'Entrar' : 'Crear mi cuenta';
    $('#auth-form [name=password]').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    $('#auth-error').textContent = '';
    resetCode();
  }

  function resetCode() {
    codeFor = '';
    $('#auth-code-wrap').classList.add('hidden');
    $('#auth-form [name=code]').value = '';
    if (mode === 'register') $('#auth-submit').textContent = 'Crear mi cuenta';
  }

  // Pide el codigo por WhatsApp para el telefono escrito.
  async function sendCode(body) {
    const r = await App.api.post('/api/auth/send-code', { prefix: body.prefix, phone: body.phone });
    codeFor = body.prefix + '|' + body.phone;
    $('#auth-code-phone').textContent = r.phone;
    $('#auth-code-wrap').classList.remove('hidden');
    $('#auth-submit').textContent = 'Verificar y crear cuenta';
    $('#auth-form [name=code]').focus();
    toast('Te enviamos el codigo por WhatsApp');
  }

  async function submit(e) {
    e.preventDefault();
    const f = e.target;
    const btn = $('#auth-submit');
    const body = {
      prefix: f.prefix.value,
      phone: f.phone.value,
      password: f.password.value
    };
    if (mode === 'register') {
      Object.assign(body, {
        name: f.elements.namedItem('name').value,
        birthdate: f.birthdate.value,
        avatar: avatarUrl
      });
    }
    if (!body.phone.trim()) return showError('Escribe tu numero de telefono.');
    if (body.password.length < 6) return showError('La contrasena debe tener al menos 6 caracteres.');
    if (mode === 'register' && body.name.trim().length < 2) return showError('Escribe tu nombre completo.');

    // Con verificacion activada: primero se envia el codigo, despues se crea la cuenta.
    const verify = mode === 'register' && App.state.phoneVerify;
    if (verify && codeFor !== body.prefix + '|' + body.phone) {
      setBusy(btn, true, 'Enviando codigo...');
      try { await sendCode(body); showError(''); } catch (err) { showError(err.message); } finally { setBusy(btn, false); if (codeFor) btn.textContent = 'Verificar y crear cuenta'; }
      return;
    }
    if (verify) {
      body.code = f.code.value.replace(/\D/g, '');
      if (body.code.length !== 6) return showError('Escribe el codigo de 6 numeros que llego a tu WhatsApp.');
    }

    setBusy(btn, true, mode === 'login' ? 'Entrando...' : 'Creando cuenta...');
    try {
      const r = await App.api.post('/api/auth/' + mode, body);
      localStorage.setItem('iglesia_prefix', body.prefix);
      App.api.setToken(r.token);
      f.reset();
      resetCode();
      avatarUrl = '';
      resetAvatarButton();
      if (mode === 'register' && r.user.role === 'superadmin') {
        toast('Bienvenido! Eres el primer usuario: quedaste como Super Admin.');
      }
      App.main.start(r.user);
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy(btn, false);
    }
  }

  function showError(msg) { $('#auth-error').textContent = msg; }

  function resetAvatarButton() {
    $('#auth-avatar-btn').innerHTML = '<i class="fa-solid fa-camera"></i>';
  }

  async function pickAvatar(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const btn = $('#auth-avatar-btn');
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    try {
      avatarUrl = await App.ui.uploadImage(file, 400);
      btn.innerHTML = '<img src="' + avatarUrl + '" alt="" class="w-full h-full object-cover" />';
    } catch (err) {
      resetAvatarButton();
      showError(err.message);
    }
  }

  // Recuperar la contrasena con un codigo por WhatsApp (si esta activado).
  function openForgot() {
    const f = $('#auth-form');
    if (!App.state.phoneVerify) {
      return App.ui.openModal(App.ui.modalHeader('Olvidaste tu contrasena?', 'fa-key') +
        '<div class="p-5 space-y-3 text-sm"><p>Pide a tu <b>pastor</b> o al administrador que te asigne una <b>clave temporal</b>.</p>' +
        '<p class="text-slate-500">El la crea desde Miembros y te la puede enviar por WhatsApp. Despues la cambias desde tu perfil.</p>' +
        '<button type="button" class="btn-primary w-full" data-close-modal>Entendido</button></div>');
    }
    App.ui.openModal(App.ui.modalHeader('Recuperar contrasena', 'fa-key') +
      '<form id="forgot-form" class="p-5 space-y-3">' +
        '<p class="text-sm text-slate-600">Te enviaremos un codigo por <b>WhatsApp</b> para crear una contrasena nueva.</p>' +
        '<div class="flex gap-2"><select name="prefix" class="field w-28" aria-label="Codigo de pais">' + App.ui.countryOptions(f.prefix.value) + '</select>' +
          '<input name="phone" type="tel" inputmode="tel" maxlength="15" class="field flex-1" placeholder="9 1234 5678" value="' + App.ui.esc(f.phone.value) + '" aria-label="Numero de telefono" /></div>' +
        '<div id="forgot-step2" class="hidden space-y-3">' +
          '<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="Codigo de 6 numeros" class="field text-center tracking-[0.4em] font-bold placeholder:tracking-normal placeholder:font-normal" aria-label="Codigo" />' +
          '<input name="password" type="password" minlength="6" autocomplete="new-password" placeholder="Contrasena nueva (minimo 6)" class="field" aria-label="Contrasena nueva" />' +
        '</div>' +
        '<p id="forgot-error" class="text-sm text-rose-600 min-h-[1.25rem]"></p>' +
        '<button type="submit" class="btn-primary w-full">Enviar codigo</button>' +
      '</form>',
      (box) => {
        const ff = $('#forgot-form', box);
        const btn = ff.querySelector('[type=submit]');
        let sent = false;
        const err = (m) => { $('#forgot-error', box).textContent = m; };
        ff.phone.addEventListener('input', () => { sent = false; $('#forgot-step2', box).classList.add('hidden'); btn.textContent = 'Enviar codigo'; });
        ff.addEventListener('submit', async (e) => {
          e.preventDefault();
          err('');
          const body = { prefix: ff.prefix.value, phone: ff.phone.value };
          if (!sent) {
            setBusy(btn, true, 'Enviando...');
            try {
              await App.api.post('/api/auth/reset-code', body);
              sent = true;
              $('#forgot-step2', box).classList.remove('hidden');
              ff.code.focus();
              toast('Te enviamos el codigo por WhatsApp');
            } catch (x) { err(x.message); }
            setBusy(btn, false);
            if (sent) btn.textContent = 'Cambiar contrasena';
            return;
          }
          body.code = ff.code.value.replace(/\D/g, '');
          body.password = ff.password.value;
          if (body.code.length !== 6) return err('Escribe el codigo de 6 numeros.');
          if (body.password.length < 6) return err('La contrasena debe tener al menos 6 caracteres.');
          setBusy(btn, true, 'Guardando...');
          try {
            const r = await App.api.post('/api/auth/reset', body);
            App.api.setToken(r.token);
            App.ui.closeModal();
            toast('Listo! Tu contrasena fue cambiada.');
            App.main.start(r.user);
          } catch (x) { err(x.message); setBusy(btn, false); btn.textContent = 'Cambiar contrasena'; }
        });
      });
  }

  function init() {
    $('#auth-forgot').addEventListener('click', openForgot);
    const f = $('#auth-form');
    f.prefix.innerHTML = App.ui.countryOptions(localStorage.getItem('iglesia_prefix') || '+56');
    $$('.auth-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.authMode)));
    f.addEventListener('submit', submit);
    f.phone.addEventListener('input', () => { if (codeFor) resetCode(); });
    f.prefix.addEventListener('change', () => { if (codeFor) resetCode(); });
    $('#auth-code-resend').addEventListener('click', async () => {
      const [prefix, phone] = codeFor.split('|');
      try { await sendCode({ prefix, phone }); } catch (err) { showError(err.message); }
    });
    $('#auth-avatar-btn').addEventListener('click', () => $('#auth-avatar-file').click());
    $('#auth-avatar-file').addEventListener('change', pickAvatar);
    // Enlace de invitacion: abre directo en "Registrarme".
    setMode(new URLSearchParams(location.search).has('invitacion') ? 'register' : 'login');
  }

  return { init, setMode };
})();
