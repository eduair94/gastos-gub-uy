import { ownSitemapUrls } from '../utils/sitemap-owner'

/** Ver ../utils/sitemap-owner.ts: sin esto, los sitemaps con datos salen vacíos. */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('sitemap:input', (ctx) => {
    ctx.urls = ownSitemapUrls(ctx.sitemapName, ctx.urls as Array<string | { loc: string }>) as typeof ctx.urls
  })
})
