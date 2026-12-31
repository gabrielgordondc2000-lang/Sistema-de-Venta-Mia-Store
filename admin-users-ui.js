/* MIA STORE: listado independiente, sin modificar el inicio de sesión. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const escape = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const status = (text, error=false) => { const n=$('user-form-msg'); if(n){n.textContent=text;n.style.color=error?'#dc2626':'#166534';} };
  let loading = false;
  async function adminCall(action, payload={}) {
    const {data,error}=await window.MiaSupabase.functions.invoke('admin-manage-users',{body:{action,...payload}});
    if(error) throw new Error(error.message);
    if(data?.error) throw new Error(data.error);
    return data;
  }
  async function loadUsers() {
    const list=$('user-list'), client=window.MiaSupabase;
    if(!list) return;
    if(!client) {list.textContent='No se cargó la conexión Supabase.';return;}
    if(loading) return;
    loading=true;
    list.textContent='Consultando usuarios...';
    try {
      const {data:{user},error:authError}=await client.auth.getUser();
      if(authError||!user) throw new Error('Inicia sesión nuevamente.');
      const {data:own,error:ownError}=await client.from('profiles').select('role').eq('id',user.id).single();
      if(ownError) throw ownError;
      if(String(own?.role).toLowerCase()!=='admin') throw new Error('Solo el administrador puede consultar usuarios.');
      let users, fromAuth=false;
      try {const result=await adminCall('list');users=result.users||[];fromAuth=true;}
      catch(e) {
        const {data,error}=await client.from('profiles').select('id,name,role');
        if(error) throw new Error('Consulta de profiles: '+error.message+'; función administrativa: '+e.message);
        users=data||[];
        status('Listado desde profiles. Para ver correos y eliminar cuentas Auth, despliega admin-manage-users.');
      }
      if(!users.length) {list.textContent='No se encontraron perfiles visibles. Revisa las políticas RLS.';return;}
      list.innerHTML=users.map(u=>`<div class="addon-row" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px;border-bottom:1px solid #ddd">
        <div style="flex:1;min-width:200px"><strong>${escape(u.name||'Sin nombre')}</strong><br><small>${escape(u.email||'Correo disponible desde Auth')} · ${escape(u.id)}</small></div>
        <label>Nombre <input data-name="${escape(u.id)}" value="${escape(u.name||'')}" maxlength="60"></label>
        <label>Rol <select data-role="${escape(u.id)}" ${u.id===user.id?'disabled':''}><option value="vendedor" ${u.role==='vendedor'?'selected':''}>Vendedor</option><option value="admin" ${u.role==='admin'?'selected':''}>Administrador</option></select></label>
        <button type="button" class="btn btn-primary btn-sm" data-save="${escape(u.id)}">Guardar</button>
        ${u.id!==user.id&&fromAuth?`<button type="button" class="btn btn-danger btn-sm" data-remove="${escape(u.id)}">Eliminar</button>`:''}
      </div>`).join('');
      list.dataset.authMode=fromAuth?'1':'0';
    } catch(e) {list.textContent='Error al cargar usuarios: '+e.message;status(e.message,true);}
    finally {loading=false;}
  }
  document.addEventListener('click',async e=>{
    if(e.target.closest('[data-tab="seguridad"]')) setTimeout(loadUsers,80);
    const btn=e.target.closest('[data-save],[data-remove]');
    if(!btn||!$('user-list')?.contains(btn))return;
    const id=btn.dataset.save||btn.dataset.remove;
    if(btn.dataset.remove) {
      const confirmFn = typeof window.miaConfirm === 'function' ? window.miaConfirm : (msg => Promise.resolve(window.confirm(msg)));
      const ok = await confirmFn('¿Eliminar definitivamente este usuario de Authentication?', { title: 'Eliminar usuario', acceptText: 'Eliminar' });
      if(!ok) return;
    }
    btn.disabled=true;
    try {
      if(btn.dataset.remove) await adminCall('delete',{id});
      else {
        const name=$('user-list').querySelector(`[data-name="${id}"]`).value.trim();
        const role=$('user-list').querySelector(`[data-role="${id}"]`).value;
        if(!name) throw new Error('El nombre es obligatorio.');
        if($('user-list').dataset.authMode==='1') await adminCall('update',{id,name,role});
        else {
          const {error}=await window.MiaSupabase.from('profiles').update({name,role}).eq('id',id);
          if(error)throw error;
        }
      }
      status('Operación completada.');await loadUsers();
    }catch(err){status('Error: '+err.message,true);btn.disabled=false;}
  });
  window.addEventListener('mia-local-session-active',()=>{
    if($('tab-seguridad')?.classList.contains('active')) loadUsers();
  });
  window.MiaLoadUsers=loadUsers;
})();
