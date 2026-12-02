// Member warnings, stored in data/db.json (replaced MongoDB, whose Atlas cluster is gone).
const crypto = require('node:crypto');
const store = require('./store');

const all = () => store.get().warnings;

function add({ guildId, userId, moderatorId, reason }) {
	const id = crypto.randomBytes(4).toString('hex');
	all()[id] = { id, guildId, userId, moderatorId, reason, createdAt: Date.now() };
	store.save();
	return all()[id];
}

/** Newest first. */
const list = (guildId, userId) => Object.values(all())
	.filter((w) => w.guildId === guildId && w.userId === userId)
	.sort((a, b) => b.createdAt - a.createdAt);

function remove(guildId, id) {
	const w = all()[id];
	if (!w || w.guildId !== guildId) return null;
	delete all()[id];
	store.save();
	return w;
}

function clear(guildId, userId) {
	const mine = list(guildId, userId);
	for (const w of mine) delete all()[w.id];
	store.save();
	return mine.length;
}

module.exports = { add, list, remove, clear };
