const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ApplicationCommandOptionType } = require('discord.js');
const { createEmbed } = require('../../utils/embed');

// Built from the loaded commands, so it never goes out of date. Commands you can't use are hidden.
// Every line is a clickable command mention. Discord only makes commands with subcommands clickable
// per subcommand (</giveaway start:id>), so those get one line per subcommand.
const CATEGORIES = {
	general: '📋 General',
	dice: '🎲 Dice',
	misc: '🐾 Animal Sim & Fun',
	moderation: '🛡️ Moderation',
	server: '⚙️ Server Management',
	devserver: '🧪 This Server Only',
};
const FIELD_MAX = 1024;
const EMBED_MAX = 5500; // Discord's limit is 6000 per embed, incl. title/footer

function canUse(command, interaction) {
	if (command.guildIds && !command.guildIds.includes(interaction.guildId)) return false;
	if (command.visible && !command.visible(interaction)) return false; // e.g. role-gated commands
	const needed = command.data.default_member_permissions;
	if (!needed || !interaction.inGuild()) return !needed;
	return interaction.memberPermissions?.has(new PermissionsBitField(BigInt(needed)));
}

/** One "mention description" line per command, or per subcommand. */
function lines(command, id) {
	const json = command.data.toJSON();
	const mention = (name) => (id ? `</${name}:${id}>` : `\`/${name}\``);
	const subs = (json.options || []).filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
	if (!subs.length) return [`${mention(json.name)} ${json.description}`];
	return subs.map((s) => `${mention(`${json.name} ${s.name}`)} ${s.description}`);
}

/** Splits a category into as many fields as it needs, never cutting a line in half. */
function toFields(name, rows) {
	const fields = [];
	let value = '';
	for (const row of rows) {
		if (value && value.length + row.length + 1 > FIELD_MAX) {
			fields.push({ name: fields.length ? `${name} (cont.)` : name, value });
			value = '';
		}
		value += (value ? '\n' : '') + row;
	}
	if (value) fields.push({ name: fields.length ? `${name} (cont.)` : name, value });
	return fields;
}

module.exports = {
	data: new SlashCommandBuilder()
		.setName('help')
		.setDescription('Lists the commands you can use')
		.addBooleanOption((o) => o.setName('public').setDescription('Post it in the channel instead of only showing you')),
	async execute(interaction) {
		const ids = new Map();
		(await interaction.client.application.commands.fetch().catch(() => null))?.forEach((c) => ids.set(c.name, c.id));
		if (interaction.guild) (await interaction.guild.commands.fetch().catch(() => null))?.forEach((c) => ids.set(c.name, c.id));

		const groups = {};
		for (const command of interaction.client.commands.values()) {
			if (canUse(command, interaction)) (groups[command.category] ||= []).push(command);
		}
		const fields = Object.entries(CATEGORIES)
			.filter(([key]) => groups[key]?.length)
			.flatMap(([key, name]) => toFields(name, groups[key]
				.sort((a, b) => a.data.name.localeCompare(b.data.name))
				.flatMap((c) => lines(c, ids.get(c.data.name)))));

		// Pack the fields into as few embeds as fit (max 25 fields / ~6000 chars each).
		const pages = [[]];
		let size = 0;
		for (const f of fields) {
			const len = f.name.length + f.value.length;
			if (pages.at(-1).length && (size + len > EMBED_MAX || pages.at(-1).length >= 25)) {
				pages.push([]);
				size = 0;
			}
			pages.at(-1).push(f);
			size += len;
		}
		const embeds = pages.map((page, i) => createEmbed({
			title: i === 0 ? 'Barry Bot Help' : undefined,
			description: i === 0 ? 'General Discord bot by LcSmith. Click a command to start typing it.\nAdmins: start with `/settings show`.' : undefined,
			fields: page,
			footer: i === pages.length - 1 ? { text: 'LcSmith', iconURL: 'https://i.imgur.com/ANiuaqS.png' } : undefined,
		}));
		const isPublic = interaction.options.getBoolean('public') ?? false;
		await interaction.reply({ embeds, flags: isPublic ? undefined : MessageFlags.Ephemeral });
	},
};
