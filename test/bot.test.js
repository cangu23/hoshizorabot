const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Aísla los archivos JSON en vivo de los tests (nunca toca data/*.json real)
const TEST_SETTINGS_FILE = path.join(os.tmpdir(), `hz-settings-test-${process.pid}-${Date.now()}.json`);
const TEST_TEMPLATES_FILE = path.join(os.tmpdir(), `hz-templates-test-${process.pid}-${Date.now()}.json`);
const TEST_RSVP_FILE = path.join(os.tmpdir(), `hz-rsvp-test-${process.pid}-${Date.now()}.json`);
process.env.HZ_SETTINGS_FILE = TEST_SETTINGS_FILE;
process.env.HZ_TEMPLATES_FILE = TEST_TEMPLATES_FILE;
process.env.HZ_RSVP_FILE = TEST_RSVP_FILE;
process.on('exit', () => {
  for (const f of [TEST_SETTINGS_FILE, TEST_TEMPLATES_FILE, TEST_RSVP_FILE]) {
    try { fs.unlinkSync(f); } catch {}
  }
});

const {
  buildContentModal,
  buildFieldsModal,
  buildEditMessageModal,
  buildEditFieldsModal,
  buildEditPanelView,
  buildToolsView,
  buildDashboardComponents,
  buildEmbed,
  getDefaultState,
  canUseAnnouncements
} = require('../index');
const embedBuilder = require('../utils/embedBuilder');
const {
  isValidHttpUrl,
  isDiscordCdnUrl,
  extractAttachmentFilename,
  truncateText,
  parseToDiscordTimestamp,
  parseScheduleTime,
  autoFormatMarkdown,
  parseReactionsInput,
  parseButtonsInput,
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

// ───────────── Mejoras de anuncios, plantillas y RSVP ─────────────

const { createTemplateStore, slugifyTemplateName, MAX_TEMPLATES_PER_GUILD } = require('../utils/templates');
const { handleTemplatesInteraction } = require('../modules/templatesCommand');
const { createRsvpStore } = require('../utils/rsvp');
const { buildRsvpRow, isRsvpRow, handleRsvpInteraction } = require('../modules/rsvpHandler');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

test('Formatting helpers: multi-buttons, reactions, Discord CDN detection and truncation', () => {
  const multi = parseButtonsInput('Web | https://gremioestelar.com ; Reglas | https://a.com ; Extra | https://b.com ; Ignorado | https://c.com');
  assert.equal(multi.buttons.length, 3);
  assert.equal(multi.buttonText, 'Web');
  assert.equal(multi.buttonUrl, 'https://gremioestelar.com');

  const row = embedBuilder.buildLinkButtonRow({ buttons: multi.buttons }).toJSON();
  assert.equal(row.components.length, 3);
  assert.equal(row.components[1].label, 'Reglas');

  assert.deepEqual(parseReactionsInput('✨, 💖 ✨ 🎉 <a:star:12345678901234567> invalid abc'), ['✨', '💖', '🎉', '<a:star:12345678901234567>']);
  assert.deepEqual(parseReactionsInput('ninguna'), []);

  assert.equal(isDiscordCdnUrl('https://cdn.discordapp.com/attachments/1/2/banner.png?ex=123'), true);
  assert.equal(isDiscordCdnUrl('https://media.discordapp.net/attachments/1/2/pic.webp'), true);
  assert.equal(isDiscordCdnUrl('https://example.com/banner.png'), false);

  assert.equal(extractAttachmentFilename('https://cdn.discordapp.com/attachments/1/2/mi%20imagen.png?ex=1'), 'mi_imagen.png');
  assert.equal(extractAttachmentFilename('https://cdn.discordapp.com/attachments/1/2/noext'), 'anuncio.png');

  assert.equal(truncateText('abcdef', 5), 'abcd…');
  assert.equal(truncateText('abc', 5), 'abc');
});

test('Custom templates store enforces slugify, limit 15, updates, persistence and removal', () => {
  const file = path.join(os.tmpdir(), `hz-tpl-${Date.now()}.json`);
  try {
    const store = createTemplateStore(file);
    assert.equal(slugifyTemplateName('Apertura Café #1!'), 'apertura_cafe_1');

    const first = store.save('g1', 'Apertura Café', { title: 'Abrimos', description: 'Bienvenidos', rsvpEnabled: true, reactions: ['☕'] });
    assert.equal(first.ok, true);
    assert.equal(first.updated, false);

    const upd = store.save('g1', 'Apertura Café', { title: 'Abrimos Hoy', description: 'Actualizado' });
    assert.equal(upd.ok, true);
    assert.equal(upd.updated, true);
    assert.equal(store.get('g1', 'apertura_cafe').title, 'Abrimos Hoy');

    // Fill to limit
    for (let i = 2; i <= MAX_TEMPLATES_PER_GUILD; i++) {
      assert.equal(store.save('g1', `Tpl ${i}`, { title: `T${i}`, description: 'D' }).ok, true);
    }
    const overflow = store.save('g1', 'Tpl Overflow', { title: 'X', description: 'Y' });
    assert.equal(overflow.ok, false);
    assert.equal(createTemplateStore(file).list('g1').length, MAX_TEMPLATES_PER_GUILD);

    assert.ok(store.remove('g1', 'apertura_cafe'));
    assert.equal(store.list('g1').length, MAX_TEMPLATES_PER_GUILD - 1);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('/plantillas command saves from options and draft, lists, and deletes', async () => {
  const guildId = 'guild_tpl_1';
  const draftState = { ...getDefaultState(guildId), title: 'Borrador Título', description: 'Borrador Texto', rsvpEnabled: true };
  const runTpl = async (sub, opts = {}) => {
    const calls = {};
    const interaction = {
      guildId,
      user: { id: 'u_admin' },
      commandName: 'plantillas',
      isChatInputCommand: () => true,
      options: {
        getSubcommand: () => sub,
        getString: k => opts[k] ?? null,
        getBoolean: k => opts[k] ?? null
      },
      reply: async p => { calls.reply = p; }
    };
    const handled = await handleTemplatesInteraction(interaction, {
      canUseAnnouncements: () => true,
      getUserState: () => draftState,
      stylePresets: { maid: { type: 'special', color: '#FF6B9D', themeName: '🌸 Rosa Maid' } }
    });
    assert.equal(handled, true);
    return calls.reply;
  };

  const r1 = await runTpl('guardar', { nombre: 'Maid Night', titulo: 'Noche Maid', mensaje: 'Hola\\nTodos', estilo: 'maid', reacciones: '🌸 ✨', asistencia: true });
  assert.match(r1.content, /creada/);

  const r2 = await runTpl('guardar', { nombre: 'Desde Borrador' });
  assert.match(r2.content, /creada/);

  const rList = await runTpl('ver');
  assert.match(rList.embeds[0].toJSON().fields[0].value, /Maid Night/);
  assert.match(rList.embeds[0].toJSON().fields[0].value, /Desde Borrador/);

  const rDel = await runTpl('eliminar', { nombre: 'Maid Night' });
  assert.match(rDel.content, /eliminada/);

  await runTpl('eliminar', { nombre: 'Desde Borrador' });
});

test('RSVP store & handler toggle add/move/remove, preserve link buttons, and show ephemeral list', async () => {
  const file = path.join(os.tmpdir(), `hz-rsvp-${Date.now()}.json`);
  try {
    const store = createRsvpStore(file);
    store.register('msg_1', { guildId: 'g1', channelId: 'c1', title: 'Evento Estelar' });

    assert.equal(store.toggle('msg_1', 'u1', 'yes').status, 'added');
    assert.equal(store.toggle('msg_1', 'u1', 'maybe').status, 'moved');
    assert.equal(store.get('msg_1').yes.length, 0);
    assert.equal(store.get('msg_1').maybe.length, 1);
    assert.equal(createRsvpStore(file).get('msg_1').maybe[0], 'u1');

    const ctaRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Web').setURL('https://gremioestelar.com')
    );
    const initialRsvpRow = buildRsvpRow(store.get('msg_1'));
    assert.equal(isRsvpRow(initialRsvpRow), true);
    assert.equal(isRsvpRow(ctaRow), false);

    const calls = {};
    const pressYes = {
      guildId: 'g1',
      channelId: 'c1',
      user: { id: 'u2' },
      customId: 'rsvp:yes',
      isButton: () => true,
      message: {
        id: 'msg_1',
        embeds: [{ title: 'Evento Estelar' }],
        components: [ctaRow, initialRsvpRow]
      },
      update: async p => { calls.update = p; }
    };
    assert.equal(await handleRsvpInteraction(pressYes, store), true);
    assert.equal(calls.update.components.length, 2, 'conserva la fila del botón CTA');
    assert.equal(calls.update.components[0].toJSON().components[0].url, 'https://gremioestelar.com');
    assert.match(calls.update.components[1].toJSON().components[0].label, /\(1\)/);

    const listCalls = {};
    await handleRsvpInteraction({
      customId: 'rsvp:list',
      isButton: () => true,
      message: { id: 'msg_1', embeds: [{ title: 'Evento Estelar' }] },
      reply: async p => { listCalls.reply = p; }
    }, store);
    assert.match(listCalls.reply.embeds[0].toJSON().fields[0].value, /<@u2>/);
    assert.match(listCalls.reply.embeds[0].toJSON().fields[1].value, /<@u1>/);

    assert.equal(store.toggle('msg_1', 'u2', 'yes').status, 'removed');
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('Scheduler rescheduleJob & getScheduled update pending timestamp', () => {
  const tmpFile = path.join(os.tmpdir(), `hz-test-resch-${Date.now()}.json`);
  try {
    scheduler.loadScheduled(tmpFile);
    const job = scheduler.addScheduled({
      guildId: 'g_resch',
      channelId: 'c1',
      authorId: 'u1',
      runAtMs: 5000,
      state: { title: 'Mover' }
    }, tmpFile);
    assert.equal(scheduler.getScheduled(job.id, 'g_resch').runAtMs, 5000);
    assert.equal(scheduler.getScheduled(job.id, 'otra'), null);
    assert.equal(scheduler.rescheduleJob(job.id, 9999, 'g_resch', tmpFile).runAtMs, 9999);
    assert.equal(scheduler.getScheduled(job.id, 'g_resch').runAtMs, 9999);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('Settings defaults & /config predeterminados support reacciones and auto_publicar', async () => {
  const { getGuildSettings } = require('../utils/settings');
  const guildId = 'guild_cfg_4';
  resetGuildSettings(guildId);
  assert.deepEqual(getGuildSettings(guildId).defaultReactions, []);
  assert.equal(getGuildSettings(guildId).autoCrosspost, true);

  let replyPayload;
  await handleConfigInteraction({
    guildId,
    commandName: 'config',
    memberPermissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild),
    isChatInputCommand: () => true,
    isButton: () => false,
    options: {
      getSubcommand: () => 'predeterminados',
      getChannel: () => null,
      getRole: () => null,
      getString: k => (k === 'reacciones' ? '✨ 💖' : null),
      getInteger: () => null,
      getBoolean: k => (k === 'auto_publicar' ? false : null)
    },
    reply: async p => { replyPayload = p; }
  });
  const s = getGuildSettings(guildId);
  assert.deepEqual(s.defaultReactions, ['✨', '💖']);
  assert.equal(s.autoCrosspost, false);
  assert.ok(replyPayload.embeds[0].toJSON().fields.some(f => f.name.includes('Auto-publicar')));
  resetGuildSettings(guildId);
});

test('Upgraded Tools View, Edit Panel, Edit Fields Modal and /hz warning respect Discord limits', () => {
  const { saveGuildTemplate, deleteGuildTemplate } = require('../utils/templates');
  const guildId = 'guild_ui_1';
  saveGuildTemplate(guildId, 'Prueba UI', { title: 'Titulo UI', description: 'Cuerpo UI' });
  try {
    const state = {
      ...getDefaultState(guildId),
      mention: '@everyone',
      rsvpEnabled: true,
      reactions: ['✨'],
      threadName: 'Hilo de Prueba',
      buttons: [{ label: 'Web', url: 'https://gremioestelar.com' }]
    };

    const dashRows = buildDashboardComponents(state, 'es', null);
    assert.equal(dashRows.length, 4);
    assert.match(dashRows[3].toJSON().components[1].label, /@everyone/);

    const tools = buildToolsView(state, guildId);
    assert.ok(tools.components.length <= 5);
    const tplOptions = tools.components[0].toJSON().components[0].options;
    assert.ok(tplOptions.some(o => o.value === 'custom:prueba_ui'));
    assert.ok(tools.components[1].toJSON().components.length <= 5);
    assert.ok(tools.components[2].toJSON().components.length <= 5);

    const panel = buildEditPanelView({
      id: '999',
      channelId: '888',
      url: 'https://discord.com/channels/1/888/999',
      embeds: [{ title: 'Anuncio Demo', color: 0x8b5cf6 }]
    });
    assert.equal(panel.components.length, 2);

    const editFieldsModal = buildEditFieldsModal(
      '888',
      '999',
      { fields: [{ name: 'Fecha', value: 'Hoy' }] },
      [{ label: 'Ir', url: 'https://gremioestelar.com' }]
    ).toJSON();
    assert.equal(editFieldsModal.components.length, 5);
  } finally {
    deleteGuildTemplate(guildId, 'prueba_ui');
  }
});
