const { SlashCommandBuilder } = require('discord.js');
const dice = require('../../utils/dice');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('roll')
		.setDescription('Roll dice that everyone can see (e.g. 2d6+3, d20, 2d6+1d4)')
		.addStringOption((option) => option.setName('input').setDescription('The dice roll, e.g. 2d6+3').setRequired(true).setMaxLength(100)),
	execute: (interaction) => dice.handle(interaction, false),
};
