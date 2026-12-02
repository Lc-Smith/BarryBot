// Reaction-role panels. Each panel is one bot message; its list is stored in
// db.rrlists under the panel message id (= list id).
//
//   style "reactions": players react with an option's emoji to get the role and
//                      remove the reaction to drop it.
//   style "menu":      one dropdown; every picked option toggles that role.
//   mode "auto":       reactions when every option has its own emoji (max 20), else menu.
//
// Admin text format (modal): first line = title, following plain lines = description,
// then one option per line starting with "- ":
//   - 🪓 Woodcutter - chops trees      (role found by name, text after " - " = description)
//   - <@&123456789012345678> Donator   (role by mention or raw id, label after it)
const {
	EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, PermissionFlagsBits, MessageFlags,
} = require('discord.js');
const config = require('../config');
const store = require('./store');
const guildSettings = require('./guildSettings');
const { log } = require('./log');

const MAX_REACTIONS = 20; // Discord limit of distinct reactions per message
const MAX_OPTIONS = 25; // Discord limit of options per dropdown
const REACTION_DELAY_MS = 1200; // settle quick add/remove spam before touching roles

const DANGEROUS = [
	'Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageWebhooks', 'ManageMessages',
	'ManageNicknames', 'ManageGuildExpressions', 'ManageEvents', 'ManageThreads', 'KickMembers',
	'BanMembers', 'ModerateMembers', 'MentionEveryone', 'ViewAuditLog', 'MuteMembers', 'DeafenMembers', 'MoveMembers',
].map((name) => PermissionFlagsBits[name]).filter(Boolean);

const CUSTOM_EMOJI = /^<(a?):(\w{1,32}):(\d{17,20})>$/;
const UNICODE_EMOJI = /^(?:\p{RI}{2}|[#*0-9]️?⃣|\p{Extended_Pictographic}(?:️|\p{EMod})?(?:‍\p{Extended_Pictographic}(?:️|\p{EMod})?)*)$/u;

let client = null;
const cooldowns = new Map(); // `${listId}:${userId}:${roleId}` -> last toggle time (dropdown)
const pending = new Map(); // `${listId}:${userId}:${roleId}` -> { want, timer } (reactions)

function init(c) {
	client = c;
}

const lists = () => store.get().rrlists;
const getList = (id) => lists()[id] || null;
const allLists = (guildId) => Object.values(lists()).filter((l) => !guildId || l.guildId === guildId);

// ── Emoji helpers ─────────────────────────────────────────────

function isEmoji(text) {
	return CUSTOM_EMOJI.test(text) || UNICODE_EMOJI.test(text);
}

/** Comparable key: custom emoji id, or the unicode text without variation selectors. */
function emojiKey(emoji) {
	if (!emoji) return null;
	if (typeof emoji === 'string') {
		const m = emoji.match(CUSTOM_EMOJI);
		return m ? m[3] : emoji.replace(/️/g, '');
	}
	return emoji.id || (emoji.name || '').replace(/️/g, '');
}

/** For select-menu options. */
function componentEmoji(emoji) {
	const m = emoji.match(CUSTOM_EMOJI);
	return m ? { id: m[3], name: m[2], animated: m[1] === 'a' } : { name: emoji };
}

// ── Safety ────────────────────────────────────────────────────

function blockedRoleIds(guildId) {
	return new Set(guildSettings.get(guildId).rrBlockedRoleIds);
}

/** Returns why a role can't be on a panel, or null if it's fine. */
function roleProblem(role) {
	if (!role) return 'that role no longer exists';
	if (role.id === role.guild.id) return '@everyone can\'t be a reaction role';
	if (role.managed) return `${role.name} is managed by a bot/integration`;
	if (blockedRoleIds(role.guild.id).has(role.id)) return `${role.name} is blocked from role panels (/settings)`;
	if (DANGEROUS.some((perm) => role.permissions.has(perm))) return `${role.name} has moderator/admin permissions`;
	if (!role.editable) return `${role.name} is above my highest role (drag my role above it in Server Settings → Roles)`;
	return null;
}

// ── Parsing the admin text ────────────────────────────────────

function findRoleByName(guild, name) {
	const lower = name.trim().toLowerCase();
	if (!lower) return null;
	return guild.roles.cache.find((r) => r.name.toLowerCase() === lower) || null;
}

function splitLabel(text) {
	const i = text.indexOf(' - ');
	return i === -1 ? [text.trim(), null] : [text.slice(0, i).trim(), text.slice(i + 3).trim() || null];
}

function parseOption(line, guild) {
	let rest = line.replace(/^[-•*]\s*/, '').trim();
	let emoji = null;
	const first = rest.split(/\s+/)[0];
	if (first && isEmoji(first)) {
		emoji = first;
		rest = rest.slice(first.length).trim();
	}
	if (emoji) {
		const custom = emoji.match(CUSTOM_EMOJI);
		if (custom && !guild.client.emojis.cache.has(custom[3])) {
			return { error: `I can't use the emoji ${emoji} (it must be from a server I'm in)` };
		}
	}

	let role;
	let name;
	let desc = null;
	const byId = rest.match(/^(?:<@&(\d{17,20})>|(\d{17,20}))\s*(.*)$/);
	if (byId) {
		role = guild.roles.cache.get(byId[1] || byId[2]);
		if (!role) return { error: `No role with id ${byId[1] || byId[2]}` };
		const label = byId[3].replace(/^-\s*/, '').trim();
		// A label equal to the role's own name is kept whole, even if it contains " - ".
		[name, desc] = label.toLowerCase() === role.name.toLowerCase() ? [label, null] : splitLabel(label);
		name ||= role.name;
	} else {
		role = findRoleByName(guild, rest);
		if (role) {
			name = rest;
		} else {
			[name, desc] = splitLabel(rest);
			role = findRoleByName(guild, name);
		}
		if (!role) return { error: `No role called "${name || rest}" (use the exact role name, or <@&roleId>)` };
	}

	const problem = roleProblem(role);
	if (problem) return { error: problem };
	return { option: { roleId: role.id, name: name.slice(0, 80), desc: desc ? desc.slice(0, 100) : null, emoji } };
}

/** Parses the modal text into { title, description, roles, errors }. */
function parseText(text, guild) {
	const errors = [];
	const roles = [];
	let title = null;
	const descLines = [];

	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line) {
			if (title !== null && !roles.length) descLines.push('');
			continue;
		}
		if (/^[-•*]\s/.test(line) || /^[-•*]<@&/.test(line)) {
			const { option, error } = parseOption(line, guild);
			if (error) {
				errors.push(`\`${line.slice(0, 80)}\`: ${error}`);
				continue;
			}
			if (roles.some((o) => o.roleId === option.roleId)) errors.push(`\`${line.slice(0, 80)}\`: that role is already on the panel`);
			else if (option.emoji && roles.some((o) => emojiKey(o.emoji) === emojiKey(option.emoji))) errors.push(`\`${line.slice(0, 80)}\`: that emoji is already used`);
			else roles.push(option);
		} else if (title === null) {
			title = line.slice(0, 256);
		} else if (!roles.length) {
			descLines.push(raw.trimEnd());
		} else {
			errors.push(`\`${line.slice(0, 80)}\`: text after the options must start with "- "`);
		}
	}

	if (roles.length > MAX_OPTIONS) errors.push(`A panel can have at most ${MAX_OPTIONS} options (you have ${roles.length}).`);
	return { title: title || 'Pick your roles', description: descLines.join('\n').trim().slice(0, 1500) || null, roles, errors };
}

