'use client';

/* ================================================================
   RESTAURANT — fiche de L'ÉTABLISSEMENT affiché uniquement.
   Horaires, téléphone, frais/minimum de livraison, zones CP et
   ouvert/fermé. L'autre restaurant se règle depuis SON dashboard
   (sous-domaine dédié) — sa fiche est republiée à l'identique,
   jamais modifiable d'ici. La carte est commune (onglets Carte /
   Catégories / Promos).
   ================================================================ */

import { useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { useToast } from '@/lib/toast';
import { publishLocations } from '@/lib/admin-client';
import { useLocationCtx } from '@/lib/location-store';
import type { RestaurantLocation } from '@/lib/data';

const num = (v: string) => Math.round(Number(v.replace(',', '.')) * 100) / 100;

/* « 77230, 77410 ; 77270 » → ['77230','77410','77270']. Tolère tout
   séparateur (virgule, espace, point-virgule), ignore lettres et doublons.
   Le texte saisi reste brut dans le champ (zoneText) : la virgule tapée
   ne doit jamais être « mangée » par le parsing. */
const parseZones = (text: string): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of text.split(/[,;\s]+/)) {
    const z = tok.replace(/\D/g, '');
    if (!z || seen.has(z)) continue;
    seen.add(z);
    out.push(z);
  }
  return out;
};

export default function LocationsTab({ locationId }: { locationId: string }) {
  const toast = useToast();
  const { locations: live } = useLocationCtx();
  const [draft, setDraft] = useState<RestaurantLocation[]>(live);
  /* Texte brut du champ zones — c'est LUI qu'affiche l'input ; le
     tableau deliveryZones en est dérivé au parsing. */
  const [zoneText, setZoneText] = useState<Record<string, string>>(() =>
    Object.fromEntries(live.map((l) => [l.id, l.deliveryZones.join(', ')]))
  );
  const [publishing, setPublishing] = useState(false);

  /* Le brouillon suit les fiches live tant qu'il n'y a pas de modifications */
  useEffect(() => {
    setDraft((d) => {
      if (JSON.stringify(d) === JSON.stringify(live)) {
        setZoneText(Object.fromEntries(live.map((l) => [l.id, l.deliveryZones.join(', ')])));
        return live;
      }
      return d;
    });
  }, [live]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(live), [draft, live]);

  const mutate = (id: string, patch: Partial<RestaurantLocation>) =>
    setDraft((d) => d.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  const publish = async () => {
    setPublishing(true);
    try {
      await publishLocations(draft);
      toast('Fiche du restaurant publiée !');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Publication impossible');
    } finally {
      setPublishing(false);
    }
  };

  const l = draft.find((x) => x.id === locationId);

  return (
    <div className="admin-stack">
      <p className="ap-help">
        Cette fiche alimente la popup de choix, le footer, la page contact et les frais de livraison de votre
        restaurant. La carte est commune aux deux établissements.
      </p>

      {l && (
        <section className="admin-panel" key={l.id}>
          <h3 className="ap-title">
            <Icon name="pin" size={16} /> My Chicken {l.city}
          </h3>

          <label className="switch big">
            <input type="checkbox" checked={l.open} onChange={(e) => mutate(l.id, { open: e.target.checked })} />
            <span />
            {l.open ? 'OUVERT aux commandes' : 'FERMÉ aux commandes'}
          </label>

          <div className="form-grid">
            <div className="f-group">
              <label>Adresse</label>
              <input type="text" value={l.address} onChange={(e) => mutate(l.id, { address: e.target.value })} />
            </div>
            <div className="f-group">
              <label>Code postal</label>
              <input type="text" value={l.postal} maxLength={5} onChange={(e) => mutate(l.id, { postal: e.target.value.replace(/\D/g, '') })} />
            </div>
            <div className="f-group">
              <label>Ville</label>
              <input type="text" value={l.city} onChange={(e) => mutate(l.id, { city: e.target.value })} />
            </div>
            <div className="f-group">
              <label>Téléphone</label>
              <input type="tel" value={l.phone} onChange={(e) => mutate(l.id, { phone: e.target.value })} />
            </div>
            <div className="f-group">
              <label>Horaires</label>
              <input type="text" value={l.hours} onChange={(e) => mutate(l.id, { hours: e.target.value })} />
            </div>
            <div className="f-group">
              <label>Frais de livraison (€)</label>
              <input type="number" step="0.10" min="0" value={l.deliveryFee} onChange={(e) => mutate(l.id, { deliveryFee: num(e.target.value) })} />
            </div>
            <div className="f-group">
              <label>Livraison à partir de (€)</label>
              <input type="number" step="1" min="0" value={l.minDelivery} onChange={(e) => mutate(l.id, { minDelivery: num(e.target.value) })} />
            </div>
            <div className="f-group">
              <label>Zones livrées (codes postaux, séparés par des virgules)</label>
              <input
                type="text"
                inputMode="numeric"
                value={zoneText[l.id] ?? ''}
                onChange={(e) => {
                  const text = e.target.value;
                  setZoneText((z) => ({ ...z, [l.id]: text }));
                  mutate(l.id, { deliveryZones: parseZones(text) });
                }}
              />
            </div>
          </div>
        </section>
      )}

      {dirty && (
        <div className="admin-publish-bar">
          <span>
            <b>Modifications non publiées</b> — la fiche en ligne est inchangée pour l'instant.
          </span>
          <div className="apb-actions">
            <button
              className="btn btn-ghost"
              onClick={() => {
                setDraft(live);
                setZoneText(Object.fromEntries(live.map((x) => [x.id, x.deliveryZones.join(', ')])));
              }}
              disabled={publishing}
            >
              Annuler
            </button>
            <button className="btn btn-solid" onClick={publish} disabled={publishing}>
              {publishing ? 'Publication…' : 'Publier en direct'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
