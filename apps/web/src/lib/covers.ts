export const covers = {
  quiet: 'Plain',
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
// Covers are public. Only the organizer's explicit occasion can suggest one.
export function suggestCover(occasion = ''): Cover {
  return Object.hasOwn(occasions, occasion) ? occasions[occasion]! : 'general';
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
export function chosenCover({ occasion, cover }: { occasion?: string; cover?: string }) {
  return validCover(cover) ? cover : suggestCover(occasion);
}
export function coverUrl(key: string) {
  if (key === 'quiet') return '/brand/covers/quiet.webp';
  if (key === 'wedding') return '/brand/gather.svg';
  if (key === 'reunion') return '/brand/reunion.svg';
  if (Object.hasOwn(covers, key)) return '/brand/covers/' + key + '.svg';
  return validCover(key) ? key : '/brand/covers/general.svg';
}
