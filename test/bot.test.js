const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Aísla la configuración en vivo de los tests (nunca toca data/settings.json real)
const TEST_SETTINGS_FILE = path.join(os.tmpdir(), `hz-settings-test-${process.pid}-${Date.now()}.json`);
process.env.HZ_SETTINGS_FILE = TEST_SETTINGS_FILE;
process.on('exit', () => {
  try { fs.unlinkSync(TEST_SETTINGS_FILE); } catch {}
});

const {
  buildContentModal,
  buildFieldsModal,
  buildEditMessageModal,
  buildDashboardComponents,
  buildEmbed,
  getDefaultState,
  canUseAnnouncements
} = require('../index');
const embedBuilder = require('../utils/embedBuilder');
const {
  isValidHttpUrl,
  parseToDiscordTimestamp,
  parseScheduleTime,
  autoFormatMarkdown,
  parseUrlOrButton
} = require('../utils/formatting');
const scheduler = require('../utils/scheduler');
const { commands } = require('../deploy-commands');

test('Discord modals never exceed 5 ActionRows', () => {
  const state = {
    ...getDefaultState(),
    title: 'A'.repeat(300),
    description: 'B'.repeat(4200),
    image: 'https://example.com/img.png',
    thumbnail: 'https://example.com/thumb.png',
    footer: 'F'.repeat(2100),
    url: 'https://gremioestelar.com',
    buttonText: 'Ir al Gremio',
    buttonUrl: 'https://gremioestelar.com',
    fields: [
      { name: 'Fecha', value: 'Hoy' },
      { name: 'Lugar', value: 'Voz' }
    ]
  };

  const cModal = buildContentModal(state).toJSON();
  assert.equal(cModal.components.length, 5);

  const fModal = buildFieldsModal(state).toJSON();
  assert.equal(fModal.components.length, 5);

  const eModal = buildEditMessageModal('123', '456', {
    title: 'Hola',
    description: 'Mundo',
    image: { url: 'https://example.com/1.png' },
    thumbnail: { url: 'https://example.com/2.png' },
    footer: { text: 'Pie' }
  }).toJSON();
  assert.equal(eModal.components.length, 5);
});

test('Dashboard components stay simplified to 4 ActionRows', () => {
  const state = getDefaultState();
  const rows = buildDashboardComponents(state, 'es', null);
  assert.equal(rows.length, 4);
  const channelRow = rows[0].toJSON();
  assert.equal(channelRow.components[0].type, 8); // ChannelSelect
  const mentionRow = rows[1].toJSON();
  assert.equal(mentionRow.components[0].custom_id, 'db_mention');
  const styleRow = rows[2].toJSON();
  assert.equal(styleRow.components[0].type, 3); // StringSelect
  assert.equal(styleRow.components[0].custom_id, 'db_style');
  const buttonRow = rows[3].toJSON();
  assert.equal(buttonRow.components.length, 5);
});

test('EmbedBuilder handles null footer and oversized content safely', () => {
  const e = embedBuilder.createAnnouncement({
    title: 'T'.repeat(300),
    description: 'D'.repeat(4200),
    footer: null,
    image: 'not-a-url',
    thumbnail: 'https://example.com/logo.png',
    fields: [{ name: 'N'.repeat(300), value: 'V'.repeat(1100) }]
  }).toJSON();

  assert.equal(e.title.length, 256);
  assert.equal(e.description.length, 4096);
  assert.equal(typeof e.footer.text, 'string');
  assert.ok(e.footer.text.length > 0);
  assert.equal(e.image, undefined);
  assert.equal(e.thumbnail.url, 'https://example.com/logo.png');
  assert.equal(e.fields[0].name.length, 256);
  assert.equal(e.fields[0].value.length, 1024);

  const promo = buildEmbed({ ...getDefaultState(), title: 'Ok', description: 'Body', type: 'promotional' }).toJSON();
  assert.ok(promo.author.name.includes('PROMOCIÓN'));
});

test('Link button row only builds for valid button text + URL', () => {
  assert.equal(embedBuilder.buildLinkButtonRow({ buttonText: 'Click', buttonUrl: 'invalid' }), null);
  const row = embedBuilder.buildLinkButtonRow({ buttonText: 'Ir a la web', buttonUrl: 'https://gremioestelar.com' }).toJSON();
  assert.equal(row.components[0].style, 5); // Link button
  assert.equal(row.components[0].url, 'https://gremioestelar.com');
});

