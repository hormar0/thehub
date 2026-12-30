import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

function hubErrorLogPlugin(): Plugin {
  const logDir = path.join(projectRoot, 'logs');
  const logFile = path.join(logDir, 'error-log.jsonl');

  const handler: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method === 'POST' && req.url?.startsWith('/__hub-error-log')) {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        try {
          const entry = JSON.parse(body);
          fs.mkdirSync(logDir, { recursive: true });
          fs.appendFileSync(logFile, `${JSON.stringify({ ...entry, serverReceivedAt: new Date().toISOString() })}\n`);
          res.statusCode = 204;
        } catch {
          res.statusCode = 400;
        }
        res.end();
      });
      return;
    }
    next();
  };

  return {
    name: 'hub-error-log',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), hubErrorLogPlugin()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8080', '/report': 'http://127.0.0.1:8080' },
  },
  preview: { proxy: { '/api': 'http://127.0.0.1:8080' } },
});
