/**
 * Query Timeout Manager
 * Ensures long-running database queries timeout gracefully
 */

import logger from './logger.js';

const DEFAULT_TIMEOUT_MS = 10000; // 10 seconds

/**
 * Wrap a promise with a timeout
 * @param {Promise} promise - Promise to wrap
 * @param {number} timeoutMs - Timeout in milliseconds
 * @param {string} operationName - Name for logging
 * @returns {Promise}
 */
export const withQueryTimeout = async (promise, timeoutMs = DEFAULT_TIMEOUT_MS, operationName = 'Query') => {
  let timeoutHandle;

  const timeoutPromise = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      const error = new Error(`${operationName} exceeded timeout of ${timeoutMs}ms`);
      error.code = 'QUERY_TIMEOUT';
      error.statusCode = 504; // Gateway timeout
      reject(error);
    }, timeoutMs);
  });

  try {
    // Race between actual promise and timeout
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timeoutHandle);
    return result;
  } catch (error) {
    clearTimeout(timeoutHandle);
    if (error.code === 'QUERY_TIMEOUT') {
      logger.warn(`${operationName} timed out`, { timeoutMs });
    }
    throw error;
  }
};

/**
 * Wrap Mongoose query with timeout
 * @param {Object} query - Mongoose query object
 * @param {number} timeoutMs - Timeout in milliseconds
 * @param {string} operationName - Name for logging
 * @returns {Promise}
 */
export const withMongooseTimeout = async (query, timeoutMs = DEFAULT_TIMEOUT_MS, operationName = 'MongoQuery') => {
  const promise = query.exec ? query.exec() : Promise.resolve(query);
  return withQueryTimeout(promise, timeoutMs, operationName);
};

export default {
  withQueryTimeout,
  withMongooseTimeout,
  DEFAULT_TIMEOUT_MS,
};
