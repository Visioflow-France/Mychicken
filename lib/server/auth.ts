/* ================================================================
   Authentification admin (côté serveur).
   Tant qu'ADMIN_PASSWORD n'est pas défini, le mot de passe par défaut
   « mychicken » est accepté (pratique pour tester, à remplacer en prod).
   Le cookie httpOnly mc_admin porte un jeton HMAC signé par ADMIN_SECRET.
   ================================================================ */

import crypto from 'crypto';

const DEFAULT_PASSWORD = 'mychicken';

export function expectedPassword(): string {
  return process.env.ADMIN_PASSWORD || DEFAULT_PASSWORD;
}

export function usingDefaultPassword(): boolean {
  return !process.env.ADMIN_PASSWORD;
}

export function adminToken(): string {
  const secret = process.env.ADMIN_SECRET || 'my-chicken-dev-secret';
  return crypto.createHmac('sha256', secret).update('mc-admin-v1').digest('hex');
}

export function cookieHeader(token: string, maxAge: number): string {
  const attrs = [`mc_admin=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  /* En production : cookie PARTAGÉ par tous les sous-domaines
     (mychicken.fr, persan.…, saint-mard.…, sm.…) — une seule
     connexion suffit pour tous les dashboards. En dev (localhost),
     pas de Domain ni Secure : le cookie resterait sinon invalide. */
  const site = process.env.NEXT_PUBLIC_SITE_URL || '';
  if (site.includes('mychicken.fr')) attrs.push('Secure', 'Domain=.mychicken.fr');
  return attrs.join('; ');
}

/** Vrai si la requête porte le cookie admin valide. */
export function isAdminRequest(req: Request): boolean {
  const cookies = req.headers.get('cookie') || '';
  const m = cookies.match(/(?:^|;\s*)mc_admin=([^;]+)/);
  return Boolean(m && m[1] === adminToken());
}

/* ================================================================
   COMPTES ADMIN « IDENTIFIANT + MOT DE PASSE » (sans e-mail).
   Stockés dans la collection Firestore « admin_users » (doc = nom
   d'utilisateur) : { salt, hash, createdAt }. Mots de passe hachés
   en PBKDF2-SHA256 (10 000 itérations, sel unique par compte) —
   jamais en clair, jamais d'adresse e-mail impliquée. La création
   et la réinitialisation se font par le propriétaire du site
   (API admin ou directement dans Firestore).
   ================================================================ */

export const ADMIN_USERS_COLLECTION = 'admin_users';

const PBKDF2_ITERATIONS = 10_000;

/** Hache un mot de passe (sel aléatoire si non fourni — pour vérifier, fournir le sel stocké). */
export function hashAdminPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  return { hash, salt };
}

/** Vérifie un mot de passe contre le couple sel/hach stocké (comparaison à temps constant). */
export function verifyAdminPassword(password: string, salt: string, hash: string): boolean {
  try {
    const test = Buffer.from(hashAdminPassword(password, salt).hash, 'hex');
    const ref = Buffer.from(hash, 'hex');
    return test.length === ref.length && crypto.timingSafeEqual(test, ref);
  } catch {
    return false;
  }
}
