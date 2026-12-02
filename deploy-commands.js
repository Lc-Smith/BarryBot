const config = require('./config');
const { REST, Routes } = require('discord.js');

// Commands with `guildIds` are registered only in those servers.
// Everything else is global, or only in GUILD_ID when that's set (for testing).
const all = require('./utils/loadCommands')();
const rest = new REST({ version: '10' }).setToken(config.token);

(async () => {
	try {
		const shared = all.filter((c) => !c.guildIds).map((c) => c.data.toJSON());
		const perGuild = new Map();
		for (const c of all.filter((x) => x.guildIds)) {
			for (const id of c.guildIds) perGuild.set(id, [...(perGuild.get(id) || []), c.data.toJSON()]);
		}

		if (config.guildId) {
			perGuild.set(config.guildId, [...shared, ...(perGuild.get(config.guildId) || [])]);
		} else {
			const data = await rest.put(Routes.applicationCommands(config.clientId), { body: shared });
			console.log(`Registered ${data.length} global commands.`);
		}
		for (const [guildId, body] of perGuild) {
			const data = await rest.put(Routes.applicationGuildCommands(config.clientId, guildId), { body });
			console.log(`Registered ${data.length} commands only in guild ${guildId}: ${data.map((c) => c.name).join(', ')}`);
		}
	} catch (error) {
		console.error(error);
	}
})();
