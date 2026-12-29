/*
 * MIA STORE 2.3
 * Autenticación con Supabase Auth + Gestión de perfiles desde la web.
 * Roles obtenidos exclusivamente de public.profiles.
 *
 * Roles:
 * admin    = Administrador
 * vendedor = Vendedor
 * seller   = Vendedor (compatibilidad)
 */

(function () {
  'use strict';
  const cfg = window.MIA_SUPABASE_CONFIG || {};
  const el = id => document.getElementById(id);
  const overlay = el('auth-overlay');
  const messageBox = el('auth-message');
  const loginForm = el('auth-login-form');
  const setupForm = el('auth-setup-form');
  const recoveryForm = el('auth-recovery-form');
  let account = null;
  let generation = 0;
  let loginBusy = false;
  let sessionBusy = null;
  let lastActivatedUser = null;
  let signingOut = false;

  function message(text, error = false) {
    if (!messageBox) return;
    messageBox.textContent = text;
    messageBox.classList.toggle('error', error);
  }

  function setUserMsg(text, isError = false) {
    const msgEl = el('user-form-msg');
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.style.color = isError ? 'var(--danger, #dc2626)' : 'var(--text-muted, #4b5563)';
  }

  function normalizeRole(value) {
    const role = String(value || '').trim().toLowerCase();
    if (role === 'administrador') return 'admin';
    if (role === 'seller') return 'vendedor';
    return role;
  }

 function toDbRole(value) {
  const role = String(value || '').trim().toLowerCase();
  return role === 'admin' || role === 'administrador' ? 'admin' : 'vendedor';
}

  function toUiRole(role) {
    return normalizeRole(role) === 'admin' ? 'Administrador' : 'Vendedor';
  }

  window.isAdmin = () => account?.role === 'admin';

  function setView(view) {
    if (loginForm) loginForm.hidden = view !== 'login';
    if (setupForm) setupForm.hidden = true;
    if (recoveryForm) recoveryForm.hidden = view !== 'recovery';
  }

  function render() {
    const label = account?.role === 'admin' ? 'Administrador' :
      account?.role === 'vendedor' ? 'Vendedor' : 'Sin perfil';
    const footer = el('footer-session');
    if (footer) footer.textContent = account ?
      `Usuario: ${account.name} · ${label}` : 'Sin sesión';
    const active = el('active-user');
    if (active) active.textContent = account ?
      `Sesión iniciada: ${account.name} (${label})` : 'Sin sesión';

    const userForm = el('user-form');
    if (userForm) {
      userForm.hidden = !window.isAdmin();
    }

    document.querySelectorAll('[data-tab="seguridad"],[data-tab="respaldo"],[data-tab="config"]').forEach(button => {
      button.hidden = !window.isAdmin();
    });
  }

  function lock(text) {
    account = null;
    lastActivatedUser = null;
    window.miaActiveProfile = null;
    if (overlay) { overlay.hidden = false; overlay.style.display = ''; }
    document.body.classList.add('login-locked');
    setView('login');
    render();
    if (text) message(text, true);
  }
  lock();

  const url = String(cfg.url || '').trim();
  const anonKey = String(cfg.anonKey || '').trim();
  const createClient = window.supabase?.createClient;

  if (!url || !anonKey || typeof createClient !== 'function') {
    const reason = typeof createClient !== 'function'
      ? 'No se cargó el SDK de Supabase (revisa red/CDN).'
      : 'Falta url o anonKey en supabase-config.js.';
    message(`No se pudo inicializar Supabase. ${reason}`, true);
    return;
  }

  const client = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.MiaSupabase = client;

  // ================= GESTIÓN DE USUARIOS EN #tab-seguridad =================
    function escapeHtml(value) {
     return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   }
   async function adminRequest(action, payload = {}) {
     const { data, error } = await client.functions.invoke('admin-manage-users', {
       body: { action, ...payload }
     });
     if (error) {
       let detail = error.message;
       try { const body = await error.context?.json(); detail = body?.error || detail; } catch (_) {}
       throw new Error(detail);
     }
     if (data?.error) throw new Error(data.error);
     return data;
   }
   async function renderProfiles() {
     const listEl = el('user-list');
     if (!listEl) return;
     if (!account || !window.isAdmin()) {
       listEl.textContent = 'Solo un administrador puede consultar usuarios.';
       return;
     }
     listEl.textContent = 'Cargando usuarios de Supabase...';
     try {
       const response = await adminRequest('list');
       const users = response.users || [];
       if (!users.length) { listEl.textContent = 'No hay usuarios registrados.'; return; }
       listEl.innerHTML = users.map(u => {
         const self = u.id === account.id;
         const role = normalizeRole(u.role);
         return `<div class="addon-row" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px;border-bottom:1px solid #ddd">
           <div style="flex:1;min-width:200px"><strong>${escapeHtml(u.name || 'Sin nombre')}</strong><br>
           <small>${escapeHtml(u.email || 'Sin correo')} · ${escapeHtml(u.id)}</small></div>
           <label>Nombre <input data-name-id="${u.id}" maxlength="60" value="${escapeHtml(u.name || '')}" ${self ? '' : ''}></label>
           <label>Perfil <select data-role-id="${u.id}" ${self ? 'disabled' : ''}>
             <option value="vendedor" ${role === 'vendedor' ? 'selected' : ''}>Vendedor</option>
             <option value="admin" ${role === 'admin' ? 'selected' : ''}>Administrador</option>
           </select></label>
           <button type="button" class="btn btn-primary btn-sm" data-save-user="${u.id}">Guardar</button>
           ${self ? '<small>Tu cuenta</small>' : `<button type="button" class="btn btn-danger btn-sm" data-delete-user="${u.id}">Eliminar</button>`}
         </div>`;
       }).join('');
     } catch (error) {
       listEl.textContent = 'Error al cargar usuarios: ' + error.message;
       setUserMsg('No se pudo consultar Authentication. Revisa la función admin-manage-users.', true);
     }
   }
  const userForm = el('user-form');
  userForm?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!window.isAdmin()) {
      setUserMsg('Solo un administrador puede crear usuarios.', true);
      return;
    }
    const btn = userForm.querySelector('button[type="submit"]');
    const fd = new FormData(userForm);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      email: String(fd.get('email') || '').trim().toLowerCase(),
      password: String(fd.get('password') || ''),
      role: toDbRole(fd.get('role'))
    };
    if (!payload.name || !payload.email || payload.password.length < 8) {
      setUserMsg('Completa nombre, correo y contraseña (mínimo 8 caracteres).', true);
      return;
    }
    if (btn) btn.disabled = true;
    setUserMsg('Creando usuario en Supabase...');
    try {
 const { data, error } = await client.functions.invoke('admin-create-user', {
  body: payload
});

if (error) {
  let mensajeError = 'No se pudo crear el perfil';
  
  // Leemos el cuerpo de la respuesta de error
  if (error.context?.body) {
    try {
      const cuerpo = JSON.parse(error.context.body);
      mensajeError = cuerpo.error || cuerpo.message || error.message;
    } catch {
      mensajeError = error.message;
    }
  }
  
  throw new Error(mensajeError);
}

if (data?.error) {
  throw new Error(data.error);
}

  userForm.reset();

// 🎉 Mostrar mensaje destacado
const mensajeExito = document.createElement('div');
mensajeExito.style.cssText = `
  position: fixed; top: 0; left: 0; width: 100%; height: 100%;
  background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center;
  z-index: 9999;
`;
mensajeExito.innerHTML = `
  <div style="background: white; padding: 2.5rem; border-radius: 12px; max-width: 450px; 
              text-align: center; box-shadow: 0 10px 40px rgba(0,0,0,0.2);">
    <div style="font-size: 3rem; margin-bottom: 1rem;">✅</div>
    <h3 style="margin: 0 0 0.5rem 0; font-size: 1.3rem; color: #16a34a;">Usuario Creado Exitosamente</h3>
    <p style="color: #4b5563; margin-bottom: 1.5rem;">Se creó el perfil para:<br><strong>${payload.email}</strong><br>(${toUiRole(payload.role)})</p>
    <button id="cerrar-exito" style="background: #16a34a; color: white; border: none; padding: 0.6rem 1.5rem; border-radius: 6px; font-size: 1rem; cursor: pointer;">Aceptar</button>
  </div>
`;
document.body.appendChild(mensajeExito);

document.getElementById('cerrar-exito').addEventListener('click', () => {
  mensajeExito.remove();
});

setUserMsg(`✅ Perfil creado para ${payload.email} (${toUiRole(payload.role)}).`);
await renderProfiles();

} catch (err) {
  if (err.message.includes('A user with this email address has already been registered')) {
    setUserMsg(`❌ El correo ${payload.email} YA se encuentra registrado. Usa otro correo.`, true);
  } else {
    setUserMsg(`❌ ${err.message}`, true);
  }
} finally {
      if (btn) btn.disabled = false;
    }
  });

      el('user-list')?.addEventListener('click', async e => {
      const save = e.target.closest('[data-save-user]');
      const remove = e.target.closest('[data-delete-user]');
      if (!save && !remove) return;
      if (!window.isAdmin()) { setUserMsg('Acceso denegado.', true); return; }
      const id = (save || remove).dataset.saveUser || remove?.dataset.deleteUser;
      const button = save || remove;
      if (remove) {
        const ok = typeof window.miaConfirm === 'function'
          ? await window.miaConfirm('¿Eliminar definitivamente este usuario de Authentication y profiles?', {title:'Eliminar usuario',acceptText:'Eliminar'})
          : window.confirm('¿Eliminar definitivamente este usuario?');
        if (!ok) return;
      }
      button.disabled = true;
      try {
        if (save) {
          const name = el('user-list').querySelector(`[data-name-id="${id}"]`).value.trim();
          const role = el('user-list').querySelector(`[data-role-id="${id}"]`).value;
          if (!name) throw new Error('Ingresa un nombre.');
          await adminRequest('update', { id, name, role });
          setUserMsg('Usuario actualizado correctamente.');
        } else {
          await adminRequest('delete', { id });
          setUserMsg('Usuario eliminado de Authentication y profiles.');
        }
        await renderProfiles();
      } catch (error) { setUserMsg('Error: ' + error.message, true); }
      finally { button.disabled = false; }
    });
  // ================= NAVEGACIÓN Y SESIÓN =================
  const originalSwitchTab = window.switchTab;
