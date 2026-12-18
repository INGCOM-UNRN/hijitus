import { execFileSync } from 'node:child_process';
import { createReadStream, cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { WHEELS } from './src/runtime/wheels';

/**
 * Aislamiento entre orígenes (SPEC §3.2, Modo A): con COOP/COEP la página es
 * `crossOriginIsolated` y puede usar SharedArrayBuffer + Atomics.
 */
const isolation: Record<string, string> =
  // HIJITUS_NO_COI=1 sirve sin aislamiento, para probar los Modos B y C.
  process.env.HIJITUS_NO_COI
    ? {}
    : {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      };

const TYPES: Record<string, string> = {
  '.wasm': 'application/wasm',
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.whl': 'application/zip',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.cur': 'image/x-icon',
};

/**
 * Recursos servidos desde el mismo origen, sin CDN (§3.2: con COEP, todo
 * recurso de otro origen necesitaría CORP o CORS): Pyodide y los medios de
 * Blockly (que por defecto se cargan de otro origen).
 */
const APUNTE_LOCAL_DIR = process.env.HIJITUS_APUNTE_DIR ? path.resolve(process.env.HIJITUS_APUNTE_DIR) : '';
const APUNTE_URL = process.env.HIJITUS_APUNTE ?? (APUNTE_LOCAL_DIR ? '/apunte-local/' : 'https://ingcom-unrn.github.io/apunte-ingreso/hijitus-apunte/');

const ASSETS: { url: string; dir: string; files?: string[] }[] = [
  {
    url: '/pyodide/',
    dir: path.resolve('node_modules/pyodide'),
    files: ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'],
  },
  // friendly-traceback y snoop (vendor/wheels/README.md).
  { url: '/pyodide/wheels/', dir: path.resolve('vendor/wheels'), files: [...WHEELS] },
  { url: '/blockly-media/', dir: path.resolve('node_modules/blockly/media') },
];

function localAssets(): Plugin {
  let outDir = path.resolve('dist');
  return {
    name: 'hijitus-assets',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    configureServer(server) {
      const mounts = APUNTE_LOCAL_DIR ? [...ASSETS, { url: '/apunte-local/', dir: APUNTE_LOCAL_DIR }] : ASSETS;
      for (const { url, dir } of mounts) {
        server.middlewares.use(url, (req, res, next) => {
          const file = path.join(dir, decodeURIComponent((req.url ?? '').split('?')[0]!));
          if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) return next();
          res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
          // El iframe aislado (origen opaco) los pide con CORS (§3.2, §5).
          res.setHeader('Access-Control-Allow-Origin', '*');
          for (const [k, v] of Object.entries(isolation)) res.setHeader(k, v);
          createReadStream(file).pipe(res);
        });
      }
    },
    closeBundle() {
      for (const { url, dir, files } of ASSETS) {
        const out = path.join(outDir, url);
        if (files) for (const f of files) cpSync(path.join(dir, f), path.join(out, f));
        else cpSync(dir, out, { recursive: true });
      }
    },
  };
}

/**
 * La versión que muestra la página (AGENTS.md, «Versiones y lanzamientos»): la
 * de package.json si el código es exactamente el del tag `v<versión>`; si no,
 * con el commit como metadato de build de SemVer (`0.2.0+ee795c1`), para que
 * un despliegue intermedio de main no se confunda con la versión publicada.
 */
function appVersion(): string {
  const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
  const git = (...args: string[]) => {
    try {
      return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  };
  const head = git('rev-parse', '--short=7', 'HEAD') || process.env.GITHUB_SHA?.slice(0, 7) || '';
  const tagged = git('rev-parse', '--short=7', `v${version}^{commit}`);
  const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
  if (head && tagged === head && !dirty) return version;
  return head ? `${version}+${head}${dirty ? '.modificado' : ''}` : version;
}

/**
 * Secciones publicadas de CHANGELOG.md para el aviso «Qué cambió» (M118).
 * Excluye «[Sin publicar]» y devuelve cada versión con su encabezado y cuerpo Markdown.
 */
function changelogSections(): { version: string; heading: string; body: string }[] {
  try {
    const raw = readFileSync('CHANGELOG.md', 'utf8');
    const out: { version: string; heading: string; body: string }[] = [];
    const re = /^## \[([^\]]+)\](.*)$/gm;
    const matches = [...raw.matchAll(re)];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i]!;
      const version = m[1]!.trim();
      if (version.toLowerCase() === 'sin publicar') continue;
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1]!.index ?? raw.length) : raw.length;
      const body = raw.slice(start, end).trim();
      if (body) out.push({ version, heading: `## ${version}${m[2] ?? ''}`.trim(), body });
    }
    return out;
  } catch {
    return [];
  }
}

export default defineConfig({
  // Ruta de publicación: `/` por omisión; `HIJITUS_BASE=/hijitus/` para GitHub Pages.
  base: process.env.HIJITUS_BASE ?? '/',
  plugins: [localAssets()],
  // Gancho de pruebas en un build: solo si se pide (HIJITUS_TEST_HOOK=1, para el benchmark).
  define: {
    __HIJITUS_HOOK__: JSON.stringify(process.env.HIJITUS_TEST_HOOK === '1'),
    __HIJITUS_VERSION__: JSON.stringify(appVersion()),
    __HIJITUS_CHANGELOG__: JSON.stringify(changelogSections()),
    __HIJITUS_APUNTE__: JSON.stringify(APUNTE_URL),
  },
  // CORS abierto: el iframe aislado de entregas de terceros tiene origen
  // opaco ('null') e importa el Worker y Pyodide desde este origen (§5).
  server: { headers: isolation, cors: { origin: '*' } },
  preview: { headers: isolation },
  worker: { format: 'es' },
});
