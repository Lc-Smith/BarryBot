const path = require('node:path');
const fs = require('node:fs');

// Loads every commands/<folder>/<file>.js that exports { data, execute }.
module.exports = function loadCommands() {
	const commands = [];
	const foldersPath = path.join(__dirname, '..', 'commands');
	for (const folder of fs.readdirSync(foldersPath)) {
		const commandsPath = path.join(foldersPath, folder);
		for (const file of fs.readdirSync(commandsPath).filter((f) => f.endsWith('.js'))) {
			const command = require(path.join(commandsPath, file));
			if ('data' in command && 'execute' in command) commands.push(Object.assign(command, { category: folder }));
			else console.log(`[WARNING] The command at ${file} is missing a required "data" or "execute" property.`);
		}
	}
	return commands;
};
