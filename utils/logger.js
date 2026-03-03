/**
 * Simple, lightweight logger for production use
 * Minimizes overhead with minimal formatting
 */

const LogLevel = {
  ERROR: 0,
  WARN: 1,
  INFO: 2,
  DEBUG: 3,
};

const currentLogLevel = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? LogLevel.INFO : LogLevel.DEBUG);

const formatLog = (level, message, data = null) => {
  const timestamp = new Date().toISOString();
  let log = `[${timestamp}] [${level}] ${message}`;
  if (data && Object.keys(data).length > 0) {
    log += ` ${JSON.stringify(data)}`;
  }
  return log;
};

const logger = {
  error: (message, data) => {
    if (currentLogLevel >= LogLevel.ERROR) {
      console.error(formatLog('ERROR', message, data));
    }
  },

  warn: (message, data) => {
    if (currentLogLevel >= LogLevel.WARN) {
      console.warn(formatLog('WARN', message, data));
    }
  },

  info: (message, data) => {
    if (currentLogLevel >= LogLevel.INFO) {
      console.info(formatLog('INFO', message, data));
    }
  },

  debug: (message, data) => {
    if (currentLogLevel >= LogLevel.DEBUG) {
      console.debug(formatLog('DEBUG', message, data));
    }
  },
};

export default logger;
