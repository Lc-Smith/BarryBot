// Button-entry giveaways. Optional "required role" to enter; winners are pinged when it ends.
const crypto = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const store = require('./store');
const guildSettings = require('./guildSettings');
const { log } = require('./log');

let client = null;
const editTimers = new Map();

function init(c) {
	client = c;
	setInterval(checkDue, 10_000);
	checkDue();
}

const all = () => store.get().giveaways;
const ofGuild = (guildId) => Object.values(all()).filter((g) => g.guildId === guildId);
const ts = (ms) => Math.floor(ms / 1000);

function renderEmbed(g) {
	const ended = g.ended || g.cancelled;
	const lines = [
		g.description ? `${g.description}\n` : null,
		ended ? `**Ended** <t:${ts(g.endedAt || g.endsAt)}:R>` : `**Ends** <t:${ts(g.endsAt)}:R> (<t:${ts(g.endsAt)}:f>)`,
		`**Winners:** ${g.winnersCount}`,
		`**Entries:** ${g.entrants.length}`,
		`**Hosted by:** <@${g.hostId}>`,
	];
	if (g.requiredRoleId && !ended) lines.push(`**Required role:** <@&${g.requiredRoleId}>`);
	if (g.cancelled) lines.push('\n❌ **This giveaway was cancelled.**');
	else if (g.ended) lines.push(`\n🏆 **Winner${g.winners.length === 1 ? '' : 's'}:** ${g.winners.length ? g.winners.map((id) => `<@${id}>`).join(', ') : 'No valid entries'}`);

	return new EmbedBuilder()
		.setTitle(`🎉 ${g.prize}`)
		.setDescription(lines.filter((l) => l !== null).join('\n'))
		.setColor(ended ? 0x5e5e5e : config.color)
		.setFooter({ text: `Giveaway #${g.id}` })
		.setTimestamp(g.endsAt);
}

function renderComponents(g) {
	const ended = g.ended || g.cancelled;
	return [new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(`giveaway:enter:${g.id}`)
			.setStyle(ended ? ButtonStyle.Secondary : ButtonStyle.Success)
			.setEmoji('🎉')
			.setLabel(ended ? `Ended (${g.entrants.length})` : `Enter (${g.entrants.length})`)
			.setDisabled(Boolean(ended)),
	)];
}

async function fetchMessage(g) {
	const channel = await client.channels.fetch(g.channelId);
	return channel.messages.fetch(g.messageId);
}

// Entry clicks are batched into one message edit every few seconds (rate limits).
function scheduleEdit(g, delay = 3000) {
	if (editTimers.has(g.id)) return;
	editTimers.set(g.id, setTimeout(async () => {
		editTimers.delete(g.id);
		try {
			const msg = await fetchMessage(g);
			await msg.edit({ embeds: [renderEmbed(g)], components: renderComponents(g) });
		} catch (err) {
			console.error(`[giveaway] Could not update #${g.id}:`, err.message);
		}
	}, delay));
}

async function create({ channel, prize, description, durationMs, winnersCount, hostId, ping, requiredRoleId }) {
	const id = String(store.nextId('giveaway'));
	const g = {
		id, guildId: channel.guild.id, prize, description, winnersCount, hostId, requiredRoleId: requiredRoleId || null,
		channelId: channel.id, messageId: null,
		createdAt: Date.now(), endsAt: Date.now() + durationMs,
		entrants: [], winners: [], ended: false, cancelled: false,
	};
	const pingRole = ping && guildSettings.get(g.guildId).giveawayPingRoleId;
	const msg = await channel.send({
		content: pingRole ? `<@&${pingRole}>` : undefined,
		embeds: [renderEmbed(g)],
		components: renderComponents(g),
		allowedMentions: { roles: pingRole ? [pingRole] : [] },
	});
	g.messageId = msg.id;
	all()[id] = g;
	store.save();
	log(g.guildId, 'Giveaway started', `#${id} **${prize}** in <#${channel.id}>, ends <t:${ts(g.endsAt)}:R>`);
	return { giveaway: g, message: msg };
}

