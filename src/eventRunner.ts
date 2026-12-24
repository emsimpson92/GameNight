import {
  ChannelType, DiscordAPIError, GuildScheduledEventStatus, RESTJSONErrorCodes,
  type Client, type Guild, type GuildScheduledEvent, type PartialGuildScheduledEvent,
} from 'discord.js';

import { reminderEmbed } from './embeds/event.js';
import { eventPost } from './eventPosts.js';
import type { Events } from './events.js';
import type { Games } from './games.js';
import type { SettingsStore } from './serverSettings.js';
import type { GameEvent } from './types.js';
import { MAX_CHANNEL_NAME } from './utils/discordLimits.js';
import { truncate } from './utils/general.js';
import { logger } from './utils/logging.js';

const CHECK_EVERY_MS = 30_000;
const MINUTE_MS = 60_000;

type ScheduledEvent = GuildScheduledEvent | PartialGuildScheduledEvent;

/**
 * Reminds everyone going shortly before an event, opens a voice channel when it starts, and deletes that once the event
 * has ended and everyone has left. It goes by the database rather than a timer per event, so anything due while the bot
 * was offline happens when it's back.
 */
export class EventRunner {
  private timer: NodeJS.Timeout | undefined;
  /** Events being worked on, so a check and a change from Discord can't both open a channel. */
  private readonly busy = new Set<string>();

  constructor(
    private readonly client: Client,
    private readonly events: Events,
    private readonly games: Games,
    private readonly settings: SettingsStore,
  ) {}

