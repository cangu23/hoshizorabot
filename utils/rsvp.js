// utils/rsvp.js
// Almacenamiento de confirmaciones de asistencia (RSVP) por mensaje publicado.
// Persiste en data/rsvp.json (configurable via HZ_RSVP_FILE para pruebas).

const fs = require('fs');
const path = require('path');

const DEFAULT_FILE = process.env.HZ_RSVP_FILE || path.join(__dirname, '..', 'data', 'rsvp.json');
const MAX_ENTRIES = 200;
const CHOICES = ['yes', 'maybe', 'no'];

function makeEntry(meta = {}) {
  return {
    guildId: meta.guildId || null,
    channelId: meta.channelId || null,
    title: String(meta.title || 'Anuncio').slice(0, 256),
    createdAt: meta.createdAt || new Date().toISOString(),
    yes: [],
    maybe: [],
    no: []
  };
}

function normalizeEntry(raw) {
  const base = makeEntry(raw);
  for (const key of CHOICES) {
    base[key] = Array.isArray(raw?.[key]) ? [...new Set(raw[key].map(String))] : [];
  }
  return base;
}

function createRsvpStore(filePath = DEFAULT_FILE) {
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
      console.error('[RSVP] Error cargando datos:', err.message);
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
      console.error('[RSVP] Error guardando datos:', err.message);
    }
  }

  function prune(all) {
    const keys = Object.keys(all);
    if (keys.length <= MAX_ENTRIES) return;
    keys
      .sort((a, b) => Date.parse(all[a]?.createdAt || 0) - Date.parse(all[b]?.createdAt || 0))
      .slice(0, keys.length - MAX_ENTRIES)
      .forEach(k => delete all[k]);
  }

  function register(messageId, meta = {}) {
    if (!messageId) throw new Error('messageId requerido');
    const all = load();
    all[messageId] = all[messageId] ? normalizeEntry({ ...all[messageId], ...meta }) : makeEntry(meta);
    prune(all);
    save();
    return all[messageId];
  }

  function get(messageId) {
    const all = load();
    return messageId && all[messageId] ? normalizeEntry(all[messageId]) : null;
  }

  function toggle(messageId, userId, choice, meta = {}) {
    if (!CHOICES.includes(choice)) {
      throw new Error(`Opción RSVP inválida: ${choice}`);
    }
    const all = load();
    const uid = String(userId);
    const entry = all[messageId] ? normalizeEntry(all[messageId]) : makeEntry(meta);
    if (!entry.title && meta.title) entry.title = String(meta.title).slice(0, 256);

    const alreadyInChoice = entry[choice].includes(uid);
    let hadOther = false;
    for (const c of CHOICES) {
      const idx = entry[c].indexOf(uid);
      if (idx !== -1) {
        if (c !== choice) hadOther = true;
        entry[c].splice(idx, 1);
      }
    }

    let status;
    if (alreadyInChoice) {
      status = 'removed';
    } else {
      entry[choice].push(uid);
      status = hadOther ? 'moved' : 'added';
    }

    all[messageId] = entry;
    prune(all);
    save();
    return { entry, status };
  }

  return { register, get, toggle, filePath };
}

const defaultStore = createRsvpStore();

module.exports = {
  CHOICES,
  MAX_ENTRIES,
  createRsvpStore,
  registerRsvp: (messageId, meta) => defaultStore.register(messageId, meta),
  getRsvp: messageId => defaultStore.get(messageId),
  toggleRsvp: (messageId, userId, choice, meta) => defaultStore.toggle(messageId, userId, choice, meta)
};
