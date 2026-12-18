const port = process.env.PORT || '3000';
if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) process.exit(1);
try {
  const response = await fetch(`http://127.0.0.1:${port}/settings`, {
    signal: AbortSignal.timeout(4_000),
  });
  process.exit(response.ok ? 0 : 1);
} catch {
  process.exit(1);
}
