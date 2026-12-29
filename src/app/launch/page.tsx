import { Suspense } from 'react';
import { LaunchView } from '@/ui/launch-view';
import { Foot } from '@/ui/shell';
export const metadata = { title: 'Launch', description: 'Name it, choose when the AI takes over, give it a mission.' };
export default function Page() { return <><main><Suspense><LaunchView /></Suspense></main><Foot /></>; }
