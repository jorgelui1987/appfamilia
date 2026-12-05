'use strict';
/* Cliente de la API: agrega el token de sesion a cada peticion. */
App.api = (function () {
  const KEY = 'iglesia_token';

  function token() { return localStorage.getItem(KEY) || ''; }
  function setToken(t) {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  }

  async function request(method, url, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token()) headers.Authorization = 'Bearer ' + token();
    let res;
    try {
      res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new Error('Sin conexion. Revisa tu internet.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token() && !url.startsWith('/api/auth/')) {
      setToken('');
      if (App.main) App.main.showAuth();
    }
    // La cuenta dejo de estar activa mientras usaba la app.
    if (res.status === 403 && data.status && App.main) {
      if (data.status === 'pendiente') App.main.showPending(App.state.me);
      else { setToken(''); location.href = '/'; }
    }
    if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
    return data;
  }

  return {
    token, setToken,
    get: (url) => request('GET', url),
    post: (url, body) => request('POST', url, body || {}),
    put: (url, body) => request('PUT', url, body || {}),
    del: (url) => request('DELETE', url)
  };
})();