/** Turns a list back into the editable text format. */
function toText(list) {
	const lines = [list.title];
	if (list.description) lines.push(list.description);
	lines.push('');
	for (const o of list.roles) {
		lines.push(`- ${o.emoji ? `${o.emoji} ` : ''}<@&${o.roleId}> ${o.name}${o.desc ? ` - ${o.desc}` : ''}`);
	}
	return lines.join('\n');
}

/** Effective style for a mode, or { error }. */
function resolveStyle(mode, roles) {
	const allEmoji = roles.every((o) => o.emoji);
	if (mode === 'reactions') {
		if (!allEmoji) return { error: 'Reaction panels need an emoji on every option.' };
		if (roles.length > MAX_REACTIONS) return { error: `Reaction panels can have at most ${MAX_REACTIONS} options. Use the menu style.` };
		return { style: 'reactions' };
	}
	if (mode === 'menu') return { style: 'menu' };
	return { style: roles.length && allEmoji && roles.length <= MAX_REACTIONS ? 'reactions' : 'menu' };
}

// ── Building / syncing the panel message ──────────────────────

function buildPanel(list) {
	const lines = list.roles.map((o) => `${o.emoji ? `${o.emoji} ` : '• '}**${o.name}**${o.desc ? ` — ${o.desc}` : ''}`);
	const parts = [];
	if (list.description) parts.push(list.description);
	parts.push(lines.length ? lines.join('\n') : '*No roles on this panel yet.*');

	const footer = !list.roles.length ? 'Reaction roles'
		: list.style === 'reactions' ? 'React to get a role · remove your reaction to drop it'
			: 'Pick roles from the menu to toggle them on or off';

	const embed = new EmbedBuilder()
		.setColor(config.color)
		.setTitle(list.title)
		.setDescription(parts.join('\n\n').slice(0, 4096))
		.setFooter({ text: footer });

	const components = [];
	if (list.style === 'menu' && list.roles.length) {
		const menu = new StringSelectMenuBuilder()
			.setCustomId(`rr:pick:${list.id}`)
			.setPlaceholder('Pick a role to add or remove…')
			.setMinValues(1)
			.setMaxValues(list.roles.length)
			.addOptions(list.roles.map((o) => {
				const opt = { label: o.name.slice(0, 100), value: o.roleId };
				if (o.desc) opt.description = o.desc.slice(0, 100);
				if (o.emoji) opt.emoji = componentEmoji(o.emoji);
				return opt;
			}));
		components.push(new ActionRowBuilder().addComponents(menu));
	}
	return { embeds: [embed], components, allowedMentions: { parse: [] } };
}

