import type { EmbedBuilder } from 'discord.js';

import { approval } from '../games.js';
import type { RecommendedGame, ServerSettings } from '../types.js';
import { MAX_EMBED_DESCRIPTION, MAX_EMBED_TITLE } from '../utils/discordLimits.js';
import { truncate } from '../utils/general.js';
import { escapeText } from '../utils/markdown.js';
import { storeUrl } from '../utils/steamStore.js';
import { baseEmbed } from './general.js';

const MAX_LISTED_NAME = 100;
/** Kept free for the line saying how many games didn't fit. */
const ROOM_FOR_MORE = 50;

/** What's known of someone's library: the app ids they own, or why there are none. */
export type Library = Set<number> | 'unregistered' | 'hidden' | 'unavailable';

const LIBRARY_NOTES = {
  unregistered: 'Link your Steam account with /register to see which of these you own.',
  hidden: 'Your Steam profile hides your games. Set Game details to Public in its privacy settings to see which of these you own.',
  unavailable: 'Steam isn\'t answering, so I can\'t tell which of these you own right now.',
};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const requirement = ({ approvalPercent, minVotes }: ServerSettings) =>
  `at least ${approvalPercent}% thumbs up from ${plural(minVotes, 'vote')}`;

export function gameEmbed(game: RecommendedGame, settings: ServerSettings): EmbedBuilder {
  const votes = game.up + game.down;
  const status = game.isListed ? '✅ On the game list' : `Needs ${requirement(settings)}`;

  const embed = baseEmbed(truncate(game.name, MAX_EMBED_TITLE), escapeText(game.description))
    .setURL(storeUrl(game.appId))
    .setImage(game.imageUrl)
    .addFields({ name: 'Recommended by', value: `<@${game.recommendedBy}>`, inline: true });
  if (game.isFree) {
    embed.addFields({ name: 'Price', value: 'Free to play', inline: true });
  }

  return embed.addFields({ name: votes ? `${percent(game)} of ${plural(votes, 'vote')}` : 'No votes yet', value: status });
}

/** `all` is every recommended game, so the ones still being voted on can be counted. */
export function gameListEmbed(all: RecommendedGame[], settings: ServerSettings, library: Library): EmbedBuilder {
  const listed = all.filter((game) => game.isListed);
  const undecided = all.length - listed.length;
  const notes = [undecided ? `${plural(undecided, 'recommended game')} not on the list. It takes ${requirement(settings)}.` : ''];

  if (!listed.length) {
    return withFooter(baseEmbed('Games List', 'No games have made the list yet. Suggest one with /recommend.'), notes);
  }

  if (library instanceof Set) {
    notes.unshift('✅ you own it · 🆓 free to play · 🛒 you don\'t own it');
  }
  else {
    notes.unshift(LIBRARY_NOTES[library]);
  }

  return withFooter(baseEmbed(`Games List (${listed.length})`, fitLines(listed.map((game) => listLine(game, library)))), notes);
}

function listLine(game: RecommendedGame, library: Library): string {
  const name = escapeText(truncate(game.name, MAX_LISTED_NAME));

  return `${marker(game, library)}[${name}](${storeUrl(game.appId)})`;
}

function marker(game: RecommendedGame, library: Library): string {
  if (!(library instanceof Set)) {
    return '';
  }

  if (library.has(game.appId)) {
    return '✅ ';
  }

  return game.isFree ? '🆓 ' : '🛒 ';
}

/** As many whole lines as fit, then how many didn't. */
function fitLines(lines: string[]): string {
  let text = '';
  for (const [index, line] of lines.entries()) {
    if (text.length + line.length + 1 > MAX_EMBED_DESCRIPTION - ROOM_FOR_MORE) {
      return `${text}…and ${lines.length - index} more.`;
    }

    text += `${line}\n`;
  }

  return text.trimEnd();
}

function withFooter(embed: EmbedBuilder, notes: string[]): EmbedBuilder {
  const text = notes.filter(Boolean).join('\n');

  return text ? embed.setFooter({ text }) : embed;
}

/** Rounded down, so 74.9% never reads as the 75% it fell short of. */
const percent = (game: RecommendedGame) => `👍 ${Math.floor(approval(game))}%`;
