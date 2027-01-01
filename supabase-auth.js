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
  let lastActivatedUser = null;
  let signingOut = false;
  let profilesCache = new Map();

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

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  function openEditUserModal(user) {
    const modal = el('edit-user-modal');
    const form = el('edit-user-form');
    if (!modal || !form || !user) return;
    form.elements.id.value = user.id;
    form.elements.name.value = user.name || '';
    form.elements.email.value = user.email || '';
    form.elements.password.value = '';
    form.elements.role.value = toDbRole(user.role);
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    modal.style.display = 'flex';
  }

  function closeEditUserModal() {
    const modal = el('edit-user-modal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    modal.style.display = 'none';
  }

  window.closeEditUserModal = closeEditUserModal;

  el('edit-user-cancel')?.addEventListener('click', closeEditUserModal);

  el('edit-user-modal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeEditUserModal();
  });

  window.isAdmin = () => account?.role === 'admin';

  function setView(view) {
    if (loginForm) loginForm.hidden = view !== 'login';
    if (setupForm) setupForm.hidden = true;
    if (recoveryForm) recoveryForm.hidden = view !== 'recovery';
  }

  function clearLoginCredentials() {
    if (!loginForm) return;
    const email = el('auth-login-email');
    const password = el('auth-login-password');
    const toggle = loginForm.querySelector('[data-password-target="auth-login-password"]');
    if (email) email.value = '';
    if (password) {
      password.value = '';
      password.type = 'password';
    }
    if (toggle) {
      toggle.textContent = 'Mostrar';
      toggle.setAttribute('aria-label', 'Mostrar contraseña');
    }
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
    if (overlay) { overlay.style.removeProperty('display'); overlay.hidden = false; }
    document.body.classList.add('login-locked');
    setView('login');
    clearLoginCredentials();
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
  async function renderProfiles() {
    const listEl = el('user-list');
    const userForm = el('user-form');
    if (!account) {
      if (listEl) listEl.innerHTML = '<p class="field-help">Inicia sesión para ver usuarios.</p>';
      return;
    }

    const isAdmin = window.isAdmin();
    if (userForm) {
      userForm.hidden = false;
      userForm.querySelectorAll('input, select, button').forEach(node => {
        node.disabled = !isAdmin;
      });
    }

    if (!listEl) return;
    listEl.innerHTML = '<p class="field-help">Cargando perfiles...</p>';

    const { data: profiles, error } = await client
      .from('profiles')
      .select('id, name, role, email')
      .order('name', { ascending: true });

    if (error) {
      console.error('Error leyendo perfiles:', error);
      listEl.innerHTML = `<p class="field-help" style="color:var(--danger,#dc2626);">❌ ${escapeHtml(error.message)}</p>`;
      return;
    }

    let emailById = new Map();
    if (isAdmin) {
      try {
        const { data: fnData, error: fnError } = await client.functions.invoke('admin-list-users');
        if (fnError) console.error('Error admin-list-users:', fnError);
        if (Array.isArray(fnData?.users)) {
          emailById = new Map(fnData.users.map(u => [u.id, u.email || '']));
        }
      } catch (err) {
        console.error('Excepción admin-list-users:', err);
      }
    }

    profilesCache = new Map();
    const rows = profiles || [];
    if (rows.length === 0) {
      listEl.innerHTML = '<p class="field-help">No hay perfiles registrados.</p>';
      return;
    }

    listEl.innerHTML = rows.map(p => {
      const displayName = p.name || 'Usuario sin nombre';
      const roleLabel = toUiRole(p.role);
      const isSelf = p.id === account.id;
      const email = p.email || emailById.get(p.id) || (isSelf ? (account.email || '') : '');
      profilesCache.set(p.id, { ...p, email });

      return `
        <div class="addon-row" style="display:flex;gap:0.75rem;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:0.75rem;border:1px solid var(--border,#e5e7eb);border-radius:8px;margin-bottom:0.5rem;">
          <div style="display:flex;flex-direction:column;gap:0.15rem;min-width:0;">
            <strong>${escapeHtml(displayName)}</strong>
            <small style="color:var(--text-muted);">ID: ${escapeHtml(p.id)}</small>
            <div style="font-size:0.84rem;color:var(--text-muted);">Correo: ${email ? escapeHtml(email) : 'Sin correo'}</div>
            <div style="font-size:0.84rem;color:var(--text-muted);">Rol: ${escapeHtml(roleLabel)}</div>
          </div>
          <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
            ${isAdmin
              ? `<button type="button" class="btn btn-outline btn-sm" data-edit-user="${escapeHtml(p.id)}">Editar correo / clave</button>`
              : ''}
            ${isAdmin && !isSelf
              ? `<button type="button" class="btn btn-danger btn-sm" data-delete-profile="${escapeHtml(p.id)}">Eliminar</button>`
              : '<small style="color:var(--text-muted);">Tu cuenta</small>'}
          </div>
        </div>
      `;
    }).join('');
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

      const createdId = data?.user?.id || data?.id;
      if (createdId) {
        await client.from('profiles').update({ email: payload.email }).eq('id', createdId);
      }

      userForm.reset();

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
          <p style="color: #4b5563; margin-bottom: 1.5rem;">Se creó el perfil para:<br><strong>${escapeHtml(payload.email)}</strong><br>(${escapeHtml(toUiRole(payload.role))})</p>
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
      if (String(err.message).includes('A user with this email address has already been registered')) {
        setUserMsg(`❌ El correo ${payload.email} YA se encuentra registrado. Usa otro correo.`, true);
      } else {
        setUserMsg(`❌ ${err.message}`, true);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  el('edit-user-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!window.isAdmin()) return;
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const fd = new FormData(form);
    const id = String(fd.get('id') || '').trim();
    const name = String(fd.get('name') || '').trim();
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const password = String(fd.get('password') || '');
    const role = toDbRole(fd.get('role'));

    if (!id || !name || !email) {
      setUserMsg('Completa nombre y correo.', true);
      return;
    }
    if (password && password.length < 8) {
      setUserMsg('La nueva contraseña debe tener al menos 8 caracteres.', true);
      return;
    }

    if (btn) btn.disabled = true;
    setUserMsg('Actualizando usuario...');
    try {
      const payload = { id, name, email, role };
      if (password) payload.password = password;

      const { data, error } = await client.functions.invoke('admin-update-user', {
        body: payload
      });
      if (error) throw new Error(error.message || 'No se pudo actualizar el usuario en Auth.');
      if (data?.error) throw new Error(data.error);

      const { error: profileError } = await client
        .from('profiles')
        .update({ name, role, email })
        .eq('id', id);
      if (profileError) throw new Error('Se actualizó Auth, pero falló profiles: ' + profileError.message);

      if (account && account.id === id) {
        account = { ...account, name, email, role };
        render();
      }

      closeEditUserModal();
      setUserMsg(`✅ Usuario actualizado en Auth y profiles (${email}).`);
      await renderProfiles();
    } catch (err) {
      setUserMsg(`❌ ${err.message}`, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  el('user-list')?.addEventListener('click', async e => {
    const editBtn = e.target.closest('button[data-edit-user]');
    if (editBtn) {
      const id = editBtn.getAttribute('data-edit-user');
      openEditUserModal(profilesCache.get(id));
      return;
    }

    const btn = e.target.closest('button[data-delete-profile]');
    if (!btn) return;
    const id = btn.getAttribute('data-delete-profile');
    if (typeof window.miaConfirm === 'function') {
      const ok = await window.miaConfirm('¿Eliminar este usuario de Auth y de public.profiles?', {
        title: 'Eliminar usuario',
        acceptText: 'Eliminar'
      });
      if (!ok) return;
    }

    try {
      const { data, error } = await client.functions.invoke('admin-delete-user', {
        body: { id }
      });
      if (error) throw new Error(error.message || 'No se pudo eliminar en Auth.');
      if (data?.error) throw new Error(data.error);

      await client.from('profiles').delete().eq('id', id);
      setUserMsg('✅ Usuario eliminado de Auth y profiles.');
      await renderProfiles();
    } catch (err) {
      setUserMsg(`❌ ${err.message}`, true);
    }
  });

  // ================= NAVEGACIÓN Y SESIÓN =================
  const originalSwitchTab = window.switchTab;
  window.switchTab = function(tab) {
    if (!account) { if (overlay) { overlay.style.removeProperty('display'); overlay.hidden = false; } return; }
    if (['seguridad','respaldo','config'].includes(tab) && !window.isAdmin()) {
      message('No tienes permisos para abrir este módulo.', true);
      return;
    }
    const result = typeof originalSwitchTab === 'function'
      ? originalSwitchTab.apply(this, arguments)
      : undefined;
    const activeTab = document.querySelector('.tab-content.active')?.id;
    if (tab === 'seguridad' || (!tab && activeTab === 'tab-seguridad')) {
      renderProfiles();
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
    const { data, error } = await client.from('profiles')
      .select('id, role, name').eq('id', user.id).maybeSingle();
    if (error) throw new Error('No se pudo consultar profiles. Revisa la política RLS: ' + error.message);
    if (!data) throw new Error('No existe un perfil para este usuario. Verifica profiles.id y Authentication Users.');
    const role = normalizeRole(data.role);
    if (!['admin', 'vendedor'].includes(role))
      throw new Error('El rol en profiles no es válido. Debe ser admin o vendedor.');
    return {
      id: user.id,
      email: user.email || '',
      name: data.name || user.user_metadata?.name || user.email || 'Usuario',
      role
    };
  }

  async function activateSession(user, token) {
    const profile = await readProfile(user);
    if (token !== generation || signingOut) return;
    const alreadyActive = lastActivatedUser === profile.id && account?.role === profile.role;
    account = profile;
    window.miaActiveProfile = { id: profile.id, role: profile.role, name: profile.name };
    if (overlay) { overlay.hidden = true; overlay.style.setProperty('display', 'none', 'important'); }
    document.body.classList.remove('login-locked');
    render();
    if (alreadyActive) return;
    lastActivatedUser = profile.id;
    window.dispatchEvent(new CustomEvent('mia-local-session-active', {
      detail: { id: profile.id, role: profile.role, name: profile.name }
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

  async function loadSession(user, token = generation) {
    if (!user) {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      user = data.session?.user;
    }
    if (token !== generation || signingOut || (loginBusy && !user)) return;
    if (!user) { lock(); return; }
    await activateSession(user, token);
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
    const loginToken = ++generation;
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
      message('Credenciales correctas. Cargando perfil...');
      await Promise.race([
        loadSession(data.user, loginToken),
        new Promise((_, reject) => setTimeout(() => reject(new Error('La consulta del perfil excedió 15 segundos. Revisa profiles y RLS.')), 15000))
      ]);
    } catch (error) {
      console.error('[MIA STORE] Error de acceso:', error);
      message(error.message || 'No se pudo iniciar sesión.', true);
    } finally {
      loginBusy = false;
      if (button) button.disabled = false;
    }
  });

  const passwordInput = el('auth-login-password');
  const passwordToggle = loginForm?.querySelector('[data-password-target="auth-login-password"]');
  if (passwordInput) passwordInput.type = 'password';
  passwordToggle?.addEventListener('click', () => {
    if (!passwordInput) return;
    const show = passwordInput.type === 'password';
    passwordInput.type = show ? 'text' : 'password';
    passwordToggle.textContent = show ? 'Ocultar' : 'Mostrar';
    passwordToggle.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
  });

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
    if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED') && !loginBusy && !signingOut && session?.user) {
      const token = generation;
      setTimeout(() => {
        if (loginBusy || signingOut || token !== generation || account?.id === session.user.id) return;
        loadSession(session.user, token).catch(error => { console.error('[MIA STORE] Sesión:', error); message(error.message, true); });
      }, 0);
    }
  });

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
        setTimeout(() => {
          ensureUserFormVisible();
          if (account) renderProfiles();
        }, 0);
      }
    });
    window.addEventListener('mia-local-session-active', () => setTimeout(ensureUserFormVisible, 0));
    document.addEventListener('DOMContentLoaded', ensureUserFormVisible);
  })();
})();

