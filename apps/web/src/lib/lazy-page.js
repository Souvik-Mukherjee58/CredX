// Pages whose code is loaded when first opened.
import { lazy } from 'react';

/** The code of a page did not arrive: no network, or a new version replaced it. */
export class PageLoadError extends Error {}

/**
 * @template {Record<string, import('react').ComponentType>} M
 * @param {() => Promise<M>} load imports the page group @param {keyof M} name the page in it
 */
export const lazyPage = (load, name) =>
  lazy(async () => {
    try {
      return { default: (await load())[name] };
    } catch (err) {
      throw new PageLoadError('This page could not be loaded.', { cause: err });
    }
  });
