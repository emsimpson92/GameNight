import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';

import { baseEmbed, errorEmbed } from '../embeds/general.js';
import type { Games } from '../games.js';
import type { SettingsStore } from '../serverSettings.js';
import type { Command, Game } from '../types.js';
import { findPostChannel } from '../utils/channels.js';
import { MAX_CHOICE_NAME, MAX_CHOICES } from '../utils/discordLimits.js';
import { serverIdOf, truncate } from '../utils/general.js';
import { escapeText } from '../utils/markdown.js';
import { choiceValue, matchGame, parseAppId, type SteamStore } from '../utils/steamStore.js';
import { gamePost } from '../votes.js';

const MAX_GAME_LENGTH = 200;
/** One letter matches half the store. */
const MIN_SEARCH_LENGTH = 2;

export function createRecommendCommand(store: SteamStore, games: Games, settings: SettingsStore): Command {
  async function findGame(input: string): Promise<Game | undefined> {
    const appId = parseAppId(input) ?? matchGame(input, await store.search(input));

    return appId === undefined ? undefined : store.findGame(appId);
  }

  return {
    data: new SlashCommandBuilder().setName('recommend')
      .setDescription('Recommends a Steam game for the server to vote on.')
      .setContexts(InteractionContextType.Guild)
      .addStringOption((option) =>
        option.setName('game')
          .setDescription('Start typing a name and pick a game, or paste its Steam store URL')
          .setRequired(true)
          .setAutocomplete(true)
          .setMaxLength(MAX_GAME_LENGTH),
      ).toJSON(),
    usage: '/recommend <game>',
    examples: ['/recommend game:Portal 2', '/recommend game:https://store.steampowered.com/app/620'],

    async autocomplete(interaction) {
      const typed = interaction.options.getFocused().trim();
      const found = typed.length < MIN_SEARCH_LENGTH || parseAppId(typed) !== undefined ? [] : await store.search(typed);
      await interaction.respond(found.slice(0, MAX_CHOICES).map(({ appId, name }) => ({
        name: truncate(name, MAX_CHOICE_NAME),
        value: choiceValue(appId),
      })));
    },

    async execute(interaction) {
      // Private, so a mistyped name isn't announced to the channel. The game itself is posted for everyone.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const game = await findGame(interaction.options.getString('game', true));
      if (!game) {
        await interaction.editReply({
          embeds: [errorEmbed('Game not found', 'Pick a game from the suggestions, or paste its Steam store URL. DLC, demos and soundtracks don\'t count.')],
        });

        return;
      }

      const serverId = serverIdOf(interaction);
      const current = settings.get(serverId);
      const name = `**${escapeText(game.name)}**`;
      if (games.find(serverId, game.appId)) {
        await interaction.editReply({ embeds: [errorEmbed('Already on the game list', `${name} is already on the game list.`)] });

        return;
      }

      const target = current.recommendationChannelId ? await findPostChannel(interaction.client, current.recommendationChannelId) : undefined;
      if (target && 'problem' in target) {
        await interaction.editReply({ embeds: [errorEmbed('Can\'t post recommendations', target.problem)] });

        return;
      }

      games.recommend(serverId, interaction.user.id, game);

      const post = gamePost(games.find(serverId, game.appId)!, current);
      try {
        const message = await target?.channel.send(post);
        const where = message ? ` See it here: ${message.url}` : '';
        await interaction.editReply({ embeds: [baseEmbed('Game recommended', `${name} is up for a vote.${where}`)] });
        if (!message) {
          await interaction.followUp(post);
        }
      }
      catch (error) {
        // Without a post nobody could vote on it, and it couldn't be recommended again.
        games.remove(serverId, game.appId);
        throw error;
      }
    },
  };
}
