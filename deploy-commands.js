const { REST, Routes } = require('discord.js');
const config = require('./config');

const commands = [
  {
    name: 'hz',
    description: 'Panel de control de anuncios'
  }
];

const rest = new REST({ version: '10' }).setToken(config.token);

(async () => {
  try {
    console.log('🔄 Registrando comandos de aplicación...');
    await rest.put(
      Routes.applicationCommands(config.clientId),
      { body: commands }
    );
    console.log('✅ Comandos registrados exitosamente en Discord.');
  } catch (error) {
    console.error('❌ Error al registrar comandos:', error.message);
  }
})();
