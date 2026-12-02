import { NextResponse } from 'next/server';
import {
  adminToken,
  cookieHeader,
  expectedPassword,
  isAdminRequest,
  usingDefaultPassword,
  ADMIN_USERS_COLLECTION,
  verifyAdminPassword,
} from '@/lib/server/auth';
import { getAdminDb } from '@/lib/server/firebase-admin';

export const dynamic = 'force-dynamic';

/* ================================================================
   Authentification admin — trois modes, par ordre de priorité :
   1. COMPTES « identifiant + mot de passe » (sans e-mail) :
      collection Firestore admin_users (doc = identifiant,
      {salt, hash} PBKDF2). C'est le mode voulu par le patron.
   2. Firebase Auth (e-mail/mot de passe + liste blanche
      ADMIN_EMAILS) — disponible si un jour nécessaire.
   3. Mot de passe partagé (mode démo, ADMIN_PASSWORD).
   Dans tous les cas la session = cookie httpOnly mc_admin (7 jours).
   ================================================================ */

type AdminUser = { salt: string; hash: string };

/** Lit un compte admin (identifiant → {salt, hash}). */
async function getAdminUser(username: string): Promise<AdminUser | null> {
  const db = await getAdminDb();
  if (!db) return null;
  try {
    const snap = await db.collection(ADMIN_USERS_COLLECTION).doc(username).get();
    const d = snap.data() as Partial<AdminUser> | undefined;
    if (d?.salt && d?.hash) return { salt: d.salt, hash: d.hash };
  } catch {
    /* collection absente = aucun compte */
  }
  return null;
}

let usersCountCache = { at: 0, n: -1 };

/** Y a-t-il des comptes admin ? (cache mémoire 60 s — 1 lecture max/min) */
async function adminUsersCount(): Promise<number> {
  if (usersCountCache.n >= 0 && Date.now() - usersCountCache.at < 60_000) return usersCountCache.n;
  const db = await getAdminDb();
  let n = 0;
  if (db) {
    try {
      const snap = await db.collection(ADMIN_USERS_COLLECTION).orderBy('__name__', 'asc').limit(1).get();
      n = snap.docs.length;
    } catch {
      n = 0;
    }
  }
  usersCountCache = { at: Date.now(), n };
  return n;
}

function allowedEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Mode de connexion affiché par le dashboard. */
async function authMode(): Promise<'users' | 'firebase' | 'password'> {
  if ((await adminUsersCount()) > 0) return 'users';
  if (allowedEmails().length && process.env.NEXT_PUBLIC_FIREBASE_API_KEY) return 'firebase';
  return 'password';
}

/* Session d'un AN, renouvelée à chaque ouverture du dashboard
   (renouvellement glissant, comme Thaifood) : le comptoir ne retape
   jamais son mot de passe tant que le dashboard est ouvert au moins
   une fois par an. */
const SESSION_SECONDS = 60 * 60 * 24 * 365;

export async function GET(req: Request) {
  const authed = isAdminRequest(req);
  const res = NextResponse.json({
    authed,
    defaultPassword: usingDefaultPassword(),
    authMode: await authMode(),
  });
  /* Renouvellement glissant : session valide → cookie neuf d'un an. */
  if (authed) res.headers.set('Set-Cookie', cookieHeader(adminToken(), SESSION_SECONDS));
  return res;
}

type LookupResponse = { users?: { email?: string; disabled?: boolean }[] };

/** Vérifie un ID token Firebase auprès de Google. Renvoie l'e-mail du compte. */
async function verifyFirebaseToken(token: string): Promise<string | null> {
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!key) return null;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: token }),
  });
  if (!res.ok) return null; // token invalide, expiré ou Auth désactivé
  const json = (await res.json().catch(() => ({}))) as LookupResponse;
  const user = json.users?.[0];
  if (!user || user.disabled || !user.email) return null;
  return user.email.toLowerCase();
}

/* ---- Anti-force-brute (mémoire par isolat, best effort Workers) ----
   Après 6 échecs, l'IP est bloquée 10 minutes. */
