import type { Metadata } from 'next';
import CartSection from '@/components/CartSection';

export const metadata: Metadata = {
  alternates: { canonical: '/commander' },
  title: 'Commander en ligne — Livraison dès 25 € ou à emporter',
  description:
    'Commandez chez My CHICKEN : à emporter ou livré dès 25 € à Persan et les communes alentour.',
};

export default function CommanderPage() {
  return <CartSection />;
}
