const { Events } = require('discord.js');
const todo = require('../services/todo');

module.exports = {
	name: Events.MessageCreate,
	async execute(message) {
		await todo.onMessage(message).catch((err) => console.error('[todo] message failed:', err));
	},
};
