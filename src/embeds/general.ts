import { EmbedBuilder, MessageFlags } from 'discord.js';

import { MAX_EMBED_DESCRIPTION } from '../utils/discordLimits.js';
import { truncate } from '../utils/general.js';

const COLOR = 0x5865f2;
const ERROR_COLOR = 0x992d22;

export function baseEmbed(title: string, description?: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(COLOR).setTitle(title);
  if (description) {
    embed.setDescription(truncate(description, MAX_EMBED_DESCRIPTION));
  }

  return embed;
}

export function ephemeral(...embeds: EmbedBuilder[]): { embeds: EmbedBuilder[]; flags: MessageFlags.Ephemeral } {
  return { embeds, flags: MessageFlags.Ephemeral as const };
}

export function errorEmbed(title: string, description: string): EmbedBuilder {
  return baseEmbed(title, description).setColor(ERROR_COLOR);
}

export function ephemeralError(title: string, description: string): ReturnType<typeof ephemeral> {
  return ephemeral(errorEmbed(title, description));
}

export function slowDown(where: 'channel' | 'ephemeral') {
  const embed = errorEmbed('Slow down', 'Please wait a moment and try again.');

  return where === 'channel' ? { embeds: [embed] } : ephemeral(embed);
}
