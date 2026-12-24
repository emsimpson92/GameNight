import { MessageFlags, SlashCommandBuilder } from 'discord.js';

import { profileNotFoundEmbed, registeredEmbed } from '../embeds/register.js';
import type { SteamAccounts } from '../steamAccounts.js';
import type { Command, SteamProfile } from '../types.js';
import { parseProfile, type SteamClient } from '../utils/steam.js';

const MAX_PROFILE_LENGTH = 200;

export function createRegisterCommand(steam: SteamClient, accounts: SteamAccounts): Command {
  async function findProfile(input: string): Promise<SteamProfile | undefined> {
    const reference = parseProfile(input);
    if (!reference) {
      return undefined;
    }

    const steamId = 'steamId' in reference ? reference.steamId : await steam.resolveVanity(reference.vanity);

    return steamId ? steam.findProfile(steamId) : undefined;
  }

  return {
    data: new SlashCommandBuilder().setName('register')
      .setDescription('Links your Steam account, so the bot knows which games you own.')
      .addStringOption((option) =>
        option.setName('profile')
          .setDescription('Your Steam profile URL, custom URL name or SteamID64')
          .setRequired(true)
          .setMaxLength(MAX_PROFILE_LENGTH),
      ).toJSON(),
    usage: '/register <profile>',
    examples: ['/register profile:https://steamcommunity.com/id/yourname', '/register profile:76561197960287930'],

    async execute(interaction) {
      // Steam can take longer than the 3 seconds Discord allows for a reply.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const profile = await findProfile(interaction.options.getString('profile', true));
      if (!profile) {
        await interaction.editReply({ embeds: [profileNotFoundEmbed()] });

        return;
      }

      const games = await steam.ownedGames(profile.steamId);
      accounts.link(interaction.user.id, profile.steamId);
      await interaction.editReply({ embeds: [registeredEmbed(profile, games?.length)] });
    },
  };
}
