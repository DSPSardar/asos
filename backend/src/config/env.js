// src/config/env.js
// Validates all environment variables at startup using Zod
// The app will CRASH on boot if any required var is missing

const { z } = require('zod');

const envSchema = z.object({
  NODE_ENV:                z.enum(['development', 'production', 'test']).default('development'),
  PORT:                    z.string().default('3000'),
  API_VERSION:             z.string().default('v1'),

  DATABASE_URL:            z.string().url(),
  // DSP enrolment source — the dsp-mastery Supabase project. Replaces the old
  // DSP_DB_* MariaDB block, which pointed at a local dev database that never
  // existed in production.
  DSP_SUPABASE_URL:        z.string().optional(),
  DSP_SUPABASE_SERVICE_KEY: z.string().optional(),

  REDIS_URL:               z.string().default('redis://localhost:6379'),

  JWT_SECRET:              z.string().min(32),
  // Dedicated key for credential encryption (utils/crypto.js). Optional for
  // backward compatibility: unset falls back to the JWT_SECRET-derived key
  // that existing ciphertext was written with. Set it, then run
  // scripts/reencrypt-credentials.js to decouple stored WA/Meta tokens from
  // JWT_SECRET rotation.
  ENCRYPTION_KEY:          z.string().min(32).optional(),
  JWT_EXPIRES_IN:          z.string().default('15m'),
  JWT_REFRESH_SECRET:      z.string().min(32),
  JWT_REFRESH_EXPIRES_IN:  z.string().default('7d'),

  WHATSAPP_API_URL:        z.string().url().default('https://graph.facebook.com/v20.0'),
  WHATSAPP_APP_SECRET:     z.string().optional().default('mock-secret'),
  WHATSAPP_VERIFY_TOKEN:   z.string().optional().default('mock-verify-token'),
  WHATSAPP_MOCK:           z.enum(['true','false']).optional().default('false'),
  // Master switch for confirming a payment from the screenshot alone (see
  // services/paymentAutoVerify.service.js). 'false' sends every receipt to a person.
  PAYMENT_AUTO_VERIFY:     z.enum(['true','false']).optional().default('true'),

  // OpenAI powers the customer-facing WhatsApp sales agent.
  OPENAI_API_KEY:          z.string().startsWith('sk-'),
  // ── DSP AI Agent Mastery (self-paced course on digitalservicesprogram.com) ──
  MASTERY_ENROL_URL:       z.string().url().optional(),      // https://digitalservicesprogram.com/api/mastery/enrol
  MASTERY_ENROL_FORM_URL:  z.string().url().optional(),      // public enrolment form sent to paying students
  MASTERY_ENROL_SECRET:    z.string().optional(),            // shared secret (x-mastery-secret) for the enrol API
  MASTERY_EVENTS_SECRET:   z.string().optional(),            // shared secret the site sends to POST /webhooks/mastery
  MASTERY_TENANT_ID:       z.string().optional(),            // the DSP tenant that owns Mastery leads/automations
  // Where a verified student signs in. Sent on WhatsApp the moment payment is
  // confirmed, so the student never has to hunt through email for it.
  MASTERY_LOGIN_URL:       z.string().url().default('https://www.digitalservicesprogram.com/app'),
  // Model IDs. Every hardcoded model lives in config/models.js — these are the
  // overrides Railway sets. Add new model vars here AND in models.js.
  OPENAI_MODEL:            z.string().default('gpt-5.4-mini'),
  OPENAI_QUALIFIER_MODEL:  z.string().optional(),
  OPENAI_CLOSER_MODEL:     z.string().optional(),
  OPENAI_TRANSCRIPTION_MODEL: z.string().optional(),
  OPENAI_IMAGE_MODEL:      z.string().optional(),
  // Content Studio (Anthropic) copy model. ANTHROPIC_MODEL wins, CLAUDE_MODEL
  // is the legacy name for the same thing.
  ANTHROPIC_MODEL:         z.string().optional(),
  ELEVENLABS_MODEL_ID:     z.string().optional(),

  // Twilio connects the existing WhatsApp Business sender to Calling.
  TWILIO_ACCOUNT_SID:      z.string().optional(),
  TWILIO_AUTH_TOKEN:       z.string().optional(),
  // Verified caller ID for standard phone calls. This stays separate from the
  // Meta WhatsApp sender used for messages and voice notes.
  TWILIO_VOICE_FROM:       z.string().optional(),
  TWILIO_WHATSAPP_FROM:    z.string().optional(),
  VOICE_WEBHOOK_BASE_URL:  z.string().url().optional(),

  // Kept optional while Content Studio is migrated separately.
  ANTHROPIC_API_KEY:       z.string().startsWith('sk-ant-').optional(),
  CLAUDE_MODEL:            z.string().optional(),
  CLAUDE_MAX_TOKENS:       z.string().default('512'),
  CLAUDE_TEMPERATURE:      z.string().default('0.3'),

  // Legacy Content Studio model overrides (Anthropic). Still honoured by
  // config/models.js; ANTHROPIC_MODEL / OPENAI_* are the preferred names.
  QUALIFIER_MODEL:         z.string().optional(),
  CLOSER_MODEL:            z.string().optional(),

  META_API_URL:            z.string().url().default('https://graph.facebook.com'),
  META_API_VERSION:        z.string().default('v20.0'),

  // Optional — voice-note replies via a cloned voice. Feature stays a no-op
  // (plain text replies only) unless both are set.
  ELEVENLABS_API_KEY:      z.string().optional(),
  ELEVENLABS_VOICE_ID:     z.string().optional(),

  // Content Studio image generation. IMAGE_PROVIDER picks the primary provider;
  // when unset the service defaults to openai → replicate → pollinations based
  // on which credentials are present (see content-studio.service.js).
  IMAGE_PROVIDER:          z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.enum(['openai', 'replicate', 'pollinations']).optional()),
  OPENAI_IMAGE_QUALITY:    z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.enum(['low', 'medium', 'high', 'auto']).default('medium')),
  REPLICATE_API_TOKEN:     z.string().optional(),
  REPLICATE_MODEL:         z.string().default('black-forest-labs/flux-dev'),
  /** Optional. If set (e.g. https://api.yourdomain.com), draft image API returns imageAbsoluteUrl so the SPA works when only /api is proxied to Node and /uploads needs the full API origin. */
  PUBLIC_UPLOADS_BASE:     z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().url().optional()),
  REPORTS_DIR:             z.string().default('uploads/reports'),

  GOOGLE_CLIENT_ID:        z.string().optional(),

  STRIPE_SECRET_KEY:       z.string().optional(),
  STRIPE_WEBHOOK_SECRET:   z.string().optional(),

  RESEND_API_KEY:          z.string().optional(),
  EMAIL_FROM:              z.string().email().optional(),
  PASSWORD_RESET_URL:      z.string().url().default('https://asos-kappa.vercel.app/reset-password'),

  // Set to 'true' AFTER running scripts/create-app-role.sql and switching
  // DATABASE_URL to asos_app — the API and worker then refuse to boot on a
  // role that bypasses RLS. Defaults to warn-only so this deploy can't take
  // production down before the role swap has been done.
  REQUIRE_RLS_ENFORCEMENT: z.enum(['true','false']).optional().default('false'),

  // Agent Builder sandbox: metered tokens a tenant may spend per UTC day,
  // by plan. Test-sheet runs are not counted here; they count against the
  // plan's monthly AI tokens like everything else.
  AGENT_SANDBOX_DAILY_TOKENS_FREE:       z.coerce.number().int().min(0).default(10000),
  AGENT_SANDBOX_DAILY_TOKENS_PRO:        z.coerce.number().int().min(0).default(200000),
  AGENT_SANDBOX_DAILY_TOKENS_ENTERPRISE: z.coerce.number().int().min(0).default(1000000),

  // Read-only API key for the SARDAR showcase page (middleware/readApiKey.js).
  // Both optional: unset means the key path is disabled and every X-API-Key
  // request is a 401. The value is never logged.
  ASOS_READ_API_KEY:       z.string().min(1).optional(),
  ASOS_READ_API_TENANT_ID: z.string().min(1).optional(),

  APP_URL:                 z.string().url().default('http://localhost:3001'),
  ALLOWED_ORIGINS:         z.string().default('http://localhost:3001'),
  LOG_LEVEL:               z.enum(['fatal','error','warn','info','debug','trace']).default('info'),
});

let env;
try {
  env = envSchema.parse(process.env);
} catch (err) {
  console.error('❌  Invalid environment variables:\n', err.flatten().fieldErrors);
  process.exit(1);
}

module.exports = env;
