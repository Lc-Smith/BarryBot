const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('kick')
		.setDescription('Kick a member from the server')
		.addUserOption((o) => o.setName('user').setDescription('The member to kick').setRequired(true))
		.addStringOption((o) => o.setName('reason').setDescription('The reason for kicking').setMaxLength(400))
		.setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
		.setDMPermission(false),
	async execute(interaction) {
		const user = interaction.options.getUser('user');
		const reason = interaction.options.getString('reason') ?? 'No reason provided';
		const member = await interaction.guild.members.fetch(user.id).catch(() => null);
		if (!member) return mod.fail(interaction, "That user isn't in this server.");
		const problem = mod.targetProblem(interaction, member, 'kick');
		if (problem) return mod.fail(interaction, problem);
		if (!member.kickable) return mod.fail(interaction, "I can't kick that member. My role must be above theirs.");

		await interaction.deferReply();
		await mod.notify(user, `You were kicked from **${interaction.guild.name}**.\n**Reason:** ${reason}`);
		try {
			await member.kick(`${reason} (by ${interaction.user.tag})`);
		} catch (error) {
			await interaction.deleteReply().catch(() => {});
			return mod.fail(interaction, `Could not kick **${user.tag}**: ${error.message}`);
		}
		return mod.done(interaction, { title: 'Member Kicked', user, color: 0xff6600, fields: [{ name: 'Reason', value: reason }] });
	},
};
