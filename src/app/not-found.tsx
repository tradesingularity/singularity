import { Act } from '@/ui/act';
import { Falls } from '@/ui/petals';
import './lost.css';
export const metadata = { title: 'Page not found' };
export default function Lost() { return <main className="gone"><Falls /><h1>This page doesn’t exist</h1><p>The address is wrong, or the page is gone.</p><Act href="/">Back to the start</Act></main>; }
