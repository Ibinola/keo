import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCollectionByCode } from '@keo/db';
import { isKeoError } from '@keo/shared';
import { AccountLink } from '../../../../components/contribute/AccountLink';
import { getCurrentSession } from '../../../../server/auth/http';
import { getDb } from '../../../../server/db';
import { pageFx } from '../../../../server/estimates';
import { Landing } from '../../../../components/contribute/Journey';
import { PracticeGuideFor } from '../../../../components/practice/PracticeGuide';
import { CODE_RE, LinkShell } from '../../../../components/shell/LinkShell';

export const metadata: Metadata = { title: 'Collection', robots: { index: false } };

/** Contribution link: shows only totals to a visitor; personal details appear after joining. */
export default async function ContributionLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // Real collection records have an opaque code without a hyphen; demo codes always have one.
  if (/^[a-z0-9]{12,24}$/.test(code)) {
    const s = await getCurrentSession();
    try {
      const c = await getCollectionByCode(await getDb(), code, s?.accountId ?? null);
      const fx = await pageFx();
      return (
        <LinkShell demo={false}>
          <AccountLink
            c={c}
            code={code}
            signedIn={s !== null}
            closed={Date.now() >= c.deadlineUnix * 1000}
            fx={fx}
          />
        </LinkShell>
      );
    } catch (e) {
      if (isKeoError(e) && e.code === 'NOT_FOUND') notFound();
      throw e;
    }
  }
  if (!CODE_RE.test(code)) notFound();
  return (
    <LinkShell>
      <PracticeGuideFor code={code} />
      <Landing code={code} />
    </LinkShell>
  );
}
