const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const tickets = require('../../services/tickets');
const { denyIfNotAdmin } = require('../../utils/permissions');

// Panel buttons and ticket buttons/modals all route here as "tickets:<action>:<arg>".
module.exports = {
	data: new SlashCommandBuilder()
		.setName('tickets')
		.setDescription('Support tickets')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageThreads)
		.addSubcommand((s) => s
			.setName('panel')
			.setDescription('Post the "open a ticket" panel (admin)')
			.addChannelOption((o) => o.setName('channel').setDescription('Where to post it (default: here)').addChannelTypes(ChannelType.GuildText)))
		.addSubcommand((s) => s
			.setName('close')
			.setDescription('Close the ticket you are in')
			.addStringOption((o) => o.setName('reason').setDescription('Why it was closed').setMaxLength(200)))
		.addSubcommand((s) => s
			.setName('add')
			.setDescription('Add someone to the ticket you are in')
			.addUserOption((o) => o.setName('user').setDescription('Who to add').setRequired(true)))
		.addSubcommand((s) => s
			.setName('remove')
			.setDescription('Remove someone from the ticket you are in')
			.addUserOption((o) => o.setName('user').setDescription('Who to remove').setRequired(true)))
		.addSubcommand((s) => s.setName('list').setDescription('List open tickets')),

	async execute(interaction) {
		const sub = interaction.options.getSubcommand();

		if (sub === 'panel') {
			if (await denyIfNotAdmin(interaction)) return;
			const channel = interaction.options.getChannel('channel') || interaction.channel;
			await channel.send(tickets.panelMessage());
			return interaction.reply({ content: `Ticket panel posted in ${channel}.`, flags: MessageFlags.Ephemeral });
		}

		if (!tickets.isStaff(interaction) && sub !== 'close') {
			return interaction.reply({ content: 'Only staff can do that.', flags: MessageFlags.Ephemeral });
		}

		if (sub === 'close') return tickets.close(interaction, interaction.channelId, interaction.options.getString('reason'));
		if (sub === 'add') return tickets.setMember(interaction, interaction.options.getUser('user'), true);
		if (sub === 'remove') return tickets.setMember(interaction, interaction.options.getUser('user'), false);

		if (sub === 'list') {
			const open = Object.entries(tickets.data().open).filter(([, t]) => !t.guildId || t.guildId === interaction.guildId);
			const lines = open
				.sort((a, b) => a[1].number - b[1].number)
				.map(([id, t]) => `**#${t.number}** <#${id}> by <@${t.userId}>: ${t.subject}${t.claimedBy ? ` (claimed by <@${t.claimedBy}>)` : ''}`);
			return interaction.reply({
				content: lines.length ? lines.join('\n').slice(0, 2000) : 'No open tickets. 🎉',
				flags: MessageFlags.Ephemeral,
				allowedMentions: { parse: [] },
			});
		}
	},

	async handleComponent(interaction, action, arg) {
		if (action === 'open' && interaction.isButton()) return tickets.openButton(interaction, arg);
		if (action === 'modal' && interaction.isModalSubmit()) return tickets.create(interaction, arg);
		if (action === 'claim' && interaction.isButton()) return tickets.claim(interaction, arg);
		if (action === 'close' && interaction.isButton()) return tickets.closeButton(interaction, arg);
		if (action === 'closemodal' && interaction.isModalSubmit()) {
			return tickets.close(interaction, arg, interaction.fields.getTextInputValue('reason'));
		}
	},
};
