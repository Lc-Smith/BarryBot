const { SlashCommandBuilder, PermissionsBitField, MessageFlags, ApplicationCommandOptionType } = require('discord.js');
const { createEmbed } = require('../../utils/embed');

// Built from the loaded commands, so it never goes out of date. Commands you can't use are hidden.
const CATEGORIES = {
	general: '📋 General',
	dice: '🎲 Dice',
	misc: '🐾 Animal Sim & Fun',
	moderation: '🛡️ Moderation',
	server: '⚙️ Server Management',
};

function canUse(command, interaction) {
	const needed = command.data.default_member_permissions;
	if (!needed || !interaction.inGuild()) return !needed;
	return interaction.memberPermissions?.has(new PermissionsBitField(BigInt(needed)));
}

function describe(command) {
	const json = command.data.toJSON();
	const subs = (json.options || []).filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
	const line = `</${json.name}:0> ${json.description}`;
	if (!subs.length) return line;
	return `${line}\n-# ${subs.map((s) => s.name).join(' · ')}`;
}

module.exports = {
	data: new SlashCommandBuilder()
		.setName('help')
		.setDescription('Lists the commands you can use')
		.addBooleanOption((o) => o.setName('public').setDescription('Post it in the channel instead of only showing you')),
	async execute(interaction) {
		const ids = new Map();
		const registered = await interaction.client.application.commands.fetch().catch(() => null);
		registered?.forEach((c) => ids.set(c.name, c.id));
		if (interaction.guild) (await interaction.guild.commands.fetch().catch(() => null))?.forEach((c) => ids.set(c.name, c.id));

		const groups = {};
		for (const command of interaction.client.commands.values()) {
			if (!canUse(command, interaction)) continue;
			(groups[command.category] ||= []).push(command);
		}
		const fields = Object.entries(CATEGORIES)
			.filter(([key]) => groups[key]?.length)
			.map(([key, name]) => ({
				name,
				value: groups[key]
					.sort((a, b) => a.data.name.localeCompare(b.data.name))
					.map((c) => {
						const id = ids.get(c.data.name);
						return id ? describe(c).replace(':0>', `:${id}>`) : describe(c).replace(/^<\/([\w-]+):0>/, '`/$1`');
					})
					.join('\n')
					.slice(0, 1024),
			}));

		const embed = createEmbed({
			title: 'Barry Bot Help',
			description: 'General Discord bot by LcSmith. Click a command to use it.\nAdmins: start with `/settings show`.',
			fields,
			footer: { text: 'LcSmith', iconURL: 'https://i.imgur.com/ANiuaqS.png' },
		});
		const isPublic = interaction.options.getBoolean('public') ?? false;
		await interaction.reply({ embeds: [embed], flags: isPublic ? undefined : MessageFlags.Ephemeral });
	},
};
