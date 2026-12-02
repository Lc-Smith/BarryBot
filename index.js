const config = require('./config');
const { Client, Collection, GatewayIntentBits, Partials } = require('discord.js');
const path = require('node:path');
const fs = require('node:fs');
const store = require('./services/store');

if (config.missing.length) {
	console.error(`Missing required .env values: ${config.missing.join(', ')}\nCopy example.env to .env and fill it in.`);
	process.exit(1);
}

store.load();

// Privileged intents are only requested when they're switched on in the Developer Portal,
// so the bot still starts (with welcome / to-do board disabled) when they're off.
async function detectFeatures() {
	try {
		const res = await fetch('https://discord.com/api/v10/applications/@me', { headers: { Authorization: `Bot ${config.token}` } });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const flags = (await res.json()).flags ?? 0;
		return {
			members: Boolean(flags & ((1 << 14) | (1 << 15))), // GATEWAY_GUILD_MEMBERS(_LIMITED)
			content: Boolean(flags & ((1 << 18) | (1 << 19))), // GATEWAY_MESSAGE_CONTENT(_LIMITED)
		};
	} catch (err) {
		console.warn(`[intents] Could not read app flags (${err.message}); starting without privileged intents.`);
		return { members: false, content: false };
	}
}

(async () => {
	const features = await detectFeatures();
	const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMessageReactions];
	if (features.members) intents.push(GatewayIntentBits.GuildMembers);
	else console.warn('[intents] Server Members intent is off: welcome messages are disabled.');
	if (features.content) intents.push(GatewayIntentBits.MessageContent);
	else console.warn('[intents] Message Content intent is off: the to-do board is disabled.');
	require('./services/todo').setEnabled(features.content);

	const client = new Client({
		intents,
		// Reaction events on messages sent before the bot started need partials.
		partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
	});
	client.commands = new Collection();
	client.features = features;

	client.on('error', console.error);
	client.on('warn', console.warn);
	process.on('unhandledRejection', (reason) => console.error('Unhandled Rejection:', reason));
	process.on('uncaughtException', (error) => console.error('Uncaught Exception:', error));
	for (const signal of ['SIGINT', 'SIGTERM']) {
		process.on(signal, () => {
			store.flush();
			client.destroy().finally(() => process.exit(0));
		});
	}

	for (const command of require('./utils/loadCommands')()) client.commands.set(command.data.name, command);

	const eventsPath = path.join(__dirname, 'events');
	for (const file of fs.readdirSync(eventsPath).filter((f) => f.endsWith('.js'))) {
		const event = require(path.join(eventsPath, file));
		if (event.once) client.once(event.name, (...args) => event.execute(...args));
		else client.on(event.name, (...args) => event.execute(...args));
	}

	await client.login(config.token);
})();
