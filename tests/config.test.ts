import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config.js';

const SNOWFLAKE = '123456789012345678';

const read = (env: NodeJS.ProcessEnv = {}) => loadConfig({ DISCORD_TOKEN: 'token', STEAM_API_KEY: 'key', ...env });

describe('config', () => {
  it.each(['DISCORD_TOKEN', 'STEAM_API_KEY'])('refuses to start without %s', (name) => {
    expect(() => read({ [name]: '   ' })).toThrow(`Missing required environment variable ${name}`);
  });

  it('has defaults for everything else', () => {
    expect(read()).toMatchObject({
      guildId: undefined,
      databasePath: 'data/gamenight.db',
      maxRequestsPerServer: 50,
      maxRequestsPerUser: 10,
      maxButtonClicksPerServer: 75,
      maxButtonClicksPerUser: 10,
      maxSuggestionsPerUser: 60,
    });
  });

  it.each(['0', '-3', '1.5', '10abc', ''])('ignores a limit of "%s" rather than disabling it', (value) => {
    expect(read({ MAX_REQUESTS_PER_USER_PER_MINUTE: value }).maxRequestsPerUser).toBe(10);
  });

  it('takes a real server id and ignores anything else', () => {
    expect(read({ GUILD_ID: ` ${SNOWFLAKE} ` }).guildId).toBe(SNOWFLAKE);
    expect(read({ GUILD_ID: 'your-server-id' }).guildId).toBeUndefined();
  });
});
