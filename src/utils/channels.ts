import { DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes, type Client, type GuildTextBasedChannel } from 'discord.js';

const GONE: unknown[] = [RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.MissingAccess];

/** A server channel the bot can post in, or what's stopping it, worded for whoever ran the command. */
export async function findPostChannel(client: Client, channelId: string): Promise<{ channel: GuildTextBasedChannel } | { problem: string }> {
  const channel = await client.channels.fetch(channelId).catch((error: unknown) => {
    if (error instanceof DiscordAPIError && GONE.includes(error.code)) {
      return null;
    }

    throw error;
  });
  if (!channel?.isTextBased() || channel.isDMBased()) {
    return { problem: `I can't find or see <#${channelId}>. An admin can pick another channel with /settings.` };
  }

  const { ViewChannel, SendMessages, SendMessagesInThreads, EmbedLinks } = PermissionFlagsBits;
  const me = await channel.guild.members.fetchMe();
  const missing = channel.permissionsFor(me).missing([ViewChannel, channel.isThread() ? SendMessagesInThreads : SendMessages, EmbedLinks]);

  return missing.length ? { problem: `I need these permissions in <#${channelId}>: ${listPermissions(missing)}.` } : { channel };
}

/** `ManageChannels` reads as `Manage Channels`. */
export const listPermissions = (names: string[]): string => names.map((name) => name.replace(/(?<=[a-z])(?=[A-Z])/g, ' ')).join(', ');