window.switchTab = function(tab) {
  if (!account) { if (overlay) overlay.hidden = false; return; }
  if (['seguridad','respaldo','config'].includes(tab) && !window.isAdmin()) {
    message('No tienes permisos para abrir este módulo.', true);
    return;
  }
  const result = typeof originalSwitchTab === 'function'
    ? originalSwitchTab.apply(this, arguments)
    : undefined;
  if (tab === 'seguridad') {
    renderProfiles(); // ✅ CARGA LA LISTA AQUÍ
  }
  return result;
};

  const originalEmitSale = window.emitSale;
  window.emitSale = function() {
    if (!account) { message('Inicia sesión para registrar ventas.', true); return; }
    if (typeof originalEmitSale === 'function')
      return originalEmitSale.apply(this, arguments);
  };

  async function readProfile(user) {
    message('Credenciales aceptadas. Consultando perfil en Supabase...');
    const { data, error } = await client.from('profiles')
      .select('id, role').eq('id', user.id).maybeSingle().abortSignal(AbortSignal.timeout(12000));
    if (error) throw new Error('No se pudo consultar profiles. Revisa la política RLS: ' + error.message);
    if (!data) throw new Error('No existe un perfil para este usuario. Verifica profiles.id y Authentication Users.');
    const role = normalizeRole(data.role);
    if (!['admin', 'vendedor'].includes(role))
      throw new Error('El rol en profiles no es válido. Debe ser admin o vendedor.');
    return { id: user.id, name: user.user_metadata?.name || user.email || 'Usuario', role };
  }

  async function activateSession(user, token) {
    const profile = await readProfile(user);
    if (token !== generation || signingOut) return;
    const alreadyActive = lastActivatedUser === profile.id && account?.role === profile.role;
    account = profile;
    window.miaActiveProfile = { id: profile.id, role: profile.role };
    if (overlay) { overlay.hidden = true; overlay.style.display = 'none'; }
    document.body.classList.remove('login-locked');
    message('Acceso correcto.');
    render();
    if (alreadyActive) return;
    lastActivatedUser = profile.id;
    window.dispatchEvent(new CustomEvent('mia-local-session-active', {
      detail: { id: profile.id, role: profile.role }
    }));
    if (typeof originalSwitchTab === 'function') window.switchTab('dashboard');
    const welcome = el('welcome-screen');
    const welcomeName = el('welcome-user');
    if (welcome && welcomeName) {
      welcomeName.textContent = profile.name;
      welcome.hidden = false;
      clearTimeout(window.miaWelcomeTimer);
      window.miaWelcomeTimer = setTimeout(() => { welcome.hidden = true; }, 1750);
    }
  }

  function loadSession(user) {
    if (sessionBusy) {
      if (!user) return sessionBusy;
      return sessionBusy.then(() => account?.id === user.id ? undefined : loadSession(user));
    }
    const token = generation;
    sessionBusy = (async () => {
      const authenticated = user || (await client.auth.getUser()).data?.user;
      if (token !== generation || signingOut) return;
      if (!authenticated) { lock(); return; }
      await activateSession(authenticated, token);
    })().finally(() => { sessionBusy = null; });
    return sessionBusy;
  }

  loginForm?.addEventListener('submit', async event => {
    event.preventDefault();
    if (loginBusy) return;
    const button = loginForm.querySelector('button[type="submit"]');
    const values = new FormData(loginForm);
    const email = String(values.get('email') || '').trim().toLowerCase();
    const password = String(values.get('password') || '');
    if (!email || !password) { message('Ingresa tu correo y contraseña.', true); return; }
    loginBusy = true;
    if (button) button.disabled = true;
    message('Validando credenciales...');
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        if (error.message === 'Invalid login credentials')
          throw new Error('Supabase rechazó el correo o la contraseña. Verifica Authentication > Users y el proyecto configurado.');
        if (error.message === 'Email not confirmed')
          throw new Error('Debes confirmar tu correo electrónico.');
        throw error;
      }
      if (!data?.user) throw new Error('Supabase no devolvió un usuario autenticado.');
      await Promise.race([loadSession(data.user), new Promise((_, reject) => setTimeout(() => reject(new Error('Tiempo de espera agotado al cargar el perfil. Revisa profiles y sus políticas RLS.')), 15000))]);
    } catch (error) {
      console.error('[MIA STORE] Error de acceso:', error);
      message(error.message || 'No se pudo iniciar sesión.', true);
    } finally {
      loginBusy = false;
      if (button) button.disabled = false;
    }
  });

  const passwordInput = el('auth-login-password');
  if (passwordInput) passwordInput.type = 'password';

  el('auth-forgot')?.addEventListener('click', () => {
    setView('recovery');
    message('Introduce tu correo para recibir el enlace de recuperación.');
  });
  el('auth-back')?.addEventListener('click', () => {
    setView('login'); message('Accede con tu correo y contraseña.');
  });
  recoveryForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = recoveryForm.querySelector('button[type="submit"]');
    const email = String(new FormData(recoveryForm).get('email') || '').trim().toLowerCase();
    if (!email) { message('Ingresa tu correo electrónico.', true); return; }
    if (button) button.disabled = true;
    try {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin
      });
      if (error) throw error;
      message('Si el correo existe, recibirás un enlace de recuperación.');
    } catch (error) { message(error.message, true); }
    finally { if (button) button.disabled = false; }
  });

  window.logoutLocal = async function() {
    signingOut = true;
    ++generation;
    lock();
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    } catch (error) {
      message('No se pudo cerrar sesión en Supabase: ' + error.message, true);
    } finally { signingOut = false; }
  };

  window.confirmLogoutLocal = async function() {
    if (typeof window.miaConfirm === 'function') {
      if (!await window.miaConfirm('¿Deseas cerrar tu sesión de MÍA STORE?',
        { title: 'Cerrar sesión', acceptText: 'Cerrar sesión' })) return;
    }
    await window.logoutLocal();
  };

