import type { EmbedBuilder } from 'discord.js';

import type { ServerSettings } from '../types.js';
import { baseEmbed } from './general.js';

export function settingsEmbed(settings: ServerSettings, isChanged: boolean): EmbedBuilder {
  const channel = (id: string | undefined, command: string) => id ? `<#${id}>` : `Wherever ${command} is run`;

  return baseEmbed(isChanged ? 'Settings saved' : 'Settings').addFields(
    { name: 'Event reminders', value: settings.remindersOn ? `${settings.reminderMinutes} minutes before the start` : 'Off' },
    { name: 'Recommendations go to', value: channel(settings.recommendationChannelId, '/recommend') },
    { name: 'Events go to', value: channel(settings.eventChannelId, '/event') },
    { name: 'To make the game list', value: `At least ${settings.approvalPercent}% thumbs up. Votes needed: ${settings.minVotes}` },
  );
}
