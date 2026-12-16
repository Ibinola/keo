import 'server-only';
import { parseServerEnv, type ServerEnv } from '@keo/shared';

let cached: ServerEnv | undefined;

/** Validated server environment. Never import from client components (server-only enforces it). */
export function getEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
