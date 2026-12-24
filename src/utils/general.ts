export function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

/** The server an interaction came from. Only for commands and buttons that Discord doesn't offer in DMs. */
export function serverIdOf(interaction: { guildId: string | null }): string {
  if (!interaction.guildId) {
    throw new Error('This only works in a server.');
  }

  return interaction.guildId;
}

/** Up to `count` of the items, picked at random but kept in order. */
export function pickRandom<T>(items: T[], count: number): T[] {
  const left = [...items];
  while (left.length > count) {
    left.splice(Math.floor(Math.random() * left.length), 1);
  }

  return left;
}
