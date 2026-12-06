import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { AppError, httpStatusOf } from './errors.js';

const NOT_FOUND_STATUS = 404;

/**
 * Static website served next to the API: landing page (`/`), workspace
 * (`/app` and its client-side sub pages), assets, and a browser 404 page.
 * On Cloudflare Workers the same rules are applied by Static Assets and
 * `src/worker.ts`, which share {@link isWorkspacePath}.
 */

/** Fonts never change under the same file name, so browsers may keep them for a year. */
const IMMUTABLE = 'public, max-age=31536000, immutable';
/** Icons rarely change; a day keeps them fresh enough. */
const ONE_DAY = 'public, max-age=86400';
/** Unversioned HTML/JS/CSS: revalidate with ETag so a deploy never mixes old and new modules. */
const REVALIDATE = 'no-cache';

/** Cache-Control for a static file, by type. */
export function cacheControlFor(filePath: string): string {
  if (filePath.endsWith('.woff2')) {
    return IMMUTABLE;
  }
  if (/\.(svg|png|ico)$/.test(filePath)) {
    return ONE_DAY;
  }
  return REVALIDATE;
}

/** True for workspace sub pages (`/app/cards`, `/app/samples`, ...), which are client-side routes of `app.html`. */
export function isWorkspacePath(method: string, pathname: string): boolean {
  return (method === 'GET' || method === 'HEAD') && pathname.startsWith('/app/');
}

/** Sends `file` from `root`, turning a missing file into the standard 404 error. */
function sendPage(res: Response, next: NextFunction, root: string, file: string, status = 200): void {
  res.status(status).setHeader('Cache-Control', REVALIDATE);
  res.sendFile(file, { root }, (err) => {
    if (err) {
      next(httpStatusOf(err) === NOT_FOUND_STATUS ? new AppError('NOT_FOUND') : err);
    }
  });
}

/** Router for the static website rooted at `publicDir`. */
export function staticSite(publicDir: string): Router {
  const router = express.Router();

  router.use((req: Request, res: Response, next: NextFunction) => {
    if (!isWorkspacePath(req.method, req.path)) {
      next();
      return;
    }
    sendPage(res, next, publicDir, 'app.html');
  });

  router.use(
    express.static(publicDir, {
      index: 'index.html',
      // `/app` serves app.html (the workspace); `/` serves the landing page.
      extensions: ['html'],
      setHeaders: (res, filePath) => res.setHeader('Cache-Control', cacheControlFor(filePath)),
    }),
  );

  // People who mistype a URL get a readable page; API clients keep the JSON envelope.
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/') || !req.accepts('html')) {
      next();
      return;
    }
    sendPage(res, next, publicDir, '404.html', NOT_FOUND_STATUS);
  });

  return router;
}
