import { SlashCommandBuilder } from 'discord.js';

import { ephemeral, ephemeralError } from '../embeds/general.js';
import { helpDetailEmbed, helpOverviewEmbed } from '../embeds/help.js';
import type { Command } from '../types.js';
import { MAX_CHOICES } from '../utils/discordLimits.js';

const MAX_NAME_LENGTH = 32;

const toName = (typed: string) => typed.trim().replace(/^\//, '').toLowerCase();

/** `commands` is every command but this one, which has no need to explain itself. */
export function createHelpCommand(commands: Command[]): Command {
  return {
    data: new SlashCommandBuilder().setName('help')
      .setDescription('Lists commands, or explains one.')
      .addStringOption((option) =>
        option.setName('command').setDescription('The command to explain').setAutocomplete(true).setMaxLength(MAX_NAME_LENGTH),
      ).toJSON(),
    usage: '/help [command]',
    examples: ['/help', '/help command:register'],

    async autocomplete(interaction) {
      const typed = toName(interaction.options.getFocused());
      const names = commands.map((command) => command.data.name).filter((name) => name.includes(typed));
      await interaction.respond(names.slice(0, MAX_CHOICES).map((name) => ({ name: `/${name}`, value: name })));
    },

    async execute(interaction) {
      const query = interaction.options.getString('command');
      if (!query) {
        await interaction.reply(ephemeral(helpOverviewEmbed(commands)));

        return;
      }

      const match = commands.find((command) => command.data.name === toName(query));
      await interaction.reply(match
        ? ephemeral(helpDetailEmbed(match))
        : ephemeralError('Unknown command', 'There is no such command. Run /help to see them all.'));
    },
  };
}
