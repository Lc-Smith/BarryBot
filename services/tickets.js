// Support tickets: a panel with "open ticket" buttons; each ticket is a private thread under the panel's
// channel with the member and the staff roles. Closing locks + archives the thread and saves a transcript.
const {
	ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, ModalBuilder,
	TextInputBuilder, TextInputStyle, MessageFlags, AttachmentBuilder,
} = require('discord.js');
const config = require('../config');
const store = require('./store');
const guildSettings = require('./guildSettings');
const perms = require('../utils/permissions');
const { log } = require('./log');

// Ticket topics shown as buttons on the panel. id is used in custom IDs, so keep it short.
const TOPICS = {
	help: { label: 'General help', emoji: '❓', style: ButtonStyle.Primary, hint: 'What do you need help with?' },
	bug: { label: 'Bug / crash', emoji: '🐛', style: ButtonStyle.Secondary, hint: 'What happened, what did you expect, and how can we reproduce it?' },
	report: { label: 'Report a member', emoji: '🚩', style: ButtonStyle.Danger, hint: 'Who, what happened, and when? Screenshots help.' },
};

const data = () => {
	const d = store.get();
	d.tickets ??= { open: {}, closed: [] };
	return d.tickets;
};

const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });

// Staff = admins (owner, Manage Server, /settings admin roles) + /settings staff roles.
const isStaff = (interaction) => perms.isStaff(interaction);
const staffRoleIds = (guildId) => {
	const s = guildSettings.get(guildId);
	return [...new Set([...s.staffRoleIds, ...s.adminRoleIds])];
};

// ---------- panel ----------

function panelMessage() {
	const embed = new EmbedBuilder()
		.setColor(config.color)
		.setTitle('🎫 Need a hand?')
		.setDescription([
			'Pick what it\'s about below and a **private ticket** will open that only you and the staff team can see.',
			'',
			'❓ **General help**: questions about the server, a bot or your account',
			'🐛 **Bug / crash**: something broken? Tell us how to make it happen',
			'🚩 **Report a member**: rule breaking, spam, harassment',
			'',
			'*One open ticket per person.*',
		].join('\n'));
	const row = new ActionRowBuilder().addComponents(Object.entries(TOPICS).map(([id, t]) =>
		new ButtonBuilder().setCustomId(`tickets:open:${id}`).setLabel(t.label).setEmoji(t.emoji).setStyle(t.style)));
	return { embeds: [embed], components: [row] };
}

// ---------- opening ----------

/** Button on the panel: show the form (or point at the ticket they already have). */
async function openButton(interaction, topicId) {
	const topic = TOPICS[topicId];
	if (!topic) return interaction.reply(ephemeral('That button is out of date. Ask staff to repost the panel.'));
	const existing = await findOpenTicket(interaction.client, interaction.user.id, interaction.guildId);
	if (existing) return interaction.reply(ephemeral(`You already have an open ticket: <#${existing}>`));

	return interaction.showModal(new ModalBuilder()
		.setCustomId(`tickets:modal:${topicId}`)
		.setTitle(`${topic.label} ticket`)
		.addComponents(
			new ActionRowBuilder().addComponents(new TextInputBuilder()
				.setCustomId('subject').setLabel('Subject').setStyle(TextInputStyle.Short)
				.setMaxLength(80).setRequired(true)),
			new ActionRowBuilder().addComponents(new TextInputBuilder()
				.setCustomId('details').setLabel('Details').setPlaceholder(topic.hint.slice(0, 100))
				.setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true)),
		));
}

