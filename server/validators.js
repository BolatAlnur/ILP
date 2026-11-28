// Custom CommonJS module for validating study material API payloads

const READING_LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

function validateMaterialPayload(body) {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return {
      valid: false,
      errors: ['Request body must be a valid JSON object.']
    };
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const readingLevel =
    typeof body.readingLevel === 'string' && body.readingLevel.trim()
      ? body.readingLevel.trim()
      : 'Beginner';
  const estimatedMinutes =
    body.estimatedMinutes !== undefined && body.estimatedMinutes !== ''
      ? Number(body.estimatedMinutes)
      : 15;

  if (!title) {
    errors.push('Field "title" is required and cannot be empty.');
  } else if (title.length < 3) {
    errors.push('Field "title" must be at least 3 characters long.');
  }

  if (!subject) {
    errors.push('Field "subject" is required and cannot be empty.');
  }

  if (!READING_LEVELS.includes(readingLevel)) {
    errors.push('Field "readingLevel" must be Beginner, Intermediate or Advanced.');
  }

  if (Number.isNaN(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 300) {
    errors.push('Field "estimatedMinutes" must be a number between 1 and 300.');
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitized: {
      title,
      subject,
      readingLevel,
      estimatedMinutes,
      isSimplified: Boolean(body.isSimplified),
      audioAvailable: Boolean(body.audioAvailable)
    }
  };
}

// Validation for PATCH: only the provided fields are checked and returned.
function validateMaterialPatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, errors: ['Request body must be a valid JSON object.'] };
  }

  const errors = [];
  const changes = {};

  if (body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length < 3) errors.push('Field "title" must be a string of at least 3 characters.');
    else changes.title = title;
  }
  if (body.subject !== undefined) {
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    if (!subject) errors.push('Field "subject" must be a non-empty string.');
    else changes.subject = subject;
  }
  if (body.readingLevel !== undefined) {
    if (!READING_LEVELS.includes(body.readingLevel)) {
      errors.push('Field "readingLevel" must be Beginner, Intermediate or Advanced.');
    } else {
      changes.readingLevel = body.readingLevel;
    }
  }
  if (body.estimatedMinutes !== undefined) {
    const mins = Number(body.estimatedMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 300) {
      errors.push('Field "estimatedMinutes" must be a number between 1 and 300.');
    } else {
      changes.estimatedMinutes = mins;
    }
  }
  for (const flag of ['isSimplified', 'audioAvailable']) {
    if (body[flag] !== undefined) {
      if (typeof body[flag] !== 'boolean') errors.push(`Field "${flag}" must be true or false.`);
      else changes[flag] = body[flag];
    }
  }

  if (errors.length === 0 && Object.keys(changes).length === 0) {
    errors.push('Provide at least one field to update.');
  }

  return { valid: errors.length === 0, errors, changes };
}

// Validation for the :word route parameter of the dictionary endpoint.
function validateWordParam(raw) {
  const word = typeof raw === 'string' ? raw.trim() : '';
  if (word.length < 2 || word.length > 40) {
    return { valid: false, error: 'Word must be between 2 and 40 characters long.' };
  }
  if (!/^[A-Za-z]+(?:[-'][A-Za-z]+)*$/.test(word)) {
    return { valid: false, error: 'Word may contain only English letters, hyphens and apostrophes.' };
  }
  return { valid: true, word };
}

// Validation for POST /api/ai/simplify (Part 3 — AI feature)
const AI_MODES = ['simplify', 'summarize', 'explain'];

function validateAiRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: 'Request body must be a valid JSON object.' };
  }

  const mode =
    typeof body.mode === 'string' && body.mode.trim()
      ? body.mode.trim().toLowerCase()
      : 'simplify';

  if (!AI_MODES.includes(mode)) {
    return {
      valid: false,
      error: `Field "mode" must be one of: ${AI_MODES.join(', ')}.`
    };
  }

  const materialId =
    body.materialId !== undefined && body.materialId !== null && String(body.materialId).trim() !== ''
      ? String(body.materialId).trim()
      : null;

  const text = typeof body.text === 'string' ? body.text.trim() : '';

  if (!text && !materialId) {
    return {
      valid: false,
      error: 'Provide study text (at least 20 characters) or select a study material.'
    };
  }

  if (text && text.length < 20) {
    return {
      valid: false,
      error: 'Study text must be at least 20 characters long so the AI has enough context.'
    };
  }

  if (text.length > 2000) {
    return {
      valid: false,
      error: 'Study text must be 2000 characters or fewer.'
    };
  }

  return {
    valid: true,
    sanitized: { text, materialId, mode }
  };
}

module.exports = {
  validateMaterialPayload,
  validateMaterialPatch,
  validateWordParam,
  validateAiRequest
};
