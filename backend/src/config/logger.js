import winston from 'winston';
import { env } from './env.js';

const { combine, timestamp, errors, json, colorize, printf } = winston.format;

const devFormat = printf(({ level, message, timestamp: ts, ...meta }) => {
  const rest = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
  return `${ts} [${level}]: ${message}${rest}`;
});

export const logger = winston.createLogger({
  level: env.nodeEnv === 'test' ? 'error' : process.env.LOG_LEVEL || 'info',
  format: combine(
    timestamp(),
    errors({ stack: true }),
    env.nodeEnv === 'production' ? json() : combine(colorize(), devFormat)
  ),
  defaultMeta: { service: 'janvaani-backend' },
  transports: [new winston.transports.Console()]
});
