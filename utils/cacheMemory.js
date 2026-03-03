/**
 * In-Memory Cache Manager (Pure Node.js)
 * No external dependencies - fully built-in
 * Auto-expiration and memory management
 */

import logger from './logger.js';

// Simple in-memory cache store
const cacheStore = new Map();

const CACHE_TTL = {
  PATIENT_STATS: 300, // 5 minutes
  APPOINTMENT_STATS: 300,
  ANALYTICS: 600, // 10 minutes
  PATIENT_DATA: 1800, // 30 minutes
  USER_DATA: 3600, // 1 hour
};

/**
 * Get from cache
 */
export const getCache = (key) => {
  if (!cacheStore.has(key)) {
    logger.debug('Cache miss', { key });
    return null;
  }

  const item = cacheStore.get(key);

  // Check if expired
  if (item.expiresAt && Date.now() > item.expiresAt) {
    cacheStore.delete(key);
    logger.debug('Cache expired', { key });
    return null;
  }

  logger.debug('Cache hit', { key });
  return item.value;
};

/**
 * Set in cache with TTL
 * Note: Cleanup handled by startCacheCleanup interval, not per-entry timers
 * This prevents memory leaks from thousands of setTimeout callbacks
 */
export const setCache = (key, value, ttl = 300) => {
  const expiresAt = Date.now() + ttl * 1000;

  cacheStore.set(key, {
    value,
    expiresAt,
    createdAt: Date.now(),
    ttl,
  });

  logger.debug('Cache set', { key, ttl });
};

/**
 * Delete specific key
 */
export const deleteCache = (key) => {
  if (cacheStore.has(key)) {
    cacheStore.delete(key);
    logger.debug('Cache cleared', { key });
  }
};

/**
 * Clear cache by pattern (e.g., 'patients:*')
 */
export const clearCacheByPattern = (pattern) => {
  const regex = new RegExp('^' + pattern.replace('*', '.*') + '$');
  let cleared = 0;

  for (const key of cacheStore.keys()) {
    if (regex.test(key)) {
      cacheStore.delete(key);
      cleared++;
    }
  }

  if (cleared > 0) {
    logger.debug('Cache cleared by pattern', { pattern, count: cleared });
  }
};

/**
 * Get or set cache (convenience method)
 */
export const getOrSetCache = async (key, fetchFn, ttl = 300) => {
  // Try to get from cache first
  const cached = getCache(key);
  if (cached !== null) {
    return cached;
  }

  // Fetch fresh data
  const data = await fetchFn();

  // Store in cache
  setCache(key, data, ttl);

  return data;
};

/**
 * Clear entire cache (use cautiously)
 */
export const clearAllCache = () => {
  const size = cacheStore.size;
  cacheStore.clear();
  logger.debug('All cache cleared', { size });
};

/**
 * Get cache statistics
 */
export const getCacheStats = () => {
  const stats = {
    size: cacheStore.size,
    entries: [],
  };

  for (const [key, item] of cacheStore.entries()) {
    const timeToLive = Math.max(0, Math.ceil((item.expiresAt - Date.now()) / 1000));
    stats.entries.push({
      key,
      ttl: item.ttl,
      timeToLive,
      age: Date.now() - item.createdAt,
    });
  }

  return stats;
};

/**
 * Monitor cache periodically and cleanup expired entries
 */
export const startCacheCleanup = (intervalMs = 60000) => {
  setInterval(() => {
    let cleanedCount = 0;

    for (const [key, item] of cacheStore.entries()) {
      if (item.expiresAt && Date.now() > item.expiresAt) {
        cacheStore.delete(key);
        cleanedCount++;
      }
    }

    if (cleanedCount > 0) {
      logger.debug('Cache cleanup', { cleaned: cleanedCount, remaining: cacheStore.size });
    }
  }, intervalMs);

  logger.info('Cache cleanup started', { interval: intervalMs });
};

/**
 * Log cache memory usage
 */
export const logCacheMemory = () => {
  const stats = getCacheStats();
  let totalSize = 0;

  for (const [key, item] of cacheStore.entries()) {
    totalSize += JSON.stringify(item.value).length;
  }

  logger.info('Cache memory usage', {
    entries: stats.size,
    approximateSize: `${(totalSize / 1024).toFixed(2)}KB`,
  });
};

export default {
  getCache,
  setCache,
  deleteCache,
  clearCacheByPattern,
  getOrSetCache,
  clearAllCache,
  getCacheStats,
  startCacheCleanup,
  logCacheMemory,
  CACHE_TTL,
};
