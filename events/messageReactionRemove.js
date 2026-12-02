const { Events } = require('discord.js');
const rr = require('../services/reactionRoles');

module.exports = {
	name: Events.MessageReactionRemove,
	async execute(reaction, user) {
		await rr.handleReaction(reaction, user, false).catch((err) => console.error('[rr] reaction remove failed:', err));
	},
};
