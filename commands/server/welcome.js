const {
	SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags,
	ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
} = require('discord.js');
const welcome = require('../../services/welcome');
const { denyIfNotAdmin } = require('../../utils/permissions');

const PLACEHOLDERS = '`{user}` = ping, `{username}` = name, `{server}` = server name, `{count}` = member count';

module.exports = {
	data: new SlashCommandBuilder()
		.setName('welcome')
		.setDescription('The message posted when someone joins the Discord')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.addSubcommand((s) => s
			.setName('set')
			.setDescription('Change the channel, turn it on/off, or edit the text (text box opens if nothing else is given)')
			.addChannelOption((o) => o.setName('channel').setDescription('Where to post welcomes').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
			.addBooleanOption((o) => o.setName('enabled').setDescription('Turn welcome messages on/off'))
			.addBooleanOption((o) => o.setName('edit_text').setDescription('Also open a text box to change the message')))
		.addSubcommand((s) => s.setName('reset').setDescription('Back to the default text, turned on'))
		.addSubcommand((s) => s.setName('show').setDescription('Show the current settings'))
		.addSubcommand((s) => s.setName('test').setDescription('Post a welcome for yourself (works even when turned off)')),

	async execute(interaction) {
		if (await denyIfNotAdmin(interaction)) return;
		const sub = interaction.options.getSubcommand();
		const ephemeral = { flags: MessageFlags.Ephemeral };

		if (sub === 'set') {
			const channel = interaction.options.getChannel('channel');
			const enabled = interaction.options.getBoolean('enabled');
			const editText = interaction.options.getBoolean('edit_text') ?? (!channel && enabled === null);
			const changes = {};
			if (channel) changes.channelId = channel.id;
			if (enabled !== null) changes.enabled = enabled;
			if (Object.keys(changes).length) welcome.update(interaction.guildId, changes);

			if (editText) {
				const input = new TextInputBuilder()
					.setCustomId('text')
					.setLabel('Welcome text (empty = default)')
					.setStyle(TextInputStyle.Paragraph)
					.setMaxLength(4000)
					.setRequired(false)
					.setValue(welcome.settings(interaction.guildId).text || welcome.DEFAULT_TEXT);
				return interaction.showModal(new ModalBuilder().setCustomId('welcome:text').setTitle('Welcome message')
					.addComponents(new ActionRowBuilder().addComponents(input)));
			}
			return interaction.reply({ content: `Saved.\n${summary(interaction.guildId)}`, ...ephemeral });
		}

		if (sub === 'reset') {
			welcome.update(interaction.guildId, { text: null, enabled: true });
			return interaction.reply({ content: `Text reset to default and turned on (channel kept).\n${summary(interaction.guildId)}`, ...ephemeral });
		}

		if (sub === 'show') return interaction.reply({ content: summary(interaction.guildId), ...ephemeral });

		if (sub === 'test') {
			await interaction.deferReply(ephemeral);
			const sent = await welcome.send(interaction.member, { force: true });
			return interaction.editReply(sent ? `Posted a test welcome: ${sent.url}` : 'No welcome channel. Set one with `/welcome set channel:`.');
		}
	},

	async handleComponent(interaction, action) {
		if (action !== 'text' || !interaction.isModalSubmit()) return;
		if (await denyIfNotAdmin(interaction)) return;
		const text = interaction.fields.getTextInputValue('text').trim();
		welcome.update(interaction.guildId, { text: text && text !== welcome.DEFAULT_TEXT ? text : null });
		return interaction.reply({ content: `Saved the welcome text. Try it with \`/welcome test\`.\n${summary(interaction.guildId)}`, flags: MessageFlags.Ephemeral });
	},
};

function summary(guildId) {
	const s = welcome.settings(guildId);
	const channelId = s.channelId;
	return [
		`**Enabled:** ${s.enabled ? 'yes' : 'no'}`,
		`**Channel:** ${channelId ? `<#${channelId}>` : 'none (set one with `/welcome set channel:`)'}`,
		`**Text:** ${s.text ? 'custom' : 'default'}`,
		`Placeholders: ${PLACEHOLDERS}`,
	].join('\n');
}
