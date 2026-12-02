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
		console.log('Ready!');
	},
};
