# 📢 Professional Announcement Bot

A professional Discord bot dedicated to creating and displaying announcements with stunning visuals and professional presentation.

## Features

✨ **Professional Embeds** - Beautiful, eye-catching announcements  
🎯 **Multiple Announcement Types** - Promotional, Event, News, Special  
🖼️ **Image Support** - Add images and thumbnails to announcements  
🎨 **Custom Styling** - Different colors and styles for each type  
📱 **Modal Input** - Easy-to-use form for creating announcements  
🔍 **Preview Before Send** - See your announcement before it goes live  

## Setup

### 1. Create Discord Bot

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Click "New Application" and give it a name
3. Go to "Bot" tab and click "Add Bot"
4. Copy the bot token
5. Go to "OAuth2" > "URL Generator"
6. Select "bot" and "applications.commands" scopes
7. Select permissions: Send Messages, Embed Links, Attach Files
8. Copy the generated URL and invite the bot to your server

### 2. Configure Environment

1. Copy `.env.example` to `.env`
2. Fill in your bot token and client ID
3. Update channel IDs if needed:
   ```
   DISCORD_TOKEN=your_bot_token_here
   CLIENT_ID=your_client_id_here
   ANNOUNCEMENT_CHANNEL=1544419408829612042
   COMMAND_CHANNEL=1466445473509412876
   ```

### 3. Install & Run

```bash
# Install dependencies
npm install

# Start the bot
npm start
```

## Usage

### Create Announcement

1. Go to command channel: `1466445473509412876`
2. Type: `/hz`
3. Select announcement type from dropdown
4. Fill in the form:
   - Title
   - Description
   - Image URL (optional)
   - Thumbnail URL (optional)
   - Custom footer (optional)
5. Preview your announcement
6. Click "Send" to post to announcement channel

### Announcement Types

- **🎯 Promotional** - Eye-catching promotional announcements (Purple)
- **🎪 Event** - Event announcements with details (Gold)
- **📰 News** - News and updates (Blue)
- **💎 Special** - Premium special announcements (Gold)

## Announcement Channel

All announcements are sent to channel: `1544419408829612042`

## Live Configuration (`/config`)

Admins (**Manage Server**) can change the bot from Discord without touching code. Settings are per server and saved in `data/settings.json`.

| Command | What it does |
|---------|--------------|
| `/config ver` | Shows current settings + buttons to turn features on/off |
| `/config canales` | Default announcement channel and/or command channel |
| `/config staff` | Add/remove roles allowed to use `/hz`, `/anuncio`, etc. |
| `/config predeterminados` | Default mention, style/color, footer, UTC offset, default reactions & auto-crosspost |
| `/config funciones` | Enable/disable: panel `/hz`, `/anuncio`, scheduling, context menus, Christend orders |
| `/config restablecer` | Reset to defaults |

> Announcement commands are visible to everyone; the bot checks access (staff roles, command channel, or Manage Messages). To hide them from regular members, use **Server Settings → Integrations → Hoshizora Maid**.
>
> ⚠️ On hosts with an ephemeral disk (Render free), `data/*.json` (`settings.json`, `templates.json`, `rsvp.json`) and `scheduled.json` reset on redeploy.

## Enhanced Announcements & Reader Experience

- **Interactive RSVP buttons (`asistencia`):** Adds `✅ Asistiré`, `🤔 Tal vez`, `❌ No puedo`, and `👥 Ver lista` (ephemeral mention list) to any announcement; persisted in `data/rsvp.json`.
- **Up to 3 CTA link buttons:** Separate with `;` in `/hz → Campos / Botones` (`Texto | https://... ; Texto 2 | https://...`) or use `boton_texto`/`boton_url` and `boton2_texto`/`boton2_url` in `/anuncio`.
- **Auto-reactions, threads & crossposting:** Automatic emoji reactions (up to 5), optional discussion thread (`hilo`), and auto-crosspost in Announcement channels (toggleable via `/config predeterminados auto_publicar`).
- **Permanent attachment images:** Direct image uploads via `/hz adjunto:` and `/anuncio adjunto:` are re-uploaded as `attachment://` so Discord CDN links don't expire.
- **Custom templates (`/plantillas`):** Save, list, and delete reusable server templates (`data/templates.json`) with `/plantillas` or `💾 Guardar Plantilla` inside `/hz → ✨ Más Opciones`.
- **Full Edit Panel (`✏️ Editar Anuncio`):** Change border color/HEX, text/images, fields and CTA buttons (without removing RSVP buttons), or **Clone into `/hz`** without re-pinging.
- **Schedule management:** `/anuncios-programados ver | cancelar | reprogramar | publicar-ahora`.

## Customization

Edit `config.js` to customize:
- Channel IDs
- Embed colors
- Default settings

Edit `utils/embedBuilder.js` to customize:
- Embed styles
- Author names
- Footer text

## Support

For issues or questions, check the console logs for error messages.