async function syncReactions(message, list) {
	const warnings = [];
	if (list.style !== 'reactions') {
		if (message.reactions.cache.size) await message.reactions.removeAll().catch(() => warnings.push('Couldn\'t clear old reactions (I need Manage Messages).'));
		return warnings;
	}
	const wanted = new Set(list.roles.map((o) => emojiKey(o.emoji)));
	for (const reaction of message.reactions.cache.values()) {
		if (!wanted.has(emojiKey(reaction.emoji))) {
			await reaction.remove().catch(() => warnings.push(`Couldn't remove the old ${reaction.emoji} reaction (I need Manage Messages).`));
		}
	}
	for (const o of list.roles) {
		const existing = message.reactions.cache.find((r) => emojiKey(r.emoji) === emojiKey(o.emoji));
		if (existing?.me) continue;
		await message.react(o.emoji).catch((err) => warnings.push(`Couldn't react with ${o.emoji}: ${err.message}`));
	}
	return warnings;
}

async function fetchPanelMessage(list) {
	const channel = await client.channels.fetch(list.channelId).catch(() => null);
	if (!channel) return null;
	return channel.messages.fetch(list.id).catch(() => null);
}

/** Posts a new panel. Returns { list, warnings } or { error }. */
async function createPanel(channel, parsed, mode, userId) {
	const { style, error } = resolveStyle(mode, parsed.roles);
	if (error) return { error };
	const draft = { id: 'pending', title: parsed.title, description: parsed.description, roles: parsed.roles, mode, style };
	const message = await channel.send(buildPanel(draft));
	const list = { ...draft, id: message.id, channelId: channel.id, guildId: channel.guild.id, createdBy: userId, createdAt: Date.now() };
	if (style === 'menu' && list.roles.length) await message.edit(buildPanel(list)); // customId needs the real id
	lists()[list.id] = list;
	store.save();
	const warnings = await syncReactions(message, list);
	log(channel.guild.id, 'Reaction roles', `<@${userId}> created panel "${list.title}" in <#${channel.id}> (${list.roles.length} roles, ${style}).`);
	return { list, warnings };
}

/** Applies changes (title/description/roles/mode) to an existing panel. Returns { list, warnings } or { error }. */
async function updatePanel(listId, changes, userId) {
	const old = getList(listId);
	if (!old) return { error: 'That panel no longer exists.' };
	const next = { ...old, ...changes };
	const { style, error } = resolveStyle(next.mode, next.roles);
	if (error) return { error };
	next.style = style;

	const message = await fetchPanelMessage(old);
	if (!message) return { error: 'I couldn\'t find the panel message any more (deleted?). Use `/reactroles remove` to forget it.' };
	await message.edit(buildPanel(next));
	lists()[listId] = next;
	store.save();
	const warnings = await syncReactions(message, next);
	log(old.guildId, 'Reaction roles', `<@${userId}> updated panel "${next.title}" (${next.roles.length} roles, ${style}).`);
	return { list: next, warnings };
}

async function removePanel(listId, deleteMessage, userId) {
	const list = getList(listId);
	if (!list) return 'That panel no longer exists.';
	delete lists()[listId];
	store.save();
	let note = '';
	const message = await fetchPanelMessage(list);
	if (message) {
		if (deleteMessage) await message.delete().catch(() => { note = ' (couldn\'t delete the message)'; });
		else await message.edit({ components: [] }).catch(() => {});
	}
	log(list.guildId, 'Reaction roles', `<@${userId}> removed panel "${list.title}".`);
	return `Removed panel **${list.title}**${note}.`;
}

// ── Players using panels ──────────────────────────────────────

async function freshMember(guild, userId) {
	return guild.members.fetch({ user: userId, force: true }).catch(() => null);
}

function isRrId(customId) {
	return typeof customId === 'string' && customId.startsWith('rr:');
}

