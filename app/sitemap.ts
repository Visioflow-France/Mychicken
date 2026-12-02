import type { MetadataRoute } from 'next';

/* Sitemap — les 6 pages publiques indexables (les sous-domaines
   persan./saint-mard. servent les mêmes pages avec canonical vers
   mychicken.fr : une seule URL par page aux yeux de Google). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://mychicken.fr';
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/la-carte`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/commander`, lastModified: now, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${base}/traiteur`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/notre-histoire`, lastModified: now, changeFrequency: 'yearly', priority: 0.6 },
    { url: `${base}/contact`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
  ];
}
