const fs = require('node:fs');
const path = require('node:path');
const { Events, ActivityType } = require('discord.js');
const log = require('../services/log');
const giveaways = require('../services/giveaways');
const reactionRoles = require('../services/reactionRoles');

module.exports = {
	name: Events.ClientReady,
	once: true,
	async execute(client) {
		console.log(`Logged in as ${client.user.tag} in ${client.guilds.cache.size} servers`);
		client.user.setActivity("with Lc's feelings", { type: ActivityType.Playing });
		log.init(client);
		reactionRoles.init(client);
		giveaways.init(client);
		// Optional personal modules in private/ (gitignored): each may export init(client).
		const privateDir = path.join(__dirname, '..', 'private');
		if (fs.existsSync(privateDir)) {
			for (const file of fs.readdirSync(privateDir).filter((f) => f.endsWith('.js'))) {
				try {
					require(path.join(privateDir, file)).init?.(client);
				} catch (err) {
					console.error(`[private] ${file} failed to start:`, err.message);
				}
			}
		}
		console.log('Ready!');
	},
};
