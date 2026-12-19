// utils/templates.js
// Plantillas personalizadas por servidor para Hoshizora Maid.
// Se gestionan desde Discord con /plantillas o el botón Guardar Plantilla de /hz.

const fs = require('fs');
const path = require('path');

const DEFAULT_FILE = process.env.HZ_TEMPLATES_FILE || path.join(__dirname, '..', 'data', 'templates.json');
const MAX_TEMPLATES_PER_GUILD = 15;

function slugifyTemplateName(name) {
  return String(name || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
}

function sanitizeTemplate(slug, name, data = {}) {
  const fields = Array.isArray(data.fields)
    ? data.fields
        .filter(f => f && f.name && f.value)
        .slice(0, 10)
        .map(f => ({
          name: String(f.name).slice(0, 256),
          value: String(f.value).slice(0, 1024),
          inline: f.inline !== false
        }))
    : [];

  const buttons = Array.isArray(data.buttons)
    ? data.buttons
        .filter(b => b && b.label && b.url)
        .slice(0, 3)
        .map(b => ({ label: String(b.label).slice(0, 80), url: String(b.url).trim() }))
    : [];

  const reactions = Array.isArray(data.reactions)
    ? [...new Set(data.reactions.map(String).map(s => s.trim()).filter(Boolean))].slice(0, 5)
    : [];

  return {
    slug,
    name: String(name || slug).trim().slice(0, 60),
    title: String(data.title || '').slice(0, 256),
    description: String(data.description || '').slice(0, 4000),
    type: ['promotional', 'event', 'news', 'special'].includes(data.type) ? data.type : 'promotional',
    color: data.color && /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : '#8B5CF6',
    themeName: data.themeName ? String(data.themeName).slice(0, 60) : '✦ Violeta Estelar',
    footer: data.footer ? String(data.footer).trim().slice(0, 2048) : null,
    fields,
    buttons,
    reactions,
    rsvpEnabled: Boolean(data.rsvpEnabled),
    threadName: data.threadName ? String(data.threadName).trim().slice(0, 100) : null,
    updatedBy: data.updatedBy || null,
    updatedAt: new Date().toISOString()
  };
}

function createTemplateStore(filePath = DEFAULT_FILE) {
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
      console.error('[Templates] Error cargando plantillas:', err.message);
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
      console.error('[Templates] Error guardando plantillas:', err.message);
    }
  }

  function list(guildId) {
    if (!guildId) return [];
    const bucket = load()[guildId];
    if (!bucket || typeof bucket !== 'object') return [];
    return Object.values(bucket).sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  }

  function get(guildId, nameOrSlug) {
    if (!guildId || !nameOrSlug) return null;
    const bucket = load()[guildId];
    if (!bucket || typeof bucket !== 'object') return null;
    const slug = slugifyTemplateName(nameOrSlug);
    if (slug && bucket[slug]) return bucket[slug];
    const target = String(nameOrSlug).trim().toLowerCase();
    return Object.values(bucket).find(t => String(t.name).toLowerCase() === target) || null;
  }

  function saveTemplate(guildId, name, data = {}) {
    if (!guildId) return { ok: false, error: 'guildId requerido.' };
    const slug = slugifyTemplateName(name);
    if (!slug) {
      return { ok: false, error: 'El nombre debe incluir letras o números.' };
    }
    if (!data.title || !data.description) {
      return { ok: false, error: 'La plantilla necesita título y mensaje.' };
    }
    const all = load();
    if (!all[guildId] || typeof all[guildId] !== 'object') all[guildId] = {};
    const existed = Boolean(all[guildId][slug]);
    if (!existed && Object.keys(all[guildId]).length >= MAX_TEMPLATES_PER_GUILD) {
      return { ok: false, error: `Máximo ${MAX_TEMPLATES_PER_GUILD} plantillas personalizadas por servidor.` };
    }
    const template = sanitizeTemplate(slug, name, data);
    all[guildId][slug] = template;
    save();
    return { ok: true, template, updated: existed };
  }

  function remove(guildId, nameOrSlug) {
    if (!guildId || !nameOrSlug) return null;
    const all = load();
    const bucket = all[guildId];
    if (!bucket || typeof bucket !== 'object') return null;
    const found = get(guildId, nameOrSlug);
    if (!found) return null;
    delete bucket[found.slug];
    if (Object.keys(bucket).length === 0) delete all[guildId];
    save();
    return found;
  }

  return { list, get, save: saveTemplate, remove, filePath };
}

const defaultStore = createTemplateStore();

module.exports = {
  MAX_TEMPLATES_PER_GUILD,
  slugifyTemplateName,
  createTemplateStore,
  listGuildTemplates: guildId => defaultStore.list(guildId),
  getGuildTemplate: (guildId, nameOrSlug) => defaultStore.get(guildId, nameOrSlug),
  saveGuildTemplate: (guildId, name, data) => defaultStore.save(guildId, name, data),
  deleteGuildTemplate: (guildId, nameOrSlug) => defaultStore.remove(guildId, nameOrSlug)
};
