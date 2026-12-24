import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { baseEmbed, ephemeral, ephemeralError } from '../embeds/general.js';
import type { Games } from '../games.js';
import type { Command } from '../types.js';
import { MAX_CHOICE_NAME, MAX_CHOICES } from '../utils/discordLimits.js';
import { serverIdOf, truncate } from '../utils/general.js';
import { escapeText } from '../utils/markdown.js';
import { choiceValue, matchGame } from '../utils/steamStore.js';

const MAX_GAME_LENGTH = 200;

export function createRemoveCommand(games: Games): Command {
  return {
    data: new SlashCommandBuilder().setName('remove')
      .setDescription('Removes a game and its votes. Admins only.')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addStringOption((option) =>
        option.setName('game').setDescription('The game to remove').setRequired(true).setAutocomplete(true).setMaxLength(MAX_GAME_LENGTH),
      ).toJSON(),
    usage: '/remove <game>',
    examples: ['/remove game:Portal 2'],

    async autocomplete(interaction) {
      const typed = interaction.options.getFocused().trim().toLowerCase();
      const found = games.list(serverIdOf(interaction)).filter((game) => game.name.toLowerCase().includes(typed));
      await interaction.respond(found.slice(0, MAX_CHOICES).map(({ appId, name }) => ({
        name: truncate(name, MAX_CHOICE_NAME),
        value: choiceValue(appId),
      })));
    },

    async execute(interaction) {
      const serverId = serverIdOf(interaction);
      const appId = matchGame(interaction.options.getString('game', true), games.list(serverId));
      const game = appId === undefined ? undefined : games.find(serverId, appId);
      if (!game) {
        await interaction.reply(ephemeralError('Game not found', 'Nobody has recommended that here. Pick a game from the suggestions.'));

        return;
      }

      games.remove(serverId, game.appId);
      await interaction.reply(ephemeral(baseEmbed('Game removed', `**${escapeText(game.name)}** has been removed from the game list. Planned events are not deleted.`)));
    },
  };
}
