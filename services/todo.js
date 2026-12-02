// To-do board (per server, /settings channel type:To-do board): any message posted there is deleted and
// reposted by the bot as a task card. A task is in one of three states. The bot only shows reactions for the
// OTHER two states; click one to move the task. Done tasks move into a "✅ Completed" thread under the channel.
// Reacting ❌ or 🔨 on a card in that thread moves it back onto the board.
// Needs the Message Content privileged intent (otherwise the text arrives empty and the board is skipped).
const { EmbedBuilder, ChannelType } = require('discord.js');
const guildSettings = require('./guildSettings');

const ARCHIVE_NAME = '✅ Completed';
const STATES = {
	todo: { emoji: '❌', label: 'Not started', color: 0xe74c3c },
	wip: { emoji: '🔨', label: 'In progress', color: 0xf1c40f },
	done: { emoji: null, label: 'Done', color: 0x2ecc71 }, // per-server emoji, default ✅
};
const emojiOf = (state, s) => (state === 'done' ? s.doneEmoji || '✅' : STATES[state].emoji);

let enabled = true;
function setEnabled(value) {
	enabled = value;
}

/** Which state a reaction stands for (matches unicode emoji, or a custom emoji by id). */
function stateFromReaction(emoji, s) {
	for (const state of Object.keys(STATES)) {
		const e = emojiOf(state, s);
		const id = e.match(/:(\d+)>$/)?.[1];
		if (id ? emoji.id === id : emoji.name === e) return state;
	}
	return null;
}

const busy = new Set(); // message ids being updated, so our own reaction changes don't loop

function card(text, authorName, authorIcon, state, by, s) {
	const st = STATES[state];
	const embed = new EmbedBuilder()
		.setColor(st.color)
		.setAuthor(authorIcon ? { name: authorName, iconURL: authorIcon } : { name: authorName })
		.setDescription(text.slice(0, 4000) || '*(no text)*')
		.addFields({ name: 'Status', value: `${emojiOf(state, s)} **${st.label}**${by ? ` · <@${by}>` : ''}` })
		.setTimestamp();
	if (state === 'done') embed.setFooter({ text: 'React ❌ or 🔨 to move it back to the board' });
	return embed;
}

async function setReactions(message, state, s) {
	busy.add(message.id);
	try {
		await message.reactions.removeAll().catch(() => {});
		for (const other of Object.keys(STATES)) {
			if (other !== state) await message.react(emojiOf(other, s)).catch((e) => console.warn('[todo] react failed:', e.message));
		}
	} finally {
		setTimeout(() => busy.delete(message.id), 1500);
	}
}

/** The "✅ Completed" thread under the to-do channel (found by id or name, created if missing). */
async function archiveThread(channel, s) {
	if (s.archiveThreadId) {
		const t = await channel.client.channels.fetch(s.archiveThreadId).catch(() => null);
		if (t) return t;
	}
	const active = await channel.threads.fetchActive().catch(() => null);
	const archived = await channel.threads.fetchArchived().catch(() => null);
	let thread = active?.threads.find((t) => t.name === ARCHIVE_NAME) || archived?.threads.find((t) => t.name === ARCHIVE_NAME);
	if (!thread) {
		thread = await channel.threads.create({ name: ARCHIVE_NAME, type: ChannelType.PublicThread, autoArchiveDuration: 10080, reason: 'Completed to-do tasks' });
	}
	s.archiveThreadId = thread.id;
	guildSettings.save();
	return thread;
}

/** messageCreate: turn a message in the to-do channel into a task card. */
async function onMessage(message) {
	if (!enabled || !message.guildId) return;
	const s = guildSettings.get(message.guildId).todo;
	if (!s.channelId || message.channelId !== s.channelId) return;
	if (message.author.bot || message.webhookId || message.system) return;

	const files = [...message.attachments.values()].map((a) => ({ attachment: a.url, name: a.name }));
	const embed = card(message.content, message.member?.displayName || message.author.username, message.author.displayAvatarURL(), 'todo', null, s);
	const sent = await message.channel.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
	await message.delete().catch(() => {});
	await setReactions(sent, 'todo', s);
}

/** messageReactionAdd: someone clicked a state reaction on a task card (on the board or in Completed). */
async function onReaction(reaction, user) {
	if (!enabled || user.bot) return;
	if (reaction.partial) await reaction.fetch().catch(() => null);
	const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
	if (!message?.guildId) return;
	const s = guildSettings.get(message.guildId).todo;
	if (!s.channelId) return;
	const onBoard = message.channelId === s.channelId;
	const inArchive = !onBoard && message.channelId === s.archiveThreadId;
	if (!onBoard && !inArchive) return;
	if (message.author.id !== message.client.user.id || !message.embeds[0]?.fields?.length) return;
	if (busy.has(message.id)) return;

	const state = stateFromReaction(reaction.emoji, s);
	if (!state) {
		await reaction.users.remove(user.id).catch(() => {});
		return;
	}
	const old = message.embeds[0];
	const embed = card(old.description ?? '', old.author?.name ?? 'Unknown', old.author?.iconURL, state, state === 'todo' ? null : user.id, s);
	const files = [...message.attachments.values()].map((a) => ({ attachment: a.url, name: a.name }));

	// Done on the board -> move into Completed. Not done in Completed -> move back to the board.
	let target = null;
	if (onBoard && state === 'done') target = await archiveThread(message.channel, s);
	else if (inArchive && state !== 'done') target = await message.client.channels.fetch(s.channelId);

	if (!target) {
		await message.edit({ embeds: [embed], allowedMentions: { parse: [] } });
		await setReactions(message, state, s);
		return;
	}
	if (target.archived) await target.setArchived(false).catch(() => {});
	busy.add(message.id);
	const moved = await target.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
	await message.delete().catch(() => {});
	await setReactions(moved, state, s);
}

module.exports = { onMessage, onReaction, setEnabled, STATES };
