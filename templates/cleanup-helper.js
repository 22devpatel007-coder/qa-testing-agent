'use strict';

/**
 * Generates an isolated, searchable fake data tag for a single test run.
 * Example: "[AUTO-TEST] lead-1735785600000-412"
 */
function createTestTag(prefix = 'item') {
  const safePrefix = String(prefix || 'item').trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
  const suffix = Math.floor(Math.random() * 1000);
  return `[AUTO-TEST] ${safePrefix}-${Date.now()}-${suffix}`;
}

/**
 * Lightweight LIFO teardown registry for cleaning up records created during QA tests.
 * Always runs every registered teardown handler and collects errors instead of aborting early.
 */
function createCleanupRegistry() {
  const tasks = [];

  return {
    register(label, fn) {
      if (typeof fn !== 'function') {
        throw new Error(`Cleanup handler for "${label}" must be a function.`);
      }
      tasks.push({ label: String(label || 'unnamed-cleanup'), fn });
    },

    size() {
      return tasks.length;
    },

    async runAll() {
      const errors = [];
      // Run in reverse (LIFO) order so child records are removed before parent records
      while (tasks.length > 0) {
        const task = tasks.pop();
        try {
          await task.fn();
        } catch (err) {
          const msg = err && err.message ? err.message : String(err);
          errors.push(`cleanup failed [${task.label}]: ${msg}`);
        }
      }
      return errors;
    },
  };
}

module.exports = { createTestTag, createCleanupRegistry };
