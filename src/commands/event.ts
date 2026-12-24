import {
  GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel, InteractionContextType, MessageFlags, PermissionFlagsBits,
  SlashCommandBuilder, time, TimestampStyles, type ChatInputCommandInteraction, type EmbedBuilder,
} from 'discord.js';

import { eventUrl } from '../embeds/event.js';
import { baseEmbed, errorEmbed } from '../embeds/general.js';
import { eventPost } from '../eventPosts.js';
import type { Events } from '../events.js';
import type { Games } from '../games.js';
import type { SettingsStore } from '../serverSettings.js';
import type { Command, GameEvent, RecommendedGame } from '../types.js';
import { findPostChannel, listPermissions } from '../utils/channels.js';
import { parseTimestamp } from '../utils/dates.js';
import { MAX_CHOICE_NAME, MAX_CHOICES, MAX_EVENT_DESCRIPTION, MAX_EVENT_NAME } from '../utils/discordLimits.js';
import { serverIdOf, truncate } from '../utils/general.js';
import { choiceValue, matchGame } from '../utils/steamStore.js';

const MAX_OPTION_LENGTH = 200;
const HOUR_MS = 60 * 60_000;
const DEFAULT_HOURS = 3;
const MAX_HOURS = 24;
const MIN_PLAYERS = 2;
/** The most a voice channel can be limited to. */
const MAX_PLAYERS = 99;
const MAX_DAYS_AHEAD = 365;

const { ManageChannels, Connect, CreateEvents } = PermissionFlagsBits;

interface Plan {
  game: RecommendedGame;
  startsAt: number;
}

export function createEventCommand(games: Games, events: Events, settings: SettingsStore): Command {
  /** The game and start time asked for, or what's wrong with them. */
  function readPlan(interaction: ChatInputCommandInteraction): Plan | EmbedBuilder {
    const { options } = interaction;
    const serverId = serverIdOf(interaction);
    const appId = matchGame(options.getString('game', true), games.list(serverId));
    const game = appId === undefined ? undefined : games.find(serverId, appId);
    if (!game) {
      return errorEmbed('Game not found', 'Nobody has recommended that here. Pick a game from the suggestions, or add it with /recommend first.');
    }

    const startsAt = parseTimestamp(options.getString('time', true));
    if (startsAt === undefined) {
      return errorEmbed('Unclear time', 'Type `@time` in the time option and pick when it starts, or paste a Discord timestamp such as `<t:1798403400>`.');
    }

    if (startsAt <= Date.now()) {
      return errorEmbed('That time has passed', `That was ${time(new Date(startsAt), TimestampStyles.RelativeTime)}. Pick a later time.`);
    }

    return startsAt > Date.now() + MAX_DAYS_AHEAD * 24 * HOUR_MS
      ? errorEmbed('Too far ahead', 'Pick a date within the next year.')
      : { game, startsAt };
  }

  return {
    data: new SlashCommandBuilder().setName('event')
      .setDescription('Schedules a game night and announces it. Needs Create Events.')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(CreateEvents)
      .addStringOption((option) =>
        option.setName('game').setDescription('A recommended game').setRequired(true).setAutocomplete(true).setMaxLength(MAX_OPTION_LENGTH),
      )
      .addStringOption((option) =>
        option.setName('time').setDescription('When it starts. Type @time to pick, or paste a Discord timestamp').setRequired(true)
          .setMaxLength(MAX_OPTION_LENGTH),
      )
      .addIntegerOption((option) =>
        option.setName('players').setDescription('The most people who can RSVP').setRequired(true).setMinValue(MIN_PLAYERS).setMaxValue(MAX_PLAYERS),
      )
      .addIntegerOption((option) =>
        option.setName('hours').setDescription(`How long it lasts (${DEFAULT_HOURS} if left out)`).setMinValue(1).setMaxValue(MAX_HOURS),
      ).toJSON(),
    usage: '/event <game> <time> <players> [hours]',
    examples: ['/event game:Portal 2 time:<t:1798403400> players:4'],

    async autocomplete(interaction) {
      const typed = interaction.options.getFocused().trim().toLowerCase();
      const found = games.listed(serverIdOf(interaction)).filter((game) => game.name.toLowerCase().includes(typed));
      await interaction.respond(found.slice(0, MAX_CHOICES).map((game) => ({
        name: truncate(game.name, MAX_CHOICE_NAME),
        value: choiceValue(game.appId),
      })));
    },

    async execute(interaction) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const plan = readPlan(interaction);
      if (!('game' in plan)) {
        await interaction.editReply({ embeds: [plan] });

        return;
      }

      const serverId = serverIdOf(interaction);
      const target = await findPostChannel(interaction.client, settings.get(serverId).eventChannelId ?? interaction.channelId);
      if ('problem' in target) {
        await interaction.editReply({ embeds: [errorEmbed('Can\'t announce events', target.problem)] });

        return;
      }

      const { channel } = target;
      const { guild } = channel;
      const missing = (await guild.members.fetchMe()).permissions.missing([CreateEvents, ManageChannels, Connect]);
      if (missing.length) {
        await interaction.editReply({ embeds: [errorEmbed('Missing permissions', `I need these permissions in the server: ${listPermissions(missing)}.`)] });

        return;
      }

      const { game, startsAt } = plan;
      const endsAt = startsAt + (interaction.options.getInteger('hours') ?? DEFAULT_HOURS) * HOUR_MS;
      const maxPlayers = interaction.options.getInteger('players', true);
      const scheduled = await guild.scheduledEvents.create({
        name: truncate(game.name, MAX_EVENT_NAME),
        description: truncate(`Up to ${maxPlayers} players. RSVP on the announcement in <#${channel.id}>.\n\n${game.description}`, MAX_EVENT_DESCRIPTION),
        scheduledStartTime: startsAt,
        scheduledEndTime: endsAt,
        privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: GuildScheduledEventEntityType.External,
        entityMetadata: { location: 'A voice channel opens at the start' },
      });

      const event = { id: scheduled.id, serverId, appId: game.appId, hostId: interaction.user.id, startsAt, endsAt, maxPlayers, channelId: channel.id };
      const announced: GameEvent = { ...event, messageId: '', voiceChannelId: undefined, isFinished: false, remindedFor: undefined, players: [event.hostId] };
      try {
        const message = await channel.send(eventPost(announced, game));
        events.add({ ...event, messageId: message.id });
        events.toggleRsvp(event.id, event.hostId);
      }
      catch (error) {
        // An event nobody can RSVP to is worse than none.
        await scheduled.delete().catch(() => undefined);
        throw error;
      }

      await interaction.editReply({
        embeds: [baseEmbed('Event created', `Announced in <#${channel.id}>. To change or cancel it, edit the event in Discord.`).setURL(eventUrl(serverId, event.id))],
      });
    },
  };
}
