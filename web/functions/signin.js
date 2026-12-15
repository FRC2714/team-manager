// Cloudflare Pages Function: GET /signin sends the person to Google's sign-in page (web/lib/proxy.js).
import { callAppsScript, handleSignIn, DEFAULT_EXEC_URL } from '../lib/proxy.js';

export function onRequestGet({ request, env }) {
  const exec = (env && env.APPS_SCRIPT_URL) || DEFAULT_EXEC_URL;
  return handleSignIn(request, (fn, args) => callAppsScript(exec, fn, args));
}
