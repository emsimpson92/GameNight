import type { DatabaseSync } from 'node:sqlite';

import type { ServerSettings } from './types.js';

const DEFAULTS: ServerSettings = {
  remindersOn: true,
  reminderMinutes: 15,
  recommendationChannelId: undefined,
  eventChannelId: undefined,
  approvalPercent: 75,
  minVotes: 4,
};

/** What admins have set with /settings. A server without any gets the defaults. */
export class SettingsStore {
  constructor(private readonly db: DatabaseSync) {}

  get(serverId: string): ServerSettings {
    const row = this.db.prepare('SELECT * FROM server_settings WHERE server_id = ?').get(serverId);

    return row
      ? {
        remindersOn: Boolean(row['reminders_on']),
        reminderMinutes: Number(row['reminder_minutes']),
        recommendationChannelId: (row['recommendation_channel_id'] as string | null) ?? undefined,
        eventChannelId: (row['event_channel_id'] as string | null) ?? undefined,
        approvalPercent: Number(row['approval_percent']),
        minVotes: Number(row['min_votes']),
      }
      : { ...DEFAULTS };
  }

  set(serverId: string, settings: ServerSettings): void {
    this.db.prepare(
      `INSERT OR REPLACE INTO server_settings
         (server_id, reminders_on, reminder_minutes, recommendation_channel_id, event_channel_id, approval_percent, min_votes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      serverId, Number(settings.remindersOn), settings.reminderMinutes, settings.recommendationChannelId ?? null,
      settings.eventChannelId ?? null, settings.approvalPercent, settings.minVotes,
    );
  }
}
