import { beforeEach, describe, expect, it, vi } from 'vitest';

const env: Record<string, string | undefined> = {};
vi.mock('@/lib/env', () => ({ env: new Proxy({}, { get: (_t, k: string) => env[k] }) }));

const { canUseWebApp, fromBrowser, webAppOpen } = await import('./web-access');

describe('web app access', () => {
  beforeEach(() => { for (const k of Object.keys(env)) delete env[k]; });

  it('is closed by default in production and open in development', () => {
    env.NODE_ENV = 'production';
    expect(webAppOpen()).toBe(false);
    env.NODE_ENV = 'development';
    expect(webAppOpen()).toBe(true);
  });

  it('follows WEB_APP_ACCESS when set, in any environment', () => {
    env.NODE_ENV = 'production'; env.WEB_APP_ACCESS = 'open';
    expect(webAppOpen()).toBe(true);
    env.NODE_ENV = 'development'; env.WEB_APP_ACCESS = 'closed';
    expect(webAppOpen()).toBe(false);
  });

  it('lets only the team in while closed; guests and the public wait', () => {
    env.NODE_ENV = 'production'; env.ADMIN_EMAILS = 'owner@pockit.app, Second@Pockit.app';
    expect(canUseWebApp({ email: 'owner@pockit.app' })).toBe(true);
    expect(canUseWebApp({ email: 'second@pockit.app' })).toBe(true);
    expect(canUseWebApp({ email: 'someone@example.com' })).toBe(false);
    expect(canUseWebApp({ email: 'owner@pockit.app', isGuest: true })).toBe(false);
    expect(canUseWebApp(null)).toBe(false);
  });

  it('lets everyone in once opened', () => {
    env.NODE_ENV = 'production'; env.WEB_APP_ACCESS = 'open';
    expect(canUseWebApp({ email: 'someone@example.com' })).toBe(true);
    expect(canUseWebApp(null)).toBe(true);
  });

  it('tells a browser from the iPhone app by the Origin header', () => {
    expect(fromBrowser(new Request('http://x/api', { method: 'POST', headers: { origin: 'https://pockit.app' } }))).toBe(true);
    expect(fromBrowser(new Request('http://x/api', { method: 'POST' }))).toBe(false);
  });
});
