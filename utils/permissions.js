const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const config = require('../config');
const guildSettings = require('../services/guildSettings');

const roleIdsOf = (member) => (member?.roles?.cache ? [...member.roles.cache.keys()] : member?.roles || []);

/**
 * Admin = bot owner, anyone with Manage Server, or a /settings admin role.
 * Accepts a GuildMember or an Interaction (interactions carry fresh permissions even when the member isn't cached).
 */
function isAdmin(subject) {
	if (!subject) return false;
	const isInteraction = 'applicationId' in subject;
	const member = isInteraction ? subject.member : subject;
	const guildId = isInteraction ? subject.guildId : subject.guild?.id;
	const userId = isInteraction ? subject.user.id : subject.id;
	if (!guildId) return false;
	if (config.ownerId && userId === config.ownerId) return true;
	const perms = isInteraction ? subject.memberPermissions : member?.permissions;
	if (perms?.has?.(PermissionFlagsBits.ManageGuild)) return true;
	const admins = guildSettings.get(guildId).adminRoleIds;
	return roleIdsOf(member).some((id) => admins.includes(id));
}

/** Staff = admin, or a /settings staff role. Same arguments as isAdmin. */
function isStaff(subject) {
	if (isAdmin(subject)) return true;
	const isInteraction = 'applicationId' in subject;
	const member = isInteraction ? subject.member : subject;
	const guildId = isInteraction ? subject.guildId : subject.guild?.id;
	if (!guildId) return false;
	const staff = guildSettings.get(guildId).staffRoleIds;
	return roleIdsOf(member).some((id) => staff.includes(id));
}

/** Returns true (and replies) if the user is NOT allowed. */
async function denyIfNotAdmin(interaction) {
	if (isAdmin(interaction)) return false;
	await interaction.reply({ content: 'Only server admins can use this.', flags: MessageFlags.Ephemeral });
	return true;
}

module.exports = { isAdmin, isStaff, denyIfNotAdmin };
