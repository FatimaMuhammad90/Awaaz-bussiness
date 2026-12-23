const env = process.env;
const production = env.NODE_ENV === 'production';

function secret(name) {
  if (env[name] && env[name].length >= 32) return env[name];
  if (production) throw new Error(`${name} must be set (32+ characters)`);
  return `dev-only-${name}-change-me-0123456789abcdef`;
}

export const config = {
  production,
  port: Number(env.PORT || 4000),
  mongoUrl: env.MONGO_URL || 'mongodb://127.0.0.1:27017/awaaz?replicaSet=rs0&directConnection=true',
  redisUrl: env.REDIS_URL || 'redis://127.0.0.1:6379',
  bus: env.BUS || 'kafka', // 'kafka' or 'memory' (memory = single process, for tests/dev)
  kafkaBrokers: (env.KAFKA_BROKERS || '127.0.0.1:9092').split(','),
  aiMode: env.AI_MODE || 'mock', // 'mock' or 'real'
  aiUrl: env.AI_URL || 'http://127.0.0.1:8000',
  aiTimeoutMs: Number(env.AI_TIMEOUT_MS || 600000),
  aiToken: env.AI_TOKEN || '', // shared secret for a model service reached over the internet (Colab)
  groqApiKey: env.GROQ_API_KEY || '',
  groqUrl: env.GROQ_URL || 'https://api.groq.com/openai/v1',
  groqSttModel: env.GROQ_STT_MODEL || 'whisper-large-v3',
  groqLlmModel: env.GROQ_LLM_MODEL || 'openai/gpt-oss-120b',
  // Languages sent to the free-tier API; all others go to the model service.
  apiLangs: (env.API_LANGS ?? 'urd,pnb,pus,snd').split(',').map((s) => s.trim()).filter(Boolean),
  jwtAccessSecret: secret('JWT_ACCESS_SECRET'),
  jwtRefreshSecret: secret('JWT_REFRESH_SECRET'),
  otpPepper: secret('OTP_PEPPER'),
  corsOrigin: env.CORS_ORIGIN || 'http://localhost:5173',
  uploadDir: env.UPLOAD_DIR || './uploads',
  maxAudioBytes: 2 * 1024 * 1024,
  maxAudioSeconds: 30,
  confirmTtlMs: Number(env.CONFIRM_TTL_MS || 120000),
  rateLimitMax: Number(env.RATE_LIMIT_MAX || 300),
};

export const LANGS = ['urd', 'pnb', 'pus', 'bal', 'snd', 'skr'];
