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

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function isUuid(val) {
    return typeof val === 'string' && UUID_RE.test(val);
  }

  function makeRecordId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function getClient() {
    return window.MiaSupabase || null;
  }

  function setBackendState(state, text) {
    const box = document.getElementById('backend-state');
    const label = document.getElementById('backend-state-text');
    if (box) box.dataset.state = state;
    if (label) label.textContent = text;
  }

  async function listTable(table, orderColumns = ['created_at', 'created'], ascending = false) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');

    const cols = Array.isArray(orderColumns)
      ? orderColumns
      : (orderColumns ? [orderColumns] : []);

    for (const col of cols) {
      const { data, error } = await client.from(table).select('*').order(col, { ascending });
      if (!error) return data || [];
    }

    const fallback = await client.from(table).select('*');
    if (fallback.error) {
      console.error(`[MIA STORE] Error leyendo ${table}:`, fallback.error);
      throw fallback.error;
    }
    return fallback.data || [];
  }

  async function normalizeProductPayload(client, row) {
    const payload = { ...row };
    const code = payload.code ? String(payload.code).trim() : '';

    if (code) {
      const { data: existing, error } = await client
        .from('products')
        .select('id')
        .eq('code', code)
        .maybeSingle();

      if (!error && existing?.id) {
        payload.id = existing.id;
        return { payload, conflictKey: 'id' };
      }
    }

    if (payload.id !== undefined && !isUuid(String(payload.id)) && typeof payload.id === 'number') {
      delete payload.id;
    }

    return { payload, conflictKey: code ? 'code' : 'id' };
  }

  function normalizeRepairRow(row, isNew = false) {
    const payload = { ...(row || {}) };

    if (isNew && (payload.id === undefined || payload.id === null || String(payload.id).trim() === '')) {
      payload.id = makeRecordId();
    } else if (payload.id !== undefined && payload.id !== null && String(payload.id).trim() !== '') {
      payload.id = String(payload.id).trim();
    } else {
      payload.id = makeRecordId();
    }

    const resolvedClient = String(payload.client ?? payload.client_name ?? '').trim();
    if (resolvedClient) {
      payload.client = resolvedClient;
      payload.client_name = resolvedClient;
    }

    return payload;
  }

  async function insertRow(table, row) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    setBackendState('syncing', 'Guardando...');
    try {
      let payload = { ...(row || {}) };

      if (table === 'repairs') {
        payload = normalizeRepairRow(payload, true);
      } else if (table === 'products') {
        const normalized = await normalizeProductPayload(client, payload);
        payload = normalized.payload;
      }

      const { data, error } = await client
        .from(table)
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      setBackendState('online', 'Supabase conectado');
      return data;
    } catch (err) {
      setBackendState('error', 'Error Supabase');
      throw err;
    }
  }

  async function upsertRow(table, row, onConflict = 'id') {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    setBackendState('syncing', 'Guardando...');
    try {
      let payload = row;
      let conflictKey = onConflict;

      if (table === 'repairs' && row && typeof row === 'object' && !Array.isArray(row)) {
        payload = normalizeRepairRow(row, false);
        conflictKey = 'id';
      } else if (table === 'products' && row && typeof row === 'object' && !Array.isArray(row)) {
        const normalized = await normalizeProductPayload(client, row);
        payload = normalized.payload;
        conflictKey = normalized.conflictKey;
      }

      const query = conflictKey
        ? client.from(table).upsert(payload, { onConflict: conflictKey }).select().maybeSingle()
        : client.from(table).upsert(payload).select().maybeSingle();

      const { data, error } = await query;
      if (error) throw error;
      setBackendState('online', 'Supabase conectado');
      return data;
    } catch (err) {
      setBackendState('error', 'Error Supabase');
      throw err;
    }
  }

  async function deleteRow(table, id) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    if (id === undefined || id === null || String(id).trim() === '') {
      throw new Error(`ID inválido al eliminar en ${table}`);
    }

    setBackendState('syncing', 'Eliminando...');
    try {
      const targetId = String(id).trim();
      const { data, error } = await client
        .from(table)
        .delete()
        .eq('id', targetId)
        .select('id');

      if (error) throw error;

      if (!data || data.length === 0) {
        throw new Error(`No se eliminó ninguna fila en ${table} con id="${targetId}"`);
      }

      setBackendState('online', 'Supabase conectado');
      return data;
    } catch (err) {
      console.error(`[MIA STORE] Error eliminando en ${table}:`, err);
      setBackendState('error', 'Error Supabase');
      throw err;
    }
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
    setBackendState('syncing', 'Guardando config...');
    try {
      const { error } = await client
        .from('store_config')
        .upsert({ id: 1, data: configObj, updated_at: new Date().toISOString() }, { onConflict: 'id' });
      if (error) throw error;
      setBackendState('online', 'Supabase conectado');
    } catch (err) {
      setBackendState('error', 'Error Supabase');
      throw err;
    }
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
        listTable('categories', ['name'], true).catch(() => []),
        listTable('products', ['updated_at', 'created_at'], false).catch(() => []),
        listTable('clients', ['created_at'], false).catch(() => []),
        listTable('sales', ['created_at'], false).catch(() => []),
        listTable('cash_sessions', ['created_at'], false).catch(() => []),
        listTable('cash_movements', ['created_at', 'date'], false).catch(() => []),
        listTable('suppliers', ['created_at'], false).catch(() => []),
        listTable('purchases', ['created_at'], false).catch(() => []),
        listTable('repairs', ['created_at', 'created'], false).catch(() => []),
        listTable('dashboard_tasks', ['created_at'], false).catch(() => []),
        loadConfig().catch(() => ({}))
      ]);

      const normalizedRepairs = (repairs || []).map((r) => normalizeRepairRow(r, false));

      const snapshot = {
        categories,
        products,
        clients,
        sales,
        cashSessions,
        cashMovements,
        suppliers,
        purchases,
        repairs: normalizedRepairs,
        tasks,
        config
      };

      console.info('[MIA STORE] Repairs sincronizadas:', normalizedRepairs.length);
      window.dispatchEvent(new CustomEvent('mia-supabase-synced', { detail: snapshot }));
      setBackendState('online', 'Supabase conectado');
      return snapshot;
    } catch (err) {
      console.error('[MIA STORE] Error sincronizando con Supabase:', err);
      setBackendState('error', 'Error Supabase');
      return null;
    }
  }

  async function createSaleAndDecrementStock(salePayload, cartItems) {
    const client = getClient();
    if (!client) throw new Error('Supabase no inicializado.');
    setBackendState('syncing', 'Registrando venta...');
    try {
      const { data: sale, error: saleError } = await client
        .from('sales')
        .insert(salePayload)
        .select()
        .single();
      if (saleError) throw saleError;

      for (const item of cartItems || []) {
        const nextStock = Math.max(0, Number(item.stock ?? 0) - Number(item.qty ?? 0));
        const updatedAt = new Date().toISOString();

        if (item.code) {
          const { error: stockError } = await client
            .from('products')
            .update({ stock: nextStock, updated_at: updatedAt })
            .eq('code', String(item.code).trim());
          if (stockError) console.error('Error actualizando stock por code:', stockError);
        } else if (item.id) {
          const { error: stockError } = await client
            .from('products')
            .update({ stock: nextStock, updated_at: updatedAt })
            .eq('id', String(item.id));
          if (stockError) console.error('Error actualizando stock por id:', stockError);
        }
      }

      setBackendState('online', 'Supabase conectado');
      return sale;
    } catch (err) {
      setBackendState('error', 'Error Supabase');
      throw err;
    }
  }

  window.MiaStore = {
    TABLES,
    listTable,
    insertRow,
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