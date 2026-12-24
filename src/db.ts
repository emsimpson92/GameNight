import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Each entry takes the database one version further, and runs once. Only ever add to the end: changing one that has
 * already run does nothing to existing databases. Discord and Steam user ids are TEXT, as they don't fit in a JS number.
 */
const MIGRATIONS = [
  `CREATE TABLE steam_accounts (
    user_id TEXT PRIMARY KEY,
    steam_id TEXT NOT NULL
  ) STRICT;
  CREATE TABLE games (
    app_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    image_url TEXT NOT NULL,
    is_free INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE recommendations (
    server_id TEXT NOT NULL,
    app_id INTEGER NOT NULL REFERENCES games,
    recommended_by TEXT NOT NULL,
    is_listed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (server_id, app_id)
  ) STRICT;
  CREATE TABLE votes (
    server_id TEXT NOT NULL,
    app_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    is_up INTEGER NOT NULL,
    PRIMARY KEY (server_id, app_id, user_id),
    FOREIGN KEY (server_id, app_id) REFERENCES recommendations ON DELETE CASCADE
  ) STRICT;
  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL,
    app_id INTEGER NOT NULL REFERENCES games,
    host_id TEXT NOT NULL,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    max_players INTEGER NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    voice_channel_id TEXT,
    reminded_for INTEGER,
    is_finished INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE event_players (
    position INTEGER PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events,
    user_id TEXT NOT NULL,
    UNIQUE (event_id, user_id)
  ) STRICT;
  CREATE TABLE server_settings (
    server_id TEXT PRIMARY KEY,
    reminders_on INTEGER NOT NULL,
    reminder_minutes INTEGER NOT NULL,
    recommendation_channel_id TEXT,
    event_channel_id TEXT,
    approval_percent INTEGER NOT NULL,
    min_votes INTEGER NOT NULL
  ) STRICT`,
];

/** Opens the database, creating it if needed, and brings its tables up to date. `:memory:` gives a throwaway one. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  migrate(db);

  return db;
}

function migrate(db: DatabaseSync): void {
  const version = Number(db.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0);

  for (const [index, sql] of MIGRATIONS.entries()) {
    if (index < version) {
      continue;
    }

    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${index + 1}`);
      db.exec('COMMIT');
    }
    catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}
