import { NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/server/auth';
import { getAdminDb } from '@/lib/server/firebase-admin';
import { ORDERS_COLLECTION } from '@/lib/firebase';
import { LOCATIONS } from '@/lib/data';

export const dynamic = 'force-dynamic';

/* ================================================================
   TRAITEUR — demandes de devis (baptêmes, mariages, grandes
   occasions). AUCUN paiement en ligne : le client décrit son
   événement, la demande tombe dans le dashboard du restaurant
   concerné (temps réel, collection orders avec type:'traiteur'),
   et le restaurateur le rappelle pour convenir du devis.
   Statut : 'nouvelle' = à rappeler, 'terminee' = traitée.
   ================================================================ */

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/* Anti-spam (mémoire par isolat) : 5 demandes par IP et par heure. */
const hits = new Map<string, { n: number; until: number }>();
function spamLimited(ip: string): boolean {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.until <= now) {
    if (hits.size > 1000) hits.clear();
    hits.set(ip, { n: 1, until: now + 60 * 60 * 1000 });
    return false;
  }
  h.n += 1;
  return h.n > 5;
}

/** Créer une demande de devis (formulaire public). */
export async function POST(req: Request) {
  if (spamLimited((req.headers.get('cf-connecting-ip') || 'local').slice(0, 64))) {
    return NextResponse.json({ error: 'Trop de demandes — réessayez dans une heure' }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });

  /* Pot de miel anti-robots : champ caché rempli par les bots. */
  if (clean(body.piege, 50)) return NextResponse.json({ ok: true });

  const location = LOCATIONS.find((l) => l.id === body.locationId);
  const name = clean(body.name, 80);
  const phone = clean(body.phone, 20);
  const email = clean(body.email, 120);
  const eventType = clean(body.eventType, 40);
  const eventDate = clean(body.eventDate, 10);
  const guests = Number(body.guests);
  const message = clean(body.message, 2000);

  if (!location) return NextResponse.json({ error: 'Restaurant inconnu' }, { status: 400 });
  if (name.length < 3) return NextResponse.json({ error: 'Votre nom est requis' }, { status: 400 });
  if (phone.replace(/\D/g, '').length < 9) return NextResponse.json({ error: 'Numéro de téléphone invalide' }, { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return NextResponse.json({ error: 'Adresse e-mail invalide' }, { status: 400 });
  if (!eventType) return NextResponse.json({ error: 'Précisez le type d\u2019événement' }, { status: 400 });
  if (message.length < 10) return NextResponse.json({ error: 'Décrivez votre événement en quelques mots' }, { status: 400 });

  const db = await getAdminDb();
  if (!db) {
    return NextResponse.json({ error: 'Service momentanément indisponible, réessayez' }, { status: 503 });
  }

  const docId = 'TR-' + Date.now().toString(36).toUpperCase();
  await db.collection(ORDERS_COLLECTION).doc(docId).set({
    type: 'traiteur',
    createdAt: Date.now(),
    locationId: location.id,
    num: docId,
    customer: { name, phone, ...(email ? { email } : {}) },
    eventType,
    ...(eventDate ? { eventDate } : {}),
    ...(Number.isFinite(guests) && guests > 0 ? { guests: Math.min(2000, Math.round(guests)) } : {}),
    message,
    status: 'nouvelle',
  });
  return NextResponse.json({ ok: true, num: docId });
}

/** Marquer une demande traitée / remettre en attente (dashboard). */
export async function PATCH(req: Request) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: string; status?: string } | null;
  if (!body?.id || !['nouvelle', 'terminee'].includes(body.status || '')) {
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
  }
  const db = await getAdminDb();
  if (!db) return NextResponse.json({ error: 'Firebase non configuré' }, { status: 503 });
  await db.collection(ORDERS_COLLECTION).doc(body.id).update({ status: body.status });
  return NextResponse.json({ ok: true });
}

/** Supprimer une demande (dashboard). */
export async function DELETE(req: Request) {
  if (!isAdminRequest(req)) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id manquant' }, { status: 400 });
  const db = await getAdminDb();
  if (!db) return NextResponse.json({ error: 'Firebase non configuré' }, { status: 503 });
  await db.collection(ORDERS_COLLECTION).doc(id).delete();
  return NextResponse.json({ ok: true });
}
