// Cloudflare Pages Function: POST /api passes a server call to the Apps Script web app (web/lib/proxy.js).
import { callAppsScript, handleApi, DEFAULT_EXEC_URL } from '../lib/proxy.js';

export function onRequest({ request, env }) {
  const exec = (env && env.APPS_SCRIPT_URL) || DEFAULT_EXEC_URL;
  return handleApi(request, (fn, args) => callAppsScript(exec, fn, args));
}
