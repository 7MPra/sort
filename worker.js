export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/export-log' && request.method === 'POST') {
      try {
        const raw = await request.text();
        if (!raw || raw.length > 65536) {
          return new Response('Payload too large', { status: 413 });
        }

        const body = JSON.parse(raw);
        const sessionId =
          typeof body.sessionId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(body.sessionId)
            ? body.sessionId
            : null;
        if (!sessionId) {
          return new Response('Invalid sessionId', { status: 400 });
        }

        const nowIso = new Date().toISOString();
        const startedAt =
          typeof body.startedAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(body.startedAt)
            ? body.startedAt
            : nowIso;
        const status = typeof body.status === 'string' ? body.status.slice(0, 32) : 'running';
        const lines = Array.isArray(body.lines)
          ? body.lines.slice(-400).map((s) => String(s).slice(0, 500))
          : [];
        const ua = request.headers.get('user-agent') || (typeof body.ua === 'string' ? body.ua : '');
        const cf = request.cf || {};

        const record = {
          sessionId,
          startedAt,
          updatedAt: nowIso,
          status,
          safari: Boolean(body.safari),
          ua: ua.slice(0, 300),
          country: cf.country || null,
          config: body.config || null,
          lineCount: lines.length,
          seq: Number(body.seq) || 0,
          uploadFails: Number(body.uploadFails) || 0,
          lastUploadErr: typeof body.lastUploadErr === 'string' ? body.lastUploadErr.slice(0, 80) : '',
          lines,
        };

        const issues = Array.isArray(body.issues)
          ? body.issues.slice(0, 12).map((s) => String(s).replace(/[^a-z0-9-]/gi, '').slice(0, 32))
          : [];
        record.issues = issues;
        record.pageAt = typeof body.pageAt === 'string' ? body.pageAt.replace(/[^\dT:-]/g, '').slice(0, 19) : '';

        const lastLine = lines.length > 0 ? lines[lines.length - 1] : '';
        const key = `log:${startedAt}:${sessionId}`;

        console.log(
          JSON.stringify({
            event: 'export_log',
            sessionId,
            status,
            issues,
            safari: record.safari,
            ua: record.ua,
            lineCount: lines.length,
            lastLine,
          })
        );

        if (env.EXPORT_LOGS) {
          await env.EXPORT_LOGS.put(key, JSON.stringify(record), {
            expirationTtl: 60 * 60 * 24 * 14,
            metadata: {
              status,
              safari: record.safari,
              updatedAt: nowIso,
              lineCount: lines.length,
              // metadata は 1024 バイト上限で、超えると put ごと失敗する
              lastLine: lastLine.slice(0, 100),
              issues: issues.join(',').slice(0, 200),
              pageAt: record.pageAt,
              seq: Number(body.seq) || 0,
              uploadFails: Number(body.uploadFails) || 0,
              lastUploadErr: typeof body.lastUploadErr === 'string' ? body.lastUploadErr.slice(0, 40) : '',
              ua: record.ua.slice(0, 120),
            },
          });
        }

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
          },
        });
      } catch (err) {
        console.error('export-log error:', String(err));
        return new Response('Bad Request', { status: 400 });
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
