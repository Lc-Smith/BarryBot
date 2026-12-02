const {
	SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags,
	ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
} = require('discord.js');
const { denyIfNotAdmin } = require('../../utils/permissions');
const { splitMessage, readTemplate, readAttachment, templateAutocomplete } = require('../../utils/text');

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread];

module.exports = {
	data: new SlashCommandBuilder()
		.setName('post')
		.setDescription('Post a message exactly as written (from a messages/ template, a file, or a text box)')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.addSubcommand((s) => s
			.setName('new')
			.setDescription('Post a new message')
			.addChannelOption((o) => o.setName('channel').setDescription('Where to post').addChannelTypes(...TEXT_CHANNELS).setRequired(true))
			.addStringOption((o) => o.setName('template').setDescription('A file from the bot\'s messages/ folder').setAutocomplete(true))
			.addAttachmentOption((o) => o.setName('file').setDescription('A .md/.txt file to post'))
			.addBooleanOption((o) => o.setName('allow_pings').setDescription('Let @everyone / @role / @user mentions ping (default: off)'))
			.addBooleanOption((o) => o.setName('hide_link_previews').setDescription('Suppress link embeds (default: off)')))
		.addSubcommand((s) => s
			.setName('edit')
			.setDescription('Replace the text of a message the bot posted earlier')
			.addStringOption((o) => o.setName('message_link').setDescription('Right-click the message → Copy Message Link').setRequired(true))
			.addStringOption((o) => o.setName('template').setDescription('A file from the bot\'s messages/ folder').setAutocomplete(true))
			.addAttachmentOption((o) => o.setName('file').setDescription('A .md/.txt file'))
			.addBooleanOption((o) => o.setName('hide_link_previews').setDescription('Suppress link embeds (default: off)'))),

	autocomplete: templateAutocomplete,

	async execute(interaction) {
		if (await denyIfNotAdmin(interaction)) return;
		const sub = interaction.options.getSubcommand();
		const template = interaction.options.getString('template');
		const file = interaction.options.getAttachment('file');
		const quiet = interaction.options.getBoolean('hide_link_previews') ? 1 : 0;

		if (sub === 'new') {
			const channel = interaction.options.getChannel('channel');
			const pings = interaction.options.getBoolean('allow_pings') ? 1 : 0;

			if (!template && !file) {
				return interaction.showModal(textModal(`post:new:${channel.id}:${pings}:${quiet}`, 'Post a message', 4000));
			}
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const text = await loadText(template, file);
			return interaction.editReply(await postText(channel, text, { pings, quiet }));
		}

		// edit
		const target = await resolveMessageLink(interaction, interaction.options.getString('message_link'));
		if (typeof target === 'string') return interaction.reply({ content: target, flags: MessageFlags.Ephemeral });

		if (!template && !file) {
			const modal = textModal(`post:edit:${target.channelId}:${target.id}:${quiet}`, 'Edit message', 2000);
			modal.components[0].components[0].setValue(target.content.slice(0, 2000));
			return interaction.showModal(modal);
		}
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const text = await loadText(template, file);
		return interaction.editReply(await editText(target, text, quiet));
	},

	async handleComponent(interaction, action, ...args) {
		if (!interaction.isModalSubmit()) return;
		if (await denyIfNotAdmin(interaction)) return;
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const text = interaction.fields.getTextInputValue('text');

		if (action === 'new') {
			const [channelId, pings, quiet] = args;
			const channel = await interaction.client.channels.fetch(channelId);
			return interaction.editReply(await postText(channel, text, { pings: pings === '1', quiet: quiet === '1' }));
		}
		if (action === 'edit') {
			const [channelId, messageId, quiet] = args;
			const channel = await interaction.client.channels.fetch(channelId);
			const target = await channel.messages.fetch(messageId);
			return interaction.editReply(await editText(target, text, quiet === '1'));
		}
	},
};

function textModal(customId, title, max) {
	return new ModalBuilder().setCustomId(customId).setTitle(title).addComponents(
		new ActionRowBuilder().addComponents(
			new TextInputBuilder()
				.setCustomId('text')
				.setLabel('Message (Discord markdown is kept exactly)')
				.setStyle(TextInputStyle.Paragraph)
				.setMaxLength(max)
				.setRequired(true),
		),
	);
}

async function loadText(template, file) {
	if (file) return readAttachment(file);
	const text = readTemplate(template);
	if (text === null) throw new Error(`No template called "${template}" in the messages/ folder.`);
	return text;
}

async function postText(channel, text, { pings, quiet }) {
	const chunks = splitMessage(text);
	if (!chunks.length) return 'That message is empty.';
	const sent = [];
	for (const content of chunks) {
		const msg = await channel.send({
			content,
			allowedMentions: pings ? { parse: ['users', 'roles', 'everyone'] } : { parse: [] },
			flags: quiet ? MessageFlags.SuppressEmbeds : undefined,
		});
		sent.push(msg);
	}
	return `Posted ${sent.length} message${sent.length === 1 ? '' : 's'} in ${channel}: ${sent.map((m) => m.url).join(' ')}`;
}

async function editText(target, text, quiet) {
	const chunks = splitMessage(text);
	if (chunks.length !== 1) {
		return `That text needs ${chunks.length} messages, but only one message can be edited. Shorten it to under 2000 characters (and remove any ---split--- lines).`;
	}
	await target.edit({ content: chunks[0], flags: quiet ? MessageFlags.SuppressEmbeds : undefined, allowedMentions: { parse: [] } });
	return `Edited ${target.url}`;
}

async function resolveMessageLink(interaction, link) {
	const m = link.match(/channels\/(\d+|@me)\/(\d+)\/(\d+)/);
	if (!m) return 'That isn\'t a message link. Right-click the message → Copy Message Link.';
	try {
		const channel = await interaction.client.channels.fetch(m[2]);
		const message = await channel.messages.fetch(m[3]);
		if (message.author.id !== interaction.client.user.id) return 'I can only edit messages I posted.';
		return message;
	} catch {
		return 'Couldn\'t find that message.';
	}
}
