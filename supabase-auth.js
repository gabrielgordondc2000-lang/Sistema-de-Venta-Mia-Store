/*
 * MIA STORE 2.3
 * Autenticación con Supabase Auth.
 * Roles obtenidos exclusivamente de public.profiles.
 *
 * Roles:
 * admin    = Administrador
 * vendedor = Vendedor
 * seller   = Vendedor (compatibilidad)
 *
 * No cargar simultáneamente login.js de autenticación local.
 * Las políticas RLS deben proteger los datos y las operaciones administrativas.
 */

(function () {
  'use strict';

  const cfg = window.MIA_SUPABASE_CONFIG || {};

  const overlay = document.getElementById('auth-overlay');
  const messageBox = document.getElementById('auth-message');
  const loginForm = document.getElementById('auth-login-form');
  const setupForm = document.getElementById('auth-setup-form');
  const recoveryForm = document.getElementById('auth-recovery-form');

  let account = null;
  let sequence = 0;
  let sessionPromise = null;

  // ==========================================================
  // 1. MENSAJES Y NORMALIZACIÓN DE ROLES
  // ==========================================================

  function message(text, error = false) {
    if (!messageBox) return;

    messageBox.textContent = text;
    messageBox.classList.toggle('error', error);
  }

  function normalizeRole(value) {
    const role = String(value || '').trim().toLowerCase();

    if (role === 'administrador') return 'admin';
    if (role === 'seller') return 'vendedor';

    return role;
  }

  function isAdmin() {
    return account?.role === 'admin';
  }

  window.isAdmin = isAdmin;

  // ==========================================================
  // 2. CONTROL DE FORMULARIOS
  // ==========================================================

  function setView(view) {
    if (loginForm) {
      loginForm.hidden = view !== 'login';
    }

    // La creación de usuarios debe realizarse mediante
    // un procedimiento administrativo protegido.
    if (setupForm) {
      setupForm.hidden = true;
    }

    if (recoveryForm) {
      recoveryForm.hidden = view !== 'recovery';
    }
  }

  // ==========================================================
  // 3. ACTUALIZAR INTERFAZ SEGÚN EL ROL
  // ==========================================================

  function render() {
    let roleLabel = 'Sin perfil';

    if (account?.role === 'admin') {
      roleLabel = 'Administrador';
    } else if (account?.role === 'vendedor') {
      roleLabel = 'Vendedor';
    }

    const footer = document.getElementById('footer-session');

    if (footer) {
      footer.textContent = account
        ? `👤 Usuario: ${account.name} · ${roleLabel}`
        : 'Sin sesión';
    }

    const active = document.getElementById('active-user');

    if (active) {
      active.textContent = account
        ? `Sesión iniciada: ${account.name} (${roleLabel})`
        : 'Sin sesión';
    }

    // Deshabilitar el alta local de usuarios.
    const userForm = document.getElementById('user-form');

    if (userForm) {
      userForm.hidden = true;
    }

    const list = document.getElementById('user-list');

    if (list) {
      list.textContent =
        'Los usuarios y perfiles se administran en Supabase.';
    }

    // Solo el administrador puede ver estos módulos.
    document.querySelectorAll(
      '[data-tab="seguridad"],' +
      '[data-tab="respaldo"],' +
      '[data-tab="config"]'
    ).forEach(button => {
      button.hidden = !isAdmin();
    });
  }

  // ==========================================================
  // 4. BLOQUEAR SISTEMA
  // ==========================================================

  function lock(text) {
    account = null;
    window.miaActiveProfile = null;

    if (overlay) {
      overlay.hidden = false;
    }

    document.body.classList.add('login-locked');

    setView('login');
    render();

    if (text) {
      message(text, true);
    }
  }

  // Bloquear mientras se comprueba la sesión.
  lock();

  // ==========================================================
  // 5. INICIALIZAR SUPABASE
  // ==========================================================

  if (
    !cfg.url ||
    !cfg.anonKey ||
    !window.supabase?.createClient
  ) {
    message(
      'No se pudo inicializar Supabase. ' +
      'Revisa supabase-config.js y la conexión.',
      true
    );
    return;
  }

  const client = window.supabase.createClient(
    cfg.url,
    cfg.anonKey,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );

  window.MiaSupabase = client;

  // ==========================================================
  // 6. PROTEGER MÓDULOS
  // ==========================================================

  const originalSwitchTab = window.switchTab;

  window.switchTab = function (tab) {
    if (!account) {
      lock('Inicia sesión para continuar.');
      return;
    }

    const adminModules = [
      'seguridad',
      'respaldo',
      'config'
    ];

    if (
      adminModules.includes(tab) &&
      !isAdmin()
    ) {
      message(
        'No tienes permisos para abrir este módulo.',
        true
      );
      return;
    }

    if (typeof originalSwitchTab === 'function') {
      return originalSwitchTab.apply(this, arguments);
    }
  };

  // ==========================================================
  // 7. PROTEGER REGISTRO DE VENTAS
  // ==========================================================

  const originalEmitSale = window.emitSale;

  window.emitSale = function () {
    if (!account) {
      lock('Inicia sesión para registrar ventas.');
      return;
    }

    if (typeof originalEmitSale === 'function') {
      return originalEmitSale.apply(this, arguments);
    }
  };

  // ==========================================================
  // 8. OBTENER PERFIL DIRECTAMENTE DESDE SUPABASE
  // ==========================================================

  async function getSupabaseProfile(user) {
    const { data: profile, error } = await client
      .from('profiles')
      .select('id, role')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      console.error(
        '[MIA STORE] Error consultando profiles:',
        error
      );

      throw new Error(
        'No se pudo consultar tu perfil en Supabase. ' +
        'Revisa las políticas RLS y la conexión.'
      );
    }

    if (!profile) {
      throw new Error(
        'No se encontró tu perfil en public.profiles. ' +
        'Verifica que profiles.id coincida con Authentication.'
      );
    }

    const role = normalizeRole(profile.role);

    if (!['admin', 'vendedor'].includes(role)) {
      throw new Error(
        'Tu cuenta no tiene un rol válido en profiles. ' +
        'Contacta al administrador.'
      );
    }

    return {
      id: user.id,
      name:
        user.user_metadata?.name ||
        user.email ||
        'Usuario',
      role
    };
  }

  // ==========================================================
  // 9. APLICAR SESIÓN Y ROL REAL
  // ==========================================================

  async function applySession() {
    const current = ++sequence;

    try {
      // Obtener el usuario desde Supabase Auth.
      const {
        data: authData,
        error: authError
      } = await client.auth.getUser();

      if (current !== sequence) return;

      if (authError || !authData?.user) {
        lock('Inicia sesión para continuar.');
        return;
      }

      const user = authData.user;

      // Consultar el rol desde public.profiles.
      const profile = await getSupabaseProfile(user);

      if (current !== sequence) return;

      // Actualizar cuenta activa.
      account = profile;

      // Publicar el perfil para los demás módulos.
      window.miaActiveProfile = {
        id: profile.id,
        role: profile.role
      };

      console.info(
        '[MIA STORE] Perfil cargado desde Supabase:',
        {
          userId: profile.id,
          role: profile.role
        }
      );

      // Desbloquear interfaz.
      if (overlay) {
        overlay.hidden = true;
      }

      document.body.classList.remove('login-locked');

      render();

      // Notificar a los demás módulos.
      window.dispatchEvent(
        new CustomEvent('mia-local-session-active', {
          detail: {
            id: profile.id,
            role: profile.role
          }
        })
      );

      // Abrir panel principal.
      if (typeof originalSwitchTab === 'function') {
        window.switchTab('dashboard');
      }

      // Mostrar pantalla de bienvenida.
      const welcome =
        document.getElementById('welcome-screen');

      const welcomeName =
        document.getElementById('welcome-user');

      if (welcome && welcomeName) {
        welcomeName.textContent = profile.name;
        welcome.hidden = false;

        clearTimeout(window.miaWelcomeTimer);

        window.miaWelcomeTimer = setTimeout(() => {
          welcome.hidden = true;
        }, 1750);
      }

    } catch (error) {
      if (current !== sequence) return;

      console.error(
        '[MIA STORE] Error cargando sesión:',
        error
      );

      lock(
        error.message ||
        'No se pudo cargar la sesión desde Supabase.'
      );
    }
  }

  // Evitar consultas simultáneas innecesarias.
  function refreshSession() {
    if (sessionPromise) {
      return sessionPromise;
    }

    sessionPromise = applySession().finally(() => {
      sessionPromise = null;
    });

    return sessionPromise;
  }

 // ==========================================================
// 10. INICIO DE SESIÓN CON SUPABASE AUTH
// ==========================================================

loginForm?.addEventListener('submit', async function(event) {
  event.preventDefault();

  const button = loginForm.querySelector(
    'button[type="submit"]'
  );

  if (button) button.disabled = true;

  try {
    const formData = new FormData(loginForm);

    const email = String(
      formData.get('email') || ''
    ).trim();

    const password = String(
      formData.get('password') || ''
    );

    if (!email || !password) {
      message(
        'Debes ingresar tu correo y contraseña.',
        true
      );
      return;
    }

    console.log('[MIA STORE] Intentando iniciar sesión');

    const { data, error } =
      await client.auth.signInWithPassword({
        email: email,
        password: password
      });

    if (error) {
      console.error(
        '[MIA STORE] Error de autenticación:',
        error.message
      );

      if (error.message === 'Invalid login credentials') {
        message(
          'Correo o contraseña incorrectos. ' +
          'Verifica tus credenciales en Supabase Authentication.',
          true
        );
      } else if (error.message === 'Email not confirmed') {
        message(
          'Debes confirmar tu correo electrónico.',
          true
        );
      } else {
        message(error.message, true);
      }

      return;
    }

    if (!data?.user) {
      message(
        'No se pudo obtener el usuario autenticado.',
        true
      );
      return;
    }

    console.log(
      '[MIA STORE] Autenticación correcta:',
      data.user.id
    );

    await refreshSession();

  } catch (error) {
    console.error(
      '[MIA STORE] Error inesperado:',
      error
    );

    message(
      'Error al iniciar sesión: ' + error.message,
      true
    );

  } finally {
    if (button) button.disabled = false;
  }
});
  // ==========================================================
  // 11. MOSTRAR Y OCULTAR CONTRASEÑA
  // ==========================================================

  document.querySelectorAll(
    '[data-password-target]'
  ).forEach(button => {
    button.addEventListener('click', () => {
      const input = document.getElementById(
        button.dataset.passwordTarget
      );

      if (!input) return;

      const visible = input.type === 'password';

      input.type = visible
        ? 'text'
        : 'password';

      button.textContent = visible
        ? 'Ocultar'
        : 'Mostrar';
    });
  });

  // ==========================================================
  // 12. RECUPERAR CONTRASEÑA
  // ==========================================================

  document.getElementById('auth-forgot')
    ?.addEventListener('click', () => {
      setView('recovery');

      message(
        'Introduce tu correo para recibir ' +
        'el enlace de recuperación.'
      );
    });

  document.getElementById('auth-back')
    ?.addEventListener('click', () => {
      setView('login');

      message(
        'Accede con tu correo y contraseña.'
      );
    });

  recoveryForm?.addEventListener(
    'submit',
    async function (event) {
      event.preventDefault();

      const email = String(
        new FormData(recoveryForm).get('email') || ''
      ).trim();

      if (!email) {
        message(
          'Ingresa tu correo electrónico.',
          true
        );
        return;
      }

      const { error } =
        await client.auth.resetPasswordForEmail(email);

      if (error) {
        message(error.message, true);
      } else {
        message(
          'Si el correo existe, recibirás ' +
          'un enlace de recuperación.'
        );
      }
    }
  );

  // ==========================================================
  // 13. CERRAR SESIÓN
  // ==========================================================

  window.logoutLocal = async function () {
    ++sequence;

    lock();

    try {
      const { error } = await client.auth.signOut();

      if (error) {
        message(
          'No se pudo cerrar la sesión en Supabase: ' +
          error.message,
          true
        );
      }
    } catch (error) {
      message(
        'Error al cerrar sesión: ' + error.message,
        true
      );
    }
  };

  window.confirmLogoutLocal = async function () {
    if (typeof window.miaConfirm === 'function') {
      const confirmed = await window.miaConfirm(
        '¿Deseas cerrar tu sesión de MIA STORE?',
        {
          title: 'Cerrar sesión',
          acceptText: 'Cerrar sesión'
        }
      );

      if (!confirmed) return;
    }

    await window.logoutLocal();
  };

  // ==========================================================
  // 14. DETECTAR CAMBIOS DE AUTENTICACIÓN
  // ==========================================================

  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      ++sequence;
      lock();
      return;
    }

    if (event === 'TOKEN_REFRESHED') {
      return;
    }

    if (
      event === 'SIGNED_IN' ||
      event === 'USER_UPDATED'
    ) {
      setTimeout(() => {
        refreshSession().catch(error => {
          console.error(
            '[MIA STORE] Error actualizando sesión:',
            error
          );

          lock(
            'No se pudo actualizar la sesión.'
          );
        });
      }, 0);
    }
  });

  // ==========================================================
  // 15. COMPROBAR SESIÓN AL CARGAR LA PÁGINA
  // ==========================================================

  refreshSession().catch(error => {
    console.error(
      '[MIA STORE] Error inicializando sesión:',
      error
    );

    lock(
      'No se pudo iniciar la sesión.'
    );
  });

})();