const { SlashCommandBuilder } = require('discord.js');
const crypto = require('node:crypto');
const { createEmbed } = require('../../utils/embed');


module.exports = {
	data: new SlashCommandBuilder()
		.setName('abilityroll')
		.setDescription('Rolls 6 ability scores: 4d6, re-roll 1s, drop the lowest die'),
	async execute(interaction) {
		const scores = [];
		const lines = [];
		for (let j = 0; j < 6; j++) {
			// Rolling a die until it isn't 1 = an even roll of 2–6.
			const die = Array.from({ length: 4 }, () => crypto.randomInt(2, 7)).sort((a, b) => a - b);
			const score = die[1] + die[2] + die[3];
			scores.push(score);
			lines.push(`~~${die[0]}~~ ${die.slice(1).join(' + ')} = **${score}**`);
		}
		const mod = (s) => Math.floor((s - 10) / 2);
		const embed = createEmbed({
			title: '🎲 Ability Rolls',
			description: lines.join('\n'),
			fields: [
				{ name: 'Scores', value: scores.slice().sort((a, b) => b - a).join(', '), inline: true },
				{ name: 'Total', value: `${scores.reduce((a, b) => a + b, 0)} (mods ${scores.reduce((a, s) => a + mod(s), 0) >= 0 ? '+' : ''}${scores.reduce((a, s) => a + mod(s), 0)})`, inline: true },
			],
			color: 0x5e5e5e,
			interaction,
		});
		await interaction.reply({ embeds: [embed] });
	},
};
