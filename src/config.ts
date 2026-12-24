function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`);
  }

  return value;
}

/** Anything that isn't a real Discord id counts as unset. */
function snowflake(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = (env[name] ?? '').trim();
  return /^[1-9]\d{16,19}$/.test(value) ? value : undefined;
}

/** Counts must be whole and positive; anything else falls back rather than disabling the limit. */
function positiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const parsed = Number((env[name] ?? '').trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Reads the given environment and throws if a required variable is missing. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  return {
    token: required(env, 'DISCORD_TOKEN'),
    steamApiKey: required(env, 'STEAM_API_KEY'),
    guildId: snowflake(env, 'GUILD_ID'),
    databasePath: env['DATABASE_PATH']?.trim() || 'data/gamenight.db',
    maxRequestsPerServer: positiveInt(env, 'MAX_REQUESTS_PER_SERVER_PER_MINUTE', 50),
    maxRequestsPerUser: positiveInt(env, 'MAX_REQUESTS_PER_USER_PER_MINUTE', 10),
    /** Button clicks are counted apart from commands, so a burst of votes can't lock everyone out of commands. */
    maxButtonClicksPerServer: positiveInt(env, 'MAX_BUTTON_CLICKS_PER_SERVER_PER_MINUTE', 75),
    maxButtonClicksPerUser: positiveInt(env, 'MAX_BUTTON_CLICKS_PER_USER_PER_MINUTE', 10),
    /** Suggestions are a request per keystroke. */
    maxSuggestionsPerUser: positiveInt(env, 'MAX_SUGGESTIONS_PER_USER_PER_MINUTE', 60),
  } as const;
}

export type Config = ReturnType<typeof loadConfig>;
