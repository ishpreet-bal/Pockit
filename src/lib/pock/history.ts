/**
 * The turns of a conversation to replay to the model, oldest first.
 *
 * Takes the NEWEST messages, newest first (how they must be read with a LIMIT:
 * oldest-first returned the opening of a long chat and forgot what was just said).
 * A conversation sent to a model has to open with the person, so a reply whose
 * question fell outside the limit is dropped.
 */
export function replayTurns<T extends { role: string }>(newestFirst: readonly T[]): T[] {
  const turns = [...newestFirst].reverse();
  const first = turns.findIndex((t) => t.role !== 'assistant');
  return first === -1 ? [] : turns.slice(first);
}
