import { Application } from '@pia/core';

/** A query parameter of the page URL ('' when absent or not in a browser: always '' on 3DS). */
export function urlParam(name: string): string {
  if (Application.isConsolePlatform) return '';
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? '';
  return new URLSearchParams(search).get(name) ?? '';
}

/** The page's host name ('localhost' outside a browser / on 3DS). */
export function pageHost(): string {
  if (Application.isConsolePlatform) return 'localhost';
  const host = (globalThis as { location?: { hostname?: string } }).location?.hostname;
  return host || 'localhost';
}
