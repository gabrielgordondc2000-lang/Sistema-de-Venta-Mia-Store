(function () {
  'use strict';

  function hasClient() {
    return Boolean(window.MiaSupabase && window.MiaStore);
  }

  function mapProductFromDb(row) {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      cat: row.category || 'Otros',
      cost: Number(row.cost || 0),
      price: Number(row.price || 0),
      stock: Number(row.stock || 0),
      photo: row.photo || ''
    };
  }

  function mapClientFromDb(row) {
    return {
      id: row.id,
      docType: row.doc_type || 'DNI',
      docNum: row.doc_num || '',
      name: row.name || '',
      address: row.address || '',
      phone: row.phone || ''
    };
  }

  function mapSaleFromDb(row) {
    return {
      id: row.id,
      number: row.doc_number,
      docType: row.doc_type,
      payment: row.payment_method || 'Efectivo',
      date: row.created_at || new Date().toISOString(),
      client: {
        docType: row.doc_type === 'FACTURA' ? 'RUC' : 'DNI',
        docNum: row.client_doc || '',
        name: row.client_name || 'Cliente Varios',
        address: row.client_address || '',
        phone: ''
      },
      items: Array.isArray(row.items) ? row.items : [],
      subtotal: Number(row.subtotal || 0),
      igv: Number(row.igv || 0),
      total: Number(row.total || 0),
      received: Number(row.cash_received ?? row.total ?? 0),
      change: Number(row.change_amount || 0),
      status: row.status || 'EMITIDA'
    };
  }

  window.addEventListener('mia-supabase-synced', (ev) => {
    const snap = ev.detail;
    if (!snap) return;

    if (Array.isArray(snap.categories) && snap.categories.length) {
      window.categories = snap.categories.map((c) => c.name);
    }
    if (Array.isArray(snap.products)) {
      window.products = snap.products.map(mapProductFromDb);
    }
    if (Array.isArray(snap.clients)) {
      const mapped = snap.clients.map(mapClientFromDb);
      if (mapped.length) window.clients = mapped;
    }
    if (Array.isArray(snap.sales)) {
      window.sales = snap.sales.map(mapSaleFromDb);
    }
    if (snap.config && Object.keys(snap.config).length) {
      window.config = { ...window.config, ...snap.config };
    }

    if (typeof saveData === 'function') saveData();
    if (typeof applyConfigUI === 'function') applyConfigUI();
    if (typeof renderPOS === 'function') renderPOS();
    if (typeof renderInventory === 'function') renderInventory();
    if (typeof renderClients === 'function') renderClients();
    if (typeof renderReports === 'function') renderReports();
    if (typeof renderDashboard === 'function') renderDashboard();
  });

  const origSaveClient = window.saveClient;
  if (typeof origSaveClient === 'function') {
    window.saveClient = async function () {
      const prevLen = Array.isArray(window.clients) ? window.clients.length : 0;
      origSaveClient.apply(this, arguments);
      if (!hasClient() || !Array.isArray(window.clients) || window.clients.length <= prevLen) return;
      const c = window.clients[window.clients.length - 1];
      try {
        await window.MiaStore.upsertRow('clients', {
          doc_type: c.docType,
          doc_num: c.docNum,
          name: c.name,
          address: c.address || '',
          phone: c.phone || ''
        });
        await window.MiaStore.syncAllFromSupabase();
      } catch (e) {
        console.error('[MiaStoreBridge] saveClient:', e);
      }
    };
  }

  const origDeleteClient = window.deleteClient;
  if (typeof origDeleteClient === 'function') {
    window.deleteClient = async function (id) {
      await origDeleteClient.apply(this, arguments);
      if (!hasClient()) return;
      try {
        await window.MiaStore.deleteRow('clients', id);
        await window.MiaStore.syncAllFromSupabase();
      } catch (e) {
        console.error('[MiaStoreBridge] deleteClient:', e);
      }
    };
  }

  const origSaveProductModal = window.saveProductModal;
  if (typeof origSaveProductModal === 'function') {
    window.saveProductModal = async function () {
      const id = Number(document.getElementById('prod-id')?.value);
      origSaveProductModal.apply(this, arguments);
      if (!hasClient()) return;
      const p = (window.products || []).find((x) => Number(x.id) === id);
      if (!p) return;
      try {
        await window.MiaStore.upsertRow('products', {
          code: p.code,
          name: p.name,
          category: p.cat,
          cost: p.cost,
          price: p.price,
          stock: p.stock,
          photo: p.photo || '',
          updated_at: new Date().toISOString()
        });
      } catch (e) {
        console.error('[MiaStoreBridge] saveProductModal:', e);
      }
    };
  }

  const origSaveConfig = window.saveConfig;
  if (typeof origSaveConfig === 'function') {
    window.saveConfig = async function () {
      origSaveConfig.apply(this, arguments);
      if (!hasClient()) return;
      try {
        await window.MiaStore.saveConfig(window.config);
      } catch (e) {
        console.error('[MiaStoreBridge] saveConfig:', e);
      }
    };
  }

  window.MiaStoreBridge = {
    async saveProduct(p) {
      if (!hasClient() || !p) return;
      await window.MiaStore.upsertRow('products', {
        code: p.code,
        name: p.name,
        category: p.cat,
        cost: p.cost,
        price: p.price,
        stock: p.stock,
        photo: p.photo || '',
        updated_at: new Date().toISOString()
      });
    },
    async deleteProduct(id) {
      if (!hasClient()) return;
      await window.MiaStore.deleteRow('products', id);
    },
    async saveSale(sale) {
      if (!hasClient() || !sale) return;
      await window.MiaStore.upsertRow('sales', {
        doc_type: sale.docType,
        doc_number: sale.number,
        payment_method: sale.payment || 'Efectivo',
        client_doc: sale.client?.docNum || '',
        client_name: sale.client?.name || 'Cliente Varios',
        client_address: sale.client?.address || '',
        subtotal: sale.subtotal,
        igv: sale.igv,
        total: sale.total,
        cash_received: sale.received ?? sale.total,
        change_amount: sale.change ?? 0,
        items: sale.items || []
      });
    }
  };
})();