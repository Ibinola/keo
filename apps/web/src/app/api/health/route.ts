import { toErrorBody, publicStatus } from '@keo/shared';
import { getEnv } from '../../../server/env';

export const dynamic = 'force-dynamic';

/** Liveness and safe configuration summary. No secrets, hosts, paths or infrastructure details. */
export function GET() {
  try {
    return Response.json({ status: 'ok', app: 'keo-web', ...publicStatus(getEnv()) });
  } catch (e) {
    const { status, body } = toErrorBody(e);
    return Response.json({ status: 'error', ...body }, { status });
  }
}
