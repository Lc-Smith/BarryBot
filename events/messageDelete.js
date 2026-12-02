const { Events } = require('discord.js');
const rr = require('../services/reactionRoles');

module.exports = {
	name: Events.MessageDelete,
	async execute(message) {
		rr.onMessageDelete(message.id);
	},
};
