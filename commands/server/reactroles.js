const {
	SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, EmbedBuilder,
	ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle,
	StringSelectMenuBuilder,
} = require('discord.js');
const config = require('../../config');
const rr = require('../../services/reactionRoles');
const { denyIfNotAdmin } = require('../../utils/permissions');

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const MODES = ['auto', 'reactions', 'menu'];
const FORMAT_HELP = 'Line 1 = title, then optional description lines, then one option per line:\n'
	+ '`- 🪓 Woodcutter - chops trees` (role by exact name, text after ` - ` = description)\n'
	+ '`- <@&roleId> Donator` (role by mention/id, then the label)';
const EXAMPLE = 'Pick your roles\nReact below to get pinged for the things you care about.\n\n- 🎁 Giveaway Ping - get pinged for giveaways\n- 📢 Bot Updates - get pinged when a bot is updated';

const panelOption = (o) => o.setName('panel').setDescription('Which panel').setRequired(true).setAutocomplete(true);
const modeOption = (o) => o.setName('style').setDescription('auto = reactions if every option has an emoji, else dropdown')
	.addChoices({ name: 'auto', value: 'auto' }, { name: 'reactions', value: 'reactions' }, { name: 'dropdown menu', value: 'menu' });

module.exports = {
	data: new SlashCommandBuilder()
		.setName('reactroles')
		.setDescription('Panels where members pick their own roles')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
		.addSubcommand((s) => s
			.setName('new')
			.setDescription('Post a new role panel (opens a text box)')
			.addChannelOption((o) => o.setName('channel').setDescription('Where to post (default: here)').addChannelTypes(...TEXT_CHANNELS))
			.addStringOption(modeOption))
		.addSubcommand((s) => s
			.setName('edit')
			.setDescription('Rewrite a panel\'s title/options (empty text = remove every option)')
			.addStringOption(panelOption)
			.addStringOption(modeOption))
		.addSubcommand((s) => s
			.setName('manage')
			.setDescription('Open the hidden management overlay for a panel (add/remove options live)')
			.addStringOption(panelOption))
		.addSubcommand((s) => s.setName('list').setDescription('List every role panel'))
		.addSubcommand((s) => s
			.setName('remove')
			.setDescription('Stop a panel (and delete its message)')
			.addStringOption(panelOption)
			.addBooleanOption((o) => o.setName('keep_message').setDescription('Keep the message, just stop it working (default: delete)'))),

	async autocomplete(interaction) {
		const focused = interaction.options.getFocused().toLowerCase();
		const choices = rr.allLists(interaction.guildId)
			.sort((a, b) => b.createdAt - a.createdAt)
			.filter((l) => `${l.title} ${l.id}`.toLowerCase().includes(focused))
			.slice(0, 25)
			.map((l) => ({ name: `${l.title} (${l.roles.length} roles, ${l.style})`.slice(0, 100), value: l.id }));
		await interaction.respond(choices);
	},

	async execute(interaction) {
		if (await denyIfNotAdmin(interaction)) return;
		const sub = interaction.options.getSubcommand();
		const ephemeral = { flags: MessageFlags.Ephemeral };

		if (sub === 'new') {
			const channel = interaction.options.getChannel('channel') || interaction.channel;
			if (!TEXT_CHANNELS.includes(channel?.type)) return interaction.reply({ content: 'Pick a text channel.', ...ephemeral });
			const mode = interaction.options.getString('style') || 'auto';
			return interaction.showModal(textModal(`reactroles:new:${channel.id}:${mode}`, 'New role panel', EXAMPLE, true));
		}

		if (sub === 'list') {
			const all = rr.allLists(interaction.guildId);
			if (!all.length) return interaction.reply({ content: 'No role panels yet. Make one with `/reactroles new`.', ...ephemeral });
			const lines = all.map((l) => `• **${l.title}** — ${l.roles.length} roles, ${l.style} (mode ${l.mode}) · https://discord.com/channels/${l.guildId}/${l.channelId}/${l.id}`);
			return interaction.reply({ content: lines.join('\n').slice(0, 2000), ...ephemeral });
		}

		const list = rr.getList(interaction.options.getString('panel'));
		if (!list || list.guildId !== interaction.guildId) return interaction.reply({ content: 'Unknown panel. Pick one from the list.', ...ephemeral });

		if (sub === 'edit') {
			const mode = interaction.options.getString('style') || 'keep';
			return interaction.showModal(textModal(`reactroles:edit:${list.id}:${mode}`, 'Edit role panel', rr.toText(list), false));
		}
		if (sub === 'manage') return interaction.reply({ ...managerView(list), ...ephemeral });
		if (sub === 'remove') {
			await interaction.deferReply(ephemeral);
			return interaction.editReply(await rr.removePanel(list.id, !interaction.options.getBoolean('keep_message'), interaction.user.id));
		}
	},

	async handleComponent(interaction, action, ...args) {
		if (await denyIfNotAdmin(interaction)) return;
		const ephemeral = { flags: MessageFlags.Ephemeral };

		// ── Modals from /reactroles new|edit ──
		if (action === 'new' && interaction.isModalSubmit()) {
			const [channelId, mode] = args;
			const parsed = rr.parseText(interaction.fields.getTextInputValue('text'), interaction.guild);
			if (parsed.errors.length) return interaction.reply({ content: problems(parsed.errors), ...ephemeral });
			if (!parsed.roles.length) return interaction.reply({ content: `A new panel needs at least one option.\n\n${FORMAT_HELP}`, ...ephemeral });
			await interaction.deferReply(ephemeral);
			const channel = await interaction.client.channels.fetch(channelId);
			const res = await rr.createPanel(channel, parsed, mode, interaction.user.id);
			if (res.error) return interaction.editReply(res.error);
			return interaction.editReply({ content: `Posted **${res.list.title}** (${res.list.style}).${warn(res.warnings)}\nUse \`/reactroles manage\` to add or remove options later.`, ...managerView(res.list) });
		}

		if (action === 'edit' && interaction.isModalSubmit()) {
			const [listId, mode, fromManager] = args;
			const list = rr.getList(listId);
			if (!list) return interaction.reply({ content: 'That panel no longer exists.', ...ephemeral });
			const text = interaction.fields.getTextInputValue('text').trim();
			const changes = { mode: mode === 'keep' ? list.mode : mode };
			if (text) {
				const parsed = rr.parseText(text, interaction.guild);
				if (parsed.errors.length) return interaction.reply({ content: problems(parsed.errors), ...ephemeral });
				Object.assign(changes, { title: parsed.title, description: parsed.description, roles: parsed.roles });
			} else {
				changes.roles = []; // empty submit = clear the panel
			}
			return applyAndShow(interaction, list.id, changes, fromManager === 'm');
		}

		// ── Management overlay (ephemeral) ──
		const list = rr.getList(args[0]);
		if (!list) {
			const msg = { content: 'That panel no longer exists.', embeds: [], components: [] };
			return interaction.isModalSubmit() && !interaction.isFromMessage() ? interaction.reply({ ...msg, ...ephemeral }) : interaction.update(msg);
		}

		if (action === 'mrefresh') return interaction.update(managerView(list));

		if (action === 'mremove' && interaction.isStringSelectMenu()) {
			const remove = new Set(interaction.values);
			return applyAndShow(interaction, list.id, { roles: list.roles.filter((o) => !remove.has(o.roleId)) }, true);
		}

		if (action === 'mstyle') {
			const mode = MODES[(MODES.indexOf(list.mode) + 1) % MODES.length];
			return applyAndShow(interaction, list.id, { mode }, true);
		}

		if (action === 'madd' && interaction.isButton()) {
			if (list.roles.length >= rr.MAX_OPTIONS) return interaction.reply({ content: `A panel can have at most ${rr.MAX_OPTIONS} options.`, ...ephemeral });
			const modal = new ModalBuilder().setCustomId(`reactroles:maddsave:${list.id}`).setTitle('Add role options').addComponents(
				new ActionRowBuilder().addComponents(new TextInputBuilder()
					.setCustomId('text')
					.setLabel('One option per line: - emoji Role - desc')
					.setStyle(TextInputStyle.Paragraph)
					.setPlaceholder('- 🪓 Woodcutter - chops trees\n- <@&roleId> Donator')
					.setMaxLength(2000)
					.setRequired(true)),
			);
			return interaction.showModal(modal);
		}

		if (action === 'maddsave' && interaction.isModalSubmit()) {
			const lines = interaction.fields.getTextInputValue('text').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
				.map((l) => (/^[-•*]/.test(l) ? l : `- ${l}`));
			// Parse together with the existing options so duplicate checks cover both.
			const parsed = rr.parseText([rr.toText(list), ...lines].join('\n'), interaction.guild);
			if (parsed.errors.length) return replyOrUpdate(interaction, { content: problems(parsed.errors), ...managerView(list) });
			return applyAndShow(interaction, list.id, { roles: parsed.roles }, true);
		}

		if (action === 'medit' && interaction.isButton()) {
			return interaction.showModal(textModal(`reactroles:edit:${list.id}:keep:m`, 'Edit role panel', rr.toText(list), false));
		}
	},
};

