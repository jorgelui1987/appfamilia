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

  function init() {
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
