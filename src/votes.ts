import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

import { ephemeralError } from './embeds/general.js';
import { gameEmbed } from './embeds/games.js';
import type { Games } from './games.js';
import type { SettingsStore } from './serverSettings.js';
import type { ButtonHandler, RecommendedGame, ServerSettings } from './types.js';
import { serverIdOf } from './utils/general.js';

const PREFIX = 'vote';
const VOTE_ID = /^vote:(up|down):(\d+)$/;

/** A game's public post. The buttons carry its app id, so they keep working after a restart. */
export function gamePost(game: RecommendedGame, settings: ServerSettings) {
  const button = (way: 'up' | 'down', emoji: string, style: ButtonStyle.Success | ButtonStyle.Danger) =>
    new ButtonBuilder().setCustomId(`${PREFIX}:${way}:${game.appId}`).setEmoji(emoji).setLabel(String(game[way])).setStyle(style);

  return {
    embeds: [gameEmbed(game, settings)],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('up', '👍', ButtonStyle.Success),
      button('down', '👎', ButtonStyle.Danger),
    )],
  };
}

export function createVoteButtons(games: Games, settings: SettingsStore): ButtonHandler {
  return {
    prefix: PREFIX,

    async execute(interaction) {
      const [, way, id] = VOTE_ID.exec(interaction.customId) ?? [];
      const serverId = serverIdOf(interaction);
      const appId = Number(id);

      if (!games.find(serverId, appId)) {
        await interaction.update({ components: [] });
        await interaction.followUp(ephemeralError('Voting is closed', 'This game was removed. Use /recommend to suggest it again.'));

        return;
      }

      const current = settings.get(serverId);
      games.vote(serverId, appId, interaction.user.id, way === 'up');
      games.updateListed(serverId, current);
      await interaction.update(gamePost(games.find(serverId, appId)!, current));
    },
  };
}
