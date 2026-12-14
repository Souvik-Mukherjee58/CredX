// Response helpers: the success envelopes of 08 API architecture.
import { reqId } from './middleware.js';

/** @param {import('express').Response} res @param {number} status @param {unknown} data @param {number} [version] */
export function sendData(res, status, data, version) {
  if (version !== undefined) res.setHeader('ETag', `"${version}"`);
  res.status(status).json({ data, meta: { requestId: reqId() } });
}

/** @param {import('express').Response} res @param {{ data: unknown[], nextCursor: string | null }} page @param {number} limit */
export function sendList(res, page, limit) {
  res.status(200).json({ data: page.data, meta: { requestId: reqId(), nextCursor: page.nextCursor, limit } });
}
