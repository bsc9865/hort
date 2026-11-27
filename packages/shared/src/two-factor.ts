import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from './auth.js';

/** Recovery codes handed out when 2FA is turned on (each works once). */
export const RECOVERY_CODE_COUNT = 10;

/** A 6-digit app code or a recovery code (xxxxx-xxxxx); spaces and dashes are ignored. */
export const twoFactorCodeSchema = z
  .string()
  .max(64)
  .transform((value) => value.replace(/[\s-]/g, '').toLowerCase())
  .pipe(z.string().min(6).max(20));

const passwordConfirmation = z.string().min(1).max(PASSWORD_MAX_LENGTH);

export const twoFactorStatusSchema = z
  .object({
    enabled: z.boolean(),
    /** Unused recovery codes (0 when 2FA is off). */
    recoveryCodesLeft: z.number().int().min(0),
  })
  .meta({ id: 'TwoFactorStatus' });
export type TwoFactorStatus = z.infer<typeof twoFactorStatusSchema>;

export const twoFactorSetupRequestSchema = z
  .object({ password: passwordConfirmation })
  .meta({ id: 'TwoFactorSetupRequest' });

export const twoFactorSetupSchema = z
  .object({
    /** Base32 secret for manual entry in an authenticator app. */
    secret: z.string(),
    /** otpauth:// URI (what the QR code contains). */
    otpauthUrl: z.string(),
    /** QR code of `otpauthUrl` as an SVG data: URL. */
    qrCode: z.string(),
  })
  .meta({ id: 'TwoFactorSetup' });
export type TwoFactorSetup = z.infer<typeof twoFactorSetupSchema>;

export const twoFactorEnableRequestSchema = z
  .object({ code: twoFactorCodeSchema })
  .meta({ id: 'TwoFactorEnableRequest' });

export const recoveryCodesSchema = z
  .object({ recoveryCodes: z.array(z.string()) })
  .meta({ id: 'RecoveryCodes' });
export type RecoveryCodes = z.infer<typeof recoveryCodesSchema>;

/** Turning 2FA off or new recovery codes need the password and a current code. */
export const twoFactorConfirmRequestSchema = z
  .object({ password: passwordConfirmation, code: twoFactorCodeSchema })
  .meta({ id: 'TwoFactorConfirmRequest' });
export type TwoFactorConfirmRequest = z.input<typeof twoFactorConfirmRequestSchema>;

/** Sign-in answer when the password was right but a second factor is needed. */
export const twoFactorChallengeSchema = z
  .object({
    twoFactorRequired: z.literal(true),
    /** Pass to `POST /auth/login/2fa` with the code within 5 minutes. */
    challenge: z.string(),
  })
  .meta({ id: 'TwoFactorChallenge' });
export type TwoFactorChallenge = z.infer<typeof twoFactorChallengeSchema>;

export const twoFactorLoginRequestSchema = z
  .object({ challenge: z.string().min(1).max(200), code: twoFactorCodeSchema })
  .meta({ id: 'TwoFactorLoginRequest' });
export type TwoFactorLoginRequest = z.input<typeof twoFactorLoginRequestSchema>;
