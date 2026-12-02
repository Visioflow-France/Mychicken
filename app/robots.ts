import type { MetadataRoute } from 'next';

/* robots.txt — tout le site public est indexable, le dashboard et
   les API ne le sont pas. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/api/'] }],
    sitemap: 'https://mychicken.fr/sitemap.xml',
    host: 'https://mychicken.fr',
  };
}
