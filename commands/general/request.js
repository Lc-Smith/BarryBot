const { EmbedBuilder, MessageFlags, SlashCommandBuilder } = require('discord.js');
const config = require('../../config');
const requests = require('../../services/requests');

// /request: same buttons as the panel, shown only to you. The buttons route to the "requests" command.
module.exports = {
	data: new SlashCommandBuilder()
		.setName('request')
		.setDescription('Make a request (bot idea, bug report, add a bot, …)')
		.setDMPermission(false),

	async execute(interaction) {
		const embed = new EmbedBuilder().setDescription('What would you like to request?').setColor(config.color);
		await interaction.reply({ embeds: [embed], components: requests.typeButtons(), flags: MessageFlags.Ephemeral });
	},
};
