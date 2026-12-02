const fs = require('node:fs');
const path = require('node:path');

const MESSAGES_DIR = path.join(__dirname, '..', 'messages');
const SPLIT_MARKER = /^\s*---split---\s*$/m;

/** Normalise text without touching its formatting (BOM + Windows line endings only). */
function normalise(text) {
	return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/**
 * Split text into Discord-sized messages.
 * A line containing only `---split---` forces a new message. Otherwise chunks
 * break on blank lines, then single lines, then hard-cut as a last resort.
 * Code blocks cut in half are closed and reopened so formatting survives.
 */
function splitMessage(text, max = 2000) {
	const out = [];
	for (const section of normalise(text).split(SPLIT_MARKER)) {
		let rest = section.replace(/^\n+|\n+$/g, '');
		while (rest.length > max) {
			let cut = rest.lastIndexOf('\n\n', max);
			if (cut < max * 0.5) cut = rest.lastIndexOf('\n', max);
			if (cut < max * 0.3) cut = max - 8;
			let chunk = rest.slice(0, cut);
			rest = rest.slice(cut).replace(/^\n+/, '');

			const fences = (chunk.match(/```/g) || []).length;
			if (fences % 2 === 1) {
				const lang = (chunk.slice(chunk.lastIndexOf('```') + 3).match(/^\w*/) || [''])[0];
				chunk += '\n```';
				rest = '```' + lang + '\n' + rest;
			}
			out.push(chunk);
		}
		if (rest.trim()) out.push(rest);
	}
	return out;
}

function listTemplates() {
	if (!fs.existsSync(MESSAGES_DIR)) return [];
	return fs.readdirSync(MESSAGES_DIR)
		.filter((f) => /\.(md|txt)$/i.test(f))
		.map((f) => f.replace(/\.(md|txt)$/i, ''));
}

function readTemplate(name) {
	const safe = path.basename(name);
	for (const ext of ['.md', '.txt', '']) {
		const file = path.join(MESSAGES_DIR, safe + ext);
		if (fs.existsSync(file) && fs.statSync(file).isFile()) return normalise(fs.readFileSync(file, 'utf8'));
	}
	return null;
}

async function readAttachment(attachment) {
	if (attachment.size > 512 * 1024) throw new Error('File is too large (max 512 KB).');
	const res = await fetch(attachment.url);
	if (!res.ok) throw new Error(`Could not download the file (${res.status}).`);
	return normalise(await res.text());
}

async function templateAutocomplete(interaction) {
	const focused = interaction.options.getFocused().toLowerCase();
	const choices = listTemplates()
		.filter((t) => t.toLowerCase().includes(focused))
		.slice(0, 25)
		.map((t) => ({ name: t, value: t }));
	await interaction.respond(choices);
}

/** Parse "30m", "2h", "1d12h", "1w" into milliseconds. */
function parseDuration(input) {
	const re = /(\d+(?:\.\d+)?)\s*(w|d|h|m|s)/gi;
	const unit = { w: 604800e3, d: 86400e3, h: 3600e3, m: 60e3, s: 1e3 };
	let total = 0;
	let matched = '';
	for (const m of input.matchAll(re)) {
		total += parseFloat(m[1]) * unit[m[2].toLowerCase()];
		matched += m[0];
	}
	if (!total || matched.replace(/\s/g, '').length !== input.replace(/\s/g, '').length) return null;
	return Math.round(total);
}


module.exports = {
	MESSAGES_DIR, normalise, splitMessage, listTemplates, readTemplate, readAttachment,
	templateAutocomplete, parseDuration,
};
