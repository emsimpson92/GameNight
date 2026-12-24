import { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { errorEmbed } from '../embeds/general.js';
import { settingsEmbed } from '../embeds/settings.js';
import type { Games } from '../games.js';
import type { SettingsStore } from '../serverSettings.js';
import type { Command, ServerSettings } from '../types.js';
import { findPostChannel } from '../utils/channels.js';
import { serverIdOf } from '../utils/general.js';

const MAX_REMINDER_MINUTES = 24 * 60;
const MAX_PERCENT = 100;
const MAX_MIN_VOTES = 1000;
const CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;

export function createSettingsCommand(settings: SettingsStore, games: Games): Command {
  return {
    data: new SlashCommandBuilder().setName('settings')
      .setDescription('Shows this server\'s settings, or changes the ones you fill in. Admins only.')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addBooleanOption((option) => option.setName('reminders').setDescription('Whether to message everyone who RSVP\'d before an event'))
      .addIntegerOption((option) =>
        option.setName('reminder-minutes').setDescription('How many minutes before the event to remind them')
          .setMinValue(1).setMaxValue(MAX_REMINDER_MINUTES),
      )
      .addChannelOption((option) =>
        option.setName('recommendation-channel').setDescription('Where /recommend posts games').addChannelTypes(...CHANNEL_TYPES),
      )
      .addChannelOption((option) =>
        option.setName('event-channel').setDescription('Where /event posts events').addChannelTypes(...CHANNEL_TYPES),
      )
      .addIntegerOption((option) =>
        option.setName('approval').setDescription('The % of votes that must be thumbs up to make the game list').setMinValue(1).setMaxValue(MAX_PERCENT),
      )
      .addIntegerOption((option) =>
        option.setName('min-votes').setDescription('How many votes a game needs to make the game list').setMinValue(1).setMaxValue(MAX_MIN_VOTES),
      ).toJSON(),
    usage: '/settings [reminders] [reminder-minutes] [recommendation-channel] [event-channel] [approval] [min-votes]',
    examples: ['/settings', '/settings reminder-minutes:30', '/settings approval:60 min-votes:5'],

    async execute(interaction) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const { options } = interaction;
      const serverId = serverIdOf(interaction);
      const given = {
        remindersOn: options.getBoolean('reminders'),
        reminderMinutes: options.getInteger('reminder-minutes'),
        recommendationChannelId: options.getChannel('recommendation-channel')?.id,
        eventChannelId: options.getChannel('event-channel')?.id,
        approvalPercent: options.getInteger('approval'),
        minVotes: options.getInteger('min-votes'),
      };

      for (const channelId of new Set([given.recommendationChannelId, given.eventChannelId])) {
        const found = channelId ? await findPostChannel(interaction.client, channelId) : undefined;
        if (found && 'problem' in found) {
          await interaction.editReply({ embeds: [errorEmbed('Nothing was changed', found.problem)] });

          return;
        }
      }

      const changes = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== null && value !== undefined)) as Partial<ServerSettings>;
      const isChanged = Object.keys(changes).length > 0;
      const updated = { ...settings.get(serverId), ...changes };
      if (isChanged) {
        settings.set(serverId, updated);
        games.updateListed(serverId, updated);
      }

      await interaction.editReply({ embeds: [settingsEmbed(updated, isChanged)] });
    },
  };
}
