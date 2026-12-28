(function () {
  window.MIA_SUPABASE_CONFIG = {
    url: 'https://oiipgtdezmwkcsdtvzfm.supabase.co',
    anonKey: 'sb_publishable_5xIt388LL9Cb1fandhKbPw_XnJ-uunf'
  };
})();
(function () {
  const form = document.getElementById("user-form");
  const listEl = document.getElementById("user-list");
  const msgEl = document.getElementById("user-form-msg");
  const activeEl = document.getElementById("active-user");

  function setUserMsg(text, isError = false) {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.style.color = isError ? "var(--danger, #dc2626)" : "var(--text-muted, #4b5563)";
  }

  async function renderProfiles() {
    if (!window.supabaseClient) return;
    const { data: sessionData } = await window.supabaseClient.auth.getSession();
    const currentUser = sessionData?.session?.user;

    const { data: profiles, error } = await window.supabaseClient
      .from("profiles")
      .select("id, email, name, role, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      if (listEl) listEl.innerHTML = `<p class="field-help">${error.message}</p>`;
      return;
    }

    const me = profiles?.find((p) => p.id === currentUser?.id);
    const isAdmin = me?.role === "admin";

    if (activeEl) {
      activeEl.textContent = me
        ? `Sesión activa: ${me.name} (${me.email}) · ${me.role === "admin" ? "Administrador" : "Vendedor"}`
        : "Sin sesión activa";
    }

    if (form) {
      form.querySelectorAll("input, select, button").forEach((el) => {
        el.disabled = !isAdmin;
      });
      if (!isAdmin) {
        setUserMsg("Solo un administrador puede crear o editar perfiles.", true);
      } else {
        setUserMsg("");
      }
    }

    if (!listEl) return;
    listEl.innerHTML = (profiles || [])
      .map(
        (p) => `
        <div class="addon-row" style="display:flex;gap:0.5rem;align-items:center;justify-content:space-between;flex-wrap:wrap;">
          <div>
            <strong>${p.name}</strong>
            <small>${p.email}</small>
          </div>
          <div style="display:flex;gap:0.4rem;align-items:center;">
            <select data-role-id="${p.id}" ${!isAdmin || p.id === currentUser?.id ? "disabled" : ""}>
              <option value="vendedor" ${p.role === "vendedor" ? "selected" : ""}>Vendedor</option>
              <option value="admin" ${p.role === "admin" ? "selected" : ""}>Administrador</option>
            </select>
            ${
              isAdmin && p.id !== currentUser?.id
                ? `<button type="button" class="btn btn-danger btn-sm" data-delete-profile="${p.id}">Quitar perfil</button>`
                : ""
            }
          </div>
        </div>
      `
      )
      .join("");
  }

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!window.supabaseClient) return;
    const fd = new FormData(form);
    const payload = {
      name: String(fd.get("name") || "").trim(),
      email: String(fd.get("email") || "").trim().toLowerCase(),
      password: String(fd.get("password") || ""),
      role: fd.get("role") === "admin" ? "admin" : "vendedor",
    };

    setUserMsg("Creando usuario en Supabase...");
    const { data, error } = await window.supabaseClient.functions.invoke("admin-create-user", {
      body: payload,
    });

    if (error || data?.error) {
      setUserMsg(data?.error || error?.message || "No se pudo crear el perfil", true);
      return;
    }

    form.reset();
    setUserMsg(`Perfil creado para ${payload.email}.`);
    await renderProfiles();
  });

  listEl?.addEventListener("change", async (e) => {
    const sel = e.target.closest("select[data-role-id]");
    if (!sel || !window.supabaseClient) return;
    const id = sel.getAttribute("data-role-id");
    const role = sel.value;
    const { error } = await window.supabaseClient.from("profiles").update({ role }).eq("id", id);
    if (error) {
      setUserMsg(error.message, true);
      await renderProfiles();
    } else {
      setUserMsg("Rol actualizado.");
    }
  });

  listEl?.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-delete-profile]");
    if (!btn || !window.supabaseClient) return;
    const id = btn.getAttribute("data-delete-profile");
    const { error } = await window.supabaseClient.from("profiles").delete().eq("id", id);
    if (error) setUserMsg(error.message, true);
    else {
      setUserMsg("Perfil eliminado de public.profiles.");
      await renderProfiles();
    }
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest('button[data-tab="seguridad"]')) {
      renderProfiles();
    }
  });

  window.supabaseClient?.auth.onAuthStateChange(() => {
    renderProfiles();
  });
})();