// Shared checks and logging for the moderation commands.
const { MessageFlags } = require('discord.js');
const { createEmbed } = require('./embed');
const { log } = require('../services/log');

/** Why the moderator can't act on this member, or null. `member` may be null (user not in the server). */
function targetProblem(interaction, member, action, user = member?.user) {
	if (user?.id === interaction.user.id) return `You can't ${action} yourself.`;
	if (user?.id === interaction.client.user.id) return `I can't ${action} myself.`;
	if (!member) return null;
	if (member.id === interaction.guild.ownerId) return `You can't ${action} the server owner.`;
	const mod = interaction.member;
	if (mod?.roles?.highest && interaction.user.id !== interaction.guild.ownerId
		&& member.roles.highest.comparePositionTo(mod.roles.highest) >= 0) {
		return `You can't ${action} someone with a role equal to or higher than yours.`;
	}
	return null;
}

function fail(interaction, text) {
	const payload = { content: text, flags: MessageFlags.Ephemeral };
	if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
	return interaction.reply(payload);
}

/** Public result embed + entry in the server's log channel. */
async function done(interaction, { title, user, color, fields = [] }) {
	const embed = createEmbed({ title, description: `**${user.tag}**`, color, fields, interaction });
	await (interaction.deferred ? interaction.editReply({ embeds: [embed] }) : interaction.reply({ embeds: [embed] }));
	const lines = [`**Member:** ${user} (\`${user.id}\`)`, `**By:** ${interaction.user}`, ...fields.map((f) => `**${f.name}:** ${f.value}`)];
	log(interaction.guildId, `🛡️ ${title}`, lines.join('\n'), color);
}

/** Best-effort DM to the member. Returns true if it was delivered. */
function notify(user, text) {
	return user.send(text).then(() => true, () => false);
}

module.exports = { targetProblem, fail, done, notify };
