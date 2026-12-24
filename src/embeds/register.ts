import type { EmbedBuilder } from 'discord.js';

import type { SteamProfile } from '../types.js';
import { escapeText } from '../utils/markdown.js';
import { profileUrl } from '../utils/steam.js';
import { baseEmbed, errorEmbed } from './general.js';

/** `gameCount` is undefined when the profile hides its games. */
export function registeredEmbed(profile: SteamProfile, gameCount: number | undefined): EmbedBuilder {
  const embed = baseEmbed('Steam account linked', `You're registered as **${escapeText(profile.name)}**.`)
    .setURL(profileUrl(profile.steamId))
    .setThumbnail(profile.avatarUrl)
    .setFooter({ text: 'Not you? Run /register again with your full profile URL.' });

  return gameCount === undefined
    ? embed.addFields({
      name: 'Your games are hidden',
      value: 'I can\'t tell which games you own. In Steam, open **Edit Profile → Privacy Settings** and set **Game details** to **Public**. You don\'t need to register again.',
    })
    : embed.addFields({ name: 'Games owned', value: String(gameCount) });
}

export function profileNotFoundEmbed(): EmbedBuilder {
  return errorEmbed(
    'Steam profile not found',
    'Paste your full profile URL, such as `https://steamcommunity.com/id/yourname`. In Steam, open your profile, right-click the page and pick **Copy Page URL**. Your display name won\'t work.',
  );
}
