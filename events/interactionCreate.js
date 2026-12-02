const { Events, MessageFlags } = require('discord.js');
const rr = require('../services/reactionRoles');

// Component/modal custom IDs are "<commandName>:<action>:<args...>" and are routed to
// the command module's handleComponent(interaction, action, ...args).
// Exception: public reaction-role panels use "rr:..." and go to services/reactionRoles.

module.exports = {
	name: Events.InteractionCreate,
	async execute(interaction) {
		let label;
		try {
			if (interaction.isChatInputCommand() || interaction.isAutocomplete()) {
				const command = interaction.client.commands.get(interaction.commandName);
				label = `/${interaction.commandName}`;
				if (!command) return;
				if (command.guildIds && !command.guildIds.includes(interaction.guildId)) {
					if (interaction.isAutocomplete()) return interaction.respond([]);
					return interaction.reply({ content: 'This command isn\'t available in this server.', flags: MessageFlags.Ephemeral });
				}
				if (interaction.isAutocomplete()) return await command.autocomplete?.(interaction);
				return await command.execute(interaction);
			}

			if (interaction.isMessageComponent() && rr.isRrId(interaction.customId)) {
				label = interaction.customId;
				return await rr.handleInteraction(interaction);
			}

			if (interaction.isButton() || interaction.isModalSubmit() || interaction.isStringSelectMenu()) {
				const [name, action, ...args] = interaction.customId.split(':');
				const command = interaction.client.commands.get(name);
				label = interaction.customId;
				if (!command?.handleComponent) return;
				return await command.handleComponent(interaction, action, ...args);
			}
		} catch (error) {
			console.error(`Error handling ${label}:`, error);
			if (interaction.isAutocomplete()) return;
			const reply = { content: `There was an error: ${error.message ?? 'unknown error'}`.slice(0, 2000), flags: MessageFlags.Ephemeral };
			try {
				if (interaction.replied || interaction.deferred) await interaction.followUp(reply);
				else await interaction.reply(reply);
			} catch { /* interaction expired */ }
		}
	},
};
