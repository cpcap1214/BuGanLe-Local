// Run after `vercel build --prod` from a full repository checkout.
// The Vite build adapter's cleanUrls override can leave / without index.html.
import fs from 'node:fs/promises';
// Resume is live in production. Verify actual prerendered behavior, since a
// successful build can still hide the feature when its build-time flag is off.
const [appHtml, resumeHtml] = await Promise.all([
  fs.readFile(new URL('../.vercel/output/static/app.html', import.meta.url), 'utf8'),
  fs.readFile(new URL('../.vercel/output/static/resume.html', import.meta.url), 'utf8'),
]);
if (!appHtml.includes('href="/resume"') || resumeHtml.includes('履歷工作區即將推出')) {
  throw new Error('Production resume feature is disabled. Restore RESUME_ENABLED=1 and the public RESUME_API_URL, then rebuild before deploying.');
}
const path = new URL('../.vercel/output/config.json', import.meta.url);
const config = JSON.parse(await fs.readFile(path, 'utf8'));
await fs.access(new URL('../.vercel/output/static/index.html', import.meta.url));
delete config.overrides?.['index.html'];
config.routes = (config.routes ?? []).filter(route => route.src !== '^/$');
config.routes.unshift({
  src: '^/$',
  dest: '/index.html',
  headers: {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  },
});
await fs.writeFile(path, JSON.stringify(config, null, 2) + '\n');
console.log('Prepared root route for Vercel prebuilt deployment');
