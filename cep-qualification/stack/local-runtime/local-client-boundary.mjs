export function assertLocalProductClient(req) {
  const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
  const localHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);
  if (!loopback.has(req.socket.remoteAddress)) throw Error('LOCAL_PRODUCT_CLIENT_REQUIRED');
  let host;
  try {
    host = new URL('http://' + req.headers.host).hostname;
    if (req.headers.origin && !localHosts.has(new URL(req.headers.origin).hostname)) throw Error();
  } catch {
    throw Error('LOCAL_PRODUCT_CLIENT_REQUIRED');
  }
  if (!localHosts.has(host)) throw Error('LOCAL_PRODUCT_CLIENT_REQUIRED');
}
