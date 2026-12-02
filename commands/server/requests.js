const { ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } = require('discord.js');
const config = require('../../config');
const store = require('../../services/store');
const requests = require('../../services/requests');
const guildSettings = require('../../services/guildSettings');
const { isStaff } = require('../../utils/permissions');

const staffOnly = (interaction) => interaction.reply({ content: '🔒 Only staff can do that.', flags: MessageFlags.Ephemeral });

module.exports = {
	data: new SlashCommandBuilder()
		.setName('requests')
		.setDescription('Staff: manage the request system')
		.setDMPermission(false)
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.addSubcommand((s) => s
			.setName('panel')
			.setDescription('Post the request panel (buttons members press to make a request)')
			.addChannelOption((o) => o.setName('channel').setDescription('Where to post it (default: this channel)')
				.addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
		.addSubcommand((s) => s
			.setName('open')
			.setDescription('List requests that are pending or approved but not completed')),

	async execute(interaction) {
		if (!isStaff(interaction)) return staffOnly(interaction);
		const sub = interaction.options.getSubcommand();

		if (sub === 'panel') {
			const channel = interaction.options.getChannel('channel') || interaction.channel;
			await channel.send(requests.panelMessage());
			const warn = guildSettings.get(interaction.guildId).requests.reviewChannelId ? '' : '\n⚠️ No review channel yet: set one with `/settings channel type:Requests review`.';
			return interaction.reply({ content: `✅ Request panel posted in ${channel}.${warn}`, flags: MessageFlags.Ephemeral });
		}

		if (sub === 'open') {
			const open = requests.listOpen(interaction.guildId);
			if (!open.length) return interaction.reply({ content: '🎉 No open requests.', flags: MessageFlags.Ephemeral });
			const lines = open.slice(0, 30).map((r) => {
				const st = requests.STATUS[r.status];
				const link = `https://discord.com/channels/${r.guildId}/${r.channelId}/${r.messageId}`;
				return `${st.icon} [#${requests.pad(r.id)}](${link}) **${r.typeLabel}** · ${requests.summaryOf(r)} · <@${r.userId}>`;
			});
			if (open.length > 30) lines.push(`…and ${open.length - 30} more`);
			const embed = new EmbedBuilder().setTitle(`Open requests (${open.length})`).setDescription(lines.join('\n').slice(0, 4096)).setColor(config.color);
			return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
		}
	},

	// Buttons and modals: requests:<action>:<arg>
	async handleComponent(interaction, action, arg) {
		// Member side: open a form / submit it.
		if (action === 'open') {
			const type = requests.getType(arg);
			if (!type) return interaction.reply({ content: 'That request type no longer exists.', flags: MessageFlags.Ephemeral });
			const limit = requests.limitMessage(interaction.user.id);
			if (limit) return interaction.reply({ content: limit, flags: MessageFlags.Ephemeral });
			return interaction.showModal(requests.buildModal(type));
		}
		if (action === 'submit') {
			const type = requests.getType(arg);
			if (!type) return interaction.reply({ content: 'That request type no longer exists.', flags: MessageFlags.Ephemeral });
			return requests.submit(interaction, type);
		}

		// Staff side: review buttons on the review channel message.
		if (!isStaff(interaction)) return staffOnly(interaction);
		const req = store.get().requests[arg];
		if (!req || req.guildId !== interaction.guildId) return interaction.reply({ content: 'I can\'t find that request any more.', flags: MessageFlags.Ephemeral });

		if (action === 'deny') return interaction.showModal(requests.denyModal(req));
		if (action === 'denied') {
			let reason = '';
			try {
				reason = interaction.fields.getTextInputValue('reason').trim();
			} catch { /* empty */ }
			return requests.transition(interaction, req, 'deny', reason || null);
		}
		if (['approve', 'complete', 'reopen'].includes(action)) return requests.transition(interaction, req, action);
	},
};
