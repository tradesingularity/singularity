/** The name filter: no insults, no real people, no companies, no links. No such list is ever complete. It is for the wish of a human, and for everything an AI writes. */
export const LINK = /https?:|www\.|:\/\/|[\p{L}\p{N}_-]\.\p{L}{2,}|[([{]\s*dot\s*[)\]}]|\bdot\s+(com|io|xyz|fun|gg|me|net|org|app|sol|ai)\b/iu, AT = /[@＠]/u;
/** An address, or anything long enough to be a part of one. */
export const ADDRESS = /[0-9A-Za-z]{25,}|\b0x[0-9a-f]{6,}|\b(?=[A-Za-z]*\d)(?=\w*[a-z])(?=\w*[A-Z])\w{12,}/u;

/** Whole words. */
const INSULTS = /\b(nigg\w*|nigr\w*|fag|fags|faggot\w*|retard\w*|kike\w*|spic|spics|chink\w*|gook\w*|tranny|trannies|wetback\w*|raghead\w*|cunt\w*|whore\w*|slut\w*|bitch\w*|bastard\w*|asshole\w*|dickhead\w*|motherfuck\w*|fuck\w*|rapist\w*|pedo\w*|paedo\w*|nazi\w*|scum|idiot\w*|moron\w*|kill yourself|kys)\b/u;
const PEOPLE = /\b(elon|musk|trump|melania|biden|obama|putin|zelensk\w*|netanyahu|hitler|epstein|zuckerberg|bezos|altman|vitalik|buterin|yakovenko|toly|saylor|kanye|kardashian|taylor swift|drake|ronaldo|messi|beyonce|rihanna|oprah|macron|modi|xi jinping|kim jong\w*|pope|gensler|sam bankman\w*|sbf|do kwon|mrbeast|jensen huang|bill gates|steve jobs|warren buffett|charlie kirk|maduro|erdogan|starmer|harris)\b/u;
const COMPANIES = /\b(openai|chatgpt|anthropic|google|gemini|microsoft|nvidia|tesla|spacex|xai|grok|facebook|instagram|whatsapp|tiktok|twitter|netflix|disney|pokemon|nintendo|coca[- ]?cola|pepsi|mcdonald'?s?|nike|adidas|starbucks|walmart|samsung|sony|paypal|visa|mastercard|stripe|robinhood|coinbase|binance|kraken|bybit|okx|tether|circle inc|blackrock|jp ?morgan|goldman sachs|raydium|jupiter exchange|pump ?fun|phantom wallet|phala|nous research|polymarket|kalshi)\b/u;
/** These stay what they are when somebody writes them in one word or puts dots in between. */
const HIDDEN = /nigger|faggot|elonmusk|donaldtrump|joebiden|vladimirputin|markzuckerberg|jeffbezos|samaltman|vitalikbuterin|taylorswift|billgates|openai|anthropic|microsoft|spacex|coinbase|binance|blackrock/;

const LOOKS: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', $: 's', '!': 'i' };
/** What is wrong with a text, in words that follow "There is ... in it". null when it is fine. */
export function unfit(value: string): string | null {
  const text = value.normalize('NFKC').replace(/[’‘`´]/gu, "'"); if (LINK.test(text) || AT.test(text) || ADDRESS.test(text)) return 'a link, a name with @ or an address';
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), read = plain.replace(/[013457$!]/g, x => LOOKS[x]), joined = read.replace(/[^\p{L}]/gu, '');
  for (const t of [plain, read]) { if (INSULTS.test(t)) return 'an insult'; if (PEOPLE.test(t)) return 'the name of a real person'; if (COMPANIES.test(t)) return 'the name of a company'; }
  return HIDDEN.test(joined) ? 'an insult or the name of somebody real' : null;
}