test('Formatting: timestamps respect UTC-5 offset and autoFormat avoids double bold', () => {
  // 2026-12-05 20:00 UTC-5 == 2026-12-06 01:00:00 UTC -> 1796518800
  const ts = parseToDiscordTimestamp('05/12/2026 20:00', -5);
  assert.equal(ts, '<t:1796518800:F> • <t:1796518800:R>');

  const formatted = autoFormatMarkdown('Atención: **Fecha** mañana en Lugar principal');
  assert.equal(formatted, '**Atención**: **Fecha** mañana en **Lugar** principal');

  assert.equal(isValidHttpUrl('https://gremioestelar.com'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);

  const btnOnlyUrl = parseUrlOrButton('https://gremioestelar.com');
  assert.equal(btnOnlyUrl.url, 'https://gremioestelar.com');
  assert.equal(btnOnlyUrl.buttonUrl, null);

  const btnWithLabel = parseUrlOrButton('☕ Entrar | https://gremioestelar.com');
  assert.equal(btnWithLabel.buttonText, '☕ Entrar');
  assert.equal(btnWithLabel.buttonUrl, 'https://gremioestelar.com');
});

test('Schedule time parser handles relative delays, dates, and rejections', () => {
  const now = Date.UTC(2026, 11, 3, 1, 0, 0); // 2026-12-02 20:00 UTC-5
  const r1 = parseScheduleTime('15m', now, -5);
  assert.equal(r1.ok, true);
  assert.equal(r1.runAtMs, now + 15 * 60 * 1000);

  const r2 = parseScheduleTime('1h30m', now, -5);
  assert.equal(r2.ok, true);
  assert.equal(r2.runAtMs, now + 90 * 60 * 1000);

  const r3 = parseScheduleTime('21:00', now, -5);
  assert.equal(r3.ok, true);
  assert.equal(r3.runAtMs, now + 60 * 60 * 1000);

  const rBad = parseScheduleTime('5s', now, -5);
  assert.equal(rBad.ok, false);

  const rPast = parseScheduleTime('01/01/2020 12:00', now, -5);
  assert.equal(rPast.ok, false);
});

test('Scheduler persists and executes due jobs', async () => {
  const tmpFile = path.join(os.tmpdir(), `hz-test-sch-${Date.now()}.json`);
  try {
    scheduler.loadScheduled(tmpFile);
    const job = scheduler.addScheduled({
      guildId: 'g1',
      channelId: 'c1',
      authorId: 'u1',
      runAtMs: 1000,
      state: { title: 'Test' }
    }, tmpFile);
    assert.equal(scheduler.listScheduled('g1').length, 1);

    let executed = null;
    const count = await scheduler.processDueJobs(async (j) => {
      executed = j.id;
    }, 2000, tmpFile);

    assert.equal(count, 1);
    assert.equal(executed, job.id);
    assert.equal(scheduler.listScheduled('g1').length, 0);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

function assertOptionsOrdering(options, ctx) {
  if (!Array.isArray(options)) return;
  let seenOptional = false;
  for (const opt of options) {
    if (opt.required) {
      assert.equal(seenOptional, false, `Required option ${opt.name} in ${ctx} came after optional`);
    } else if (opt.type !== 1 && opt.type !== 2) {
      seenOptional = true;
    }
    if (Array.isArray(opt.options)) {
      assertOptionsOrdering(opt.options, `${ctx} ${opt.name}`);
    }
  }
}

test('Slash commands schema places required options before optional options', () => {
  const names = commands.map(c => c.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(!names.includes('instagram'));
  assert.ok(names.includes('hz'));
  assert.ok(names.includes('anuncio'));
  assert.ok(names.includes('anuncios-programados'));

  for (const cmd of commands) {
    assertOptionsOrdering(cmd.options, `/${cmd.name}`);
  }
});

// ───────────── Configuración en vivo (/config) ─────────────

const { createSettingsStore, updateGuildSettings, resetGuildSettings, FEATURES } = require('../utils/settings');
const { buildConfigView, handleConfigInteraction } = require('../modules/configCommand');
const { PermissionsBitField, PermissionFlagsBits } = require('discord.js');

test('Settings store: defaults, partial updates, validation, persistence and reset', () => {
  const file = path.join(os.tmpdir(), `hz-store-${Date.now()}.json`);
  try {
    const store = createSettingsStore(file);
    const def = store.get('g1');
    assert.equal(def.announcementChannel, null);
    assert.equal(def.defaultMention, '@everyone');
    assert.deepEqual(Object.keys(def.features).sort(), Object.keys(FEATURES).sort());
    assert.ok(Object.values(def.features).every(v => v === true));

    store.update('g1', { features: { scheduling: false }, tzOffset: 99, staffRoles: ['1', '1', '2'] });
    const s = store.get('g1');
    assert.equal(s.features.scheduling, false);
    assert.equal(s.features.panel, true, 'otras funciones no se tocan');
    assert.equal(s.tzOffset, null, 'zona horaria fuera de rango se ignora');
    assert.deepEqual(s.staffRoles, ['1', '2'], 'roles duplicados se eliminan');
    assert.equal(store.get('otro').features.scheduling, true, 'la config es por servidor');

    // Persistencia: un store nuevo sobre el mismo archivo lee lo guardado
    assert.equal(createSettingsStore(file).get('g1').features.scheduling, false);

    store.reset('g1');
    assert.equal(store.get('g1').features.scheduling, true);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('/config command is registered for admins only with expected subcommands', () => {
  const cfg = commands.find(c => c.name === 'config');
  assert.ok(cfg);
  assert.equal(cfg.default_member_permissions, String(PermissionFlagsBits.ManageGuild));
  assert.deepEqual(cfg.options.map(o => o.name), ['ver', 'canales', 'staff', 'predeterminados', 'funciones', 'restablecer']);
  const fnChoices = cfg.options.find(o => o.name === 'funciones').options[0].choices.map(c => c.value);
  assert.deepEqual(fnChoices.sort(), Object.keys(FEATURES).sort());
});

test('Config view shows one toggle button per feature reflecting its state', () => {
  const settings = { ...require('../utils/settings').getDefaultSettings() };
  settings.features = { ...settings.features, agentWorker: false };
  const view = buildConfigView(settings, {});
  assert.equal(view.components.length, 1);
  const buttons = view.components[0].toJSON().components;
  assert.equal(buttons.length, Object.keys(FEATURES).length);
  assert.ok(buttons.length <= 5, 'Discord permite máximo 5 botones por fila');
  const agentBtn = buttons.find(b => b.custom_id === 'cfg_toggle:agentWorker');
  assert.equal(agentBtn.style, 2); // Secondary = apagado
  assert.equal(buttons.find(b => b.custom_id === 'cfg_toggle:panel').style, 3); // Success = encendido
});

test('Guild settings drive new drafts, footer, schedule button and staff access', () => {
  const guildId = 'guild_cfg_1';
  resetGuildSettings(guildId);
  updateGuildSettings(guildId, {
    announcementChannel: 'chan_99',
    defaultMention: null,
    defaultStyle: 'alert',
    footerText: '☕ Hoshizora Maid Café',
    staffRoles: ['role_staff'],
    features: { scheduling: false }
  });

  const st = getDefaultState(guildId);
  assert.equal(st.targetChannel, 'chan_99');
  assert.equal(st.mention, null);
  assert.equal(st.color, '#FF2A6D');
  assert.equal(st.type, 'special');

  const embed = buildEmbed({ ...st, title: 'Hola', description: 'Mundo' }).toJSON();
  assert.equal(embed.footer.text, '☕ Hoshizora Maid Café');

  const rows = buildDashboardComponents(st, 'es', { id: guildId, channels: { cache: new Map() } });
  const scheduleBtn = rows[3].toJSON().components.find(b => b.custom_id === 'db_btn_schedule');
  assert.equal(scheduleBtn.disabled, true);

  const noPerms = new PermissionsBitField(0n);
  const base = { guildId, channelId: 'random', memberPermissions: noPerms };
  assert.equal(canUseAnnouncements({ ...base, member: { roles: ['role_staff'] } }), true);
  assert.equal(canUseAnnouncements({ ...base, member: { roles: ['otro'] } }), false);
  assert.equal(
    canUseAnnouncements({ ...base, member: { roles: [] }, memberPermissions: new PermissionsBitField(PermissionFlagsBits.ManageMessages) }),
    true
  );

  // Sin config, comportamiento original intacto
  assert.equal(getDefaultState().type, 'promotional');
  resetGuildSettings(guildId);
});

test('/config toggle button flips a feature and rejects non-admins', async () => {
  const guildId = 'guild_cfg_2';
  resetGuildSettings(guildId);
  const makeButton = perms => {
    const calls = {};
    return {
      calls,
      guildId,
      customId: 'cfg_toggle:panel',
      memberPermissions: new PermissionsBitField(perms),
      isChatInputCommand: () => false,
      isButton: () => true,
      reply: async p => { calls.reply = p; },
      update: async p => { calls.update = p; }
    };
  };

  const denied = makeButton(0n);
  assert.equal(await handleConfigInteraction(denied), true);
  assert.match(denied.calls.reply.content, /Gestionar servidor/);
  assert.equal(require('../utils/settings').isFeatureEnabled(guildId, 'panel'), true);

  const admin = makeButton(PermissionFlagsBits.ManageGuild);
  await handleConfigInteraction(admin);
  assert.ok(admin.calls.update);
  assert.equal(require('../utils/settings').isFeatureEnabled(guildId, 'panel'), false);

  const notConfig = { isChatInputCommand: () => true, commandName: 'hz', isButton: () => false };
  assert.equal(await handleConfigInteraction(notConfig), false);
  resetGuildSettings(guildId);
});

test('/config slash subcommands update channels, staff roles, defaults, features and reset', async () => {
  const { getGuildSettings } = require('../utils/settings');
  const guildId = 'guild_cfg_3';
  resetGuildSettings(guildId);

  const runSub = async (sub, opts = {}) => {
    const calls = {};
    const interaction = {
      guildId,
      commandName: 'config',
      memberPermissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild),
      isChatInputCommand: () => true,
      isButton: () => false,
      options: {
        getSubcommand: () => sub,
        getChannel: k => opts[k] ?? null,
        getRole: k => opts[k] ?? null,
        getString: k => opts[k] ?? null,
        getInteger: k => opts[k] ?? null,
        getBoolean: k => opts[k] ?? null
      },
      reply: async p => { calls.reply = p; }
    };
    assert.equal(await handleConfigInteraction(interaction), true);
    return calls.reply;
  };

  await runSub('canales', { anuncios: { id: 'ch_ann' }, comandos: { id: 'ch_cmd' } });
  assert.equal(getGuildSettings(guildId).announcementChannel, 'ch_ann');
  assert.equal(getGuildSettings(guildId).commandChannel, 'ch_cmd');

  await runSub('staff', { accion: 'add', rol: { id: 'r_mod' } });
  await runSub('staff', { accion: 'add', rol: { id: 'r_maid' } });
  assert.deepEqual(getGuildSettings(guildId).staffRoles, ['r_mod', 'r_maid']);

  await runSub('staff', { accion: 'remove', rol: { id: 'r_mod' } });
  assert.deepEqual(getGuildSettings(guildId).staffRoles, ['r_maid']);

  await runSub('staff', { accion: 'clear' });
  assert.deepEqual(getGuildSettings(guildId).staffRoles, []);

  await runSub('predeterminados', {
    mencion: 'here',
    estilo: 'maid',
    footer: 'Footer personalizado',
    zona_horaria: -3
  });
  let s = getGuildSettings(guildId);
  assert.equal(s.defaultMention, '@here');
  assert.equal(s.defaultStyle, 'maid');
  assert.equal(s.footerText, 'Footer personalizado');
  assert.equal(s.tzOffset, -3);

  await runSub('predeterminados', { footer: 'ninguno' });
  assert.equal(getGuildSettings(guildId).footerText, null);

  await runSub('funciones', { funcion: 'agentWorker', activa: false });
  assert.equal(getGuildSettings(guildId).features.agentWorker, false);

  await runSub('restablecer', { confirmar: false });
  assert.equal(getGuildSettings(guildId).announcementChannel, 'ch_ann');

  await runSub('restablecer', { confirmar: true });
  s = getGuildSettings(guildId);
  assert.equal(s.announcementChannel, null);
  assert.equal(s.commandChannel, null);
  assert.equal(s.defaultMention, '@everyone');
  assert.equal(s.defaultStyle, null);
  assert.equal(s.tzOffset, null);
  assert.equal(s.features.agentWorker, true);

  resetGuildSettings(guildId);
});
