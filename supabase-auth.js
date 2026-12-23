(function () {
  const config = window.MIA_SUPABASE_CONFIG || {};
  if (!config.url || !config.anonKey || !window.supabase) return;

  const client = window.supabase.createClient(config.url, config.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.MiaSupabase = client;

  async function applySupabaseSession(session) {
    if (!session?.user) return;
    const user = session.user;
    const name = user.user_metadata?.name || user.email || 'Usuario';
    let role = String(user.user_metadata?.role || 'seller').toLowerCase();
    try {
      const { data, error } = await client.from('profiles').select('role').eq('id', user.id).maybeSingle();
      if (error) {
        console.error('No se pudo leer el perfil de Supabase:', error);
        message('No se pudo cargar el perfil; revisa RLS y la tabla profiles.', true);
      } else if (data?.role) {
        role = String(data.role).toLowerCase();
      } else {
        console.warn('No existe un perfil para el usuario', user.id);
      }
    } catch (error) {
      console.error('Error consultando profiles:', error);
    }
    role = role === 'administrador' ? 'admin' : role;
    console.info('MÍA STORE sesión Supabase:', { userId: user.id, role });
    if (typeof loginAs === 'function') loginAs({ id: user.id, name, role });
  }

  function message(text, error = false) {
    const box = document.getElementById('auth-message');
    if (box) {
      box.textContent = text;
      box.classList.toggle('error', error);
    }
  }

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!form.matches('#auth-login-form, #auth-setup-form')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const data = Object.fromEntries(new FormData(form));
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      if (form.id === 'auth-login-form') {
        const { data: auth, error } = await client.auth.signInWithPassword({
          email: String(data.email || data.username || '').trim(),
          password: data.password
        });
        if (error) throw error;
        await applySupabaseSession(auth.session);
        message('Sesión iniciada.');
      } else {
        if (!String(data.password || '').match(/^.{8,}$/)) throw new Error('La contraseña debe tener al menos 8 caracteres.');
        const { data: auth, error } = await client.auth.signUp({
          email: String(data.email || '').trim(),
          password: data.password,
          options: { data: { name: String(data.username || '').trim() } }
        });
        if (error) throw error;
        if (auth.session) {
          await applySupabaseSession(auth.session);
        } else {
          message('Cuenta creada. Confirma el correo antes de iniciar sesión.');
        }
      }
    } catch (error) {
      message(error.message || 'No se pudo completar el acceso.', true);
    } finally {
      if (button) button.disabled = false;
    }
  }, true);

  const originalLogout = window.logoutLocal;
  window.logoutLocal = async function () {
    await client.auth.signOut();
    if (typeof originalLogout === 'function') originalLogout();
  };
  window.confirmLogoutLocal = async function () {
    if (typeof miaConfirm === 'function' && await miaConfirm('¿Deseas cerrar tu sesión de MÍA STORE?', { title: 'Cerrar sesión', acceptText: 'Cerrar sesión' })) {
      window.logoutLocal();
    }
  };

  client.auth.getSession().then(({ data }) => applySupabaseSession(data.session));
})();
