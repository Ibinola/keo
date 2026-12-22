import { chosenCover, coverUrl } from '../../lib/covers';
export function CoverArt({ data }: { data: { title: string; occasion?: string; cover?: string } }) {
  return (
    <div
      aria-hidden="true"
      className="k-art"
      style={{ backgroundImage: 'url("' + coverUrl(chosenCover(data)) + '")' }}
    />
  );
}
