import { NextResponse } from 'next/server';
import { getAdminDb, getServerMenu } from '@/lib/server/firebase-admin';
import { getStripe as stripeClient, getConnectAccount } from '@/lib/server/stripe';
import { ORDERS_COLLECTION } from '@/lib/firebase';
import { LOCATIONS, clamp, isOpenNow, orderPrefix, productState, promoPrice, round2, serviceStart, type Order, type OrderItem, type OrderMode } from '@/lib/data';

export const dynamic = 'force-dynamic';

/* ================================================================
   PAIEMENT — création d'une session Stripe Checkout.
   Stripe Connect : chaque restaurant a SON compte connecté
   (STRIPE_CONNECT_ACCOUNT_PERSAN / _SAINT_MARD, acct_…) rattaché à
   la plateforme — l'encaissement part directement sur le compte du
   restaurant qui vend (charge directe). STRIPE_CONNECT_ACCOUNT_ID
   reste accepté comme valeur par défaut pour les deux.
   Les prix sont TOUJOURS recalculés côté serveur depuis la carte
   (Firestore ou valeurs par défaut) — jamais depuis le client.
   ================================================================ */

type CheckoutBody = {
  items: { id: string; qty: number; note?: string; sizeId?: string }[];
  mode: OrderMode;
  promoCode?: string;
  locationId?: string;
  customer: {
    name?: string;
    email?: string;
    phone: string;
    address?: string;
    building?: string;
    door?: string;
    accessCode?: string;
    intercom?: string;
    floor?: string;
    note?: string;
  };
};

function originOf(req: Request): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    req.headers.get('origin') ||
    new URL(req.url).origin
  );
}

async function getStripe() {
  return stripeClient();
}

/* Compte Connect de My Chicken (COMPTE UNIQUE : Persan et Saint-Mard
   partagent le même compte bancaire) : l'argent va directement sur le
   compte Stripe du resto, pas sur celui de la plateforme.
   Priorité : compte enregistré par le bouton « Connecter Stripe » du
   dashboard (Firestore stripe/connect), puis variables d'environnement
   (par resto ou commun). */
const stripeAccountFor = (locationId?: string) => getConnectAccount(locationId).then((c) => c?.accountId);

/* Commission service en ligne — MODE « FRAIS PAYÉS PAR LE CLIENT » :
   platformPct % du panier sont ajoutés CÔTÉ CLIENT, répartis entre
   les frais de livraison affichés (platformInDeliveryPct % de la
   commission) et une ligne « frais de service en ligne ». La commission
   prélevée est PLAFONNÉE à ce que le client a payé en plus : le
   restaurant garde 100 % de son panier ET 100 % de ses frais de
   livraison de base (l'essence). Les frais Stripe restent à notre
   charge. Retour au mode % env (STRIPE_FEE_PERCENT) uniquement si
   aucune commission client n'est configurée. */
function platformFeeCents(totalCents: number, acct: string | undefined, clientFeesCents: number): number | undefined {
  if (!acct) return undefined;
  const stripeFeeEstimate = Math.round(totalCents * 0.015 + 25);
  if (clientFeesCents > 0) {
    // Plafonné aux frais payés par le client : panier + essence intouchables.
    return Math.max(0, Math.min(clientFeesCents, clientFeesCents - stripeFeeEstimate));
  }
  const pct = Number(process.env.STRIPE_FEE_PERCENT || 0);
  if (!pct || pct <= 0) return undefined;
  return Math.max(0, Math.round((totalCents * pct) / 100) - stripeFeeEstimate);
}

