/** Ask the server to verify the collection. This action never runs payout recovery. */
export function needsVerification(view: {
  verification: { status: string };
  reconciliation: { outcome: string } | null;
  release?: { decision: unknown };
}) {
  return (
    view.verification.status !== 'verified' ||
    view.reconciliation?.outcome !== 'reconciled' ||
    view.release?.decision === null
  );
}
