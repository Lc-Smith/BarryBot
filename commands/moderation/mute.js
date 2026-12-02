const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const mod = require('../../utils/moderation');
const { parseDuration } = require('../../utils/text');

const MAX_TIMEOUT = 28 * 24 * 3600 * 1000; // Discord's limit

module.exports = {
	data: new SlashCommandBuilder()
		.setName('mute')
		.setDescription('Timeout a member for a limited time')
		.addUserOption((o) => o.setName('user').setDescription('The member to mute').setRequired(true))
		.addStringOption((o) => o.setName('duration').setDescription('e.g. 10m, 2h, 1d (plain number = minutes; default 10m, max 28d)').setMaxLength(20))
		.addStringOption((o) => o.setName('reason').setDescription('Reason for the timeout').setMaxLength(400))
		.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
		.setDMPermission(false),
	async execute(interaction) {
		const user = interaction.options.getUser('user');
		const reason = interaction.options.getString('reason') ?? 'No reason provided';
		const raw = (interaction.options.getString('duration') ?? '10m').trim();
		const ms = /^\d+$/.test(raw) ? Number(raw) * 60_000 : parseDuration(raw);
		if (!ms || ms < 5_000 || ms > MAX_TIMEOUT) return mod.fail(interaction, 'Invalid duration. Use something like `10m`, `2h` or `1d` (max 28d).');

		const member = await interaction.guild.members.fetch(user.id).catch(() => null);
		if (!member) return mod.fail(interaction, "That user isn't in this server.");
		const problem = mod.targetProblem(interaction, member, 'mute');
		if (problem) return mod.fail(interaction, problem);
		if (!member.moderatable) return mod.fail(interaction, "I can't timeout that member. Check my permissions and role position.");

		try {
			await member.timeout(ms, `${reason} (by ${interaction.user.tag})`);
		} catch (error) {
			return mod.fail(interaction, `Could not mute **${user.tag}**: ${error.message}`);
		}
		const until = Math.floor((Date.now() + ms) / 1000);
		return mod.done(interaction, {
			title: 'Member Timed Out', user, color: 0xffaa00,
			fields: [{ name: 'Until', value: `<t:${until}:f> (<t:${until}:R>)` }, { name: 'Reason', value: reason }],
		});
	},
};