const euro = (n: number) => Math.round(n * 100); // € → centimes

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as CheckoutBody | null;
  if (!body || !Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: 'Panier vide ou invalide' }, { status: 400 });
  }
  const phone = (body.customer?.phone || '').trim();
  if (phone.replace(/\D/g, '').length < 9) {
    return NextResponse.json({ error: 'Téléphone invalide' }, { status: 400 });
  }
  const custName = (body.customer?.name || '').trim();
  if (custName.length < 3) {
    return NextResponse.json({ error: 'Nom et prénom requis' }, { status: 400 });
  }
  const email = (body.customer?.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json({ error: 'E-mail valide requis (confirmation de commande)' }, { status: 400 });
  }
  const mode: OrderMode = ['takeaway', 'delivery'].includes(body.mode) ? body.mode : 'takeaway';
  if (mode === 'delivery' && (body.customer?.address || '').trim().length < 8) {
    return NextResponse.json({ error: 'Adresse de livraison manquante' }, { status: 400 });
  }

  const stripe = await getStripe();
  if (!stripe) {
    return NextResponse.json({ error: 'stripe_not_configured' }, { status: 503 });
  }

  /* ---- 1. Panier recalculé côté serveur ---- */
  const menu = await getServerMenu();
  const location = LOCATIONS.find((l) => l.id === body.locationId) || LOCATIONS[0];
  /* Commandes possibles UNIQUEMENT aux horaires d'ouverture
     (11h30–21h30, pause vendredi 13h–14h30) + coupe-circuit manuel. */
  if (!isOpenNow(location)) {
    return NextResponse.json(
      { error: 'Le restaurant est fermé — commandes possibles tous les jours de 11h30 à 21h30.' },
      { status: 403 }
    );
  }

  const items: OrderItem[] = [];
  for (const line of body.items) {
    const p = menu.products.find((x) => x.id === line.id);
    /* Épuisé s'apprécie pour LE restaurant commandé (un plat peut être
       épuisé à Saint-Mard et vendu à Persan). */
    if (!p || !productState(p, location.id).available) continue;
    const qty = clamp(Math.floor(line.qty || 0), 0, 50);
    if (qty > 0) {
      // Taille choisie (Tasty Crousty M/L/XL) : prix dédié, libellé distinct
      const size = line.sizeId ? p.sizes?.find((s) => s.id === line.sizeId) : undefined;
      // Composition du menu choisie par le client (« Frites · Coca 33 cl »)
      const note = typeof line.note === 'string' ? line.note.trim().slice(0, 120) || undefined : undefined;
      items.push({
        id: p.id,
        name: size ? `${p.name} ${size.label}` : p.name,
        price: size ? size.price : promoPrice(p.price, menu.promos[p.id]),
        qty,
        ...(note ? { note } : {}),
      });
    }
  }
  if (items.length === 0) {
    return NextResponse.json({ error: 'Aucun article disponible dans le panier' }, { status: 400 });
  }

  const subtotal = round2(items.reduce((s, it) => s + it.price * it.qty, 0));
  if (mode === 'delivery' && subtotal < location.minDelivery) {
    return NextResponse.json({ error: `Livraison possible dès ${location.minDelivery} € d'achat` }, { status: 400 });
  }
  const feeBase = mode === 'delivery' ? location.deliveryFee : 0; // l'essence — au resto

  /* ---- 2. Code promo (validé côté serveur) ---- */
  let discount = 0;
  let appliedCode: string | undefined;
  const wanted = (body.promoCode || '').trim().toUpperCase();
  if (wanted) {
    const code = menu.promoCodes.find((c) => c.active && c.code === wanted);
    if (code && subtotal >= (code.minTotal || 0)) {
      discount =
        code.type === 'percent'
          ? round2(subtotal * clamp(code.value, 0, 100) / 100)
          : round2(Math.min(code.value, subtotal));
      appliedCode = code.code;
    }
  }

  /* ---- 2. Commission service en ligne, payée par le CLIENT ----
     5 % (platformPct) de (panier + livraison de base) en livraison,
     5 % du panier à emporter. Répartition intelligente :
     • une part (platformInDeliveryPct) est FONDUE dans la livraison
       affichée, mais PLAFONNÉE à +1,00 € → le client ne voit jamais
       une livraison délirante (max 3,99 + 1,00 = 4,99 €) ;
     • le reste en « frais de service en ligne ».
     Le restaurant garde 100 % du panier ET 100 % de sa livraison
     fixe (l'essence). */
  const pctComm = Math.max(0, Number(menu.config.platformPct || 0));
  const commissionBasis = round2(subtotal - discount + feeBase);
  const commission = round2((commissionBasis * pctComm) / 100);
  const sharePct = Math.min(100, Math.max(0, Number(menu.config.platformInDeliveryPct ?? 40)));
  const inDelivery =
    mode === 'delivery' ? Math.min(1, round2((commission * sharePct) / 100)) : 0; // plafond +1,00 €
  /* PAS de plafond sur les frais de service : ils suivent le prix de
     la commande. C'est ce qui garantit que les frais Stripe (1,5 % du
     total) sont TOUJOURS couverts par ce que le client paie en plus
     (5 %) — sur n'importe quelle taille de commande, ni la plateforme
     ni le restaurant ne peuvent être mis à contribution. */
  const serviceFee = round2(Math.max(0, commission - inDelivery));
  const fee = round2(feeBase + inDelivery); // frais de livraison AFFICHÉS au client
  const clientFees = round2(inDelivery + serviceFee); // ce que le client paie en plus pour la plateforme

  const total = round2(Math.max(0.5, subtotal - discount + fee + serviceFee)); // Stripe : minimum 0,50 €

  /* Numérotation par service (déjeuner / dîner) : le compteur repart à 1
     à chaque service. docId reste unique (base36) pour Firestore, seul
     le numéro affiché suit le service. */
  const prefix = orderPrefix(location.id);
  const docId = prefix + Date.now().toString(36).toUpperCase().slice(-6);
  const db = await getAdminDb();
  let serviceNum = 1;
  if (db) {
    const start = serviceStart();
    const snap = await db.collection(ORDERS_COLLECTION).orderBy('createdAt', 'desc').limit(200).get();
    serviceNum =
      snap.docs.filter((d) => {
        const o = d.data() as Partial<Order>;
        /* Seules les commandes PAYÉES comptent dans la numérotation :
           un panier abandonné ne crée pas de trou dans la série. */
        return (
          o.paid === true &&
          (!o.locationId || o.locationId === location.id) &&
          typeof o.createdAt === 'number' &&
          o.createdAt >= start
        );
      }).length + 1;
  }
  const num = `${prefix}${serviceNum}`;

  /* Compte connecté qui encaisse : le restaurant qui vend */
  const acct = stripeAccountFor(location.id);

  /* ---- 3. Session Stripe Checkout ---- */
  const origin = originOf(req);
  const lineItems: Record<string, unknown>[] = items.map((it) => ({
    quantity: it.qty,
    price_data: {
      currency: 'eur',
      unit_amount: euro(it.price),
      product_data: {
        name: it.name,
        ...(it.note ? { description: `Avec ${it.note}` } : {}),
        ...( /^https?:\/\//.test(menu.products.find((p) => p.id === it.id)?.img || '')
          ? { images: [menu.products.find((p) => p.id === it.id)!.img] }
          : {} ),
      },
    },
  }));
  if (fee > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: 'eur',
        unit_amount: euro(fee),
        product_data: { name: 'Frais de livraison' },
      },
    });
  }
  if (serviceFee > 0) {
    lineItems.push({
      quantity: 1,
      price_data: {
        currency: 'eur',
        unit_amount: euro(serviceFee),
        product_data: { name: 'Frais de service en ligne' },
      },
    });
  }

  try {
    const acct = await stripeAccountFor(location.id);
    let couponId: string | undefined;
    if (discount > 0) {
      const coupon = await stripe.coupons.create(
        { amount_off: euro(discount), currency: 'eur', duration: 'once', name: `Code promo ${appliedCode}` },
        acct ? { stripeAccount: acct } : undefined
      );
      couponId = coupon.id;
    }

    const appFee = platformFeeCents(euro(total), acct, euro(clientFees));
    /* CHARGE DE DESTINATION (montage officiel Stripe Connect) :
       la session vit sur le compte plateforme, l'argent part
       directement sur le compte du resto (transfer_data.destination),
       et la commission reste sur la plateforme (application_fee_amount).
       Les deux se placent DANS payment_intent_data. */
    const sessionParams = {
      mode: 'payment',
      locale: 'fr',
      line_items: lineItems as never,
      ...(couponId ? { discounts: [{ coupon: couponId }] } : {}),
      ...(acct
        ? {
            payment_intent_data: {
              transfer_data: { destination: acct },
              ...(appFee ? { application_fee_amount: appFee } : {}),
            },
          }
        : {}),
      success_url: `${origin}/commander?paid=1&location=${location.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/commander?canceled=1`,
      /* ref = docId Firestore : c'est LUI que le webhook utilise pour
         marquer la commande payée (num n'est que le numéro affiché). */
      metadata: { num, phone, mode, locationId: location.id, ref: docId },
    };
    /* Le client DOIT toujours pouvoir payer : si Stripe refuse la
       commission, on retente SANS commission (destination conservée). */
    let session;
    try {
      session = await stripe.checkout.sessions.create(sessionParams);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (appFee && msg.includes('application_fee_amount')) {
        console.warn('[checkout] commission refusée par Stripe — paiement SANS commission cette fois');
        const retry = { ...(sessionParams as Record<string, unknown>) };
        const pid = (retry.payment_intent_data || {}) as Record<string, unknown>;
        delete pid.application_fee_amount;
        session = await stripe.checkout.sessions.create(retry as never);
      } else {
        throw e;
      }
    }

    /* ---- 4. Commande enregistrée (Firestore si configuré) ---- */
    const order: Omit<Order, 'id'> = {
      num,
      createdAt: Date.now(),
      locationId: location.id,
      mode,
      payment: 'card',
      paid: false, // confirmé par le webhook Stripe
      status: 'nouvelle',
      items,
      subtotal,
      discount,
      fee,
      ...(serviceFee > 0 ? { serviceFee } : {}),
      total,
      ...(appliedCode ? { promoCode: appliedCode } : {}),
      customer: {
        name: custName,
        phone,
        email,
        address: mode === 'delivery' ? body.customer?.address?.trim() : undefined,
        ...(mode === 'delivery'
          ? {
              building: body.customer?.building?.trim() || undefined,
              door: body.customer?.door?.trim() || undefined,
              accessCode: body.customer?.accessCode?.trim() || undefined,
              intercom: body.customer?.intercom?.trim() || undefined,
              floor: body.customer?.floor?.trim() || undefined,
            }
          : {}),
        note: body.customer?.note?.trim() || undefined,
      },
      stripeSessionId: session.id,
    };
    if (db) {
      await db.collection(ORDERS_COLLECTION).doc(docId).set(order);
    }

    return NextResponse.json({ url: session.url, num });
  } catch (e) {
    console.error('[checkout] Stripe :', e);
    const message = e instanceof Error && e.message.includes('api key')
      ? 'Clé Stripe invalide (STRIPE_SECRET_KEY)'
      : 'Le paiement est momentanément indisponible, réessayez.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

/** Vérification après retour de Stripe : ?session_id=… */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const sessionId = params.get('session_id');
  if (!sessionId) return NextResponse.json({ error: 'session_id manquant' }, { status: 400 });
  const stripe = await getStripe();
  if (!stripe) return NextResponse.json({ error: 'stripe_not_configured' }, { status: 503 });
  try {
    /* Charges de destination : la session vit sur le compte plateforme. */
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    return NextResponse.json({
      paid: session.payment_status === 'paid',
      num: session.metadata?.num || null,
      total: session.amount_total != null ? session.amount_total / 100 : null,
    });
  } catch (e) {
    console.error('[checkout] GET :', e);
    return NextResponse.json({ error: 'Session introuvable' }, { status: 404 });
  }
}
