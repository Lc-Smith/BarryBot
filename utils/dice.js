// Dice notation: "2d6", "d20", "4d6+2", "1d20-1", or several terms "2d6+1d4+3".
const crypto = require('node:crypto');
const { MessageFlags } = require('discord.js');
const { createEmbed } = require('./embed');

const MAX_DICE = 100;
const MAX_SIDES = 1000;

function parse(input) {
	const text = input.replace(/\s+/g, '').toLowerCase();
	if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(text)) return { error: 'Use a format like `2d6`, `d20`, `2d6+3` or `2d6+1d4-1`.' };
	const terms = [];
	let dice = 0;
	for (const m of text.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)) {
		const sign = m[1] === '-' ? -1 : 1;
		if (m[3]) {
			const count = m[2] ? Number(m[2]) : 1;
			const sides = Number(m[3]);
			if (count < 1 || sides < 2) return { error: 'Dice need at least 1 die and 2 sides.' };
			if (sides > MAX_SIDES) return { error: `Dice can have at most ${MAX_SIDES} sides.` };
			dice += count;
			terms.push({ sign, count, sides });
		} else {
			terms.push({ sign, flat: Number(m[4]) });
		}
	}
	if (!dice) return { error: 'Roll at least one die, e.g. `1d20`.' };
	if (dice > MAX_DICE) return { error: `That's a lot of dice. Max ${MAX_DICE} per roll.` };
	return { terms };
}

function roll(terms) {
	let total = 0;
	const parts = [];
	for (const t of terms) {
		if (t.flat !== undefined) {
			total += t.sign * t.flat;
			parts.push(`${t.sign < 0 ? '-' : '+'} ${t.flat}`);
			continue;
		}
		const rolls = Array.from({ length: t.count }, () => crypto.randomInt(1, t.sides + 1));
		const sum = rolls.reduce((a, b) => a + b, 0);
		total += t.sign * sum;
		const shown = rolls.map((r) => (r === t.sides || r === 1 ? `**${r}**` : `${r}`)).join(', ');
		parts.push(`${t.sign < 0 ? '-' : '+'} ${t.count}d${t.sides}: [${shown}]`);
	}
	return { total, breakdown: parts.join('\n').replace(/^\+ /, '') };
}

/** Shared by /roll and /dmroll. */
async function handle(interaction, ephemeral) {
	const input = interaction.options.getString('input').trim();
	const parsed = parse(input);
	if (parsed.error) {
		return interaction.reply({
			embeds: [createEmbed({ title: 'Invalid Roll', description: parsed.error, color: 0xff0000, interaction })],
			flags: MessageFlags.Ephemeral,
		});
	}
	const { total, breakdown } = roll(parsed.terms);
	const embed = createEmbed({
		title: `🎲 ${input}`,
		description: breakdown.slice(0, 3900),
		fields: [{ name: 'Total', value: `**${total}**`, inline: true }],
		color: 0x5e5e5e,
		interaction,
	});
	return interaction.reply({ embeds: [embed], flags: ephemeral ? MessageFlags.Ephemeral : undefined });
}

module.exports = { parse, roll, handle, MAX_DICE, MAX_SIDES };
