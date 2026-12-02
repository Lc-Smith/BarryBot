const { EmbedBuilder } = require('discord.js');
const config = require('../config');

function createEmbed({ title, description, fields = [], color, interaction, footer, url }) {
	const embed = new EmbedBuilder()
		.setColor(color ?? config.color)
		.setTimestamp();

	if (title) embed.setTitle(title);
	if (description) embed.setDescription(description);
	if (fields.length) embed.setFields(fields);
	if (url) embed.setURL(url);

	if (footer) {
		embed.setFooter(footer);
	} else if (interaction) {
		embed.setFooter({ text: interaction.user.tag, iconURL: interaction.user.displayAvatarURL() });
	}

	return embed;
}

module.exports = { createEmbed };
