/**
 * Retry Handler with Exponential Backoff
 * Automatically retries failed operations with increasing delays
 */

import logger from './logger.js';

const DEFAULT_CONFIG = {
  maxRetries: 3,
  initialDelayMs: 100,
  maxDelayMs: 5000,
  backoffMultiplier: 2,
};

/**
 * Execute function with exponential backoff retry
 * @param {Function} fn - Async function to retry
 * @param {string} operationName - Name for logging
 * @param {Object} config - Retry configuration
 * @returns {Promise}
 */
export const retryWithBackoff = async (
  fn,
  operationName = 'Operation',
  config = {}
) => {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };
  let lastError;

  for (let attempt = 0; attempt <= finalConfig.maxRetries; attempt++) {
    try {
      const result = await fn();
      if (attempt > 0) {
        logger.debug(`${operationName} succeeded after ${attempt} retry(ies)`);
      }
      return result;
    } catch (error) {
      lastError = error;

      // Check if error is retryable (not 4xx client errors)
      const isRetryable =
        !error.statusCode || error.statusCode >= 500 || error.code === 'ECONNREFUSED';

      if (!isRetryable || attempt === finalConfig.maxRetries) {
        logger.error(`${operationName} failed after ${attempt + 1} attempt(s)`, {
          error: error.message,
          isRetryable,
        });
        throw error;
      }

      // Calculate delay with exponential backoff
      const delay = Math.min(
        finalConfig.initialDelayMs * Math.pow(finalConfig.backoffMultiplier, attempt),
        finalConfig.maxDelayMs
      );

      logger.warn(`${operationName} failed, retrying in ${delay}ms (attempt ${attempt + 1}/${finalConfig.maxRetries})`, {
        error: error.message,
      });

      // Wait before retry
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
};

/**
 * Wrap database operations with retry logic
 * @param {Function} operation - Database operation to execute
 * @param {string} operationName - Name for logging
 * @param {Object} options - Configuration options
 * @returns {Promise}
 */
export const withDatabaseRetry = async (
  operation,
  operationName = 'DatabaseOperation',
  options = {}
) => {
  const retryConfig = {
    maxRetries: options.maxRetries ?? 2,
    initialDelayMs: options.initialDelayMs ?? 50,
    maxDelayMs: options.maxDelayMs ?? 1000,
  };

  return retryWithBackoff(operation, operationName, retryConfig);
};

export default {
  retryWithBackoff,
  withDatabaseRetry,
};
