import { hash, verify, type Algorithm } from '@node-rs/argon2';

/** OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane). */
const ARGON2_OPTIONS = {
  // `Algorithm` is an ambient const enum (not importable as a value with verbatimModuleSyntax).
  algorithm: 2 satisfies Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

/** Precomputed hash (same parameters as above) of a password nobody uses. */
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$oF+k6E106RgbjnSKinYDbQ$RePpir5QVutmx30WrZhF2fq3ZnEcakQnat3j0LzzeGg';

/**
 * Runs a full verification against a throwaway hash so that logins for unknown
 * emails take as long as logins with a wrong password (no account enumeration).
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  await verify(DUMMY_HASH, password);
  return false;
}
