(function () {
  'use strict';

  let applyingRemoteSnapshot = false;
  let savingConfig = false;

  function hasClient() {
    return Boolean(window.MiaSupabase && window.MiaStore);
  }

  function isDbId(id) {
    if (id === undefined || id === null) return false;
    const str = String(id).trim();
    if (!str) return false;
    return str.length <= 128;
  }

  function withDbId(payload, id) {
    if (!isDbId(id)) return payload;
    return { id: String(id).trim(), ...payload };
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
      igvPercent: Number(row.igv_percent ?? window.config?.igv ?? 18),
      total: Number(row.total || 0),
      received: Number(row.cash_received ?? row.total ?? 0),
      change: Number(row.change_amount || 0),
      status: row.status || 'EMITIDA'
    };
  }

  function mapPurchaseFromDb(row) {
    const qty = Number(row.qty || 0);
    const cost = Number(row.cost || 0);
    return {
      id: row.id,
      date: row.created_at || row.date || new Date().toISOString(),
      qty,
      cost,
      total: Number(row.total ?? qty * cost),
      productId: row.product_id ?? '',
      productName: row.product_name || '',
      supplierId: row.supplier_id ?? '',
      supplierName: row.supplier_name || ''
    };
  }

  window.addEventListener('mia-supabase-synced', (ev) => {
    const snap = ev.detail;
    if (!snap) return;

    applyingRemoteSnapshot = true;
    try {
      if (Array.isArray(snap.categories) && snap.categories.length) {
        window.categories = snap.categories.map((c) => c.name);
      }
      if (Array.isArray(snap.products) && snap.products.length) {
        window.products = snap.products.map(mapProductFromDb);
      }
      if (Array.isArray(snap.clients) && snap.clients.length) {
        window.clients = snap.clients.map(mapClientFromDb);
      }
      if (Array.isArray(snap.sales)) {
        window.sales = snap.sales.map(mapSaleFromDb);
      }
      if (Array.isArray(snap.purchases) && typeof window.extra === 'object' && window.extra) {
        window.extra.purchases = snap.purchases.map(mapPurchaseFromDb);
      }
      if (snap.config && Object.keys(snap.config).length) {
        window.config = { ...(window.config || {}), ...snap.config };
      }

      if (typeof saveData === 'function') saveData();
      if (typeof saveExtra === 'function') saveExtra();
      if (typeof applyConfigUI === 'function') applyConfigUI();
      if (typeof renderPOS === 'function') renderPOS();
      if (typeof renderInventory === 'function') renderInventory();
      if (typeof renderClients === 'function') renderClients();
      if (typeof renderReports === 'function') renderReports();
      if (typeof renderPurchases === 'function') renderPurchases();
      if (typeof renderDashboard === 'function') renderDashboard();
    } finally {
      applyingRemoteSnapshot = false;
    }
  });

  window.MiaStoreBridge = {
    isApplyingRemote() {
      return applyingRemoteSnapshot;
    },
    async saveConfig(cfg) {
      if (applyingRemoteSnapshot || savingConfig || !hasClient() || !cfg) return;
      savingConfig = true;
      try {
        await window.MiaStore.saveConfig(cfg);
      } finally {
        savingConfig = false;
      }
    },
    async saveCategory(name) {
      if (applyingRemoteSnapshot || !hasClient() || !name) return;
      await window.MiaStore.upsertRow('categories', { name }, 'name');
    },
    async renameCategory(oldName, newName) {
      if (applyingRemoteSnapshot || !hasClient() || !oldName || !newName) return;
      const rows = await window.MiaStore.listTable('categories', 'name', true).catch(() => []);
      const existing = rows.find((r) => String(r.name).toLowerCase() === String(oldName).toLowerCase());
      if (existing && isDbId(existing.id)) {
        await window.MiaStore.upsertRow('categories', { id: existing.id, name: newName });
      } else {
        await window.MiaStore.upsertRow('categories', { name: newName }, 'name');
      }
    },
    async deleteCategory(name) {
      if (applyingRemoteSnapshot || !hasClient() || !name) return;
      const rows = await window.MiaStore.listTable('categories', 'name', true).catch(() => []);
      const existing = rows.find((r) => String(r.name).toLowerCase() === String(name).toLowerCase());
      if (existing && isDbId(existing.id)) {
        await window.MiaStore.deleteRow('categories', existing.id);
      }
    },
    async saveProduct(p) {
      if (applyingRemoteSnapshot || !hasClient() || !p) return;
      const payload = withDbId(
        {
          code: p.code,
          name: p.name,
          category: p.cat,
          cost: p.cost,
          price: p.price,
          stock: p.stock,
          photo: p.photo || '',
          updated_at: new Date().toISOString()
        },
        p.id
      );
      await window.MiaStore.upsertRow('products', payload, isDbId(p.id) ? 'id' : 'code');
    },
    async deleteProduct(id) {
      if (applyingRemoteSnapshot || !hasClient() || !isDbId(id)) return;
      await window.MiaStore.deleteRow('products', id);
    },
    async saveClient(c) {
      if (applyingRemoteSnapshot || !hasClient() || !c) return;
      const payload = withDbId(
        {
          doc_type: c.docType,
          doc_num: c.docNum,
          name: c.name,
          address: c.address || '',
          phone: c.phone || ''
        },
        c.id
      );
      await window.MiaStore.upsertRow('clients', payload, isDbId(c.id) ? 'id' : null);
    },
    async deleteClient(id) {
      if (applyingRemoteSnapshot || !hasClient() || !isDbId(id)) return;
      await window.MiaStore.deleteRow('clients', id);
    },
    async saveSale(sale) {
      if (applyingRemoteSnapshot || !hasClient() || !sale) return;
      const payload = withDbId(
        {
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
          items: sale.items || [],
          status: sale.status || 'EMITIDA'
        },
        sale.id
      );
      await window.MiaStore.upsertRow('sales', payload, isDbId(sale.id) ? 'id' : 'doc_number');
    },
    async saveTask(task) {
      if (applyingRemoteSnapshot || !hasClient() || !task) return;
      await window.MiaStore.upsertRow('dashboard_tasks', withDbId(task, task.id));
    },
    async deleteTask(id) {
      if (applyingRemoteSnapshot || !hasClient() || !isDbId(id)) return;
      await window.MiaStore.deleteRow('dashboard_tasks', id);
    },
    async saveRepair(repair) {
      if (applyingRemoteSnapshot || !hasClient() || !repair) return;
      const cleanId = String(repair.id ?? '').trim();
      const resolvedClient = String(repair.client ?? repair.client_name ?? '').trim();
      const payload = {
        ...repair,
        ...(cleanId ? { id: cleanId } : {}),
        client: resolvedClient,
        client_name: resolvedClient
      };
      if (typeof window.MiaStore.upsertRow === 'function') {
        await window.MiaStore.upsertRow('repairs', payload, 'id');
      } else {
        await window.MiaStore.insertRow('repairs', payload);
      }
    },
    async deleteRepair(id) {
      if (applyingRemoteSnapshot || !hasClient() || !isDbId(id)) return;
      await window.MiaStore.deleteRow('repairs', String(id).trim());
    },
    async saveSupplier(supplier) {
      if (applyingRemoteSnapshot || !hasClient() || !supplier) return;
      await window.MiaStore.upsertRow('suppliers', withDbId(supplier, supplier.id));
    },
    async deleteSupplier(id) {
      if (applyingRemoteSnapshot || !hasClient() || !isDbId(id)) return;
      await window.MiaStore.deleteRow('suppliers', id);
    },
    async savePurchase(purchase) {
      if (applyingRemoteSnapshot || !hasClient() || !purchase) return;
      const cleanId = purchase.id !== undefined && purchase.id !== null ? String(purchase.id).trim() : '';
      const qty = Number(purchase.qty || 0);
      const cost = Number(purchase.cost || 0);

      const prodList = Array.isArray(window.products) ? window.products : [];
      const matchedProd = prodList.find(
        (p) =>
          String(p.id) === String(purchase.productId) ||
          (purchase.productCode && String(p.code) === String(purchase.productCode)) ||
          (purchase.productName && String(p.name).trim() === String(purchase.productName).trim())
      );
      const resolvedProductId = matchedProd?.id ?? (purchase.productId != null ? String(purchase.productId) : null);

      const payload = {
        ...(cleanId ? { id: cleanId } : {}),
        product_id: resolvedProductId ? String(resolvedProductId) : null,
        product_name: matchedProd?.name || purchase.productName || '',
        supplier_id: purchase.supplierId !== undefined && purchase.supplierId !== null ? String(purchase.supplierId) : null,
        supplier_name: purchase.supplierName || '',
        qty,
        cost,
        total: Number(purchase.total ?? qty * cost),
        created_at: purchase.date || new Date().toISOString()
      };
      await window.MiaStore.upsertRow('purchases', payload, 'id');
    },
    async saveCashSession(session) {
      if (applyingRemoteSnapshot || !hasClient() || !session) return;
      await window.MiaStore.upsertRow('cash_sessions', withDbId(session, session.id));
    },
    async saveCashMovement(movement) {
      if (applyingRemoteSnapshot || !hasClient() || !movement) return;
      await window.MiaStore.upsertRow('cash_movements', withDbId(movement, movement.id));
    }
  };
})();
