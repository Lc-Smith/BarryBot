// Welcome message for new members, per server: guildSettings.welcome = { enabled, channelId, text }.
// Off until a channel is set. Placeholders: {user} (ping), {username}, {server}, {count} (member count).
// Needs the Server Members privileged intent (guildMemberAdd only fires with it).
const guildSettings = require('./guildSettings');
const { createEmbed } = require('../utils/embed');

const DEFAULT_TEXT = 'Welcome {user} to **{server}**! 🎉\n\nHave a look around and say hi.\n\nYou are member **#{count}**.';

const settings = (guildId) => guildSettings.get(guildId).welcome;

function render(text, member) {
	return text
		.replaceAll('{user}', `<@${member.id}>`)
		.replaceAll('{username}', member.displayName)
		.replaceAll('{server}', member.guild.name)
		.replaceAll('{count}', String(member.guild.memberCount));
}

function buildMessage(member) {
	const embed = createEmbed({ description: render(settings(member.guild.id).text || DEFAULT_TEXT, member).slice(0, 4096) })
		.setAuthor({ name: `${member.user.username} joined`, iconURL: member.user.displayAvatarURL() })
		.setThumbnail(member.user.displayAvatarURL({ size: 256 }));
	return {
		// Mentions inside embeds never ping, so the ping goes in the message text.
		content: `Welcome <@${member.id}> to ${member.guild.name}!`,
		embeds: [embed],
		allowedMentions: { users: [member.id] },
	};
}

/** Posts the welcome message. Returns the sent message, or null if disabled / no channel. */
async function send(member, { force = false } = {}) {
	const s = settings(member.guild.id);
	if (!force && (!s.enabled || member.user.bot)) return null;
	if (!s.channelId) return null;
	const channel = await member.client.channels.fetch(s.channelId);
	return channel.send(buildMessage(member));
}

function update(guildId, changes) {
	Object.assign(settings(guildId), changes);
	guildSettings.save();
}

module.exports = { DEFAULT_TEXT, settings, render, buildMessage, send, update };
