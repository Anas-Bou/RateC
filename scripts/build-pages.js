import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { assets, sprite } from '../web-assets.js';

for (const [url, source] of assets) {
  const target = url === '/' ? '/index.html' : url === '/privacy' ? '/privacy.html' : url;
  mkdirSync(dirname('dist' + target), { recursive: true });
  copyFileSync(source, 'dist' + target);
}
writeFileSync('dist/icons.svg', sprite);
writeFileSync('dist/_routes.json', JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }));
writeFileSync('dist/_headers', `/*
  X-Content-Type-Options: nosniff
  Content-Security-Policy: default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; object-src 'none'; base-uri 'none'
`);
