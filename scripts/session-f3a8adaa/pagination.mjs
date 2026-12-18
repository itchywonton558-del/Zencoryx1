export class PaginationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PaginationError';
    this.code = code;
  }
}

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  const encoded = JSON.stringify(value);
  return encoded === undefined ? 'null' : encoded;
}

/** Deduplicate a single page or an already collected list without hiding conflicts. */
export function deduplicateBy(items, idKey = 'ticker', duplicatePolicy = 'keep-first') {
  if (!Array.isArray(items)) throw new PaginationError('INVALID_COLLECTION', 'collection must be an array');
  if (!['keep-first', 'error'].includes(duplicatePolicy)) {
    throw new PaginationError('INVALID_DUPLICATE_POLICY', 'duplicatePolicy must be keep-first or error');
  }
  const byId = new Map();
  const duplicates = [];
  for (const [index, item] of items.entries()) {
    const id = item?.[idKey];
    if (typeof id !== 'string' || id.length === 0) {
      throw new PaginationError('INVALID_ITEM_ID', `item ${index} has no non-empty ${idKey}`);
    }
    if (!byId.has(id)) {
      byId.set(id, item);
      continue;
    }
    const conflicting = stable(byId.get(id)) !== stable(item);
    duplicates.push({ id, index, conflicting });
    if (duplicatePolicy === 'error') {
      throw new PaginationError('DUPLICATE_ITEM', `duplicate ${idKey} ${id}`);
    }
  }
  return { items: [...byId.values()], duplicates };
}

/**
 * Collect cursor pages until an empty cursor. The callback receives (cursor, pageIndex),
 * with null for the initial request. Repeated cursors and page limits fail closed because
 * Kalshi documents that some malformed cursors are silently treated as the first page.
 */
export async function collectCursorPages({
  fetchPage,
  collectionKey,
  idKey = 'ticker',
  maxPages = 100,
  duplicatePolicy = 'keep-first',
}) {
  if (typeof fetchPage !== 'function' || typeof collectionKey !== 'string' || !collectionKey) {
    throw new PaginationError('INVALID_PAGINATION_INPUT', 'fetchPage and collectionKey are required');
  }
  if (!Number.isSafeInteger(maxPages) || maxPages < 1) {
    throw new PaginationError('INVALID_PAGE_LIMIT', 'maxPages must be a positive safe integer');
  }
  const byId = new Map();
  const duplicates = [];
  const requestedCursors = new Set();
  let cursor = null;
  let pages = 0;

  while (true) {
    if (pages >= maxPages) throw new PaginationError('PAGINATION_LIMIT', `exceeded ${maxPages} pages`);
    const requestKey = cursor === null ? '<initial>' : cursor;
    if (requestedCursors.has(requestKey)) {
      throw new PaginationError('REPEATED_CURSOR', `cursor was requested more than once: ${requestKey}`);
    }
    requestedCursors.add(requestKey);
    const payload = await fetchPage(cursor, pages);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new PaginationError('INVALID_PAGE', `page ${pages} is not an object`);
    }
    const rows = payload[collectionKey];
    if (!Array.isArray(rows)) {
      throw new PaginationError('INVALID_COLLECTION', `page ${pages} lacks ${collectionKey} array`);
    }
    if (!Object.hasOwn(payload, 'cursor') || (typeof payload.cursor !== 'string' && payload.cursor !== null)) {
      throw new PaginationError('INVALID_CURSOR', `page ${pages} lacks a string or null cursor`);
    }
    pages += 1;

    for (const [index, item] of rows.entries()) {
      const id = item?.[idKey];
      if (typeof id !== 'string' || id.length === 0) {
        throw new PaginationError('INVALID_ITEM_ID', `page ${pages} item ${index} has no non-empty ${idKey}`);
      }
      if (!byId.has(id)) {
        byId.set(id, item);
        continue;
      }
      const conflicting = stable(byId.get(id)) !== stable(item);
      duplicates.push({ id, page: pages, conflicting });
      if (duplicatePolicy === 'error') {
        throw new PaginationError('DUPLICATE_ITEM', `duplicate ${idKey} ${id} on page ${pages}`);
      }
    }

    const next = payload.cursor ?? '';
    if (!next) break;
    if (requestedCursors.has(next) || next === cursor) {
      throw new PaginationError('REPEATED_CURSOR', `page ${pages} returned a previously requested cursor`);
    }
    cursor = next;
  }

  return {
    items: [...byId.values()],
    pages,
    duplicates,
    complete: true,
    snapshotConsistent: duplicates.length === 0,
    cursor: '',
  };
}
