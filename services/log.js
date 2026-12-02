// Per-server admin log channel (/settings channel type:Log).
const guildSettings = require('./guildSettings');
const { createEmbed } = require('../utils/embed');

let client = null;

function init(c) {
	client = c;
}

async function log(guildId, title, description, color = 0x5e5e5e) {
	console.log(`[log ${guildId}] ${title}: ${description.replace(/\n/g, ' | ')}`);
	const channelId = guildId && guildSettings.get(guildId).logChannelId;
	if (!client || !channelId) return;
	try {
		const channel = await client.channels.fetch(channelId);
		await channel.send({ embeds: [createEmbed({ title, description: description.slice(0, 4096), color })], allowedMentions: { parse: [] } });
	} catch (err) {
		console.error('[log] Could not post to log channel:', err.message);
	}
}

module.exports = { init, log };
