const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType } = require('discord.js');
const guildSettings = require('../../services/guildSettings');
const { createEmbed } = require('../../utils/embed');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('setconfessions')
		.setDescription('Set (or turn off) the channel for anonymous confessions')
		.addChannelOption((o) => o.setName('channel').setDescription('Leave empty to turn confessions off').addChannelTypes(ChannelType.GuildText))
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.setDMPermission(false),
	async execute(interaction) {
		const channel = interaction.options.getChannel('channel');
		guildSettings.get(interaction.guildId).confessionChannelId = channel?.id ?? null;
		guildSettings.save();
		return interaction.reply({
			embeds: [createEmbed({
				title: 'Confessions Channel',
				description: channel ? `${channel} is now the anonymous confession channel.` : 'Confessions are turned off.',
				color: 0x00cc66,
				interaction,
			})],
			flags: MessageFlags.Ephemeral,
		});
	},
};
