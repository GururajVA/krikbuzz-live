export function publicSocketOrigin() {
  const configured =
    process.env.PUBLIC_WS_ORIGIN?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'ws://127.0.0.1:4000' : undefined);
  const ws = configured ? URL.parse(configured) : null;
  return ws && ['ws:', 'wss:'].includes(ws.protocol) && ws.href === `${ws.origin}/`
    ? ws.origin
    : undefined;
}
