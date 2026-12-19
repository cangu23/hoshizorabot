// utils/settings.js
// Configuración en vivo por servidor para Hoshizora Maid.
// Se edita desde Discord con /config y se guarda en data/settings.json.
// Todo valor en null significa "usar el valor por defecto de config.js / .env".

const fs = require('fs');
const path = require('path');

const DEFAULT_FILE = process.env.HZ_SETTINGS_FILE || path.join(__dirname, '..', 'data', 'settings.json');

const FEATURES = {
  panel: { label: '📢 Panel /hz', description: 'Panel interactivo de anuncios' },
  quickAnnounce: { label: '⚡ /anuncio', description: 'Publicación rápida en 1 paso' },
  scheduling: { label: '⏰ Programación', description: 'Programar anuncios para más tarde' },
  contextMenus: { label: '🖱️ Menús contextuales', description: 'Publicar como anuncio / Editar anuncio' },
  agentWorker: { label: '🤖 Órdenes de Christend', description: 'Anuncios ordenados por Christend (CHRISTEND-AGENT)' }
};

const MAX_STAFF_ROLES = 20;

function getDefaultSettings() {
  return {
    announcementChannel: null,
    commandChannel: null,
    staffRoles: [],
    defaultMention: '@everyone',
    defaultStyle: null,
    footerText: null,
    tzOffset: null,
    defaultReactions: [],
    autoCrosspost: true,
    features: Object.fromEntries(Object.keys(FEATURES).map(k => [k, true]))
  };
}

function normalize(raw) {
  const base = getDefaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw };
  out.staffRoles = Array.isArray(raw.staffRoles)
    ? [...new Set(raw.staffRoles.map(String))].slice(0, MAX_STAFF_ROLES)
    : [];
  out.features = { ...base.features };
  if (raw.features && typeof raw.features === 'object') {
    for (const key of Object.keys(FEATURES)) {
      if (typeof raw.features[key] === 'boolean') out.features[key] = raw.features[key];
    }
  }
  if (out.tzOffset !== null) {
    const n = Number(out.tzOffset);
    out.tzOffset = Number.isFinite(n) && n >= -12 && n <= 14 ? n : null;
  }
  out.defaultReactions = Array.isArray(raw.defaultReactions)
    ? [...new Set(raw.defaultReactions.map(String).map(s => s.trim()).filter(Boolean))].slice(0, 5)
    : [];
  out.autoCrosspost = typeof raw.autoCrosspost === 'boolean' ? raw.autoCrosspost : true;
  return out;
}

function createSettingsStore(filePath = DEFAULT_FILE) {
  let cache = null;

  function load() {
    if (cache) return cache;
    cache = {};
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') cache = parsed;
      }
    } catch (err) {
      console.error('[Settings] Error cargando configuración:', err.message);
      cache = {};
    }
    return cache;
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (err) {
      console.error('[Settings] Error guardando configuración:', err.message);
    }
  }

  function get(guildId) {
    const all = load();
    return normalize(guildId ? all[guildId] : null);
  }

  function update(guildId, patch = {}) {
    if (!guildId) throw new Error('guildId requerido para guardar configuración');
    const all = load();
    const current = normalize(all[guildId]);
    const next = { ...current, ...patch };
    if (patch.features) next.features = { ...current.features, ...patch.features };
    all[guildId] = normalize(next);
    save();
    return all[guildId];
  }

  function reset(guildId) {
    const all = load();
    delete all[guildId];
    save();
    return getDefaultSettings();
  }

  function isEnabled(guildId, feature) {
    return get(guildId).features[feature] !== false;
  }

  return { get, update, reset, isEnabled, filePath };
}

const defaultStore = createSettingsStore();

module.exports = {
  FEATURES,
  MAX_STAFF_ROLES,
  getDefaultSettings,
  createSettingsStore,
  getGuildSettings: guildId => defaultStore.get(guildId),
  updateGuildSettings: (guildId, patch) => defaultStore.update(guildId, patch),
  resetGuildSettings: guildId => defaultStore.reset(guildId),
  isFeatureEnabled: (guildId, feature) => defaultStore.isEnabled(guildId, feature)
};
