export const covers = {
  general: 'Giving',
  wedding: 'Wedding',
  birthday: 'Birthday',
  reunion: 'Reunion',
  education: 'Education',
  care: 'Medical care',
  faith: 'Faith',
  community: 'Community',
};
export type Cover = keyof typeof covers;
const occasions: Record<string, Cover> = {
  Wedding: 'wedding',
  Birthday: 'birthday',
  'Family support': 'general',
  'Medical support': 'care',
  'Community project': 'community',
  'Group gift': 'general',
};
const rules: [Cover, RegExp][] = [
  ['reunion', /\b(reunions?|alumni|class of|old students)\b/i],
  ['care', /\b(medical|hospital|surgery|treatment|healthcare|recovery|clinic)\b/i],
  ['wedding', /\b(weddings?|marriage|bridal|engagement|nikah|nikkah|traditional introduction)\b/i],
  ['birthday', /\b(birthdays?|bday|b-day)\b/i],
  [
    'education',
    /\b(school|education|tuition|books|university|scholarships?|graduation|college)\b/i,
  ],
  ['faith', /\b(church|mosque|faith|tithe|offering|parish|zakat|ramadan|sadaqah)\b/i],
  [
    'community',
    /\b(community|village|neighbourhood|neighborhood|borehole|road|estate|playground)\b/i,
  ],
];
export function suggestCover(title: string, occasion = ''): Cover {
  return Object.hasOwn(occasions, occasion)
    ? occasions[occasion]!
    : (rules.find(([, pattern]) => pattern.test(title))?.[0] ?? 'general');
}
export const photoLimit = 22000;
export function validCover(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (Object.hasOwn(covers, value) ||
      (value.length <= photoLimit &&
        value.length > 100 &&
        /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(value) &&
        value.slice(23).length % 4 === 0))
  );
}
export function chosenCover({
  title,
  occasion,
  cover,
}: {
  title: string;
  occasion?: string;
  cover?: string;
}) {
  return validCover(cover) ? cover : suggestCover(title, occasion);
}
export function coverUrl(key: string) {
  if (key === 'wedding') return '/brand/gather.svg';
  if (key === 'reunion') return '/brand/reunion.svg';
  if (Object.hasOwn(covers, key)) return '/brand/covers/' + key + '.svg';
  return validCover(key) ? key : '/brand/covers/general.svg';
}
