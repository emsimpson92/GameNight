import { time, TimestampStyles, type EmbedBuilder } from 'discord.js';

import type { Game, GameEvent } from '../types.js';
import { MAX_EMBED_TITLE } from '../utils/discordLimits.js';
import { truncate } from '../utils/general.js';
import { escapeText } from '../utils/markdown.js';
import { storeUrl } from '../utils/steamStore.js';
import { baseEmbed } from './general.js';

export const eventUrl = (serverId: string, eventId: string): string => `https://discord.com/events/${serverId}/${eventId}`;

/** Discord shows the times in each reader's own time zone. */
export function eventEmbed(event: GameEvent, game: Game): EmbedBuilder {
  const startsAt = new Date(event.startsAt);
  const players = event.players.map((id) => `<@${id}>`).join(', ') || 'Nobody yet. Be the first to RSVP!';
  const embed = baseEmbed(
    truncate(`Game Night: ${game.name}`, MAX_EMBED_TITLE),
    `**Going (${event.players.length}/${event.maxPlayers})**\n${players}`,
  )
    .setURL(eventUrl(event.serverId, event.id))
    .setImage(game.imageUrl)
    .addFields(
      { name: 'Starts', value: `${time(startsAt, TimestampStyles.LongDateTime)} (${time(startsAt, TimestampStyles.RelativeTime)})` },
      { name: 'Host', value: `<@${event.hostId}>`, inline: true },
      { name: 'Game', value: `[Steam store](${storeUrl(game.appId)})`, inline: true },
    );

  if (event.isFinished) {
    // Only an event that started ever had a voice channel.
    return embed.setFooter({ text: event.voiceChannelId ? 'This event is over.' : 'This event didn\'t take place.' });
  }

  return event.voiceChannelId ? embed.addFields({ name: 'Voice channel', value: `<#${event.voiceChannelId}>`, inline: true }) : embed;
}

/** Sent privately to everyone going, shortly before the start. */
export function reminderEmbed(event: GameEvent, game: Game, serverName: string): EmbedBuilder {
  const when = time(new Date(event.startsAt), TimestampStyles.RelativeTime);

  return baseEmbed(
    'Game night is about to start',
    `**${escapeText(game.name)}** starts ${when} on **${escapeText(serverName)}**. A voice channel opens there when it does.`,
  )
    .setURL(eventUrl(event.serverId, event.id))
    .setThumbnail(game.imageUrl)
    .setFooter({ text: 'You got this because you RSVP\'d.' });
}
