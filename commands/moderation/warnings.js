const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { createEmbed } = require('../../utils/embed');
const mod = require('../../utils/moderation');
const warnings = require('../../services/warnings');
const { log } = require('../../services/log');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('warnings')
		.setDescription('View or remove warnings for a server member')
		.addSubcommand((s) => s.setName('list').setDescription("List a member's warnings")
			.addUserOption((o) => o.setName('user').setDescription('The member to check').setRequired(true)))
		.addSubcommand((s) => s.setName('remove').setDescription('Remove one warning by its ID')
			.addStringOption((o) => o.setName('id').setDescription('Warning ID (shown in /warnings list)').setRequired(true)))
		.addSubcommand((s) => s.setName('clear').setDescription('Remove every warning for a member')
			.addUserOption((o) => o.setName('user').setDescription('The member').setRequired(true)))
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
		.setDMPermission(false),

	async execute(interaction) {
		const sub = interaction.options.getSubcommand();
		const guildId = interaction.guildId;
		const ephemeral = { flags: MessageFlags.Ephemeral };

		if (sub === 'remove') {
			const id = interaction.options.getString('id').replace(/`/g, '').trim();
			const removed = warnings.remove(guildId, id);
			if (!removed) return mod.fail(interaction, 'No warning with that ID in this server.');
			log(guildId, '🛡️ Warning removed', `<@${removed.userId}>: "${removed.reason}" removed by ${interaction.user}`);
			return interaction.reply({ content: `Removed warning \`${id}\` from <@${removed.userId}>.`, ...ephemeral, allowedMentions: { parse: [] } });
		}

		const user = interaction.options.getUser('user');
		if (sub === 'clear') {
			const count = warnings.clear(guildId, user.id);
			log(guildId, '🛡️ Warnings cleared', `${count} warning(s) for ${user} cleared by ${interaction.user}`);
			return interaction.reply({ content: `Cleared ${count} warning(s) for **${user.tag}**.`, ...ephemeral });
		}

		const list = warnings.list(guildId, user.id);
		if (!list.length) {
			return interaction.reply({ embeds: [createEmbed({ title: 'No Warnings', description: `**${user.tag}** has no warnings in this server.`, color: 0x00ff99, interaction })] });
		}
		const lines = list.slice(0, 10).map((w) => `<t:${Math.floor(w.createdAt / 1000)}:R> by <@${w.moderatorId}>: ${w.reason}\n-# ID \`${w.id}\``);
		if (list.length > 10) lines.push(`…and ${list.length - 10} older`);
		return interaction.reply({
			embeds: [createEmbed({
				title: `Warnings for ${user.tag}`,
				description: lines.join('\n').slice(0, 4096),
				color: 0xff9900,
				fields: [{ name: 'Total', value: `${list.length}`, inline: true }],
				interaction,
			})],
			allowedMentions: { parse: [] },
		});
	},
};
