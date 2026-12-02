const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');
const warnings = require('../../services/warnings');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('warn')
		.setDescription('Issue a warning to a server member')
		.addUserOption((o) => o.setName('user').setDescription('The member to warn').setRequired(true))
		.addStringOption((o) => o.setName('reason').setDescription('Reason for the warning').setMaxLength(400))
		.addBooleanOption((o) => o.setName('dm').setDescription('DM the member about the warning (default: on)'))
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
		.setDMPermission(false),
	async execute(interaction) {
		const user = interaction.options.getUser('user');
		const reason = interaction.options.getString('reason') ?? 'No reason provided';
		const member = await interaction.guild.members.fetch(user.id).catch(() => null);
		const problem = mod.targetProblem(interaction, member, 'warn', user);
		if (problem) return mod.fail(interaction, problem);

		await interaction.deferReply();
		const warning = warnings.add({ guildId: interaction.guildId, userId: user.id, moderatorId: interaction.user.id, reason });
		const total = warnings.list(interaction.guildId, user.id).length;
		const fields = [
			{ name: 'Reason', value: reason },
			{ name: 'Total warnings', value: `${total}`, inline: true },
			{ name: 'Warning ID', value: `\`${warning.id}\``, inline: true },
		];
		if (interaction.options.getBoolean('dm') ?? true) {
			const sent = await mod.notify(user, `⚠️ You were warned in **${interaction.guild.name}**.\n**Reason:** ${reason}\nYou now have ${total} warning${total === 1 ? '' : 's'} there.`);
			fields.push({ name: 'DM', value: sent ? 'Sent' : "Couldn't DM (closed DMs)", inline: true });
		}
		return mod.done(interaction, { title: 'Warning Issued', user, color: 0xff5500, fields });
	},
};
