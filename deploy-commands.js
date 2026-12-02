const config = require('./config');
const { REST, Routes } = require('discord.js');

const commands = require('./utils/loadCommands')().map((c) => c.data.toJSON());
const rest = new REST({ version: '10' }).setToken(config.token);

(async () => {
	try {
		console.log(`Started refreshing ${commands.length} application (/) commands.`);
		const route = config.guildId
			? Routes.applicationGuildCommands(config.clientId, config.guildId)
			: Routes.applicationCommands(config.clientId);
		const data = await rest.put(route, { body: commands });
		console.log(`Successfully reloaded ${data.length} application (/) commands${config.guildId ? ` in guild ${config.guildId}` : ' globally'}.`);
	} catch (error) {
		console.error(error);
	}
})();
