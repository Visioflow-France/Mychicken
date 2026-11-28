'use client';

import { useState } from 'react';
import Reveal from './Reveal';
import SmartImg from './SmartImg';
import Icon from './Icon';
import AddOptions from './AddOptions';
import { useMenu } from '@/lib/menu-store';
import { useLocationCtx } from '@/lib/location-store';
import { fmt, productState, type Product } from '@/lib/data';

export default function ProductCard({ p }: { p: Product }) {
  const { effective } = useMenu();
  const { locationId } = useLocationCtx();
  /* Bouton « Ajouter » sur lequel la bulle d'options vient s'ancrer */
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);

  const price = effective(p);
  /* Épuisé/mis en avant : propre au restaurant consulté. */
  const soldOut = !productState(p, locationId).available;

  /* Le halo doré de la carte suit le pointeur (variables --mx/--my) */
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

  /* « Ajouter » ouvre la bulle de propositions (accompagnement,
     sauce, boisson, pièce en plus) ancrée sur le bouton cliqué. */
  const onAdd = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!soldOut) setAnchor(e.currentTarget);
  };

  const flag = soldOut ? 'Épuisé' : price.promo ? 'Promo' : null;

  return (
    <>
      <Reveal as="article" className={`p-card${soldOut ? ' sold-out' : ''}`} onPointerMove={onMove}>
        <div className="p-visual">
          <SmartImg src={p.img} alt={p.name} loading="lazy" />
          {flag && <span className={`p-flag${price.promo && !soldOut ? ' promo' : ''}`}>{flag}</span>}
        </div>
        <div className="p-body">
          <h3 className="p-name">{p.name}</h3>
          <p className="p-desc">{p.desc}</p>
          <div className="p-foot">
            <span className="p-price">
              {price.oldPrice != null && <s className="p-old-price">{fmt(price.oldPrice)}</s>}
              {p.sizes && p.sizes.length > 0
                ? `dès ${fmt(Math.min(...p.sizes.map((s) => s.price)))}`
                : fmt(price.price)}
            </span>
            <button
              className={`p-add${soldOut ? ' disabled' : ''}`}
              onClick={onAdd}
              disabled={soldOut}
            >
              {soldOut ? 'Bientôt' : 'Ajouter'}
              <Icon name={soldOut ? 'close' : 'plus'} size={13} strokeWidth={2.4} />
            </button>
          </div>
        </div>
      </Reveal>
      {/* Bulle rendue hors de la carte : .p-card porte un backdrop-filter
          qui deviendrait le bloc de contenance d'un enfant positionné
          en fixed et la coincerait à l'intérieur de la carte */}
      {anchor && <AddOptions product={p} anchor={anchor} onClose={() => setAnchor(null)} />}
    </>
  );
}
