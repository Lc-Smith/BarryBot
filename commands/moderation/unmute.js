const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('unmute')
		.setDescription('Remove a timeout from a member')
		.addUserOption((o) => o.setName('user').setDescription('The member to unmute').setRequired(true))
		.addStringOption((o) => o.setName('reason').setDescription('Reason for removing the timeout').setMaxLength(400))
		.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
		.setDMPermission(false),
	async execute(interaction) {
		const user = interaction.options.getUser('user');
		const reason = interaction.options.getString('reason') ?? 'No reason provided';
		const member = await interaction.guild.members.fetch(user.id).catch(() => null);
		if (!member) return mod.fail(interaction, "That user isn't in this server.");
		if (!member.isCommunicationDisabled()) return mod.fail(interaction, 'That member is not currently muted.');
		if (!member.moderatable) return mod.fail(interaction, "I can't change that member's timeout. Check my role position.");
		try {
			await member.timeout(null, `${reason} (by ${interaction.user.tag})`);
		} catch (error) {
			return mod.fail(interaction, `Could not unmute **${user.tag}**: ${error.message}`);
		}
		return mod.done(interaction, { title: 'Member Unmuted', user, color: 0x00ff99, fields: [{ name: 'Reason', value: reason }] });
	},
};
