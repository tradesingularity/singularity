// The one place that says which AI runs the coins. Everything on the site that names it reads it from here.
export const MIND = { /** who makes it */ house: 'Nous Research', /** their name on X */ handle: 'NousResearch', /** the program itself */ name: 'Hermes Agent', short: 'Hermes' };
/** Their logo is not part of this repo. It only shows when the file is there and the site is built with NEXT_PUBLIC_HOUSE_LOGO=on. */
export const HOUSE_LOGO = process.env.NEXT_PUBLIC_HOUSE_LOGO === 'on' ? '/art/house.webp' : '';
/** Whether the AI part runs. While it doesn't, coins are launched and traded for real, paired with SOL, and stay with their human. The pages then say so, and promise no takeover. */
export const AWAKE = process.env.NEXT_PUBLIC_MIND === 'on';
