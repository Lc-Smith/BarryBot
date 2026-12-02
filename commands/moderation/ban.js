const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('ban')
		.setDescription('Ban a user from the server')
		.addUserOption((o) => o.setName('user').setDescription('The user to ban').setRequired(true))
		.addStringOption((o) => o.setName('reason').setDescription('The reason for banning').setMaxLength(400))
		.addIntegerOption((o) => o.setName('delete_messages').setDescription('Delete their recent messages')
			.addChoices(
				{ name: 'Keep messages', value: 0 },
				{ name: 'Last hour', value: 3600 },
				{ name: 'Last 24 hours', value: 86400 },
				{ name: 'Last 7 days', value: 604800 },
			))
		.setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
		.setDMPermission(false),
	async execute(interaction) {
		const user = interaction.options.getUser('user');
		const reason = interaction.options.getString('reason') ?? 'No reason provided';
		const member = await interaction.guild.members.fetch(user.id).catch(() => null);
		const problem = mod.targetProblem(interaction, member, 'ban', user);
		if (problem) return mod.fail(interaction, problem);
		if (member && !member.bannable) return mod.fail(interaction, "I can't ban that member. My role must be above theirs.");

		await interaction.deferReply();
		// DM first: once banned, the bot no longer shares a server with them.
		if (member) await mod.notify(user, `You were banned from **${interaction.guild.name}**.\n**Reason:** ${reason}`);
		try {
			await interaction.guild.members.ban(user, {
				reason: `${reason} (by ${interaction.user.tag})`,
				deleteMessageSeconds: interaction.options.getInteger('delete_messages') ?? 0,
			});
		} catch (error) {
			await interaction.deleteReply().catch(() => {});
			return mod.fail(interaction, `Could not ban **${user.tag}**: ${error.message}`);
		}
		return mod.done(interaction, { title: 'Member Banned', user, color: 0xff0000, fields: [{ name: 'Reason', value: reason }] });
	},
};
