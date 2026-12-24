import type { DatabaseSync } from 'node:sqlite';

import type { GameEvent } from './types.js';

export type NewEvent = Omit<GameEvent, 'voiceChannelId' | 'isFinished' | 'remindedFor' | 'players'>;

/** The game nights made with /event, and who has RSVP'd. */
export class Events {
  constructor(private readonly db: DatabaseSync) {}

  add(event: NewEvent): void {
    this.db.prepare(
      `INSERT INTO events (id, server_id, app_id, host_id, starts_at, ends_at, max_players, channel_id, message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      event.id, event.serverId, event.appId, event.hostId, event.startsAt, event.endsAt, event.maxPlayers, event.channelId, event.messageId,
    );
  }

  find(id: string): GameEvent | undefined {
    const row = this.db.prepare('SELECT * FROM events WHERE id = ?').get(id);

    return row && this.toEvent(row);
  }

  /** Every event that is still to come or under way. */
  unfinished(): GameEvent[] {
    return this.db.prepare('SELECT * FROM events WHERE is_finished = 0 ORDER BY starts_at').all().map((row) => this.toEvent(row));
  }

  /** Adds someone to the roster, or takes them off if they're on it. False if there was no room. */
  toggleRsvp(id: string, userId: string): boolean {
    const { changes } = this.db.prepare('DELETE FROM event_players WHERE event_id = ? AND user_id = ?').run(id, userId);
    if (changes) {
      return true;
    }

    const event = this.find(id);
    if (!event || event.players.length >= event.maxPlayers) {
      return false;
    }

    this.db.prepare('INSERT INTO event_players (event_id, user_id) VALUES (?, ?)').run(id, userId);

    return true;
  }

  /** Call before sending reminders, so a crash halfway can't send them twice. */
  setReminded(id: string, startsAt: number): void {
    this.db.prepare('UPDATE events SET reminded_for = ? WHERE id = ?').run(startsAt, id);
  }

  reschedule(id: string, startsAt: number, endsAt: number): void {
    this.db.prepare('UPDATE events SET starts_at = ?, ends_at = ? WHERE id = ?').run(startsAt, endsAt, id);
  }

  setVoiceChannel(id: string, voiceChannelId: string): void {
    this.db.prepare('UPDATE events SET voice_channel_id = ? WHERE id = ?').run(voiceChannelId, id);
  }

  finish(id: string): void {
    this.db.prepare('UPDATE events SET is_finished = 1 WHERE id = ?').run(id);
  }

  private toEvent(row: Record<string, unknown>): GameEvent {
    const id = String(row['id']);
    const players = this.db.prepare('SELECT user_id FROM event_players WHERE event_id = ? ORDER BY position').all(id);

    return {
      id,
      serverId: String(row['server_id']),
      appId: Number(row['app_id']),
      hostId: String(row['host_id']),
      startsAt: Number(row['starts_at']),
      endsAt: Number(row['ends_at']),
      maxPlayers: Number(row['max_players']),
      channelId: String(row['channel_id']),
      messageId: String(row['message_id']),
      voiceChannelId: row['voice_channel_id'] === null ? undefined : String(row['voice_channel_id']),
      isFinished: Boolean(row['is_finished']),
      remindedFor: row['reminded_for'] === null ? undefined : Number(row['reminded_for']),
      players: players.map((player) => String(player['user_id'])),
    };
  }
}
