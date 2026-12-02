const { Events } = require('discord.js');
const welcome = require('../services/welcome');

module.exports = {
	name: Events.GuildMemberAdd,
	async execute(member) {
		await welcome.send(member).catch((err) => console.error('[welcome] could not send welcome:', err.message));
	},
};
