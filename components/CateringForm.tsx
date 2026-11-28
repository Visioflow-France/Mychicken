'use client';

import { useState } from 'react';
import Icon from '@/components/Icon';
import Reveal from '@/components/Reveal';
import { useToast } from '@/lib/toast';
import { useLocationCtx } from '@/lib/location-store';
import { CATERING_EVENTS } from '@/lib/data';

/* ================================================================
   Espace traiteur — demande de devis pour les grandes occasions
   (baptêmes, mariages, anniversaires, entreprises…).
   Pas de paiement en ligne : le client décrit son événement, la
   demande arrive dans le dashboard de SON restaurant (sous-domaine
   persan / saint-mard, ou restaurant choisi sur le domaine
   principal), et le restaurateur le rappelle pour convenir du devis.
   ================================================================ */

const todayISO = () => new Date().toISOString().slice(0, 10);

export default function CateringForm() {
  const toast = useToast();
  const { current, locked } = useLocationCtx();
  const [form, setForm] = useState({ name: '', phone: '', email: '', eventType: '', eventDate: '', guests: '', message: '', piege: '' });
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const telHref = `tel:+33${current.phone.replace(/\D/g, '').slice(1)}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    try {
      const res = await fetch('/api/traiteur', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          guests: Number(form.guests) || undefined,
          locationId: current.id,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; num?: string; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || 'Envoi impossible');
      setDone(json.num || 'OK');
      toast('Votre demande est partie ! Le restaurant vous rappelle très vite.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Envoi impossible, réessayez');
    } finally {
      setSending(false);
    }
  };

  if (done) {
    return (
      <div className="section after-nav">
        <div className="container">
          <Reveal className="panel" >
            <div style={{ textAlign: 'center', padding: '2rem 0' }}>
              <span className="al-mark" aria-hidden="true" style={{ display: 'inline-flex', width: 60, height: 60, alignItems: 'center', justifyContent: 'center', borderRadius: '50%', border: '1px solid rgba(232,197,120,.45)', color: 'var(--gold)', marginBottom: '1rem' }}>
                <Icon name="check" size={26} />
              </span>
              <h3>Demande envoyée&nbsp;! (réf. {done})</h3>
              <p className="c-sub" style={{ maxWidth: 480, margin: '0.8rem auto 1.4rem' }}>
                L&apos;équipe de <b>My Chicken {current.city}</b> a bien reçu votre demande de devis traiteur.
                Elle vous rappelle très rapidement au {form.phone}
                {locked ? '' : ' pour en discuter'} — et vous pouvez aussi l&apos;appeler directement&nbsp;:
              </p>
              <a href={telHref} className="btn">
                <Icon name="phone" size={16} /> Appeler le {current.phone}
              </a>
            </div>
          </Reveal>
        </div>
      </div>
    );
  }

  return (
    <div className="section after-nav">
      <div className="container">
        <Reveal className="panel">
          <h3>Traiteur — My Chicken {current.city}</h3>
          <p className="c-sub">
            Baptêmes, mariages, anniversaires, événements d&apos;entreprise… Nous préparons vos grandes occasions
            avec nos poulets marinés 24h et nos formules généreuses. Décrivez votre projet ci-dessous&nbsp;:
            le restaurant {locked ? '' : 'de votre choix '}vous rappelle pour convenir du devis (à emporter ou sur place,
            selon vos souhaits). <b>Aucun paiement en ligne</b> — on en discute ensemble d&apos;abord.
          </p>

          <form onSubmit={submit} style={{ maxWidth: 640 }}>
            <div className="form-grid">
              <div className="f-group">
                <label htmlFor="tr-name">Votre nom *</label>
                <input id="tr-name" required minLength={3} value={form.name} onChange={set('name')} placeholder="Nom et prénom" />
              </div>
              <div className="f-group">
                <label htmlFor="tr-phone">Téléphone *</label>
                <input id="tr-phone" required inputMode="tel" value={form.phone} onChange={set('phone')} placeholder="06 12 34 56 78" />
              </div>
            </div>
            <div className="f-group">
              <label htmlFor="tr-email">E-mail (facultatif)</label>
              <input id="tr-email" type="email" value={form.email} onChange={set('email')} placeholder="pour recevoir le devis par écrit" />
            </div>
            <div className="form-grid">
              <div className="f-group">
                <label htmlFor="tr-type">Type d&apos;événement *</label>
                <select id="tr-type" required value={form.eventType} onChange={set('eventType')}>
                  <option value="" disabled>Choisir…</option>
                  {CATERING_EVENTS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="f-group">
                <label htmlFor="tr-date">Date souhaitée</label>
                <input id="tr-date" type="date" min={todayISO()} value={form.eventDate} onChange={set('eventDate')} />
              </div>
            </div>
            <div className="f-group">
              <label htmlFor="tr-guests">Nombre de convives (approximatif)</label>
              <input id="tr-guests" type="number" min="5" max="2000" inputMode="numeric" value={form.guests} onChange={set('guests')} placeholder="ex. 40" />
            </div>
            <div className="f-group">
              <label htmlFor="tr-msg">Votre projet *</label>
              <textarea id="tr-msg" required minLength={10} rows={5} value={form.message} onChange={set('message')}
                placeholder="Ex. Baptême pour 50 personnes le 15 juin, plutôt des buckets et wings, avec desserts… Budget indicatif 400 €." />
            </div>

            {/* Pot de miel anti-robots : invisible pour les humains */}
            <input type="text" value={form.piege} onChange={set('piege')} tabIndex={-1} autoComplete="off"
              style={{ position: 'absolute', left: '-9999px', height: 0, width: 0, opacity: 0 }} aria-hidden="true" />

            <button className="btn" type="submit" disabled={sending}>
              {sending ? 'Envoi…' : <>Envoyer ma demande de devis <Icon name="arrowRight" size={15} /></>}
            </button>
          </form>
        </Reveal>
      </div>
    </div>
  );
}
