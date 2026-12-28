// The practice picture only receives facts already visible to a participant.
export interface ClothFacts {
  people: number;
  closed: boolean;
  sent: boolean;
  own: boolean;
}

const capacity = 28;

export function clothFor({ people, closed, sent, own }: ClothFacts) {
  // Never recreate the weave from the current count after a payout, even for late gifts.
  if (sent) return { form: 'gift' } as const;
  const count = Number.isSafeInteger(people) && people > 0 ? people : 0;
  const visible = Math.min(capacity, count);
  return {
    form: 'loom',
    count,
    visible,
    wound: count - visible,
    // Each new person fills 30% of the remaining space. No fundraising target.
    length: 1 - 0.7 ** visible,
    closed,
    own: own && visible > 0,
  } as const;
}
