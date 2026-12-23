/* MIA STORE 2.3: autenticaci贸n con Supabase Auth y perfiles de public.profiles.
   No usar simult谩neamente login.js (autenticaci贸n local). Las pol铆ticas RLS
   de Supabase deben proteger los datos y las operaciones privilegiadas. */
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
  const message = (text, error=false) => {
    if(messageBox){messageBox.textContent=text;messageBox.classList.toggle('error',error);}
  };
  const normalizeRole = value => {
    const role = String(value || '').trim().toLowerCase();
    return role === 'administrador' ? 'admin' : role;
  };
  const setView = view => {
    if(loginForm) loginForm.hidden = view !== 'login';
    if(setupForm) setupForm.hidden = true; // Altas solo desde un flujo administrativo protegido.
    if(recoveryForm) recoveryForm.hidden = view !== 'recovery';
  };
  function render() {
    const roleLabel = account?.role === 'admin' ? 'Administrador' : account?.role === 'vendedor' || account?.role === 'seller' ? 'Vendedor' : 'Sin perfil';
    const footer = document.getElementById('footer-session');
    if(footer) footer.textContent = account ? `馃懁 Usuario: ${account.name} 路 ${roleLabel}` : 'Sin sesi贸n';
    const active = document.getElementById('active-user');
    if(active) active.textContent = account ? `Sesi贸n iniciada: ${account.name} (${roleLabel})` : 'Sin sesi贸n';
    const userForm = document.getElementById('user-form');
    if(userForm) userForm.hidden = true; // El alta local no crea usuarios de Supabase.
    const list = document.getElementById('user-list');
    if(list) list.textContent = 'Los usuarios y perfiles se administran en Supabase.';
    document.querySelectorAll('[data-tab="seguridad"],[data-tab="respaldo"],[data-tab="config"]').forEach(btn => {
      btn.hidden = !account || account.role !== 'admin';
    });
  }
  function lock(text) {
    account = null;
    window.miaActiveProfile = null;
    if(overlay) overlay.hidden = false;
    document.body.classList.add('login-locked');
    setView('login');render();
    if(text) message(text,true);
  }
  // Al cargar, bloquear antes de que se resuelva la sesi贸n as铆ncrona.
  lock();
  if (!cfg.url || !cfg.anonKey || !window.supabase?.createClient) {
    message('No se pudo inicializar Supabase. Revisa supabase-config.js y la conexi贸n.',true);
    return;
  }
  const client = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: {persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
  });
  window.MiaSupabase = client;
  window.isAdmin = () => account?.role === 'admin';
  const originalSwitchTab = window.switchTab;
  window.switchTab = function(tab) {
    if(!account){lock('Inicia sesi贸n para continuar.');return;}
    if(['seguridad','respaldo','config'].includes(tab) && account.role !== 'admin') {
      message('No tienes permisos para abrir este m贸dulo.',true);return;
    }
    return typeof originalSwitchTab === 'function' ? originalSwitchTab.apply(this,arguments) : undefined;
  };
  const originalEmitSale = window.emitSale;
  window.emitSale = function() {
    if(!account){lock('Inicia sesi贸n para registrar ventas.');return;}
    return typeof originalEmitSale === 'function' ? originalEmitSale.apply(this,arguments) : undefined;
  };
  async function applySession() {
    const current = ++sequence;
    const {data:authData,error:authError} = await client.auth.getUser();
    if(current !== sequence) return;
    if(authError || !authData?.user){lock();return;}
    const user = authData.user;
    const {data:profile,error:profileError} = await client.from('profiles')
      .select('role').eq('id',user.id).single();
    if(current !== sequence) return;
    if(profileError || !profile) {
      console.error('[MIA STORE] Error de perfil', {userId:user.id, profileError});
      lock('No se pudo leer tu perfil en profiles. Comprueba que profiles.id coincida con Authentication y revisa las pol铆ticas RLS.');
      return;
    }
    const role = normalizeRole(profile.role);
    console.info('[MIA STORE] Perfil obtenido de profiles', {userId:user.id,role});
    if(!['admin','vendedor','seller'].includes(role)) {
      lock('Tu cuenta no tiene un perfil v谩lido en profiles.');return;
    }
    account = {id:user.id,name:user.user_metadata?.name || user.email || 'Usuario',role};
    window.miaActiveProfile = {id:account.id,role:account.role};
    // 脷nica fuente de rol: profiles.role, nunca user_metadata ni localStorage.
    if(overlay) overlay.hidden = true;
    document.body.classList.remove('login-locked');
    render();
    window.dispatchEvent(new CustomEvent('mia-local-session-active',{detail:{id:account.id,role}}));
    if(typeof originalSwitchTab === 'function') window.switchTab('dashboard');
    const welcome=document.getElementById('welcome-screen');
    const welcomeName=document.getElementById('welcome-user');
    if(welcome && welcomeName){
      welcomeName.textContent=account.name;welcome.hidden=false;
      clearTimeout(window.miaWelcomeTimer);
      window.miaWelcomeTimer=setTimeout(()=>{welcome.hidden=true;},1750);
    }
  }
  loginForm?.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=loginForm.querySelector('button[type="submit"]');
    if(button)button.disabled=true;
    try{
      const values=Object.fromEntries(new FormData(loginForm));
      const {error}=await client.auth.signInWithPassword({email:String(values.email||'').trim(),password:values.password});
      if(error)throw error;
      await applySession();
    }catch(error){lock(error.message||'No se pudo iniciar sesi贸n.');}
    finally{if(button)button.disabled=false;}
  });
  document.querySelectorAll('[data-password-target]').forEach(button=>{
    button.addEventListener('click',()=>{
      const input=document.getElementById(button.dataset.passwordTarget);
      if(!input)return;
      const visible=input.type==='password';input.type=visible?'text':'password';
      button.textContent=visible?'Ocultar':'Mostrar';
    });
  });
  document.getElementById('auth-forgot')?.addEventListener('click',()=>{
    setView('recovery');message('Introduce tu correo para recibir el enlace de recuperaci贸n.');
  });
  document.getElementById('auth-back')?.addEventListener('click',()=>{setView('login');message('Accede con tu correo y contrase帽a.');});
  recoveryForm?.addEventListener('submit',async event=>{
    event.preventDefault();
    const email=String(new FormData(recoveryForm).get('email')||'').trim();
    if(!email){message('Ingresa tu correo electr贸nico.',true);return;}
    const {error}=await client.auth.resetPasswordForEmail(email);
    if(error)message(error.message,true);
    else message('Si el correo existe, recibir谩s un enlace de recuperaci贸n.');
  });
  window.logoutLocal=async function(){
    ++sequence;lock();
    const {error}=await client.auth.signOut();
    if(error)message('No se pudo cerrar la sesi贸n en Supabase: '+error.message,true);
  };
  window.confirmLogoutLocal=async function(){
    if(typeof window.miaConfirm==='function'){
      if(!await window.miaConfirm('驴Deseas cerrar tu sesi贸n de M脥A STORE?',{title:'Cerrar sesi贸n',acceptText:'Cerrar sesi贸n'}))return;
    }
    await window.logoutLocal();
  };
  client.auth.onAuthStateChange((event)=>{
    if(event==='SIGNED_OUT')lock();
    if(event==='TOKEN_REFRESHED')return;
    if(event==='SIGNED_IN' || event==='USER_UPDATED')setTimeout(()=>applySession().catch(e=>lock(e.message)),0);
  });
  applySession().catch(e=>lock(e.message));
})();
