import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages serves the app from /caddy-app/. Override with BASE=/ for
// other hosts or a Capacitor build.
const base = process.env.BASE ?? '/caddy-app/'

const IMAGERY_HOSTS = 'https://server.arcgisonline.com https://basemap.nationalmap.gov'
// Overpass for hole maps; Nominatim to find a course by name.
const OSM_HOSTS = 'https://overpass-api.de https://overpass.private.coffee https://nominatim.openstreetmap.org'
// Weather (Open-Meteo) and ground height (USGS) for plays-like distances.
const CONDITIONS_HOSTS = 'https://api.open-meteo.com https://epqs.nationalmap.gov'

/** Adds a content security policy to the built page (not in dev, where Vite injects inline scripts). */
function contentSecurityPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    // 'wasm-unsafe-eval' lets the speech engine (WebAssembly, from this site) run. It doesn't allow eval.
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${IMAGERY_HOSTS}`,
    `connect-src 'self' blob: ${IMAGERY_HOSTS} ${OSM_HOSTS} ${CONDITIONS_HOSTS}`,
    "worker-src 'self' blob:",
    // Playing back a spoken Caddy Log note, kept on the phone.
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ')
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  }
}

/**
 * The speech engine's glue code builds small functions from text, which a
 * page that forbids eval can refuse. These do the same without it. If an
 * update to the package changes the code, the build stops here.
 */
const ENGINE_FIXES: [string, string][] = [
  [
    'var invokerFn = newFunc(Function, args)(...closureArgs);',
    `var invokerFn = function(...given) {
        var destructors = needsDestructorStack ? [] : null;
        var wired = [cppTargetFunc];
        if (isClassMethodFunc) wired.push(argTypes[1]['toWireType'](destructors, this));
        for (var k = 2; k < argCount; ++k) wired.push(argTypes[k]['toWireType'](destructors, given[k - 2]));
        var rv = cppInvokerFunc(...wired);
        if (needsDestructorStack) runDestructors(destructors);
        else for (var k = isClassMethodFunc ? 1 : 2; k < argCount; ++k) {
          if (argTypes[k].destructorFunction !== null) argTypes[k].destructorFunction(wired[isClassMethodFunc ? k : k - 1]);
        }
        if (returns) return argTypes[0]['fromWireType'](rv);
      };`,
  ],
  [
    'var invokerFunction = newFunc(Function, params)(...args);',
    `var invokerFunction = function(obj, func, destructorsRef, at) {
        var given = [];
        var from = 0;
        for (var k = 0; k < argCount; ++k) {
          given.push(types[k].readValueFromPointer(at + from));
          from += types[k].argPackAdvance;
        }
        var rv = kind === 1 ? new func(...given) : kind === 0 ? func.call(obj, ...given) : func.call(...given);
        if (!retType.isVoid) return emval_returnValue(retType, destructorsRef, rv);
      };`,
  ],
]
function speechEngineWithoutEval(): Plugin {
  return {
    name: 'speech-engine-without-eval',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('vosk.worker.js')) return
      let out = code
      for (const [from, to] of ENGINE_FIXES) {
        if (out.split(from).length !== 2) throw new Error('The speech engine package changed: check ENGINE_FIXES in vite.config.ts')
        out = out.replace(from, () => to)
      }
      return { code: out, map: null }
    },
  }
}

export default defineConfig({
  worker: { format: 'es', plugins: () => [speechEngineWithoutEval()] },
  // Left out of dev's bundling, so the fix above applies there too.
  optimizeDeps: { exclude: ['@lichess-org/vosk-browser'] },
  base,
  plugins: [
    react(),
    speechEngineWithoutEval(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Caddy',
        short_name: 'Caddy',
        description: 'Your personal golf caddy: GPS yardages, scorecard and club advice.',
        theme_color: '#f2f2f7',
        background_color: '#f2f2f7',
        display: 'standalone',
        orientation: 'any',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,webp}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        clientsClaim: true,
        runtimeCaching: [
          {
            // Keep Esri satellite tiles you've seen, so a course you've looked at
            // still shows with a weak signal on the course.
            // A function matcher: Workbox only applies a RegExp to another
            // site's URL when it matches from the very start.
            urlPattern: ({ url }) =>
              url.hostname === 'server.arcgisonline.com' && /\/World_Imagery\/MapServer\/tile\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'imagery',
              expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // USGS photos are public domain. Courses saved with "Save for No
            // Signal" are written here by the page, so this cache has no
            // count or age limit: saved courses must not quietly expire.
            urlPattern: ({ url }) =>
              url.hostname === 'basemap.nationalmap.gov' && /\/USGSImageryOnly\/MapServer\/tile\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'offline-maps',
              cacheableResponse: { statuses: [200] },
              matchOptions: { ignoreVary: true, ignoreSearch: true },
            },
          },
        ],
      },
    }),
  ],
})
