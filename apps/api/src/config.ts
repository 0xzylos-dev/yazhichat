import 'dotenv/config';
import { z } from 'zod';

const configSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CLIENT_ORIGIN: z.url().default('http://localhost:5173'),
    ADDITIONAL_CLIENT_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url())),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI must not be empty'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    SESSION_SECRET: z
      .string()
      .min(16)
      .default('yazhichat-dev-session-secret-change-in-prod'),
    STORAGE_MODE: z.enum(['auto', 'mongodb', 'memory']).default('auto'),
    R2_PUBLIC_BASE_URL: z.string().default('https://media.yazhichat.example'),
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_BUCKET_NAME: z.string().min(1).optional(),
    YOUTUBE_KEY: z.string().min(1).optional(),
    YOUTUBE_API_KEY: z.string().min(1).optional(),
    PRODUCTION_DATA_RESET_CONFIRMATION: z
      .literal('RESET_YAZHICHAT_KEEP_OWNER')
      .optional(),
    BGM_POOL_LIMIT_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(10 * 1024 * 1024 * 1024), // 10 GB application BGM pool
    CHAT_HISTORY_RETENTION_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    CHAT_UNREAD_MAX_RETENTION_DAYS: z.coerce.number().int().min(7).max(90).default(30),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === 'production' && value.STORAGE_MODE === 'memory') {
      context.addIssue({
        code: 'custom',
        message: 'Production requires persistent MongoDB storage',
        path: ['STORAGE_MODE'],
      });
    }

    const r2Settings = [
      value.R2_ACCOUNT_ID,
      value.R2_ACCESS_KEY_ID,
      value.R2_SECRET_ACCESS_KEY,
      value.R2_BUCKET_NAME,
    ];
    const configuredCount = r2Settings.filter(Boolean).length;
    if (configuredCount > 0 && configuredCount < r2Settings.length) {
      context.addIssue({
        code: 'custom',
        message:
          'R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME must be configured together',
        path: ['R2_ACCOUNT_ID'],
      });
    }
    if (
      configuredCount === r2Settings.length &&
      value.R2_PUBLIC_BASE_URL.includes('.example')
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Set R2_PUBLIC_BASE_URL to the public domain configured for your R2 bucket',
        path: ['R2_PUBLIC_BASE_URL'],
      });
    }
  })
  .transform((value) => ({
    ...value,
    YOUTUBE_KEY: value.YOUTUBE_KEY ?? value.YOUTUBE_API_KEY,
  }));

const result = configSchema.safeParse(process.env);

if (!result.success) {
  console.error(
    'Invalid API environment configuration:',
    result.error.flatten().fieldErrors,
  );
  throw new Error('API environment configuration is invalid');
}

if (
  result.data.NODE_ENV === 'production' &&
  (!process.env.SESSION_SECRET?.trim() ||
    result.data.SESSION_SECRET ===
      'yazhichat-dev-session-secret-change-in-prod' ||
    result.data.SESSION_SECRET.length < 32)
) {
  throw new Error(
    'SESSION_SECRET must be explicitly configured with at least 32 characters in production',
  );
}

export const config = result.data;

export function shouldUseMemoryFallback(
  nodeEnv: (typeof config)['NODE_ENV'],
  storageMode: (typeof config)['STORAGE_MODE'],
): boolean {
  return nodeEnv !== 'production' && storageMode === 'auto';
}

export const isR2Configured = Boolean(
  config.R2_ACCOUNT_ID &&
  config.R2_ACCESS_KEY_ID &&
  config.R2_SECRET_ACCESS_KEY &&
  config.R2_BUCKET_NAME,
);
