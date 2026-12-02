const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const guildSettings = require('../../services/guildSettings');
const { denyIfNotAdmin } = require('../../utils/permissions');
const { createEmbed } = require('../../utils/embed');

// type value -> [path in settings, label]
const CHANNELS = {
	log: ['logChannelId', 'Log (moderation, tickets, giveaways)'],
	welcome: ['welcome.channelId', 'Welcome messages'],
	todo: ['todo.channelId', 'To-do board'],
	ticketlog: ['tickets.logChannelId', 'Ticket transcripts'],
	review: ['requests.reviewChannelId', 'Requests review'],
};
const ROLE_LISTS = {
	admin: ['adminRoleIds', 'Admin roles (all admin commands)'],
	staff: ['staffRoleIds', 'Staff roles (tickets + requests)'],
	rrblocked: ['rrBlockedRoleIds', 'Never on a role panel'],
};
const ROLES = {
	giveawayping: ['giveawayPingRoleId', 'Giveaway ping'],
	reviewping: ['requests.pingRoleId', 'New request ping'],
};

const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
function setPath(obj, path, value) {
	const keys = path.split('.');
	const last = keys.pop();
	keys.reduce((o, k) => o[k], obj)[last] = value;
}

module.exports = {
	data: new SlashCommandBuilder()
		.setName('settings')
		.setDescription('Configure Barry for this server')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.setDMPermission(false)
		.addSubcommand((s) => s.setName('show').setDescription('Show every setting for this server'))
		.addSubcommand((s) => s
			.setName('channel')
			.setDescription('Set or clear a feature channel')
			.addStringOption((o) => o.setName('type').setDescription('Which feature').setRequired(true)
				.addChoices(...Object.entries(CHANNELS).map(([value, [, name]]) => ({ name, value }))))
			.addChannelOption((o) => o.setName('channel').setDescription('Leave empty to turn it off')
				.addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
		.addSubcommand((s) => s
			.setName('role')
			.setDescription('Add/remove a role in a role list, or set a single role')
			.addStringOption((o) => o.setName('type').setDescription('Which setting').setRequired(true)
				.addChoices(...Object.entries({ ...ROLE_LISTS, ...ROLES }).map(([value, [, name]]) => ({ name, value }))))
			.addRoleOption((o) => o.setName('role').setDescription('Leave empty to clear it'))
			.addBooleanOption((o) => o.setName('remove').setDescription('Lists: remove this role instead of adding it')))
		.addSubcommand((s) => s
			.setName('todo-emoji')
			.setDescription('Emoji used for "done" on the to-do board')
			.addStringOption((o) => o.setName('emoji').setDescription('Unicode or <:name:id>; empty = ✅'))),

	async execute(interaction) {
		if (await denyIfNotAdmin(interaction)) return;
		const sub = interaction.options.getSubcommand();
		const s = guildSettings.get(interaction.guildId);
		const ephemeral = { flags: MessageFlags.Ephemeral };

		if (sub === 'channel') {
			const [path, label] = CHANNELS[interaction.options.getString('type')];
			const channel = interaction.options.getChannel('channel');
			setPath(s, path, channel?.id ?? null);
			guildSettings.save();
			return interaction.reply({ content: `**${label}:** ${channel ?? 'off'}`, ...ephemeral });
		}

		if (sub === 'role') {
			const type = interaction.options.getString('type');
			const role = interaction.options.getRole('role');
			if (ROLES[type]) {
				const [path, label] = ROLES[type];
				setPath(s, path, role?.id ?? null);
				guildSettings.save();
				return interaction.reply({ content: `**${label}:** ${role ?? 'none'}`, ...ephemeral, allowedMentions: { parse: [] } });
			}
			const [path, label] = ROLE_LISTS[type];
			let ids = getPath(s, path);
			if (!role) ids = [];
			else if (interaction.options.getBoolean('remove')) ids = ids.filter((id) => id !== role.id);
			else if (!ids.includes(role.id)) ids = [...ids, role.id];
			setPath(s, path, ids);
			guildSettings.save();
			return interaction.reply({ content: `**${label}:** ${ids.map((id) => `<@&${id}>`).join(' ') || 'none'}`, ...ephemeral, allowedMentions: { parse: [] } });
		}

		if (sub === 'todo-emoji') {
			const emoji = interaction.options.getString('emoji')?.trim() || null;
			s.todo.doneEmoji = emoji;
			guildSettings.save();
			return interaction.reply({ content: `To-do "done" emoji: ${emoji || '✅'}`, ...ephemeral });
		}

		// show
		const features = interaction.client.features || {};
		const ch = (id) => (id ? `<#${id}>` : '*off*');
		const rl = (ids) => (ids.length ? ids.map((id) => `<@&${id}>`).join(' ') : '*none*');
		const lines = [
			...Object.values(CHANNELS).map(([path, label]) => `**${label}:** ${ch(getPath(s, path))}`),
			`**Welcome:** ${s.welcome.enabled ? 'on' : 'off'}, ${s.welcome.text ? 'custom' : 'default'} text`,
			'',
			...Object.values(ROLE_LISTS).map(([path, label]) => `**${label}:** ${rl(getPath(s, path))}`),
			...Object.values(ROLES).map(([path, label]) => `**${label}:** ${rl([getPath(s, path)].filter(Boolean))}`),
		];
		const warnings = [];
		if (!features.members && s.welcome.channelId) warnings.push('Welcome messages need the **Server Members** intent (Developer Portal → Bot).');
		if (!features.content && s.todo.channelId) warnings.push('The to-do board needs the **Message Content** intent (Developer Portal → Bot).');
		if (warnings.length) lines.push('', ...warnings.map((w) => `⚠️ ${w}`));
		return interaction.reply({
			embeds: [createEmbed({ title: `Settings for ${interaction.guild.name}`, description: lines.join('\n') })],
			...ephemeral,
			allowedMentions: { parse: [] },
		});
	},
};
