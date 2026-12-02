const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { createEmbed } = require('../../utils/embed');
const guildSettings = require('../../services/guildSettings');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('confess')
		.setDescription('Send a message anonymously')
		.setDMPermission(false)
		.addStringOption((o) => o.setName('message').setDescription('Your anonymous message').setRequired(true).setMaxLength(4000)),
	async execute(interaction) {
		const channelId = guildSettings.get(interaction.guildId).confessionChannelId;
		if (!channelId) return interaction.reply({ content: "This server doesn't have a confession channel set up yet.", flags: MessageFlags.Ephemeral });
		const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
		if (!channel) return interaction.reply({ content: 'The confession channel has been deleted. Ask an admin to run `/setconfessions`.', flags: MessageFlags.Ephemeral });

		await channel.send({
			embeds: [createEmbed({ title: 'Anonymous Confession', description: interaction.options.getString('message'), color: 0x000000 })],
			allowedMentions: { parse: [] },
		});
		return interaction.reply({
			embeds: [createEmbed({ title: 'Confession Sent', description: `Your anonymous message was posted in ${channel}.`, color: 0x00cc66 })],
			flags: MessageFlags.Ephemeral,
		});
	},
};
