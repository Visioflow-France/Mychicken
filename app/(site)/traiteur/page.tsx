import type { Metadata } from 'next';
import CateringForm from '@/components/CateringForm';

export const metadata: Metadata = {
  alternates: { canonical: '/traiteur' },
  title: 'Traiteur — Baptêmes, mariages & grandes occasions',
  description:
    'My CHICKEN traiteur : poulets marinés 24h, buckets, wings et formules généreuses pour vos baptêmes, mariages et événements. Demandez votre devis, le restaurant vous rappelle.',
};

export default function TraiteurPage() {
  return <CateringForm />;
}
