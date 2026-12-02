const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const giveaways = require('../../services/giveaways');
const { denyIfNotAdmin } = require('../../utils/permissions');
const { parseDuration } = require('../../utils/text');
const { createEmbed } = require('../../utils/embed');

const idOption = (o) => o.setName('id').setDescription('Giveaway number').setRequired(true).setAutocomplete(true);

module.exports = {
	data: new SlashCommandBuilder()
		.setName('giveaway')
		.setDescription('Run button-entry giveaways')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.setDMPermission(false)
		.addSubcommand((s) => s
			.setName('start')
			.setDescription('Start a giveaway')
			.addStringOption((o) => o.setName('prize').setDescription('What people can win').setRequired(true).setMaxLength(200))
			.addStringOption((o) => o.setName('duration').setDescription('e.g. 30m, 12h, 2d, 1w').setRequired(true))
			.addIntegerOption((o) => o.setName('winners').setDescription('Number of winners (default 1)').setMinValue(1).setMaxValue(50))
			.addChannelOption((o) => o.setName('channel').setDescription('Where to post (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
			.addStringOption((o) => o.setName('description').setDescription('Extra text under the title').setMaxLength(1000))
			.addRoleOption((o) => o.setName('required_role').setDescription('Only members with this role can enter'))
			.addBooleanOption((o) => o.setName('ping').setDescription('Ping the giveaway role from /settings (default: on)')))
		.addSubcommand((s) => s.setName('end').setDescription('End a giveaway now and pick winners').addStringOption(idOption))
		.addSubcommand((s) => s
			.setName('reroll')
			.setDescription('Pick extra/replacement winners for an ended giveaway')
			.addStringOption(idOption)
			.addIntegerOption((o) => o.setName('count').setDescription('How many new winners (default 1)').setMinValue(1).setMaxValue(50)))
		.addSubcommand((s) => s.setName('cancel').setDescription('Cancel a running giveaway (no winners)').addStringOption(idOption))
		.addSubcommand((s) => s.setName('list').setDescription('List running and recent giveaways')),

	async autocomplete(interaction) {
		const sub = interaction.options.getSubcommand();
		const focused = interaction.options.getFocused().toLowerCase();
		const choices = giveaways.ofGuild(interaction.guildId)
			.filter((g) => !g.cancelled && (sub === 'reroll' ? g.ended : !g.ended))
			.sort((a, b) => b.createdAt - a.createdAt)
			.filter((g) => `${g.id} ${g.prize}`.toLowerCase().includes(focused))
			.slice(0, 25)
			.map((g) => ({ name: `#${g.id}: ${g.prize}`.slice(0, 100), value: g.id }));
		await interaction.respond(choices);
	},

	async execute(interaction) {
		if (await denyIfNotAdmin(interaction)) return;
		const sub = interaction.options.getSubcommand();
		const ephemeral = { flags: MessageFlags.Ephemeral };

		if (sub === 'start') {
			const durationMs = parseDuration(interaction.options.getString('duration'));
			if (!durationMs || durationMs < 10_000) {
				return interaction.reply({ content: 'Invalid duration. Use something like `30m`, `12h`, `2d` or `1d12h`.', ...ephemeral });
			}
			await interaction.deferReply(ephemeral);
			const channel = interaction.options.getChannel('channel') ?? interaction.channel;
			const { giveaway, message } = await giveaways.create({
				channel,
				prize: interaction.options.getString('prize'),
				description: interaction.options.getString('description'),
				durationMs,
				winnersCount: interaction.options.getInteger('winners') ?? 1,
				hostId: interaction.user.id,
				ping: interaction.options.getBoolean('ping') ?? true,
				requiredRoleId: interaction.options.getRole('required_role')?.id,
			});
			return interaction.editReply(`Giveaway #${giveaway.id} started: ${message.url}`);
		}

		const id = interaction.options.getString('id')?.replace(/^#/, '');
		const own = id && giveaways.all()[id]?.guildId === interaction.guildId;

		if (sub === 'end') {
			await interaction.deferReply(ephemeral);
			const g = own && await giveaways.end(id);
			return interaction.editReply(g ? `Ended #${id}. Winners: ${g.winners.map((w) => `<@${w}>`).join(', ') || 'none'}` : 'No running giveaway with that id.');
		}

		if (sub === 'reroll') {
			await interaction.deferReply(ephemeral);
			const res = own && await giveaways.reroll(id, interaction.options.getInteger('count') ?? 1);
			if (!res) return interaction.editReply('No ended giveaway with that id.');
			return interaction.editReply(res.winners.length ? `New winner(s): ${res.winners.map((w) => `<@${w}>`).join(', ')}` : 'No eligible entrants left to pick from.');
		}

		if (sub === 'cancel') {
			const g = own && giveaways.cancel(id);
			return interaction.reply({ content: g ? `Cancelled #${id}.` : 'No running giveaway with that id.', ...ephemeral });
		}

		if (sub === 'list') {
			const list = giveaways.ofGuild(interaction.guildId).sort((a, b) => b.createdAt - a.createdAt).slice(0, 15);
			const lines = list.map((g) => {
				const status = g.cancelled ? '❌ cancelled' : g.ended ? '✅ ended' : `⏳ ends <t:${Math.floor(g.endsAt / 1000)}:R>`;
				return `**#${g.id}** ${g.prize}: ${status}, ${g.entrants.length} entries`;
			});
			return interaction.reply({
				embeds: [createEmbed({ title: 'Giveaways', description: lines.join('\n').slice(0, 4000) || 'No giveaways yet.' })],
				...ephemeral,
			});
		}
	},

	async handleComponent(interaction, action, id) {
		if (interaction.isButton()) return giveaways.handleButton(interaction, action, id);
	},
};
