import { InteractionContextType, SlashCommandBuilder } from 'discord.js';

import { ephemeralError } from '../embeds/general.js';
import type { Games } from '../games.js';
import type { Command } from '../types.js';
import { MAX_POLL_ANSWER, MAX_POLL_ANSWERS } from '../utils/discordLimits.js';
import { pickRandom, serverIdOf, truncate } from '../utils/general.js';

const POLL_HOURS = 24;
const MIN_GAMES = 2;

export function createVoteCommand(games: Games): Command {
  return {
    data: new SlashCommandBuilder().setName('vote')
      .setDescription('Starts a poll on which game to play next game night.')
      .setContexts(InteractionContextType.Guild)
      .toJSON(),
    usage: '/vote',
    examples: ['/vote'],

    async execute(interaction) {
      const available = games.listed(serverIdOf(interaction));
      if (available.length < MIN_GAMES) {
        await interaction.reply(ephemeralError(
          'Not enough games',
          `A poll needs at least ${MIN_GAMES} games on the list, and there ${available.length === 1 ? 'is 1' : 'are none'}. Suggest some with /recommend.`,
        ));

        return;
      }

      // A poll holds 10 answers. Taking them at random gives every game on a longer list its turn.
      const picked = pickRandom(available, MAX_POLL_ANSWERS);
      await interaction.reply({
        poll: {
          question: { text: 'Select a game to play next' },
          answers: picked.map((game) => ({ text: truncate(game.name, MAX_POLL_ANSWER) })),
          duration: POLL_HOURS,
          allowMultiselect: true,
        },
      });
    },
  };
}
