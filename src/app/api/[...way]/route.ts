import { theOpen } from '../../../../server/src/open/main.ts';

/** a launch is three transactions, one after the other, and Solana needs some seconds for each */
export const maxDuration = 120;
export const dynamic = 'force-dynamic';
type Way = { params: Promise<{ way: string[] }> };
const answer = async (req: Request, { params }: Way) => theOpen().answer(req, (await params).way, req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '?');
export { answer as GET, answer as POST };
