// Small JSON-file database (data/db.json). Writes are batched and atomic.
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const defaults = () => ({
	guilds: {}, // guildId -> per-server settings (see services/guildSettings.js)
	rrlists: {}, // panel message id -> { id, guildId, channelId, title, description, mode, style, roles: [...] }
	giveaways: {}, // id -> giveaway
	tickets: { open: {}, closed: [] }, // open: threadId -> ticket; closed: last 500 closed tickets
	requests: {}, // id -> request
	warnings: {}, // id -> { id, guildId, userId, moderatorId, reason, createdAt }
	counters: { giveaway: 0, ticket: 0, request: 0 },
});

let data = null;
let timer = null;

function load() {
	fs.mkdirSync(DATA_DIR, { recursive: true });
	data = defaults();
	if (fs.existsSync(FILE)) {
		try {
			const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
			// Unknown keys are kept too, so optional modules (private/) can store their own data.
			for (const key of Object.keys(parsed)) {
				data[key] = data[key] && typeof data[key] === 'object' ? { ...data[key], ...parsed[key] } : parsed[key];
			}
		} catch (err) {
			const backup = `${FILE}.corrupt-${Date.now()}`;
			fs.copyFileSync(FILE, backup);
			console.error(`[store] db.json could not be read (${err.message}); backed up to ${backup}`);
		}
	}
	return data;
}

function flush() {
	if (timer) clearTimeout(timer);
	timer = null;
	if (!data) return;
	const json = JSON.stringify(data, null, 2);
	const tmp = `${FILE}.tmp`;
	try {
		fs.writeFileSync(tmp, json);
		fs.renameSync(tmp, FILE);
	} catch {
		fs.writeFileSync(FILE, json);
	}
}

function save() {
	if (!timer) timer = setTimeout(flush, 500);
}

function get() {
	return data || load();
}

function nextId(counter) {
	const d = get();
	d.counters[counter] = (d.counters[counter] || 0) + 1;
	save();
	return d.counters[counter];
}

process.on('exit', flush);

module.exports = { load, get, save, flush, nextId };
