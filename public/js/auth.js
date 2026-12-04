'use strict';
/* Pantalla de acceso: entrar y registrarse con telefono + contrasena. */
App.auth = (function () {
  const { $, $$, toast, setBusy } = App.ui;
  let mode = 'login';
  let avatarUrl = '';

  function setMode(m) {
    mode = m;
    $$('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.authMode === m));
    $$('[data-register-only]').forEach((el) => el.classList.toggle('hidden', m !== 'register'));
    $('#auth-submit').textContent = m === 'login' ? 'Entrar' : 'Crear mi cuenta';
    $('#auth-form [name=password]').autocomplete = m === 'login' ? 'current-password' : 'new-password';
    $('#auth-error').textContent = '';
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
        ministry: f.ministry.value,
        avatar: avatarUrl
      });
    }
    if (!body.phone.trim()) return showError('Escribe tu numero de telefono.');
    if (body.password.length < 6) return showError('La contrasena debe tener al menos 6 caracteres.');
    if (mode === 'register' && body.name.trim().length < 2) return showError('Escribe tu nombre completo.');

    setBusy(btn, true, mode === 'login' ? 'Entrando...' : 'Creando cuenta...');
    try {
      const r = await App.api.post('/api/auth/' + mode, body);
      localStorage.setItem('iglesia_prefix', body.prefix);
      App.api.setToken(r.token);
      f.reset();
      avatarUrl = '';
      resetAvatarButton();
      if (mode === 'register') {
        toast(r.user.role === 'admin'
          ? 'Bienvenido! Eres el primer usuario, quedaste como administrador.'
          : 'Bienvenido a la familia de ' + App.state.churchName + '!');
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
    f.ministry.innerHTML = App.ui.ministryOptions('', 'Elegir...');
    $$('.auth-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.authMode)));
    f.addEventListener('submit', submit);
    $('#auth-avatar-btn').addEventListener('click', () => $('#auth-avatar-file').click());
    $('#auth-avatar-file').addEventListener('change', pickAvatar);
    // Enlace de invitacion: abre directo en "Registrarme".
    setMode(new URLSearchParams(location.search).has('invitacion') ? 'register' : 'login');
  }

  return { init, setMode };
})();
