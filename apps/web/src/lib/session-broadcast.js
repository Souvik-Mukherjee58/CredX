// Tells the other tabs of this browser that the session changed. BroadcastChannel where it exists; otherwise a
// localStorage event, which carries only the message type and a random value, never a token.
export const SESSION_CHANNEL = 'credx-session';

/** @typedef {'logout' | 'login'} SessionMessage */

/** @type {((type: SessionMessage) => void) | null} */
let post = null;

/** @param {unknown} type @returns {type is SessionMessage} */
const isMessage = (type) => type === 'logout' || type === 'login';

/** Listens for the other tabs until the returned function is called. @param {(type: SessionMessage) => void} onMessage */
export function listenToOtherTabs(onMessage) {
  const close =
    typeof BroadcastChannel === 'function' ? viaBroadcastChannel(onMessage) : viaStorage(onMessage);
  return () => {
    post = null;
    close();
  };
}

/** @param {SessionMessage} type */
export function tellOtherTabs(type) {
  try {
    post?.(type);
  } catch {
    // Storage or messaging may be blocked by the browser: this tab still signs in or out.
  }
}

/** @param {(type: SessionMessage) => void} onMessage */
function viaBroadcastChannel(onMessage) {
  const channel = new BroadcastChannel(SESSION_CHANNEL);
  channel.onmessage = (event) => {
    if (isMessage(event.data?.type)) onMessage(event.data.type);
  };
  post = (type) => channel.postMessage({ type });
  return () => channel.close();
}

/** @param {(type: SessionMessage) => void} onMessage */
function viaStorage(onMessage) {
  const onStorage = (/** @type {StorageEvent} */ event) => {
    const type = event.key === SESSION_CHANNEL ? event.newValue?.split(':')[0] : undefined;
    if (isMessage(type)) onMessage(type);
  };
  window.addEventListener('storage', onStorage);
  post = (type) => localStorage.setItem(SESSION_CHANNEL, `${type}:${crypto.randomUUID()}`);
  return () => window.removeEventListener('storage', onStorage);
}