function textModal(customId, title, value, required) {
	const input = new TextInputBuilder()
		.setCustomId('text')
		.setLabel('Title, description, then "- emoji Role" lines')
		.setStyle(TextInputStyle.Paragraph)
		.setMaxLength(4000)
		.setRequired(required);
	if (value) input.setValue(value.slice(0, 4000));
	return new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(new ActionRowBuilder().addComponents(input));
}

function problems(errors) {
	return `Fix these and try again:\n• ${errors.slice(0, 15).join('\n• ')}\n\n${FORMAT_HELP}`.slice(0, 2000);
}

const warn = (warnings) => (warnings?.length ? `\n⚠️ ${warnings.slice(0, 5).join('\n⚠️ ')}` : '');

/** Modal submits that came from a button on the overlay can update it in place. */
function replyOrUpdate(interaction, payload) {
	if (interaction.isMessageComponent() || (interaction.isModalSubmit() && interaction.isFromMessage())) return interaction.update(payload);
	return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
}

async function applyAndShow(interaction, listId, changes, showManager) {
	if (showManager && (interaction.isMessageComponent() || interaction.isFromMessage())) await interaction.deferUpdate();
	else await interaction.deferReply({ flags: MessageFlags.Ephemeral });

	const res = await rr.updatePanel(listId, changes, interaction.user.id);
	const list = rr.getList(listId);
	if (res.error) return interaction.editReply({ content: `⚠️ ${res.error}`, ...(list ? managerView(list) : { embeds: [], components: [] }) });
	const content = `Saved **${res.list.title}** (${res.list.roles.length} roles, ${res.list.style}).${warn(res.warnings)}`;
	return interaction.editReply(showManager ? { content, ...managerView(res.list) } : { content, embeds: [], components: [] });
}

