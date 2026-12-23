// Says where a piece of information comes from. One wording and one look everywhere: simulated
// content never carries a transaction hash; recorded content always does.
import {
  FlaskConical,
  Laptop,
  Radio,
  ScrollText,
  CircleSlash,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { Source } from '../../lib/about';

const LABEL: Record<Source, { text: string; icon: LucideIcon }> = {
  simulated: { text: 'Simulated', icon: FlaskConical },
  recorded: { text: 'Recorded on Testnet', icon: ScrollText },
  live: { text: 'Live on Testnet', icon: Radio },
  local: { text: 'Works in this demo', icon: Laptop },
  built: { text: 'Built, not in this demo', icon: Wrench },
  missing: { text: 'Not built', icon: CircleSlash },
};

export const sourceText = (source: Source): string => LABEL[source].text;

export function SourceLabel({ source }: { source: Source }) {
  const { text, icon: Icon } = LABEL[source];
  return (
    <span className={`k-source k-source--${source}`}>
      <Icon aria-hidden size={14} />
      <span>{text}</span>
    </span>
  );
}