const attempts = new Map<string, { count: number; until: number }>();

function clientIp(req: Request): string {
  return (req.headers.get('cf-connecting-ip') || 'local').slice(0, 64);
}

function isRateLimited(ip: string): boolean {
  const a = attempts.get(ip);
  return Boolean(a && a.until > Date.now());
}

function recordFailure(ip: string): void {
  const now = Date.now();
  if (attempts.size > 1000) attempts.clear(); // garde-fou mémoire
  const a = attempts.get(ip);
  const count = a && a.until > now ? a.count + 1 : 1;
  attempts.set(ip, { count: count >= 6 ? 0 : count, until: now + (count >= 6 ? 10 * 60 * 1000 : 15 * 60 * 1000) });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    password?: string;
    username?: string;
    firebaseToken?: string;
  };
  const mode = await authMode();
  const ip = clientIp(req);
  if (isRateLimited(ip)) {
    return NextResponse.json({ ok: false, error: 'Trop de tentatives — réessayez dans 10 minutes' }, { status: 429 });
  }

  /* ---- 1. Connexion Firebase Auth (mail + mot de passe) ----
     Acceptée dès qu'une liste blanche ADMIN_EMAILS existe, même si
     des comptes « identifiant » sont aussi présents : les deux
     systèmes cohabitent. Traité EN PREMIER : la requête ne porte
     ni username ni password. */
  if (typeof body.firebaseToken === 'string' && body.firebaseToken) {
    if (!allowedEmails().length) {
      return NextResponse.json({ ok: false, error: 'Connexion Firebase non configurée (ADMIN_EMAILS absent)' }, { status: 401 });
    }
    const email = await verifyFirebaseToken(body.firebaseToken);
    if (!email) {
      recordFailure(ip);
      return NextResponse.json({ ok: false, error: 'Identifiants incorrects ou session expirée' }, { status: 401 });
    }
    if (!allowedEmails().includes(email)) {
      return NextResponse.json({ ok: false, error: `Ce compte (${email}) n'est pas autorisé à gérer le restaurant` }, { status: 403 });
    }
    return NextResponse.json(
      { ok: true, authMode: 'firebase' },
      { headers: { 'Set-Cookie': cookieHeader(adminToken(), SESSION_SECONDS) } }
    );
  }

  /* ---- 2. Comptes identifiant + mot de passe (mode voulu) ---- */
  if (mode === 'users') {
    const username = (body.username || '').trim().toLowerCase();
    const password = body.password || '';
    if (!username || !password) {
      return NextResponse.json({ ok: false, error: 'Identifiant et mot de passe requis' }, { status: 400 });
    }
    const user = await getAdminUser(username);
    if (!user || !verifyAdminPassword(password, user.salt, user.hash)) {
      recordFailure(ip);
      return NextResponse.json({ ok: false, error: 'Identifiant ou mot de passe incorrect' }, { status: 401 });
    }
    return NextResponse.json(
      { ok: true, authMode: 'users' },
      { headers: { 'Set-Cookie': cookieHeader(adminToken(), SESSION_SECONDS) } }
    );
  }

  /* ---- 3. Mot de passe partagé (mode démo uniquement) ---- */
  if (mode === 'firebase') {
    return NextResponse.json({ ok: false, error: 'Connectez-vous avec votre compte (e-mail et mot de passe)' }, { status: 401 });
  }
  const { password } = body;
  if (!password || password !== expectedPassword()) {
    recordFailure(ip);
    return NextResponse.json({ ok: false, error: 'Mot de passe incorrect' }, { status: 401 });
  }
  return NextResponse.json(
    { ok: true, defaultPassword: usingDefaultPassword(), authMode: 'password' },
    { headers: { 'Set-Cookie': cookieHeader(adminToken(), SESSION_SECONDS) } }
  );
}

export async function DELETE() {
  return NextResponse.json({ ok: true }, { headers: { 'Set-Cookie': cookieHeader('', 0) } });
}
