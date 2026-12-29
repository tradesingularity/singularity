import type { Metadata } from 'next';
import { CoinView } from '@/ui/coin-view';
import { Foot } from '@/ui/shell';
type P = { params: Promise<{ id: string }> };
export const metadata: Metadata = { title: 'A coin' };
export default async function Page({ params }: P) { return <><main><CoinView id={decodeURIComponent((await params).id)} /></main><Foot /></>; }
