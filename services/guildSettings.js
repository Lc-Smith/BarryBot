// Per-server settings, changed with /settings (and /welcome). Every feature is off until a channel is set,
// so Barry stays quiet in servers that never configured it.
const store = require('./store');

const defaults = () => ({
	adminRoleIds: [], // can use every admin command (besides Manage Server holders and the bot owner)
	staffRoleIds: [], // ticket/request staff: added to tickets, can claim/close and review requests
	logChannelId: null, // admin log: moderation, tickets, giveaways, role panels
	welcome: { enabled: true, channelId: null, text: null },
	todo: { channelId: null, archiveThreadId: null, doneEmoji: null },
	tickets: { logChannelId: null }, // transcripts (default: log channel)
	requests: { reviewChannelId: null, pingRoleId: null },
	giveawayPingRoleId: null,
	rrBlockedRoleIds: [], // roles that may never be on a reaction-role panel
	confessionChannelId: null, // /setconfessions
});

/** Settings for a server, with defaults filled in (the object is live: change it, then call save()). */
function get(guildId) {
	const guilds = store.get().guilds;
	const def = defaults();
	const s = guilds[guildId] ||= def;
	for (const [key, value] of Object.entries(def)) {
		if (s[key] === undefined) s[key] = value;
		else if (value && typeof value === 'object' && !Array.isArray(value)) s[key] = { ...value, ...s[key] };
	}
	return s;
}

function save() {
	store.save();
}

/** Every server that has the given channel setting, e.g. find('todo.channelId', id). */
function findByChannel(path, channelId) {
	for (const [guildId, s] of Object.entries(store.get().guilds)) {
		const value = path.split('.').reduce((o, k) => o?.[k], s);
		if (value === channelId) return { guildId, settings: get(guildId) };
	}
	return null;
}

module.exports = { get, save, findByChannel, defaults };
