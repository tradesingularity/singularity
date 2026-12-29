import { preload } from 'react-dom';
import { Foot } from '@/ui/shell';
import { Front } from '@/ui/front';

export default function Page() {
  for (const f of ['gold', 'gold-form', 'marble', 'marble-form']) preload(`/art/${f}.webp`, { as: 'fetch', crossOrigin: 'anonymous' });
  return <><Front /><Foot /></>;
}
