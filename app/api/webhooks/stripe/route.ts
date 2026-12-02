import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/server/firebase-admin';
import { ORDERS_COLLECTION } from '@/lib/firebase';

export const dynamic = 'force-dynamic';

/* ================================================================
   Webhook Stripe — confirme les paiements.
   À brancher dans le dashboard Stripe → Webhooks → endpoint :
     https://votre-domaine.fr/api/webhooks/stripe
   Événement : checkout.session.completed
   Secret : STRIPE_WEBHOOK_SECRET (whsec_…)
   Stripe Connect : créer l'endpoint en cochant « Les comptes
   connectés » (catégorie d'événements Connect) — les paiements
   ayant lieu SUR les comptes des restaurants, c'est le seul moyen
   de recevoir checkout.session.completed.
   ================================================================ */

export async function POST(req: Request) {
  const payload = await req.text();
  const signature = req.headers.get('stripe-signature');
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const key = process.env.STRIPE_SECRET_KEY;

  let event: { type: string; data: { object: Record<string, unknown> } };

  if (secret && key) {
    try {
      const { default: Stripe } = await import('stripe');
      const stripe = new Stripe(key);
      event = stripe.webhooks.constructEvent(payload, signature!, secret) as unknown as typeof event;
    } catch (e) {
      console.error('[stripe-webhook] signature invalide :', e);
      return NextResponse.json({ error: 'Signature invalide' }, { status: 400 });
    }
  } else {
    // Sans secret configuré (ex. local) : on accepte le corps tel quel
    try {
      event = JSON.parse(payload);
    } catch {
      return NextResponse.json({ error: 'Payload invalide' }, { status: 400 });
    }
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as { payment_status?: string; metadata?: Record<string, string> };
    // ref = docId Firestore (fiable) ; num = numéro affiché (ancien format,
    // gardé en secours pour les commandes passées avant la correction)
    const docRef = session.metadata?.ref || session.metadata?.num;
    const db = await getAdminDb();
    if (docRef && session.payment_status === 'paid' && db) {
      try {
        await db.collection(ORDERS_COLLECTION).doc(docRef).update({ paid: true, status: 'nouvelle' });
      } catch (e) {
        console.error('[stripe-webhook] mise à jour commande impossible :', e);
      }
      console.log(`[stripe-webhook] commande ${session.metadata?.num || docRef} payée ✓`);
    }

    /* Nettoyage d'opportunité : les paniers jamais payés (session
       abandonnée) ne doivent pas s'accumuler — le dashboard n'enregistre
       que les commandes payées, on supprime les impayées de plus de 24 h
       (repérées dans les 200 dernières commandes, sans index composite). */
    if (db) {
      try {
        const recent = await db.collection(ORDERS_COLLECTION).orderBy('createdAt', 'desc').limit(200).get();
        const day = 24 * 60 * 60 * 1000;
        const old = recent.docs.filter((d) => {
          const o = d.data() as Partial<{ paid: boolean; createdAt: number }>;
          return o.paid === false && typeof o.createdAt === 'number' && Date.now() - o.createdAt > day;
        });
        await Promise.all(old.map((d) => db.collection(ORDERS_COLLECTION).doc(d.id).delete()));
        if (old.length) console.log(`[stripe-webhook] ${old.length} commande(s) impayée(s) de +24 h supprimée(s)`);
      } catch (e) {
        console.error('[stripe-webhook] nettoyage impayés impossible :', e);
      }
    }
  }

  return NextResponse.json({ received: true });
}