client.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      ++generation;
      lock();
      return;
    }
    if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
      if (loginBusy || signingOut || sessionBusy) return;
      setTimeout(() => {
        if (loginBusy || signingOut || sessionBusy) return;
        loadSession(session?.user).catch(error => {
          console.error('[MIA STORE] Sesión:', error);
          lock(error.message);
        });
      }, 0);
    }
});


setTimeout(() => {
  loadSession().catch(error => {
    console.error('[MÍA STORE] Inicio:', error);
    lock(error.message);
  });
}, 100);

  (function () {
    function ensureUserFormVisible() {
      const section = document.getElementById('tab-seguridad');
      const activeEl = document.getElementById('active-user');
      const listEl = document.getElementById('user-list');
      if (!section) return;

      let form = document.getElementById('user-form');
      if (!form) {
        form = document.createElement('form');
        form.id = 'user-form';
        form.className = 'addon-form';
        form.innerHTML = `
          <label>Nombre visible
            <input name="name" required maxlength="60" autocomplete="off" placeholder="Ej: Ana López">
          </label>
          <label>Correo electrónico
            <input name="email" type="email" required autocomplete="off" placeholder="ana@tiendamias.com">
          </label>
          <label>Contraseña temporal (mínimo 8 caracteres)
            <input name="password" type="password" minlength="8" required autocomplete="new-password">
          </label>
          <label>Perfil
            <select name="role">
              <option value="vendedor">Vendedor</option>
              <option value="admin">Administrador</option>
            </select>
          </label>
          <button type="submit" class="btn btn-primary">Crear usuario</button>
        `;
        const msg = document.createElement('div');
        msg.id = 'user-form-msg';
        msg.className = 'field-help';
        msg.setAttribute('role', 'status');
        msg.setAttribute('aria-live', 'polite');

        if (activeEl && activeEl.parentNode) {
          activeEl.insertAdjacentElement('afterend', form);
          form.insertAdjacentElement('afterend', msg);
        } else if (listEl && listEl.parentNode) {
          listEl.parentNode.insertBefore(form, listEl);
          listEl.parentNode.insertBefore(msg, listEl);
        }
      }

      form.hidden = false;
      form.style.display = '';
      const isAdmin = typeof window.isAdmin === 'function' ? window.isAdmin() : false;
      form.querySelectorAll('input, select, button').forEach(node => {
        node.disabled = !isAdmin;
      });
    }

    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-tab="seguridad"]')) {
        setTimeout(ensureUserFormVisible, 0);
      }
    });
    window.addEventListener('mia-local-session-active', () => setTimeout(ensureUserFormVisible, 0));
    document.addEventListener('DOMContentLoaded', ensureUserFormVisible);
  })();
})();