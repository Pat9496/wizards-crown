export type ServiceKey =
  | 'shop'
  | 'changer'
  | 'market'
  | 'alchemist'
  | 'training'
  | 'wizard'
  | 'caravan'
  | 'thugs'
  | 'door'
  | 'gate'
  | 'tale';

export interface ServiceSquare {
  map: number;
  x: number;
  y: number;
}

export interface ServiceState {
  goods: readonly number[];
  at: ServiceSquare;
  changer?: boolean;
  market?: boolean;
  alchemist?: boolean;
  training?: boolean;
  wizard?: boolean;
  caravan?: boolean;
  thugs?: boolean;
  door?: boolean;
  gate?: number;
  tale?: readonly string[];
}

export function activeServices(shop: ServiceState | undefined, party: ServiceSquare | undefined): ServiceKey[] {
  if (!shop || !party || shop.at.map !== party.map || shop.at.x !== party.x || shop.at.y !== party.y) return [];
  const keys: ServiceKey[] = [];
  if (shop.goods.length > 0) keys.push('shop');
  if (shop.changer) keys.push('changer');
  if (shop.market) keys.push('market');
  if (shop.alchemist) keys.push('alchemist');
  if (shop.training) keys.push('training');
  if (shop.wizard) keys.push('wizard');
  if (shop.caravan) keys.push('caravan');
  if (shop.thugs) keys.push('thugs');
  if (shop.door) keys.push('door');
  if (shop.gate !== undefined) keys.push('gate');
  if (shop.tale) keys.push('tale');
  return keys;
}
