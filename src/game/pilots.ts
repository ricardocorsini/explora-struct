export const pilots = {
  explorer: { name: 'Piloto de exploração', suit: 'Traje laranja e viseira panorâmica' },
  inspector: { name: 'Inspetora de campo', suit: 'Capacete aberto e colete refletivo' },
};
export type PilotId = keyof typeof pilots;
export function readPilot(value: string | null): PilotId {
  return value === 'inspector' ? value : 'explorer';
}
