export interface EngineCounts {
  ran: number;
  pending: boolean;
  declined: Record<string, number>;
  installed?: boolean;
}

export interface EngineStatusInput {
  routines: EngineCounts | undefined;
  routinesOn: boolean;
  quick: EngineCounts | undefined;
  quickOn: boolean;
  board: EngineCounts | undefined;
  boardOn: boolean;
}

export interface EngineStatus {
  hidden: boolean;
  text: string;
}

function summary(label: string, verb: string, counts: EngineCounts): string {
  const left = Object.values(counts.declined).reduce((sum, count) => sum + count, 0);
  return `${label} in the engine: ${counts.ran} ${verb}${counts.pending ? ', waiting for a key' : ''}${left > 0 ? `, ${left} left to the DOS program` : ''}`;
}

export function engineStatus(input: EngineStatusInput): EngineStatus {
  const { routines, quick, board } = input;
  const hidden = (!routines || !input.routinesOn) && (!quick?.installed || !input.quickOn) && (!board?.installed || !input.boardOn);
  const parts: string[] = [];
  if (routines && input.routinesOn) parts.push(summary('Square routines', 'run', routines));
  if (quick?.installed && input.quickOn) parts.push(summary('Quick combat', 'played', quick));
  if (board?.installed && input.boardOn) parts.push(summary('Board fights', 'played', board));
  return { hidden, text: parts.length > 0 ? `${parts.join('. ')}.` : '' };
}
