// Where to go after login: the page first asked for, and only for the person who asked for it.
const SIGNED_OUT_PAGES = ['/login', '/register', '/invitations', '/password-reset'];

/** Whether the browser reads the text as a path of this site, and it is a page for signed-in users. @param {unknown} raw @returns {raw is string} */
export function isInternalPath(raw) {
  if (typeof raw !== 'string' || !/^\/(?![/\\])/.test(raw) || hasControlCharacter(raw)) return false;
  const { origin } = window.location;
  const url = new URL(raw, origin);
  return url.origin === origin && !SIGNED_OUT_PAGES.some((page) => url.pathname.startsWith(page));
}

/** Browsers drop tabs and newlines from URLs, so "/<tab>/evil.com" would become "//evil.com". @param {string} text */
const hasControlCharacter = (text) => [...text].some((c) => c.charCodeAt(0) < 32);

/** Whose pages this tab shows. In memory only (NFR-SEC-06): after a reload nobody is known, as for a link just opened. @type {string | null} */
let lastUser = null;

/** @param {string | null} userId null forgets it */
export function rememberUser(userId) {
  lastUser = userId;
}

/** Router state that carries the page asked for to the login page. @param {{ pathname: string, search: string, hash: string }} location */
export const returnState = ({ pathname, search, hash }) => ({
  returnTo: `${pathname}${search}${hash}`,
  askedBy: lastUser,
});

/** @param {unknown} state the login page's router state @param {string} userId who has just logged in */
export function returnPathFor(state, userId) {
  if (typeof state !== 'object' || state === null || !('returnTo' in state)) return '/';
  const askedBy = 'askedBy' in state ? state.askedBy : null;
  const mayReturn = !askedBy || askedBy === userId;
  return mayReturn && isInternalPath(state.returnTo) ? state.returnTo : '/';
}