function managerView(list) {
	const link = `https://discord.com/channels/${list.guildId}/${list.channelId}/${list.id}`;
	const lines = list.roles.map((o, i) => `\`${i + 1}.\` ${o.emoji || '•'} <@&${o.roleId}> as **${o.name}**${o.desc ? ` — ${o.desc}` : ''}`);
	const embed = new EmbedBuilder()
		.setColor(config.color)
		.setTitle(`Managing: ${list.title}`.slice(0, 256))
		.setURL(link)
		.setDescription((lines.join('\n') || '*No options yet. Press **Add options**.*').slice(0, 4096))
		.setFooter({ text: `Style: ${list.style} (mode ${list.mode}) · only you can see this` });

	const rows = [];
	if (list.roles.length) {
		rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
			.setCustomId(`reactroles:mremove:${list.id}`)
			.setPlaceholder('Remove options…')
			.setMinValues(1)
			.setMaxValues(list.roles.length)
			.addOptions(list.roles.map((o) => ({ label: `Remove ${o.name}`.slice(0, 100), value: o.roleId, ...(o.emoji ? { emoji: rr.componentEmoji(o.emoji) } : {}) })))));
	}
	const next = MODES[(MODES.indexOf(list.mode) + 1) % MODES.length];
	rows.push(new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId(`reactroles:madd:${list.id}`).setLabel('Add options').setStyle(ButtonStyle.Success).setDisabled(list.roles.length >= rr.MAX_OPTIONS),
		new ButtonBuilder().setCustomId(`reactroles:medit:${list.id}`).setLabel('Edit all text').setStyle(ButtonStyle.Primary),
		new ButtonBuilder().setCustomId(`reactroles:mstyle:${list.id}`).setLabel(`Mode: ${list.mode} → ${next}`).setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setCustomId(`reactroles:mrefresh:${list.id}`).setLabel('Refresh').setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setLabel('Open panel').setStyle(ButtonStyle.Link).setURL(link),
	));
	return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}

