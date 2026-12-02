// Request system: panel buttons -> form (modal) -> review channel -> approve / deny / complete -> DM the member.
const {
	ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags,
	ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const config = require('../config');
const store = require('./store');
const guildSettings = require('./guildSettings');
const { log } = require('./log');
const requestConfig = require('../requests.config');

const STATUS = {
	pending: { color: 0xfaa61a, icon: '🕓', word: 'Pending review' },
	approved: { color: 0x57f287, icon: '✅', word: 'Approved' },
	denied: { color: 0xed4245, icon: '❌', word: 'Denied' },
	completed: { color: 0x5865f2, icon: '🎉', word: 'Completed' },
};

const cooldowns = new Map(); // userId -> last submit time
const pad = (id) => String(id).padStart(4, '0');
const ts = (ms) => Math.floor(ms / 1000);

// ── Config validation (runs once at startup so mistakes show up immediately) ──
function validateConfig() {
	const ids = new Set();
	const types = requestConfig.types || [];
	if (!types.length) throw new Error('requests.config.js: add at least one request type');
	if (types.length > 25) throw new Error('requests.config.js: max 25 request types (5 rows of 5 buttons)');
	for (const t of types) {
		if (!/^[a-z0-9_-]{1,40}$/i.test(t.id || '')) throw new Error(`requests.config.js: type id "${t.id}" must be letters/numbers/-/_ only`);
		if (ids.has(t.id)) throw new Error(`requests.config.js: duplicate type id "${t.id}"`);
		ids.add(t.id);
		if (!t.label || t.label.length > 80) throw new Error(`requests.config.js: type "${t.id}" needs a label (max 80 chars)`);
		if (!t.fields?.length || t.fields.length > 5) throw new Error(`requests.config.js: type "${t.id}" needs 1–5 fields`);
		const fieldIds = new Set();
		for (const f of t.fields) {
			if (!f.id || fieldIds.has(f.id)) throw new Error(`requests.config.js: type "${t.id}" has a missing/duplicate field id`);
			fieldIds.add(f.id);
			if (!f.label || f.label.length > 45) throw new Error(`requests.config.js: field "${t.id}.${f.id}" label must be 1–45 chars`);
			if (f.description && f.description.length > 100) throw new Error(`requests.config.js: field "${t.id}.${f.id}" description max 100 chars`);
			if (f.type === 'select' && (!f.options?.length || f.options.length > 25)) throw new Error(`requests.config.js: select "${t.id}.${f.id}" needs 1–25 options`);
		}
	}
}
validateConfig();

const getType = (id) => requestConfig.types.find((t) => t.id === id);

// ── Panel ──
function typeButtons() {
	const rows = [];
	const types = requestConfig.types;
	for (let i = 0; i < types.length; i += 5) {
		rows.push(new ActionRowBuilder().addComponents(types.slice(i, i + 5).map((t) => {
			const b = new ButtonBuilder()
				.setCustomId(`requests:open:${t.id}`)
				.setLabel(t.label)
				.setStyle(ButtonStyle[t.style] || ButtonStyle.Secondary);
			if (t.emoji) b.setEmoji(t.emoji);
			return b;
		})));
	}
	return rows;
}

function panelMessage() {
	const embed = new EmbedBuilder()
		.setTitle(requestConfig.panel?.title || 'Requests')
		.setDescription(requestConfig.panel?.description || 'Press a button below to make a request.')
		.setColor(config.color);
	return { embeds: [embed], components: typeButtons() };
}

// ── Form ──
function buildModal(type) {
	const modal = new ModalBuilder()
		.setCustomId(`requests:submit:${type.id}`)
		.setTitle(`${type.label} request`.slice(0, 45));

	for (const f of type.fields) {
		const label = new LabelBuilder().setLabel(f.label);
		if (f.description) label.setDescription(f.description);
		if (f.type === 'select') {
			const menu = new StringSelectMenuBuilder()
				.setCustomId(f.id)
				.setPlaceholder((f.placeholder || 'Choose one…').slice(0, 150))
				.setRequired(Boolean(f.required))
				.addOptions(f.options.map((o) => {
					const opt = { label: o.label.slice(0, 100), value: String(o.value ?? o.label).slice(0, 100) };
					if (o.description) opt.description = o.description.slice(0, 100);
					if (o.emoji) opt.emoji = o.emoji;
					return opt;
				}));
			if (!f.required) menu.setMinValues(0);
			label.setStringSelectMenuComponent(menu);
		} else {
			const input = new TextInputBuilder()
				.setCustomId(f.id)
				.setStyle(f.type === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
				.setRequired(Boolean(f.required))
				.setMaxLength(Math.min(f.max || (f.type === 'paragraph' ? 1000 : 200), 4000));
			if (f.min) input.setMinLength(f.min);
			if (f.placeholder) input.setPlaceholder(f.placeholder.slice(0, 100));
			label.setTextInputComponent(input);
		}
		modal.addLabelComponents(label);
	}
	return modal;
}

function readAnswers(interaction, type) {
	return type.fields.map((f) => {
		let value = '';
		try {
			if (f.type === 'select') {
				const picked = interaction.fields.getStringSelectValues(f.id);
				value = picked.map((v) => {
					const o = f.options.find((x) => String(x.value ?? x.label) === v);
					return o ? `${o.emoji ? `${o.emoji} ` : ''}${o.label}` : v;
				}).join(', ');
			} else {
				value = interaction.fields.getTextInputValue(f.id).trim();
			}
		} catch { /* optional field left empty */ }
		return { id: f.id, label: f.label, value };
	});
}

// ── Limits ──
function limitMessage(userId) {
	const { cooldownSeconds, maxPending } = config.requests; // bot-wide limits from .env
	const last = cooldowns.get(userId) || 0;
	const wait = last + cooldownSeconds * 1000 - Date.now();
	if (wait > 0) return `⏳ Please wait ${Math.ceil(wait / 1000)}s before making another request.`;
	if (maxPending) {
		const pending = Object.values(store.get().requests).filter((r) => r.userId === userId && r.status === 'pending').length;
		if (pending >= maxPending) return `📮 You already have ${pending} requests waiting for review. Please wait until some are handled.`;
	}
	return null;
}

// ── Review message ──
function summaryOf(req) {
	const first = req.answers.find((a) => a.value);
	return first ? first.value.split('\n')[0].slice(0, 80) : `Request #${pad(req.id)}`;
}

function reviewEmbed(req) {
	const type = getType(req.type) || { label: req.typeLabel || req.type };
	const st = STATUS[req.status];
	const embed = new EmbedBuilder()
		.setColor(st.color)
		.setAuthor({ name: req.userTag, iconURL: req.avatarUrl || undefined })
		.setTitle(`${type.emoji ? `${type.emoji} ` : ''}${type.label} — #${pad(req.id)}`.slice(0, 256))
		.setFooter({ text: `Request #${pad(req.id)} · User ID ${req.userId}` })
		.setTimestamp(req.createdAt);

	for (const a of req.answers.filter((x) => x.value)) {
		embed.addFields({ name: a.label, value: a.value.slice(0, 1024) });
	}

	let statusText = `${st.icon} **${st.word}**`;
	if (req.status !== 'pending' && req.reviewedBy) statusText += ` by <@${req.reviewedBy}> <t:${ts(req.reviewedAt)}:R>`;
	embed.addFields(
		{ name: 'Submitted by', value: `<@${req.userId}> (\`${req.userTag}\`)`, inline: true },
		{ name: 'Status', value: statusText, inline: true },
	);
	if (req.note) embed.addFields({ name: req.status === 'denied' ? 'Reason' : 'Note', value: req.note.slice(0, 1024) });
	return embed;
}

function reviewButtons(req) {
	const b = (action, label, style, emoji) => new ButtonBuilder().setCustomId(`requests:${action}:${req.id}`).setLabel(label).setStyle(style).setEmoji(emoji);
	const row = new ActionRowBuilder();
	if (req.status === 'pending') {
		row.addComponents(b('approve', 'Approve', ButtonStyle.Success, '✅'), b('deny', 'Deny', ButtonStyle.Danger, '✖️'));
	} else if (req.status === 'approved') {
		row.addComponents(b('complete', 'Mark completed', ButtonStyle.Primary, '🎉'), b('deny', 'Deny', ButtonStyle.Danger, '✖️'));
	} else {
		row.addComponents(b('reopen', 'Reopen', ButtonStyle.Secondary, '↩️'));
	}
	return [row];
}

// ── Submitting ──
async function submit(interaction, type) {
	const limit = limitMessage(interaction.user.id);
	if (limit) return interaction.reply({ content: limit, flags: MessageFlags.Ephemeral });
	const settings = guildSettings.get(interaction.guildId).requests;
	if (!settings.reviewChannelId) {
		return interaction.reply({ content: '⚠️ Requests aren\'t set up yet (no review channel). Please let a staff member know.', flags: MessageFlags.Ephemeral });
	}

	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	const channel = await interaction.client.channels.fetch(settings.reviewChannelId);

	const req = {
		id: store.nextId('request'),
		type: type.id,
		typeLabel: type.label,
		userId: interaction.user.id,
		userTag: interaction.user.username,
		avatarUrl: interaction.user.displayAvatarURL(),
		guildId: interaction.guildId,
		answers: readAnswers(interaction, type),
		status: 'pending',
		createdAt: Date.now(),
		log: [],
	};

	const pingRole = settings.pingRoleId;
	const message = await channel.send({
		content: pingRole ? `<@&${pingRole}> new request` : undefined,
		embeds: [reviewEmbed(req)],
		components: reviewButtons(req),
		allowedMentions: { roles: pingRole ? [pingRole] : [] },
	});
	req.channelId = channel.id;
	req.messageId = message.id;
	store.get().requests[req.id] = req;
	store.save();
	cooldowns.set(req.userId, Date.now());
	log(req.guildId, '📬 New request', `#${pad(req.id)} **${type.label}** by <@${req.userId}>: ${summaryOf(req)}`, STATUS.pending.color);

	const confirm = new EmbedBuilder()
		.setColor(STATUS.pending.color)
		.setTitle(`✅ Request #${pad(req.id)} sent`)
		.setDescription(`**${type.label}:** ${summaryOf(req)}\n\nThe team will review it soon. You'll get a DM when it's updated.`);
	await interaction.editReply({ embeds: [confirm] });
}

// ── Reviewing ──
async function notify(client, req) {
	const st = STATUS[req.status];
	const type = getType(req.type) || { label: req.typeLabel };
	const lines = {
		approved: 'Your request was **approved**! We\'ll let you know when it\'s done.',
		denied: 'Sorry, your request was **denied**.',
		completed: 'Your request is **done**! 🎉',
		pending: 'Your request was reopened and is back in the review queue.',
	};
	const embed = new EmbedBuilder()
		.setColor(st.color)
		.setTitle(`${st.icon} ${type.label} request #${pad(req.id)}`)
		.setDescription(`**${summaryOf(req)}**\n\n${lines[req.status]}`)
		.setFooter({ text: client.guilds.cache.get(req.guildId)?.name || 'Barry Bot' })
		.setTimestamp();
	if (req.note) embed.addFields({ name: req.status === 'denied' ? 'Reason' : 'Note', value: req.note.slice(0, 1024) });
	try {
		const user = await client.users.fetch(req.userId);
		await user.send({ embeds: [embed] });
		return true;
	} catch {
		return false; // DMs closed or user left
	}
}

const ALLOWED = {
	approve: { from: ['pending'], to: 'approved' },
	deny: { from: ['pending', 'approved'], to: 'denied' },
	complete: { from: ['approved'], to: 'completed' },
	reopen: { from: ['denied', 'completed'], to: 'pending' },
};

// Applies a status change from a review button/modal and updates the review message in place.
async function transition(interaction, req, action, note) {
	const rule = ALLOWED[action];
	if (!rule.from.includes(req.status)) {
		// Someone else got there first: just refresh the message to the current state.
		await interaction.update({ embeds: [reviewEmbed(req)], components: reviewButtons(req) });
		return interaction.followUp({ content: `That request is already **${STATUS[req.status].word.toLowerCase()}**.`, flags: MessageFlags.Ephemeral });
	}
	req.status = rule.to;
	req.note = rule.to === 'pending' ? null : (note ?? (rule.to === 'completed' ? req.note : null));
	req.reviewedBy = interaction.user.id;
	req.reviewedAt = Date.now();
	req.log.push({ status: rule.to, by: interaction.user.id, at: req.reviewedAt, note: note || undefined });
	store.save();

	await interaction.update({ embeds: [reviewEmbed(req)], components: reviewButtons(req) });
	const delivered = await notify(interaction.client, req);
	if (!delivered) {
		await interaction.followUp({ content: `⚠️ Couldn't DM <@${req.userId}> (DMs closed or they left). You may want to tell them directly.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
	}
}

function denyModal(req) {
	return new ModalBuilder()
		.setCustomId(`requests:denied:${req.id}`)
		.setTitle(`Deny request #${pad(req.id)}`)
		.addLabelComponents(new LabelBuilder()
			.setLabel('Reason (sent to the member)')
			.setDescription('Optional. Leave empty to deny without a reason.')
			.setTextInputComponent(new TextInputBuilder()
				.setCustomId('reason')
				.setStyle(TextInputStyle.Paragraph)
				.setRequired(false)
				.setMaxLength(1000)
				.setPlaceholder('e.g. Not available in good quality yet')));
}

function listOpen(guildId) {
	return Object.values(store.get().requests)
		.filter((r) => (r.status === 'pending' || r.status === 'approved') && (!guildId || r.guildId === guildId))
		.sort((a, b) => a.id - b.id);
}

module.exports = {
	STATUS, pad, getType, panelMessage, typeButtons, buildModal, limitMessage, submit,
	transition, denyModal, listOpen, summaryOf,
};