/** Form submitted: create the private thread. */
async function create(interaction, topicId) {
	const topic = TOPICS[topicId] ?? TOPICS.help;
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });

	const existing = await findOpenTicket(interaction.client, interaction.user.id, interaction.guildId);
	if (existing) return interaction.editReply(`You already have an open ticket: <#${existing}>`);

	const channel = interaction.channel;
	if (!channel || channel.type !== ChannelType.GuildText) {
		return interaction.editReply('Tickets only work from a panel in a normal text channel.');
	}

	const number = store.nextId('ticket');
	const subject = interaction.fields.getTextInputValue('subject').trim();
	const details = interaction.fields.getTextInputValue('details').trim();
	const name = `${topic.emoji}・${String(number).padStart(4, '0')}-${interaction.user.username}`.slice(0, 100);

	let thread;
	try {
		thread = await channel.threads.create({
			name,
			type: ChannelType.PrivateThread,
			invitable: false,
			autoArchiveDuration: 10080, // 7 days of quiet before Discord hides it
			reason: `Ticket #${number} for ${interaction.user.tag}`,
		});
	} catch (err) {
		console.error('[tickets] Could not create thread:', err.message);
		return interaction.editReply('I couldn\'t create your ticket (missing **Create Private Threads** permission?). Please tell a staff member.');
	}

	await thread.members.add(interaction.user.id).catch(() => {});
	const staffRoles = staffRoleIds(interaction.guildId);
	if (!staffRoles.length) await thread.members.add(interaction.guild.ownerId).catch(() => {});

	const embed = new EmbedBuilder()
		.setColor(config.color)
		.setTitle(`${topic.emoji} Ticket #${number}: ${subject}`.slice(0, 256))
		.setDescription(details)
		.addFields(
			{ name: 'Opened by', value: `${interaction.user}`, inline: true },
			{ name: 'Topic', value: topic.label, inline: true },
			{ name: 'Claimed by', value: '*Nobody yet*', inline: true },
		)
		.setFooter({ text: 'Staff will be with you soon. Add any screenshots or logs below.' })
		.setTimestamp();
	const controls = new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(`tickets:claim:${thread.id}`).setLabel('Claim').setEmoji('🙋').setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setCustomId(`tickets:close:${thread.id}`).setLabel('Close').setEmoji('🔒').setStyle(ButtonStyle.Danger),
	);

	// Mentioning the staff roles adds everyone in them to the private thread.
	const mentions = [`${interaction.user}`, ...staffRoles.map((id) => `<@&${id}>`)].join(' ');
	const first = await thread.send({
		content: mentions,
		embeds: [embed],
		components: [controls],
		allowedMentions: { users: [interaction.user.id], roles: staffRoles },
	});
	await first.pin().catch(() => {});

	data().open[thread.id] = {
		number, guildId: interaction.guildId, userId: interaction.user.id, topic: topicId, subject,
		channelId: channel.id, messageId: first.id, openedAt: Date.now(), claimedBy: null,
	};
	store.save();

	await log(interaction.guildId, '🎫 Ticket opened', `#${number} **${subject}** (${topic.label}) by ${interaction.user} → ${thread}`, 0x3498db);
	return interaction.editReply(`Your ticket is open: ${thread}`);
}

/** The thread ID of this user's open ticket, or null. Forgets tickets whose thread was deleted. */
async function findOpenTicket(client, userId, guildId) {
	const open = data().open;
	for (const [threadId, t] of Object.entries(open)) {
		if (t.userId !== userId || (t.guildId && t.guildId !== guildId)) continue;
		const thread = await client.channels.fetch(threadId).catch(() => null);
		if (thread && !thread.locked) return threadId;
		delete open[threadId];
		store.save();
	}
	return null;
}

// ---------- claim / close ----------

async function claim(interaction, threadId) {
	const t = data().open[threadId];
	if (!t) return interaction.reply(ephemeral('This ticket is already closed.'));
	if (!isStaff(interaction)) return interaction.reply(ephemeral('Only staff can claim tickets.'));

	t.claimedBy = interaction.user.id;
	store.save();
	const embed = EmbedBuilder.from(interaction.message.embeds[0]);
	const fields = (embed.data.fields || []).map((f) => (f.name === 'Claimed by' ? { ...f, value: `${interaction.user}` } : f));
	embed.setFields(fields);
	await interaction.update({ embeds: [embed] });
	await interaction.channel.send({ content: `🙋 ${interaction.user} has claimed this ticket.`, allowedMentions: { parse: [] } });
}

/** Close button: ask for an optional reason. */
async function closeButton(interaction, threadId) {
	const t = data().open[threadId];
	if (!t) return interaction.reply(ephemeral('This ticket is already closed.'));
	if (t.userId !== interaction.user.id && !isStaff(interaction)) {
		return interaction.reply(ephemeral('Only the person who opened this ticket or staff can close it.'));
	}
	return interaction.showModal(new ModalBuilder()
		.setCustomId(`tickets:closemodal:${threadId}`)
		.setTitle(`Close ticket #${t.number}`)
		.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
			.setCustomId('reason').setLabel('Reason (optional)').setStyle(TextInputStyle.Short)
			.setMaxLength(200).setRequired(false))));
}

