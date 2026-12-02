// The request panel and the forms behind each button (same for every server). Edit freely, then restart.
// Run /requests panel again to show new/renamed buttons. Old panels keep working while type ids stay the same.
//
// Each type becomes one button. Each form can have up to 5 fields:
//   { id, label, type: 'short' | 'paragraph' | 'select', required, placeholder, description, min, max, options }
//   - 'select' shows a dropdown; options: [{ label, value?, emoji?, description? }]
//   - label max 45 chars, description max 100 chars
// Button style: 'Primary' (blurple), 'Secondary' (grey), 'Success' (green), 'Danger' (red)

module.exports = {
	panel: {
		title: '📬 Requests & Ideas',
		description: [
			'Got an idea for a bot, found a bug, or want a bot added to the server?',
			'Press a button, fill in the form, and it goes straight to the review queue.',
			'',
			'-# You\'ll get a DM when your request is reviewed, so keep DMs from server members on.',
		].join('\n'),
	},

	types: [
		{
			id: 'feature',
			label: 'Bot idea / feature',
			emoji: '💡',
			style: 'Primary',
			fields: [
				{
					id: 'bot', label: 'Which bot?', type: 'select', required: true,
					options: [
						{ label: 'Barry Bot', emoji: '🤖' },
						{ label: 'SmithCraft Bot', emoji: '⛏️' },
						{ label: 'Cascadian Cloud Bot', emoji: '☁️' },
						{ label: 'A brand new bot', emoji: '✨' },
						{ label: 'Something else', emoji: '❓' },
					],
				},
				{ id: 'idea', label: 'The idea in one line', type: 'short', required: true, max: 150, placeholder: 'e.g. /remind command that DMs you later' },
				{ id: 'details', label: 'How should it work?', type: 'paragraph', required: false, max: 1500, placeholder: 'Commands, who can use it, examples…' },
			],
		},
		{
			id: 'bug',
			label: 'Bug report',
			emoji: '🐛',
			style: 'Danger',
			fields: [
				{
					id: 'bot', label: 'Which bot?', type: 'select', required: true,
					options: [
						{ label: 'Barry Bot', emoji: '🤖' },
						{ label: 'SmithCraft Bot', emoji: '⛏️' },
						{ label: 'Cascadian Cloud Bot', emoji: '☁️' },
						{ label: 'Something else', emoji: '❓' },
					],
				},
				{ id: 'what', label: 'What went wrong?', type: 'paragraph', required: true, max: 1500, placeholder: 'What you did, what happened, what you expected' },
				{ id: 'command', label: 'Command / feature used', type: 'short', required: false, max: 100, placeholder: 'e.g. /roll 4d6' },
			],
		},
		{
			id: 'addbot',
			label: 'Add a bot',
			emoji: '➕',
			style: 'Success',
			fields: [
				{ id: 'name', label: 'Bot name', type: 'short', required: true, max: 80 },
				{ id: 'link', label: 'Invite / website link', type: 'short', required: false, max: 300 },
				{ id: 'why', label: 'What would we use it for?', type: 'paragraph', required: true, max: 1000 },
			],
		},
		{
			id: 'other',
			label: 'Something else',
			emoji: '📝',
			style: 'Secondary',
			fields: [
				{ id: 'subject', label: 'Subject', type: 'short', required: true, max: 100 },
				{ id: 'details', label: 'Details', type: 'paragraph', required: true, max: 2000 },
			],
		},
	],
};
