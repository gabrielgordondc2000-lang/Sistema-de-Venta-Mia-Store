(function () {
  'use strict';

  const TABLES = [
    'categories',
    'products',
    'clients',
    'sales',
    'cash_sessions',
    'cash_movements',
    'suppliers',
    'purchases',
    'repairs',
    'dashboard_tasks'
  ];

  function getClient() {
    return window.MiaSupabase || null;
  }

  function setBackendState(state, text) {
    const box = document.getElementById('backend-state');
    const label = document.getElementById('backend-state-text');
    if (box) box.dataset.state = state;
    if (label) label.textContent = text;
  }

  async function listTable(table, orderBy = 'created_at', ascending = false) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    let query = client.from(table).select('*');
    if (orderBy) query = query.order(orderBy, { ascending });
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }

  async function upsertRow(table, row) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    const { data, error } = await client
      .from(table)
      .upsert(row, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deleteRow(table, id) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    const { error } = await client.from(table).delete().eq('id', id);
    if (error) throw error;
  }

  async function loadConfig() {
    const client = getClient();
    if (!client) return {};
    const { data, error } = await client
      .from('store_config')
      .select('data')
      .eq('id', 1)
      .maybeSingle();
    if (error) throw error;
    return data?.data || {};
  }

  async function saveConfig(configObj) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    const { error } = await client
      .from('store_config')
      .upsert({ id: 1, data: configObj, updated_at: new Date().toISOString() }, { onConflict: 'id' });
    if (error) throw error;
  }

  async function syncAllFromSupabase() {
    if (!getClient()) return null;
    setBackendState('syncing', 'Sincronizando...');
    try {
      const [
        categories,
        products,
        clients,
        sales,
        cashSessions,
        cashMovements,
        suppliers,
        purchases,
        repairs,
        tasks,
        config
      ] = await Promise.all([
        listTable('categories', 'name', true).catch(() => []),
        listTable('products', 'updated_at', false),
        listTable('clients', 'created_at', false),
        listTable('sales', 'created_at', false),
        listTable('cash_sessions', 'opened_at', false),
        listTable('cash_movements', 'created_at', false),
        listTable('suppliers', 'created_at', false),
        listTable('purchases', 'created_at', false),
        listTable('repairs', 'created_at', false),
        listTable('dashboard_tasks', 'created_at', false),
        loadConfig().catch(() => ({}))
      ]);

      const snapshot = {
        categories,
        products,
        clients,
        sales,
        cashSessions,
        cashMovements,
        suppliers,
        purchases,
        repairs,
        tasks,
        config
      };

      window.dispatchEvent(new CustomEvent('mia-supabase-synced', { detail: snapshot }));
      setBackendState('online', 'Supabase conectado');
      return snapshot;
    } catch (err) {
      console.error('[MIA STORE] Error sincronizando con Supabase:', err);
      setBackendState('error', 'Error Supabase');
      return null;
    }
  }

  // Venta atómica: inserta venta y descuenta stock en products
  async function createSaleAndDecrementStock(salePayload, cartItems) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');

    const { data: sale, error: saleError } = await client
      .from('sales')
      .insert(salePayload)
      .select()
      .single();
    if (saleError) throw saleError;

    for (const item of cartItems || []) {
      if (!item.id) continue;
      const nextStock = Math.max(0, Number(item.stock ?? 0) - Number(item.qty ?? 0));
      const { error: stockError } = await client
        .from('products')
        .update({ stock: nextStock, updated_at: new Date().toISOString() })
        .eq('id', item.id);
      if (stockError) console.error('Error actualizando stock:', stockError);
    }

    return sale;
  }

  window.MiaStore = {
    TABLES,
    listTable,
    upsertRow,
    deleteRow,
    loadConfig,
    saveConfig,
    syncAllFromSupabase,
    createSaleAndDecrementStock
  };

  window.addEventListener('mia-local-session-active', () => {
    syncAllFromSupabase();
  });
})();