/** Close from the modal or from /tickets close. */
async function close(interaction, threadId, reason) {
	const t = data().open[threadId];
	if (!t) return interaction.reply(ephemeral('This ticket is already closed.'));
	if (t.userId !== interaction.user.id && !isStaff(interaction)) {
		return interaction.reply(ephemeral('Only the person who opened this ticket or staff can close it.'));
	}
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });

	const thread = await interaction.client.channels.fetch(threadId).catch(() => null);
	reason = (reason || '').trim() || 'No reason given';

	let transcript = null;
	if (thread) {
		transcript = await buildTranscript(thread, t).catch((err) => {
			console.error('[tickets] Transcript failed:', err.message);
			return null;
		});
		await thread.send({
			embeds: [new EmbedBuilder().setColor(0xe74c3c).setTitle('🔒 Ticket closed')
				.setDescription(`Closed by ${interaction.user}\n**Reason:** ${reason}`).setTimestamp()],
			allowedMentions: { parse: [] },
		}).catch(() => {});
		// Disable the buttons on the first message.
		const first = await thread.messages.fetch(t.messageId).catch(() => null);
		if (first) await first.edit({ components: [] }).catch(() => {});
		await thread.setLocked(true, 'Ticket closed').catch(() => {});
		await thread.setArchived(true, 'Ticket closed').catch(() => {});
	}

	delete data().open[threadId];
	const d = data();
	d.closed.push({ ...t, threadId, closedAt: Date.now(), closedBy: interaction.user.id, reason });
	if (d.closed.length > 500) d.closed.splice(0, d.closed.length - 500);
	store.save();

	const summary = `#${t.number} **${t.subject}** (opened by <@${t.userId}>) closed by ${interaction.user}\n**Reason:** ${reason}`;
	await postTranscript(interaction.client, interaction.guildId, summary, transcript, t.number);

	// Let the member know, with their copy of the transcript.
	if (t.userId !== interaction.user.id) {
		const user = await interaction.client.users.fetch(t.userId).catch(() => null);
		await user?.send({
			content: `Your ticket **#${t.number}: ${t.subject}** on ${interaction.guild?.name ?? 'the server'} was closed.\n**Reason:** ${reason}`,
			files: transcript ? [transcriptFile(transcript, t.number)] : [],
		}).catch(() => {});
	}
	return interaction.editReply(`Ticket #${t.number} closed.`);
}

async function buildTranscript(thread, t) {
	const all = [];
	let before;
	for (let page = 0; page < 20; page++) { // up to 2000 messages
		const batch = await thread.messages.fetch({ limit: 100, before });
		if (!batch.size) break;
		all.push(...batch.values());
		before = batch.last().id;
		if (batch.size < 100) break;
	}
	all.reverse();
	const lines = [
		`Ticket #${t.number}: ${t.subject}`,
		`Topic: ${TOPICS[t.topic]?.label ?? t.topic}`,
		`Opened: ${new Date(t.openedAt).toISOString()} by user ${t.userId}`,
		'='.repeat(60),
	];
	for (const m of all) {
		const time = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 19);
		const parts = [];
		if (m.content) parts.push(m.content);
		for (const e of m.embeds) parts.push(`[embed] ${[e.title, e.description].filter(Boolean).join(' - ')}`);
		for (const a of m.attachments.values()) parts.push(`[file] ${a.name} ${a.url}`);
		lines.push(`[${time}] ${m.author?.tag ?? 'unknown'}: ${parts.join('\n    ') || '(no text)'}`);
	}
	return lines.join('\n');
}

const transcriptFile = (text, number) =>
	new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `ticket-${String(number).padStart(4, '0')}.txt` });

async function postTranscript(client, guildId, summary, transcript, number) {
	const s = guildSettings.get(guildId);
	const channelId = s.tickets.logChannelId || s.logChannelId;
	console.log(`[tickets] ${summary.replace(/\n/g, ' | ')}`);
	if (!channelId) return;
	try {
		const channel = await client.channels.fetch(channelId);
		await channel.send({
			embeds: [new EmbedBuilder().setColor(0xe74c3c).setTitle('🔒 Ticket closed').setDescription(summary).setTimestamp()],
			files: transcript ? [transcriptFile(transcript, number)] : [],
			allowedMentions: { parse: [] },
		});
	} catch (err) {
		console.error('[tickets] Could not post transcript:', err.message);
	}
}

/** /tickets add|remove: change who can see a ticket. */
async function setMember(interaction, user, add) {
	const t = data().open[interaction.channelId];
	if (!t) return interaction.reply(ephemeral('Run this inside an open ticket thread.'));
	if (add) await interaction.channel.members.add(user.id);
	else await interaction.channel.members.remove(user.id);
	return interaction.reply({ content: `${add ? '➕ Added' : '➖ Removed'} ${user} ${add ? 'to' : 'from'} this ticket.`, allowedMentions: { parse: [] } });
}

module.exports = { TOPICS, panelMessage, openButton, create, claim, closeButton, close, setMember, isStaff, data };
