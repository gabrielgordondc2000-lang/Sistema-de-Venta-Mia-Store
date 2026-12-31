
(function () {
  'use strict';

  const config = {
    url: 'https://oiipgtdezmwkcsdtvzfm.supabase.co',
    anonKey: 'sb_publishable_5xIt388LL9Cb1fandhKbPw_XnJ-uunf',
    // La siembra inicial se gestiona vía SQL (Opción 1) para evitar duplicados desde el cliente.
    seedFromClient: false
  };

  window.MIA_SUPABASE_CONFIG = config;
  window.safeStorage?.setJSON('ms_supabase_config_meta', {
    url: config.url,
    seedFromClient: config.seedFromClient
  });
})();

