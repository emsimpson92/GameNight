import type { AutocompleteInteraction, ButtonInteraction, ChatInputCommandInteraction, Interaction } from 'discord.js';

import type { CommandRegistry } from './commands/registry.js';
import type { Config } from './config.js';
import { slowDown } from './embeds/general.js';
import { Cooldown, RateLimiter } from './rateLimit.js';
import { describeCommand, describePlace, logger, MS_PER_SECOND } from './utils/logging.js';
import { replyWithFailure } from './utils/replies.js';
import { SteamUnavailableError } from './utils/steam.js';

/** One public Slow down notice per server per minute, so a raid can't turn the notices into spam of their own. */
const CHANNEL_NOTICE_COOLDOWN_MS = 60_000;

type Limits = Pick<
  Config,
  'maxRequestsPerServer' | 'maxRequestsPerUser' | 'maxButtonClicksPerServer' | 'maxButtonClicksPerUser' | 'maxSuggestionsPerUser'
>;

/** Routes each interaction to its command, suggestions or button, behind the rate limits. */
export function createInteractionRouter(registry: CommandRegistry, limits: Limits): (interaction: Interaction) => Promise<void> {
  const rateLimiter = new RateLimiter({ perServer: limits.maxRequestsPerServer, perUser: limits.maxRequestsPerUser });
  const buttonRateLimiter = new RateLimiter({ perServer: limits.maxButtonClicksPerServer, perUser: limits.maxButtonClicksPerUser });
  const suggestionRateLimiter = new RateLimiter({ perServer: Infinity, perUser: limits.maxSuggestionsPerUser });
  const channelNotices = new Cooldown();

  async function handleAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
    try {
      if (suggestionRateLimiter.check(interaction.user.id, interaction.guildId).allowed) {
        await registry.find(interaction.commandName)?.autocomplete?.(interaction);
      }
      else {
        await interaction.respond([]);
      }
    }
    catch (error) {
      logger.error(`Autocomplete for "${interaction.commandName}" in ${describePlace(interaction)} failed:`, error);
      await interaction.respond([]).catch(() => undefined);
    }
  }

  async function handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    const command = registry.find(interaction.commandName);
    if (!command) {
      return;
    }

    // Every command gets one line, ending in how it went.
    const described = describeCommand(interaction);

    const limit = rateLimiter.check(interaction.user.id, interaction.guildId);
    if (!limit.allowed) {
      const seconds = Math.ceil(limit.retryAfterMs / MS_PER_SECOND);
      logger.warn(`${described}: throttled (${limit.scope} limit, ${seconds}s until a slot frees up)`);

      const inChannel = limit.scope === 'server' && interaction.guildId !== null &&
        channelNotices.assign(interaction.guildId, CHANNEL_NOTICE_COOLDOWN_MS);
      await interaction.reply(slowDown(inChannel ? 'channel' : 'ephemeral'))
        .catch((error: unknown) => logger.error('Failed to send the slow down notice:', error));

      return;
    }

    const started = Date.now();
    try {
      await command.execute(interaction);
      logger.info(`${described}: done in ${Date.now() - started}ms`);
    }
    catch (error) {
      logger.error(`${described}: failed after ${Date.now() - started}ms`, error);
      await replyWithFailure(
        interaction,
        error instanceof SteamUnavailableError
          ? 'Steam isn\'t answering right now. Try again in a few minutes.'
          : 'That command failed. Try again in a moment.',
      );
    }
  }

  /** Logs name the kind of button only, since the rest of its id can say how someone voted. */
  async function handleButton(interaction: ButtonInteraction): Promise<void> {
    const button = registry.findButton(interaction.customId);
    if (!button) {
      return;
    }

    // Only the clicker needs to know they were throttled, so they're told privately, whichever limit it was.
    const limit = buttonRateLimiter.check(interaction.user.id, interaction.guildId);
    if (!limit.allowed) {
      logger.warn(`Throttled a "${button.prefix}" button in ${describePlace(interaction)} (${limit.scope} limit).`);
      await interaction.reply(slowDown('ephemeral'))
        .catch((error: unknown) => logger.error('Failed to send the slow down notice:', error));

      return;
    }

    try {
      await button.execute(interaction);
    }
    catch (error) {
      logger.error(`A "${button.prefix}" button in ${describePlace(interaction)} failed:`, error);
      await replyWithFailure(interaction, 'That didn\'t work. Try again in a moment.');
    }
  }

  return async (interaction) => {
    if (interaction.isAutocomplete()) {
      await handleAutocomplete(interaction);
    }
    else if (interaction.isButton()) {
      await handleButton(interaction);
    }
    else if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
    }
  };
}