/** Dropdown on a menu panel: every picked option toggles its role. */
async function handleInteraction(interaction) {
	const [, action, listId] = interaction.customId.split(':');
	if (action !== 'pick' || !interaction.isStringSelectMenu()) return;
	const list = getList(listId);
	if (!list) return interaction.reply({ content: 'This panel isn\'t active any more.', flags: MessageFlags.Ephemeral });

	// Re-sending the same components resets the dropdown, so the same option can be picked again.
	await interaction.update({ components: buildPanel(list).components });

	const member = await freshMember(interaction.guild, interaction.user.id);
	if (!member) return interaction.followUp({ content: 'Couldn\'t look you up, try again.', flags: MessageFlags.Ephemeral });

	const now = Date.now();
	const results = [];
	for (const roleId of interaction.values) {
		const option = list.roles.find((o) => o.roleId === roleId);
		if (!option) continue;
		const key = `${listId}:${member.id}:${roleId}`;
		const wait = (cooldowns.get(key) || 0) + config.rr.cooldownMs - now;
		if (wait > 0) {
			results.push(`⏳ **${option.name}**: wait ${Math.ceil(wait / 1000)}s before toggling it again`);
			continue;
		}
		const role = interaction.guild.roles.cache.get(roleId);
		const problem = roleProblem(role);
		if (problem) {
			results.push(`⚠️ **${option.name}**: can't be given right now (${problem})`);
			continue;
		}
		try {
			if (member.roles.cache.has(roleId)) {
				await member.roles.remove(roleId, `Reaction roles: ${list.title}`);
				results.push(`➖ Removed **${option.name}**`);
			} else {
				await member.roles.add(roleId, `Reaction roles: ${list.title}`);
				results.push(`➕ Added **${option.name}**`);
			}
			cooldowns.set(key, now);
		} catch (err) {
			results.push(`⚠️ **${option.name}**: ${err.message}`);
		}
	}
	pruneCooldowns(now);
	await interaction.followUp({ content: results.join('\n') || 'Nothing changed.', flags: MessageFlags.Ephemeral });
}

function pruneCooldowns(now) {
	if (cooldowns.size < 500) return;
	for (const [key, at] of cooldowns) if (now - at > config.rr.cooldownMs) cooldowns.delete(key);
}

/** messageReactionAdd / messageReactionRemove on a reactions panel. */
async function handleReaction(reaction, user, added) {
	if (user.bot) return;
	const list = getList(reaction.message.id);
	if (!list || list.style !== 'reactions') return;

	const option = list.roles.find((o) => emojiKey(o.emoji) === emojiKey(reaction.emoji));
	if (!option) {
		if (added) await reaction.users.remove(user.id).catch(() => {}); // keep the panel tidy
		return;
	}

	// The last add/remove within the delay wins, so spam-clicking never flips roles back and forth.
	const key = `${list.id}:${user.id}:${option.roleId}`;
	const entry = pending.get(key) || {};
	clearTimeout(entry.timer);
	entry.want = added;
	entry.timer = setTimeout(() => {
		pending.delete(key);
		applyReaction(list.id, user.id, option.roleId, entry.want).catch((err) => console.error('[rr] reaction role failed:', err));
	}, REACTION_DELAY_MS);
	pending.set(key, entry);
}

async function applyReaction(listId, userId, roleId, want) {
	const list = getList(listId);
	const option = list?.roles.find((o) => o.roleId === roleId);
	if (!option) return;
	const guild = client.guilds.cache.get(list.guildId);
	if (!guild) return;
	const role = guild.roles.cache.get(roleId);
	const problem = roleProblem(role);
	if (problem) return console.warn(`[rr] skipped ${option.name} for ${userId}: ${problem}`);
	const member = await freshMember(guild, userId);
	if (!member) return;
	const has = member.roles.cache.has(roleId);
	if (want && !has) await member.roles.add(roleId, `Reaction roles: ${list.title}`);
	else if (!want && has) await member.roles.remove(roleId, `Reaction roles: ${list.title}`);
}

/** Panel message was deleted by someone: forget it. */
function onMessageDelete(messageId) {
	const list = getList(messageId);
	if (!list) return;
	delete lists()[messageId];
	store.save();
	log(list.guildId, 'Reaction roles', `Panel "${list.title}" was deleted, so it was removed.`);
}

module.exports = {
	init, getList, allLists, parseText, parseOption, toText, resolveStyle, buildPanel,
	createPanel, updatePanel, removePanel, fetchPanelMessage,
	isRrId, handleInteraction, handleReaction, onMessageDelete, emojiKey, isEmoji, componentEmoji,
	MAX_OPTIONS, MAX_REACTIONS,
};
