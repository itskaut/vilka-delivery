export type Status = 'NEW' | 'COOKING' | 'READY' | 'ON_WAY' | 'DELIVERED' | 'CANCELLED';
type Role = 'customer' | 'restaurant' | 'courier';
type Transition = readonly [role: Role, next: Status];
const transitions: Partial<Record<Status, Transition>> = {
  NEW: ['restaurant', 'COOKING'],
  COOKING: ['restaurant', 'READY'],
  READY: ['courier', 'ON_WAY'],
  ON_WAY: ['courier', 'DELIVERED']
};
export function mayAdvance(current: Status, requested: Status, role: Role): boolean {
  if (requested === 'CANCELLED') {
    return (current === 'NEW' && role === 'customer') ||
      (role === 'restaurant' && (current === 'NEW' || current === 'COOKING'));
  }
  const step = transitions[current];
  return Boolean(step && step[0] === role && step[1] === requested);
}
