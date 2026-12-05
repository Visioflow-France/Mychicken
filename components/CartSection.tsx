'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import SmartImg from './SmartImg';
import Icon, { type IconName } from './Icon';
import { useCart } from '@/lib/cart';
import { useToast } from '@/lib/toast';
import { useMenu } from '@/lib/menu-store';
import { useLocationCtx } from '@/lib/location-store';
import { fmt, isOpenNow } from '@/lib/data';

const MODES = (minDelivery: number): { value: string; label: string; icon: IconName }[] => [
  { value: 'takeaway', label: 'À emporter', icon: 'bag' },
  { value: 'delivery', label: `Livraison (dès ${minDelivery}\u00a0€)`, icon: 'scooter' },
];

type SuccessState = { num: string; paid: boolean; total?: number | null };

export default function CartSection() {
  const { cart, count, total, setQty, remove, clear } = useCart();
  const { menu, source, priceOf, findCode } = useMenu();
  const { current, locationId, openGate, entryMode } = useLocationCtx();
  const toast = useToast();
  const [mode, setMode] = useState<'takeaway' | 'delivery'>(entryMode || 'takeaway');
  /* Le choix d'entrée arrive un rendu plus tard (localStorage) : on
     resynchronise le mode du paiement dès qu'il est connu. */
  useEffect(() => {
    if (entryMode) setMode(entryMode);
  }, [entryMode]);
  const [orderNum, setOrderNum] = useState<SuccessState | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const addrStreetRef = useRef<HTMLInputElement>(null);
  const addrCityRef = useRef<HTMLInputElement>(null);
  const addrCpRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const detailRefs = useRef<Record<string, HTMLInputElement | null>>({});

  /* Une nouvelle commande efface l'écran de confirmation précédent */
  useEffect(() => {
    if (orderNum && count > 0) setOrderNum(null);
  }, [count, orderNum]);

  /* Retour de Stripe : ?paid=1&session_id=… ou ?canceled=1 */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id');
    if (params.get('canceled')) {
      toast('Paiement annulé — votre panier est intact');
      window.history.replaceState({}, '', '/commander');
      return;
    }
    if (!params.get('paid') || !sessionId) return;
    window.history.replaceState({}, '', '/commander');
    (async () => {
      try {
        const res = await fetch(`/api/checkout?session_id=${encodeURIComponent(sessionId)}&location=${current.id}`);
        const data = (await res.json()) as { paid?: boolean; num?: string | null; total?: number | null };
        setOrderNum({ num: data.num || 'MC', paid: Boolean(data.paid), total: data.total });
        clear();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        toast(`Impossible de vérifier le paiement — contactez-nous au ${current.phone}`);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Fermé = hors horaires d'ouverture (11h30–21h30, pause vendredi
     13h–14h30) ou coupe-circuit manuel du dashboard. Vérifié chaque
     minute : à 21h30 pile, le bouton se bloque tout seul. */
  const [nowTick, setNowTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNowTick((v) => v + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const closed = useMemo(() => !isOpenNow(current), [current, nowTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const sub = total;
  const promo = appliedCode ? findCode(appliedCode) : undefined;
  const codeValid = Boolean(promo) && sub >= (promo?.minTotal || 0);
  const discount = !codeValid
    ? 0
    : promo!.type === 'percent'
      ? Math.round(sub * promo!.value) / 100
      : Math.min(promo!.value, sub);
  const discounted = Math.round((sub - discount) * 100) / 100;
  /* Commission service en ligne (payée par le client) : 5 % de
     (panier + livraison de base), une part fondue dans la livraison
     affichée (plafonnée à +1 €), le reste en « frais de service ».
     Le restaurant garde panier + livraison fixe. */
  const feeBase = mode === 'delivery' ? current.deliveryFee : 0;
  const pctComm = Math.max(0, menu.config.platformPct || 0);
  const commission = Math.round((discounted + feeBase) * pctComm) / 100;
  const sharePct = Math.min(100, Math.max(0, menu.config.platformInDeliveryPct ?? 40));
  const inDelivery = mode === 'delivery' ? Math.min(1, Math.round(commission * sharePct) / 100) : 0;
  const serviceFee = Math.round(Math.max(0, commission - inDelivery) * 100) / 100;
  const fee = Math.round((feeBase + inDelivery) * 100) / 100;
  const lacks = current.minDelivery - discounted;
  const deliveryBlocked = mode === 'delivery' && lacks > 0;

  const applyCode = () => {
    const wanted = codeInput.trim().toUpperCase();
    if (!wanted) return;
    if (!findCode(wanted)) {
      toast('Ce code promo n\'est pas (ou plus) valide');
      return;
    }
    setAppliedCode(wanted);
    toast(`Code ${wanted} appliqué !`);
  };

  const customerData = useCallback(():
    | { ok: false; error: string }
    | {
        ok: true;
        value: {
          name?: string;
          phone: string;
          email?: string;
          address?: string;
          building?: string;
          door?: string;
          accessCode?: string;
          intercom?: string;
          floor?: string;
          note?: string;
        };
      } => {
    const phone = phoneRef.current?.value.trim() ?? '';
    if (phone.replace(/\D/g, '').length < 9) {
      phoneRef.current?.focus();
      return { ok: false, error: "Merci d'indiquer un téléphone valide" };
    }
    const name = nameRef.current?.value.trim() ?? '';
    if (name.length < 3) {
      nameRef.current?.focus();
      return { ok: false, error: 'Merci d’indiquer votre nom et prénom' };
    }
    const email = emailRef.current?.value.trim() ?? '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      emailRef.current?.focus();
      return { ok: false, error: 'Merci d’indiquer un e-mail valide (confirmation de commande)' };
    }
    let address: string | undefined;
    if (mode === 'delivery') {
      const street = addrStreetRef.current?.value.trim() ?? '';
      const city = addrCityRef.current?.value.trim() ?? '';
      const cp = addrCpRef.current?.value.replace(/\D/g, '') ?? '';
      if (street.length < 4) {
        addrStreetRef.current?.focus();
        return { ok: false, error: "Merci d'indiquer votre adresse de livraison" };
      }
      if (!/^\d{5}$/.test(cp)) {
        addrCpRef.current?.focus();
        return { ok: false, error: 'Code postal de livraison invalide (5 chiffres)' };
      }
      if (!current.deliveryZones.includes(cp)) {
        addrCpRef.current?.focus();
        return {
          ok: false,
          error: `Livraison non couverte à ce code postal — My Chicken ${current.city} livre : ${current.deliveryZones.join(', ')}`,
        };
      }
      if (city.length < 2) {
        addrCityRef.current?.focus();
        return { ok: false, error: 'Merci d’indiquer votre ville' };
      }
      address = `${street}, ${cp} ${city}`;
    }
    const detail = (k: string) => detailRefs.current[k]?.value.trim() || undefined;
    return {
      ok: true,
      value: {
        name,
        phone,
        email,
        address,
        ...(mode === 'delivery'
          ? {
              building: detail('building'),
              door: detail('door'),
              accessCode: detail('accessCode'),
              intercom: detail('intercom'),
              floor: detail('floor'),
            }
          : {}),
        note: noteRef.current?.value.trim() || undefined,
      },
    };
  }, [mode, current]);

  const cartPayload = () =>
    cart.map((l) => ({ id: l.id, qty: l.qty, note: l.note, ...(l.sizeId ? { sizeId: l.sizeId } : {}) }));

  const finishOrder = async () => {
    const cust = customerData();
    if (!cust.ok) {
      toast(cust.error);
      return;
    }
    if (deliveryBlocked) {
      toast(`Ajoutez encore ${fmt(lacks)} pour la livraison`);
      return;
    }
    setPaying(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: cartPayload(), mode, promoCode: appliedCode || undefined, customer: cust.value, locationId }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (res.status === 503 || data.error === 'stripe_not_configured') {
        toast('Paiement en ligne momentanément indisponible — réessayez dans un instant');
        return;
      }
      if (!res.ok || !data.url) throw new Error(data.error || 'Paiement indisponible');
      window.location.href = data.url; // → page Stripe Checkout sécurisée
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Paiement indisponible, réessayez');
    } finally {
      setPaying(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (count === 0 || paying) return;
    if (closed) {
      toast('Le restaurant est fermé — commandes possibles de 11h30 à 21h30.');
      return;
    }
    finishOrder();
  };

  const showSuccess = orderNum !== null;
  const showEmpty = !showSuccess && count === 0;
  const showCheckout = !showSuccess && count > 0;

  return (
    <>
      <div className="section after-nav">
        <div className="container">
        {showEmpty && (
          <div className="empty-state" id="emptyCart">
            <span className="ring">
              <SmartImg
                src="https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=800&q=75"
                alt="Poulet croustillant qui n'attend que vous"
                loading="lazy"
              />
            </span>
            <h2>Votre panier est vide</h2>
            <p>Le poulet mijoté n&apos;attend que vous — jetez un œil à nos best-sellers&nbsp;!</p>
            <Link href="/la-carte" className="btn btn-solid">
              Voir la carte
            </Link>
          </div>
        )}

        {showCheckout && (
          <div className="checkout-layout" id="checkoutWrap">
            <div>
              <h3 className="c-sub">Votre commande</h3>
              <button
                className="clear-cart"
                type="button"
                onClick={() => {
                  clear();
                  setAppliedCode(null);
                  toast('Panier vidé');
                }}
              >
                <Icon name="trash" size={13} /> Vider le panier
              </button>
              <div id="cartItems">
                {cart.map((line, i) => {
                  const p = menu.products.find((x) => x.id === line.id);
                  if (!p) return null;
                  /* Produit à tailles (Tasty M/L/XL) : prix de la taille choisie */
                  const size = line.sizeId ? p.sizes?.find((s) => s.id === line.sizeId) : undefined;
                  const lp = size ? { price: size.price, oldPrice: null } : priceOf(line.id);
                  return (
                    <div className="cart-item" key={`${line.id}-${line.note || ''}-${i}`}>
                      <span className="ci-thumb">
                        <SmartImg src={p.img} alt={p.name} loading="lazy" sizes="120px" />
                      </span>
                      <div>
                        <p className="ci-name">{size ? `${p.name} ${size.label}` : p.name}</p>
                        {line.note && <p className="ci-note">avec {line.note}</p>}
                        <p className="ci-unit">
                          {lp.oldPrice != null && <s className="p-old-price">{fmt(lp.oldPrice)} </s>}
                          {fmt(lp.price)} / unité
                        </p>
                        <div className="ci-controls">
                          <button
                            className="qty-btn"
                            onClick={() => setQty(i, -1)}
                            aria-label={`Retirer un ${p.name}`}
                          >
                            <Icon name="minus" size={13} strokeWidth={2.4} />
                          </button>
                          <span className="qty-value">{line.qty}</span>
                          <button
                            className="qty-btn"
                            onClick={() => setQty(i, 1)}
                            aria-label={`Ajouter un ${p.name}`}
                          >
                            <Icon name="plus" size={13} strokeWidth={2.4} />
                          </button>
                        </div>
                      </div>
                      <div className="ci-side">
                        <span className="ci-price">{fmt(lp.price * line.qty)}</span>
                        <button
                          className="ci-remove"
                          onClick={() => remove(i)}
                          aria-label={`Supprimer ${p.name}`}
                        >
                          <Icon name="close" size={15} strokeWidth={2.2} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <aside>
              <h3 className="c-sub">Récapitulatif</h3>
              <div className="summary">
                <div className="sum-row">
                  <span>Sous-total</span>
                  <span id="sumSubtotal">{fmt(sub)}</span>
                </div>
                {appliedCode && codeValid && discount > 0 && (
                  <div className="sum-row promo-row">
                    <span>Code {appliedCode}</span>
                    <span>−{fmt(discount)}</span>
                  </div>
                )}
                {mode === 'delivery' && (
                  <div className="sum-row" id="sumFeeRow">
                    <span>Frais de livraison</span>
                    <span id="sumFee">{fmt(fee)}</span>
                  </div>
                )}
                {serviceFee > 0 && (
                  <div className="sum-row">
                    <span>Frais de service en ligne</span>
                    <span>{fmt(serviceFee)}</span>
                  </div>
                )}
                <div className="sum-row total">
                  <span>Total</span>
                  <span id="sumTotal">{fmt(discounted + fee + serviceFee)}</span>
                </div>

                {/* Code promo */}
                <div className="promo-code-row">
                  {appliedCode ? (
                    <div className="promo-applied">
                      <span>
                        <Icon name="check" size={13} strokeWidth={2.4} /> Code <b>{appliedCode}</b>
                        {!codeValid && ` — dès ${fmt(promo?.minTotal || 0)} d'achat`}
                      </span>
                      <button type="button" onClick={() => setAppliedCode(null)} aria-label="Retirer le code promo">
                        <Icon name="close" size={14} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={codeInput}
                        onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                        placeholder="CODE PROMO"
                        aria-label="Code promo"
                      />
                      <button type="button" className="btn btn-ghost" onClick={applyCode}>
                        Appliquer
                      </button>
                    </>
                  )}
                </div>

                {mode === 'delivery' && (
                  <div className="delivery-progress">
                    <div className="dp-head">
                      <span>
                        {deliveryBlocked
                          ? `Encore ${fmt(lacks)} pour la livraison`
                          : 'Objectif livraison atteint'}
                      </span>
                      <b>
                        {Math.min(Math.round((discounted / current.minDelivery) * 100), 100)}%
                      </b>
                    </div>
                    <div
                      className="dp-track"
                      role="progressbar"
                      aria-label={`Progression vers le minimum de ${fmt(current.minDelivery)} pour la livraison`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(Math.round((discounted / current.minDelivery) * 100), 100)}
                    >
                      <div
                        className={`dp-fill${deliveryBlocked ? '' : ' done'}`}
                        style={{ width: `${Math.min((discounted / current.minDelivery) * 100, 100)}%` }}
                      />
                    </div>
                    {!deliveryBlocked && (
                      <p className="dp-done">
                        <Icon name="check" size={13} strokeWidth={2.4} /> Livraison débloquée —
                        on arrive chez vous&nbsp;!
                      </p>
                    )}
                  </div>
                )}
                <p className={`sum-note${mode === 'delivery' && deliveryBlocked ? ' warn' : ''}`} id="sumNote">
                  {mode === 'delivery'
                    ? deliveryBlocked
                      ? `Livraison possible à partir de ${fmt(current.minDelivery)} d'achat.`
                      : <span className="note-ico"><Icon name="scooter" size={14} /> Livraison par My Chicken {current.city} — {current.postal} et alentour.</span>
                    : ''}
                </p>
              </div>

              <form className="order-form panel" ref={formRef} onSubmit={submit} style={{ padding: '1.9rem' }}>
                {closed && (
                  <p className="sum-note warn" style={{ marginBottom: '1rem' }}>
                    ⏰ Le restaurant est actuellement fermé — les commandes sont possibles tous les jours de 11h30 à 21h30. Votre panier est conservé, revenez à l'ouverture !
                  </p>
                )}
                <div className="order-location">
                  <Icon name="pin" size={15} />
                  <span>
                    Commande préparée par <b>My Chicken {current.city}</b> — {current.address}
                  </span>
                  <button type="button" className="ol-change" onClick={openGate}>
                    Changer
                  </button>
                </div>
                {/* Mode figé par le parcours d'entrée (livraison / à emporter
                    choisis au départ) — modifiable uniquement en changeant de
                    restaurant via le bandeau. Si pas de choix initial, on demande. */}
                {entryMode ? (
                  <fieldset>
                    <legend>Mode</legend>
                    <div className="radio-opt">
                      <Icon name={mode === 'delivery' ? 'scooter' : 'bag'} size={17} />
                      <span>
                        {mode === 'delivery'
                          ? `Livraison par My Chicken ${current.city}`
                          : 'À emporter — retrait au comptoir'}
                      </span>
                    </div>
                  </fieldset>
                ) : (
                  <fieldset>
                    <legend>Mode</legend>
                    {MODES(current.minDelivery).map((m) => (
                      <label className="radio-opt" key={m.value}>
                        <input
                          type="radio"
                          name="mode"
                          value={m.value}
                          checked={mode === m.value}
                          onChange={() => setMode(m.value as 'takeaway' | 'delivery')}
                        />
                        <Icon name={m.icon} size={17} />
                        {m.label}
                      </label>
                    ))}
                  </fieldset>
                )}

                <fieldset>
                  <legend>Paiement</legend>
                  <div className="radio-opt">
                    <Icon name="lock" size={17} />
                    <span>
                      Carte bancaire — en ligne
                      <em className="pay-hint">Paiement sécurisé immédiat par Stripe</em>
                    </span>
                  </div>
                </fieldset>

                <div className="form-row">
                  <div className="f-group">
                    <label htmlFor="dEmail">E-mail *</label>
                    <input ref={emailRef} id="dEmail" type="email" required placeholder="prenom.nom@mail.com" autoComplete="email" inputMode="email" />
                  </div>
                </div>

                {mode === 'delivery' && (
                  <div id="deliveryFields" className="delivery-fields">
                    <div className="f-group">
                      <label htmlFor="dAddr">Adresse de livraison *</label>
                      <input
                        ref={addrStreetRef}
                        id="dAddr"
                        type="text"
                        required
                        autoComplete="street-address"
                        placeholder={`12 rue des Écoles`}
                      />
                    </div>
                    <div className="form-row">
                      <div className="f-group">
                        <label htmlFor="dCp">Code postal *</label>
                        <input
                          ref={addrCpRef}
                          id="dCp"
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          required
                          autoComplete="postal-code"
                          placeholder={current.postal}
                        />
                      </div>
                      <div className="f-group">
                        <label htmlFor="dCity">Ville *</label>
                        <input ref={addrCityRef} id="dCity" type="text" required autoComplete="address-level2" placeholder={current.city} />
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-row">
                  <div className="f-group">
                    <label htmlFor="dName">Nom et prénom *</label>
                    <input ref={nameRef} id="dName" type="text" required placeholder="Prénom Nom" />
                  </div>
                  <div className="f-group">
                    <label htmlFor="dPhone">Téléphone *</label>
                    <input ref={phoneRef} id="dPhone" type="tel" placeholder="06.. .. .. .." required />
                  </div>
                </div>

                {mode === 'delivery' && (
                  <fieldset className="dl-details">
                    <legend>Compléments d&apos;adresse <span className="opt">(facultatif)</span></legend>
                    <div className="form-row">
                      <div className="f-group">
                        <label htmlFor="dBuilding">N° de bâtiment</label>
                        <input
                          id="dBuilding"
                          type="text"
                          ref={(el) => { detailRefs.current.building = el; }}
                          placeholder="Bât. B"
                        />
                      </div>
                      <div className="f-group">
                        <label htmlFor="dDoor">N° de porte / appartement</label>
                        <input
                          id="dDoor"
                          type="text"
                          ref={(el) => { detailRefs.current.door = el; }}
                          placeholder="Appt 12"
                        />
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="f-group">
                        <label htmlFor="dAccess">Code d&apos;accès</label>
                        <input
                          id="dAccess"
                          type="text"
                          ref={(el) => { detailRefs.current.accessCode = el; }}
                          placeholder="Ex. 4512A"
                        />
                      </div>
                      <div className="f-group">
                        <label htmlFor="dIntercom">Interphone</label>
                        <input
                          id="dIntercom"
                          type="text"
                          ref={(el) => { detailRefs.current.intercom = el; }}
                          placeholder="Nom sur l'interphone"
                        />
                      </div>
                    </div>
                    <div className="f-group">
                      <label htmlFor="dFloor">Étage</label>
                      <input
                        id="dFloor"
                        type="text"
                        ref={(el) => { detailRefs.current.floor = el; }}
                        placeholder="Ex. 3e étage gauche"
                      />
                    </div>
                  </fieldset>
                )}
                <div className="f-group">
                  <label htmlFor="dNote">
                    Instructions pour le restaurant{' '}
                    <span style={{ textTransform: 'none', letterSpacing: 0 }}>(facultatif — ex. sans piment, bien cuit…)</span>
                  </label>
                  <textarea
                    ref={noteRef}
                    id="dNote"
                    style={{ minHeight: '80px' }}
                    placeholder="Sans sauce algérienne, sonner à gauche…"
                  />
                </div>
                {mode === 'delivery' && deliveryBlocked && (
                  <p className="sum-note warn" id="deliveryMsg">
                    Ajoutez encore {fmt(lacks)} pour bénéficier de la livraison.
                  </p>
                )}
                <button
                  type="submit"
                  className="btn btn-solid btn-block"
                  id="submitBtn"
                  disabled={deliveryBlocked || paying || closed}
                  style={
                    deliveryBlocked || paying || closed
                      ? { opacity: 0.5, cursor: 'not-allowed' }
                      : { opacity: 1, cursor: 'pointer' }
                  }
                >
                  {paying ? 'Un instant…' : 'Payer en ligne'}
                </button>
                <p className="secure-note">
                  <Icon name="lock" size={13} />{' '}
                  Paiement sécurisé par Stripe — cb, Visa, Mastercard
                </p>
              </form>
            </aside>
          </div>
        )}

        {showSuccess && (
          <div className="order-success" id="orderSuccess">
            <div className="success-ring" aria-hidden="true">
              <svg viewBox="0 0 40 40">
                <path d="M10 21 L17 28 L30 13" />
              </svg>
            </div>
            <h2>Merci pour votre commande&nbsp;!</h2>
            <span className="order-num" id="orderNum">
              {orderNum.num}
            </span>
            {orderNum.paid ? (
              <p className="paid-badge">
                <Icon name="check" size={14} strokeWidth={2.6} /> Paiement de
                {orderNum.total != null ? ` ${fmt(orderNum.total)}` : ''} confirmé — c'est noté&nbsp;!
              </p>
            ) : (
              <p>Votre commande est enregistrée. À très vite chez My Chicken&nbsp;!</p>
            )}
            <p>
              {mode === 'delivery'
                ? 'Préparez votre appétit — on arrive chez vous.'
                : 'Votre commande sera prête à emporter — passez la chercher au comptoir.'}
            </p>
            <div className="os-actions">
              <Link href="/" className="btn btn-ghost">
                Retour à l&apos;accueil
              </Link>
              <Link href="/la-carte" className="btn btn-solid">
                Voir la carte
              </Link>
            </div>
          </div>
        )}
        </div>
      </div>
    </>
  );
}
