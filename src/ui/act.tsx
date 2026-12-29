import Link from 'next/link';
import type { ReactNode } from 'react';
import './act.css';

type Props = { children: ReactNode; href?: string; onClick?: () => void; type?: 'button' | 'submit'; disabled?: boolean; /** it is doing something right now */ busy?: boolean; /** gold: something the AI does or gets */ gold?: boolean; wide?: boolean };
/** The one button of the site: solid marble with sharp corners. While it works a line of gold runs along its lower edge. */
export const Act = ({ children, href, onClick, type = 'button', disabled, busy, gold, wide }: Props) => { const look = { className: 'act', 'data-busy': busy ? '1' : undefined, 'data-gold': gold ? '1' : undefined, 'data-wide': wide ? '1' : undefined }; return href ? <Link {...look} href={href}>{children}</Link> : <button {...look} type={type} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}>{children}</button>; };