async function pickWinners(g, count, exclude = []) {
	const pool = g.entrants.filter((id) => !exclude.includes(id));
	// People who left the server (or lost the required role) can't win.
	const guild = client.guilds.cache.get(g.guildId);
	const winners = [];
	while (winners.length < count && pool.length) {
		const id = pool.splice(crypto.randomInt(pool.length), 1)[0];
		const member = guild ? await guild.members.fetch(id).catch(() => null) : true;
		if (!member) continue;
		if (g.requiredRoleId && member !== true && !member.roles.cache.has(g.requiredRoleId)) continue;
		winners.push(id);
	}
	return winners;
}

async function announce(g, winnerIds, reroll = false) {
	try {
		const channel = await client.channels.fetch(g.channelId);
		const content = winnerIds.length
			? `🎉 ${reroll ? 'New winner' : 'Congratulations'}${winnerIds.length === 1 ? '' : 's'} ${winnerIds.map((id) => `<@${id}>`).join(', ')}! You won **${g.prize}**! Contact <@${g.hostId}> to claim it.`
			: `No valid entries for **${g.prize}**, so nobody won. 😢`;
		await channel.send({
			content,
			reply: { messageReference: g.messageId, failIfNotExists: false },
			allowedMentions: { users: winnerIds },
		});
	} catch (err) {
		console.error(`[giveaway] Could not announce #${g.id}:`, err.message);
	}
}

async function end(id) {
	const g = all()[id];
	if (!g || g.ended || g.cancelled) return null;
	g.ended = true;
	g.endedAt = Date.now();
	store.save();
	g.winners = await pickWinners(g, g.winnersCount);
	store.save();

	scheduleEdit(g, 0);
	await announce(g, g.winners);
	log(g.guildId, 'Giveaway ended', `#${id} **${g.prize}**: winners ${g.winners.map((w) => `<@${w}>`).join(', ') || 'none'}`);
	return g;
}

async function reroll(id, count = 1) {
	const g = all()[id];
	if (!g || !g.ended) return null;
	const fresh = await pickWinners(g, count, g.winners);
	g.winners.push(...fresh);
	store.save();
	scheduleEdit(g, 0);
	await announce(g, fresh, true);
	log(g.guildId, 'Giveaway rerolled', `#${id} **${g.prize}**: new ${fresh.map((w) => `<@${w}>`).join(', ') || 'none'}`);
	return { giveaway: g, winners: fresh };
}

function cancel(id) {
	const g = all()[id];
	if (!g || g.ended || g.cancelled) return null;
	g.cancelled = true;
	g.endedAt = Date.now();
	store.save();
	scheduleEdit(g, 0);
	log(g.guildId, 'Giveaway cancelled', `#${id} **${g.prize}**`);
	return g;
}

function checkDue() {
	const now = Date.now();
	for (const g of Object.values(all())) {
		if (!g.ended && !g.cancelled && g.endsAt <= now) {
			end(g.id).catch((err) => console.error(`[giveaway] Failed to end #${g.id}:`, err));
		}
	}
}

/** Button handler: customId `giveaway:enter:<id>` / `giveaway:leave:<id>` */
async function handleButton(interaction, action, id) {
	const g = all()[id];
	if (!g) return interaction.reply({ content: 'This giveaway no longer exists.', flags: MessageFlags.Ephemeral });
	if (g.ended || g.cancelled) return interaction.reply({ content: 'This giveaway has ended.', flags: MessageFlags.Ephemeral });

	const userId = interaction.user.id;

	if (action === 'leave') {
		g.entrants = g.entrants.filter((e) => e !== userId);
		store.save();
		scheduleEdit(g);
		return interaction.update({ content: 'You left the giveaway.', components: [] });
	}

	if (g.entrants.includes(userId)) {
		return interaction.reply({
			content: 'You\'ve already entered this giveaway. Good luck! 🍀',
			components: [new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId(`giveaway:leave:${g.id}`).setLabel('Leave giveaway').setStyle(ButtonStyle.Danger),
			)],
			flags: MessageFlags.Ephemeral,
		});
	}

	if (g.requiredRoleId) {
		const roles = interaction.member?.roles;
		const has = roles?.cache ? roles.cache.has(g.requiredRoleId) : (roles || []).includes(g.requiredRoleId);
		if (!has) return interaction.reply({ content: `You need the <@&${g.requiredRoleId}> role to enter.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
	}

	g.entrants.push(userId);
	store.save();
	scheduleEdit(g);
	return interaction.reply({ content: '🎉 You\'re entered! Good luck.', flags: MessageFlags.Ephemeral });
}

module.exports = { init, create, end, reroll, cancel, all, ofGuild, handleButton };