  start(): void {
    void this.refreshPosts();
    this.timer ??= setInterval(() => void this.check(), CHECK_EVERY_MS);
    void this.check();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async check(): Promise<void> {
    for (const { id } of this.events.unfinished()) {
      await this.advance(id);
    }
  }

  /** Someone changed the event in Discord, or Discord started or ended it. */
  async onUpdate(scheduled: ScheduledEvent): Promise<void> {
    const event = this.events.find(scheduled.id);
    if (!event || event.isFinished) {
      return;
    }

    if (isOver(scheduled)) {
      await this.onDelete(scheduled.id);

      return;
    }

    if (this.syncTimes(event, scheduled)) {
      await this.refreshPost(event.id);
    }

    await this.advance(event.id, scheduled.status === GuildScheduledEventStatus.Active);
  }

  /** The event was cancelled or ended. Its voice channel stays until everyone has left. */
  async onDelete(id: string): Promise<void> {
    const event = this.events.find(id);
    if (!event || event.isFinished) {
      return;
    }

    this.events.reschedule(id, event.startsAt, Math.min(event.endsAt, Date.now()));
    await this.advance(id);
  }

  /** Does whatever is due for the event. `hasStarted` is for one started ahead of time. */
  private async advance(id: string, hasStarted = false): Promise<void> {
    const event = this.events.find(id);
    const guild = event && this.client.guilds.cache.get(event.serverId);
    if (!event || event.isFinished || !guild?.available || this.busy.has(id)) {
      return;
    }

    this.busy.add(id);
    try {
      if (event.endsAt <= Date.now()) {
        await this.close(event, guild);
      }
      else if (!event.voiceChannelId && (hasStarted || event.startsAt <= Date.now())) {
        await this.open(event, guild);
      }
      else if (this.isReminderDue(event)) {
        await this.remind(event, guild);
      }
    }
    catch (error) {
      logger.error(`Event ${id} on server ${event.serverId} failed, trying again shortly:`, error);
    }
    finally {
      this.busy.delete(id);
    }
  }

  private async open(event: GameEvent, guild: Guild): Promise<void> {
    const current = await this.fetchCurrent(event, guild);
    if (!current || (current.scheduled.status !== GuildScheduledEventStatus.Active && current.event.startsAt > Date.now())) {
      return;
    }

    const channel = await guild.channels.create({
      name: truncate(`Game Night: ${this.games.findDetails(event.appId)!.name}`, MAX_CHANNEL_NAME),
      type: ChannelType.GuildVoice,
      userLimit: event.maxPlayers,
      reason: `Game night ${event.id} started`,
    });
    this.events.setVoiceChannel(event.id, channel.id);
    logger.info(`Opened voice channel ${channel.id} for event ${event.id}.`);

    await current.scheduled.edit({ entityMetadata: { location: channel.url } })
      .catch((error: unknown) => logger.warn(`Couldn't point event ${event.id} at its voice channel:`, error));
    await this.refreshPost(event.id);
  }

  private async close(event: GameEvent, guild: Guild): Promise<void> {
    if (event.voiceChannelId) {
      const channel = guild.channels.cache.get(event.voiceChannelId);
      if (channel?.isVoiceBased() && channel.members.size > 0) {
        return;
      }

      await channel?.delete(`Game night ${event.id} is over`).catch(ignore(RESTJSONErrorCodes.UnknownChannel));
    }

    this.events.finish(event.id);
    await this.refreshPost(event.id);
  }

  /** Never once the event has started, even if the bot was offline when the reminder was due. */
  private isReminderDue({ serverId, startsAt, remindedFor, voiceChannelId }: GameEvent): boolean {
    const { remindersOn, reminderMinutes } = this.settings.get(serverId);
    const left = startsAt - Date.now();

    return remindersOn && !voiceChannelId && remindedFor !== startsAt && left > 0 && left <= reminderMinutes * MINUTE_MS;
  }

  private async remind(event: GameEvent, guild: Guild): Promise<void> {
    const current = await this.fetchCurrent(event, guild);
    if (!current || !this.isReminderDue(current.event)) {
      return;
    }

    const { startsAt, players } = current.event;
    this.events.setReminded(event.id, startsAt);
    const embed = reminderEmbed(current.event, this.games.findDetails(event.appId)!, guild.name);
    for (const player of players) {
      // Some people don't accept messages from servers, which mustn't cost the others theirs.
      await this.client.users.send(player, { embeds: [embed] })
        .catch((error: unknown) => logger.warn(`Couldn't remind ${player} of event ${event.id}: ${error}`));
    }
  }

  /** The event as it is in Discord now, as it may have been moved while the bot was offline. Closes it if it's gone. */
  private async fetchCurrent(event: GameEvent, guild: Guild): Promise<{ event: GameEvent; scheduled: GuildScheduledEvent } | undefined> {
    const scheduled = await guild.scheduledEvents.fetch({ guildScheduledEvent: event.id, force: true })
      .catch(ignore(RESTJSONErrorCodes.UnknownGuildScheduledEvent));
    if (!scheduled || isOver(scheduled)) {
      this.events.reschedule(event.id, event.startsAt, Math.min(event.endsAt, Date.now()));
      await this.close(event, guild);

      return undefined;
    }

    if (this.syncTimes(event, scheduled)) {
      await this.refreshPost(event.id);
    }

    return { event: this.events.find(event.id)!, scheduled };
  }

  /** Takes on the times set in Discord. True if they changed. */
  private syncTimes(event: GameEvent, scheduled: ScheduledEvent): boolean {
    const startsAt = scheduled.scheduledStartTimestamp ?? event.startsAt;
    const endsAt = scheduled.scheduledEndTimestamp ?? startsAt + event.endsAt - event.startsAt;
    if (startsAt === event.startsAt && endsAt === event.endsAt) {
      return false;
    }

    this.events.reschedule(event.id, startsAt, endsAt);

    return true;
  }

  /** Brings announcements posted by an older version of the bot up to date. */
  private async refreshPosts(): Promise<void> {
    for (const { id } of this.events.unfinished()) {
      await this.refreshPost(id);
    }
  }

  /** The announcement may have been deleted, which mustn't hold up the event. */
  private async refreshPost(id: string): Promise<void> {
    const event = this.events.find(id)!;
    try {
      const channel = await this.client.channels.fetch(event.channelId);
      if (channel?.isTextBased()) {
        await channel.messages.edit(event.messageId, eventPost(event, this.games.findDetails(event.appId)!));
      }
    }
    catch (error) {
      if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMessage) {
        logger.info(`The announcement of event ${id} was deleted, so it wasn't updated.`);

        return;
      }

      logger.warn(`Couldn't update the announcement of event ${id}:`, error);
    }
  }
}

const isOver = ({ status }: ScheduledEvent): boolean =>
  status === GuildScheduledEventStatus.Completed || status === GuildScheduledEventStatus.Canceled;

/** Turns one Discord error into undefined, and lets the rest through. */
function ignore(code: RESTJSONErrorCodes) {
  return (error: unknown): undefined => {
    if (!(error instanceof DiscordAPIError && error.code === code)) {
      throw error;
    }
  };
}
