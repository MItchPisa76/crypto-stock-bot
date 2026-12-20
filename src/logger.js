import winston from 'winston';
import config from './config.js';
import { redact } from './secrets/redact.js';

// Secrets the bot knows (saved or from .env) are replaced by "[hidden]" in every log line.
const hideSecrets = winston.format((info) => {
  info.message = redact(info.message);
  if (info.stack) info.stack = redact(info.stack);
  return info;
});

const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    hideSecrets(),
    winston.format.printf(({ timestamp, level, message, stack }) => {
      return stack
        ? `${timestamp} [${level.toUpperCase()}] ${message}\n${stack}`
        : `${timestamp} [${level.toUpperCase()}] ${message}`;
    })
  ),
  transports: [
    new winston.transports.Console(),
    // LOG_FILES=off: nothing written to logs/ (a public bot of the accounts gateway keeps nothing on the server)
    ...(process.env.LOG_FILES === 'off' ? [] : [
      new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
      new winston.transports.File({ filename: 'logs/combined.log' }),
    ]),
  ],
});

export default logger;
