const { Events } = require('discord.js');
const rr = require('../services/reactionRoles');
const todo = require('../services/todo');

module.exports = {
	name: Events.MessageReactionAdd,
	async execute(reaction, user) {
		await todo.onReaction(reaction, user).catch((err) => console.error('[todo] reaction failed:', err));
		await rr.handleReaction(reaction, user, true).catch((err) => console.error('[rr] reaction add failed:', err));
	},
};
