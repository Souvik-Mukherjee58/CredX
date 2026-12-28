// A TCP proxy in front of a store, for outage tests: cut() resets every connection and stops
// listening, as a stopped server looks to a client; restore() listens again on the same port, as a restarted one.
import net from 'node:net';

/** @param {string} url a store URL (postgres://, redis://, mongodb://) @param {number} defaultPort */
export async function createTcpProxy(url, defaultPort) {
  const target = new URL(url);
  const host = target.hostname === 'localhost' ? '127.0.0.1' : target.hostname;
  const targetPort = Number(target.port || defaultPort);
  /** @type {Set<net.Socket>} */
  const sockets = new Set();
  /** @type {string | null} */
  let holdAfter = null;
  /** @type {string | null} */
  let onlyOnceSent = null;
  const handle = (/** @type {net.Socket} */ client) => {
    const upstream = net.connect(targetPort, host);
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.on('close', () => sockets.delete(s));
      s.on('error', () => s.destroy());
    }
    let held = false;
    let sent = false;
    client.on('data', (chunk) => {
      if (onlyOnceSent && chunk.includes(onlyOnceSent)) sent = true;
      if (holdAfter && (sent || !onlyOnceSent) && chunk.includes(holdAfter)) held = true;
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => {
      if (!held) client.write(chunk);
    });
    client.on('end', () => upstream.end());
    upstream.on('end', () => {
      if (!held) client.end(); // a held client does not hear that the store hung up either
    });
  };
  let server = net.createServer(handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  let listening = true;
  return {
    port,
    /** The store URL rewritten to go through this proxy. */
    url() {
      const u = new URL(url);
      u.hostname = '127.0.0.1';
      u.port = String(port);
      return u.toString();
    },
    /**
     * Once a client has sent `text`, the store still gets it but nothing it does reaches that client any more, for as
     * long as its connection lives: the moment between a commit and hearing about it, or a store that went silent.
     * With `sentBefore`, only for a client that has already sent that.
     * @param {string | null} text @param {string | null} [sentBefore]
     */
    holdRepliesAfter(text, sentBefore = null) {
      holdAfter = text;
      onlyOnceSent = sentBefore;
    },
    async cut() {
      for (const s of sockets) s.destroy();
      if (listening) await new Promise((resolve) => server.close(() => resolve(undefined)));
      listening = false;
    },
    async restore() {
      if (listening) return;
      server = net.createServer(handle);
      await new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(undefined)));
      listening = true;
    },
    async close() {
      for (const s of sockets) s.destroy();
      if (listening) await new Promise((resolve) => server.close(() => resolve(undefined)));
      listening = false;
    },
  };
}
