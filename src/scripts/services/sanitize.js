/**
 * Sanitize previous state. Values that are not described by the schema or do not match it are dropped.
 * @param {object|string|number|boolean|null} state Previous state or part of it, not trustworthy.
 * @param {string|function|object|Array} schema Type name, function returning the sanitized value, or nested schemas.
 * @returns {object|string|number|boolean|null|undefined} Sanitized state, undefined if it does not match the schema.
 * @example sanitizePreviousState(state, { score: 'number', answers: ['string'], color: sanitizeColor })
 */
export const sanitizePreviousState = (state, schema) => {
  if (typeof schema === 'function') {
    return schema(state);
  }

  if (typeof schema === 'string') {
    return typeof state === schema ? state : undefined;
  }

  if (Array.isArray(schema)) {
    // Items that do not match become undefined instead of being removed, because their position may matter
    return Array.isArray(state) ? state.map((item) => sanitizePreviousState(item, schema[0])) : undefined;
  }

  if (typeof state !== 'object' || state === null || Array.isArray(state)) {
    return undefined;
  }

  const sanitizedState = {};
  Object.keys(schema).forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(state, key)) {
      return;
    }

    const value = sanitizePreviousState(state[key], schema[key]);
    if (value !== undefined) {
      sanitizedState[key] = value;
    }
  });

  return sanitizedState;
};
