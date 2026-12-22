/* MIA STORE 2.3: autenticación local con hash PBKDF2. No es seguridad de servidor. */
const AUTH_KEY='ms_auth_v23', SESSION_KEY='ms_auth_session_v23';
const QUESTIONS={mascota:'¿Cómo se llamaba tu primera mascota?',ciudad:'¿En qué ciudad naciste?',escuela:'¿Cómo se llamaba tu primera escuela?',frase:'¿Cuál es tu palabra secreta?'};
let authStore;
try{authStore=JSON.parse(localStorage.getItem(AUTH_KEY))||{accounts:[]};}catch(e){authStore={accounts:[]};}
if(!Array.isArray(authStore.accounts))authStore={accounts:[]};
// Retirar PIN antiguos en texto claro; las cuentas anteriores se vuelven a crear.
if(Array.isArray(extra.users)&&extra.users.length){extra.users=[];saveExtra();}
let activeAccount=null,failedAttempts=0,blockedUntil=0;
const authEl=id=>document.getElementById(id);
const authFormData=form=>Object.fromEntries(new FormData(form));
function saveAuth(){try{localStorage.setItem(AUTH_KEY,JSON.stringify(authStore));}catch(e){authMessage('No se pudieron guardar las cuentas.',true);}}
function authMessage(text,error=false){const x=authEl('auth-message');x.textContent=text;x.classList.toggle('error',error);}
function randomSalt(){const a=new Uint8Array(16);crypto.getRandomValues(a);return btoa(String.fromCharCode(...a));}
function fromBase64(s){return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
async function passwordHash(text,salt){
  if(!crypto.subtle)throw Error('Este navegador no permite cifrado local. Abre la aplicación en un contexto seguro.');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(text),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:fromBase64(salt),iterations:120000,hash:'SHA-256'},key,256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
function normalizeAnswer(s){return String(s).normalize('NFKC').trim().toLocaleLowerCase('es');}
function findAccount(name){return authStore.accounts.find(x=>x.name.toLocaleLowerCase('es')===String(name).trim().toLocaleLowerCase('es'));}
async function makeAccount({username,password,question,answer,role}){
  const name=username.trim();
  if(name.length<3||name.length>50||password.length<8||normalizeAnswer(answer).length<3||!QUESTIONS[question])throw Error('Completa usuario, contraseña y respuesta válidos.');
  if(findAccount(name))throw Error('Ese usuario ya existe.');
  const salt=randomSalt(),answerSalt=randomSalt();
  return {id:crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random()),name,role,question,salt,hash:await passwordHash(password,salt),answerSalt,answerHash:await passwordHash(normalizeAnswer(answer),answerSalt)};
}
function setAuthView(view){for(const id of ['auth-login-form','auth-setup-form','auth-recovery-form'])authEl(id).hidden=id!==view;authMessage(view==='auth-setup-form'?'Configura la primera cuenta administradora.':view==='auth-recovery-form'?'Responde tu pregunta para crear una contraseña nueva.':'Accede con tu usuario y contraseña.');}
function renderSession(){const label=authEl('footer-session');label.textContent=activeAccount?`👤 Usuario: ${activeAccount.name} · ${activeAccount.role==='admin'?'Administrador':'Vendedor'}`:'Sin sesión';}
function loginAs(user){activeAccount=user;sessionStorage.setItem(SESSION_KEY,user.id);authEl('auth-overlay').hidden=true;document.body.classList.remove('login-locked');renderSession();switchTab('dashboard');}
function logoutLocal(){activeAccount=null;sessionStorage.removeItem(SESSION_KEY);authEl('auth-overlay').hidden=false;document.body.classList.add('login-locked');renderSession();setAuthView(authStore.accounts.length?'auth-login-form':'auth-setup-form');authEl('auth-login-form').reset();}
function isAdmin(){return activeAccount?.role==='admin';}
function renderUsers(){
  authEl('active-user').textContent=activeAccount?`Sesión iniciada: ${activeAccount.name} (${activeAccount.role})`:'Sin sesión';
  const box=authEl('user-list');box.replaceChildren();
  authStore.accounts.forEach(user=>{
    const row=document.createElement('div');row.className='addon-item';
    const text=document.createElement('div');const name=document.createElement('strong');name.textContent=user.name;const role=document.createElement('small');role.textContent=`Perfil: ${user.role} · Recuperación: ${QUESTIONS[user.question]||'No configurada'}`;text.append(name,role);
    row.append(text);
    if(isAdmin()&&user.id!==activeAccount?.id){const del=document.createElement('button');del.type='button';del.className='btn btn-danger btn-sm';del.textContent='Eliminar';del.addEventListener('click',()=>{if(!confirm(`¿Eliminar la cuenta de ${user.name}?`))return;authStore.accounts=authStore.accounts.filter(x=>x.id!==user.id);saveAuth();renderUsers();});row.append(del);}
    box.append(row);
  });
  authEl('user-form').hidden=!isAdmin();
}
const securedSwitchTab=switchTab;
switchTab=function(id){if(!activeAccount){authEl('auth-overlay').hidden=false;return;}return securedSwitchTab(id);};
const securedEmitSale=emitSale;
emitSale=function(){if(!activeAccount)return authMessage('Inicia sesión para vender.',true);return securedEmitSale();};
authEl('auth-setup-form').addEventListener('submit',async e=>{e.preventDefault();if(authStore.accounts.length)return setAuthView('auth-login-form');const form=e.currentTarget;const btn=form.querySelector('button[type=submit]');btn.disabled=true;try{const d=authFormData(form);const account=await makeAccount({...d,role:'admin'});authStore.accounts.push(account);saveAuth();form.reset();loginAs(account);showToast('Cuenta administradora creada.');}catch(err){authMessage(err.message,true);}finally{btn.disabled=false;}});
authEl('auth-login-form').addEventListener('submit',async e=>{e.preventDefault();if(Date.now()<blockedUntil)return authMessage('Demasiados intentos. Prueba de nuevo más tarde.',true);const form=e.currentTarget,d=authFormData(form),user=findAccount(d.username);const btn=form.querySelector('button[type=submit]');btn.disabled=true;try{if(!user||await passwordHash(d.password,user.salt)!==user.hash){failedAttempts++;if(failedAttempts>=5){blockedUntil=Date.now()+60000;failedAttempts=0;}throw Error('Usuario o contraseña incorrectos.');}failedAttempts=0;form.reset();loginAs(user);}catch(err){authMessage(err.message,true);}finally{btn.disabled=false;}});
authEl('auth-forgot').addEventListener('click',()=>setAuthView('auth-recovery-form'));
authEl('auth-back').addEventListener('click',()=>setAuthView('auth-login-form'));
authEl('auth-find-question').addEventListener('click',()=>{const user=findAccount(authFormData(authEl('auth-recovery-form')).username);authEl('auth-question-text').textContent=user?QUESTIONS[user.question]:'No se encontró el usuario.';});
authEl('auth-recovery-form').addEventListener('submit',async e=>{e.preventDefault();if(Date.now()<blockedUntil)return authMessage('Demasiados intentos. Inténtalo más tarde.',true);const form=e.currentTarget,d=authFormData(form),user=findAccount(d.username);const btn=form.querySelector('button[type=submit]');btn.disabled=true;try{if(!user||await passwordHash(normalizeAnswer(d.answer),user.answerSalt)!==user.answerHash){failedAttempts++;if(failedAttempts>=5){blockedUntil=Date.now()+60000;failedAttempts=0;}throw Error('La respuesta no coincide.');}if(d.password.length<8)throw Error('La contraseña debe tener al menos 8 caracteres.');user.salt=randomSalt();user.hash=await passwordHash(d.password,user.salt);saveAuth();failedAttempts=0;form.reset();setAuthView('auth-login-form');authMessage('Contraseña actualizada. Inicia sesión.');}catch(err){authMessage(err.message,true);}finally{btn.disabled=false;}});
authEl('user-form').addEventListener('submit',async e=>{e.preventDefault();if(!isAdmin())return showToast('Solo administradores.',true);const form=e.currentTarget;const btn=form.querySelector('button[type=submit]');btn.disabled=true;try{const d=authFormData(form);const account=await makeAccount({username:d.name,password:d.password,question:d.question,answer:d.answer,role:d.role});authStore.accounts.push(account);saveAuth();form.reset();renderUsers();showToast('Cuenta creada correctamente.');}catch(err){showToast(err.message,true);}finally{btn.disabled=false;}});
// No restaurar automáticamente la sesión al reiniciar la aplicación: solicitar contraseña.
logoutLocal();
