import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {buildCourseCatalog} from './shared/courseCatalog';
import {stripAssessmentAnswers} from './shared/publicCourseCatalog';

const PUBLIC_CATALOG = '\0academia-public-course-catalog';
const COVER = (i: number) => `__ACADEMIA_COVER_${i}__`;

/**
 * The browser bundle receives the course catalog without final-assessment
 * answers. The server keeps importing shared/courseCatalog directly and grades.
 */
function publicCourseCatalog(): Plugin {
  return {
    name: 'academia-public-course-catalog',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !/(^|\/)shared\/courseCatalog(\.ts)?$/.test(source)) return null;
      if (importer.replace(/\\/g, '/').includes('/backend/')) return null;
      return PUBLIC_CATALOG;
    },
    load(id) {
      if (id !== PUBLIC_CATALOG) return null;
      const catalog = buildCourseCatalog([0, 1, 2, 3].map(COVER)).map(stripAssessmentAnswers);
      return `const data = ${JSON.stringify(JSON.stringify(catalog))};
const cover = /^__ACADEMIA_COVER_(\\d)__$/;
export function buildCourseCatalog(covers = []) {
  return JSON.parse(data, (_key, value) => typeof value === 'string' && cover.test(value) ? (covers[Number(value.match(cover)[1])] ?? '') : value);
}
`;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [publicCourseCatalog(), react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify: file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
