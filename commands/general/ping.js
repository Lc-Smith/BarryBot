const { SlashCommandBuilder } = require('discord.js');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('ping')
		.setDescription('Check the bot\'s latency'),
	async execute(interaction) {
		const { resource } = await interaction.reply({ content: 'Pinging…', withResponse: true });
		const roundTrip = resource.message.createdTimestamp - interaction.createdTimestamp;
		const ws = interaction.client.ws.ping;
		const uptime = Math.floor((Date.now() - interaction.client.uptime) / 1000);
		await interaction.editReply(`🏓 Pong! Round trip \`${roundTrip}ms\` · gateway \`${ws < 0 ? '…' : `${ws}ms`}\` · up since <t:${uptime}:R>`);
	},
};
