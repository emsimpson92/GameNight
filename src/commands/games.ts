import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';

import { gameListEmbed, type Library } from '../embeds/games.js';
import type { Games } from '../games.js';
import type { SettingsStore } from '../serverSettings.js';
import type { SteamAccounts } from '../steamAccounts.js';
import type { Command } from '../types.js';
import { serverIdOf } from '../utils/general.js';
import { logger } from '../utils/logging.js';
import { SteamUnavailableError, type SteamClient } from '../utils/steam.js';

export function createGamesCommand(steam: SteamClient, accounts: SteamAccounts, games: Games, settings: SettingsStore): Command {
  /** The list is still useful without knowing who owns what, so Steam being down doesn't fail the command. */
  async function findLibrary(userId: string): Promise<Library> {
    const steamId = accounts.find(userId);
    if (!steamId) {
      return 'unregistered';
    }

    try {
      const owned = await steam.ownedGames(steamId);

      return owned ? new Set(owned) : 'hidden';
    }
    catch (error) {
      if (error instanceof SteamUnavailableError) {
        logger.warn('Listing games without ownership:', error);

        return 'unavailable';
      }

      throw error;
    }
  }

  return {
    data: new SlashCommandBuilder().setName('games')
      .setDescription('Lists the games that passed the vote, marking the ones you own.')
      .setContexts(InteractionContextType.Guild)
      .toJSON(),
    usage: '/games',
    examples: ['/games'],

    async execute(interaction) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const serverId = serverIdOf(interaction);
      const library = await findLibrary(interaction.user.id);
      await interaction.editReply({ embeds: [gameListEmbed(games.list(serverId), settings.get(serverId), library)] });
    },
  };
}
