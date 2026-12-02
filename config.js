require('dotenv').config({ quiet: true });

const num = (value, fallback) => {
	const n = Number(value);
	return value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

// Everything per-server (channels, staff roles, welcome text...) is set in Discord with /settings
// and stored in data/db.json, because Barry is in several servers. Only bot-wide values live here.
const config = {
	token: process.env.TOKEN,
	clientId: process.env.CLIENT_ID,
	// Optional: deploy commands to this one server only (instant). Empty = global (all servers).
	guildId: process.env.GUILD_ID,
	// You: full access to every admin command in every server.
	ownerId: process.env.OWNER_ID,

	rr: {
		// Dropdown panels: how long before the same member can toggle the same role again.
		cooldownMs: num(process.env.RR_COOLDOWN_MS, 10_000),
	},

	requests: {
		cooldownSeconds: num(process.env.REQUEST_COOLDOWN_SECONDS, 60),
		maxPending: num(process.env.REQUEST_MAX_PENDING, 5),
	},

	color: parseInt((process.env.EMBED_COLOR || '#9900FF').replace('#', ''), 16) || 0x9900ff,
};

const missing = [];
if (!config.token) missing.push('TOKEN');
if (!config.clientId) missing.push('CLIENT_ID');
config.missing = missing;

module.exports = config;
