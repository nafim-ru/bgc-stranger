// Jekono shobder bhitore thakleo block hobe (lomba, spshto gali)
const ANYWHERE_TERMS = [
  'fuck', 'motherfucker', 'bullshit', 'bitch', 'asshole', 'bastard', 'pussy', 'whore', 'slut', 'nigger', 'faggot',
  'chutiya', 'chutia', 'madarchod', 'maderchod', 'madarchud', 'behenchod', 'bhenchod', 'benchod', 'bhosdike',
  'khankir', 'khanki', 'chudir', 'chudmarani', 'chodna', 'chudna', 'chodar', 'chudar', 'fck', 'fuk', 'phuck', 'fuxk', 'shuorer', 'suorer', 'haramjada', 'haramzada',
  'চুদ', 'চুদি', 'চোদন', 'চোদা', 'চোদার', 'চুদার', 'খানকি', 'মাদারচোদ', 'বেশ্যা', 'শুয়োরের', 'শুওরের', 'হারামজাদা', 'হারামজাদি', 'চুতিয়া',
  'dickhead', 'cocksucker', 'dumbass', 'jackass', 'retard', 'wanker', 'douchebag', 'gandu', 'bokachoda', 'khankimagi', 'chodachudi', 'tormayre', 'mayerchud', 'bapchod', 'lauda', 'lawda', 'randi', 'chinal', 'haramkhor', 'jaroj', 'গান্ডু', 'বোকাচোদা', 'বোকাচুদা', 'চোদনা', 'চুদনা', 'চোদানি', 'চুদানি', 'রেন্ডি', 'ছিনাল', 'হারামখোর', 'জারজ', 'লেওড়া',
  'blowjob', 'handjob', 'dildo', 'masturbat', 'khankirpola', 'khankir pola', 'magir pola', 'magir put', 'chudir pola', 'chudir bhai', 'tor mare chudi', 'mayre chudi', 'chudanir', 'chodanir', 'chudbo', 'chodbo', 'chude dibo', 'nodir pola', 'shawya', 'sawya', 'voday', 'bainchod', 'banchod', 'bhosdi', 'jhaant', 'madarjat', 'খানকীর', 'মাগির পোলা', 'মাগীর পোলা', 'চুদবো', 'চুদব', 'মাদারজাত', 'বাইনচোদ', 'নডির পোলা', 'নটির পোলা', 'সাউয়া', 'শাউয়া', 'tor maire chudi'
];

// Shudhu alada shobdo hishebe block hobe (noile bhalo shobdo o atke jabe)
const WORD_TERMS = [
  'idiot', 'moron', 'stupid', 'dumb', 'trash', 'scam',
  'shit', 'dick', 'cock', 'cunt', 'porn', 'nude', 'nudes', 'boobs', 'wtf', 'stfu',
  'bolod', 'pagol', 'chagol', 'gadha', 'faltu', 'bakwas',
  'bal', 'baal', 'sala', 'shala', 'shali', 'magi', 'chod', 'chud', 'choda', 'chudi', 'voda', 'bhoda', 'dhon',
  'kutta', 'kuttar baccha', 'kuttar bacha', 'shuor', 'harami', 'mc', 'bc', 'bkl',
  'পাগল', 'ছাগল', 'গাধা', 'ফালতু', 'বাজে', 'বলদ',
  'বাল', 'শালা', 'শালী', 'মাগি', 'মাগী', 'ভোদা', 'ধোন', 'কুত্তা', 'কুত্তার বাচ্চা', 'হারামি', 'শুয়োর',
  'ass', 'prick', 'twat', 'hoe', 'loser', 'sexy', 'horny', 'lund', 'lawra', 'heda', 'hetha', 'nangta', 'beyadob', 'beyadop', 'badmash', 'shoytan', 'janowar', 'abal', 'khobis', 'chotolok', 'nongra', 'বলদা', 'আবাল', 'হেডা', 'গুদ', 'পোদ', 'বাঁড়া', 'ল্যাওড়া', 'বেয়াদব', 'বদমাশ', 'শয়তান', 'জানোয়ার', 'ইতর', 'ছোটলোক', 'নোংরা', 'খবিস', 'রান্ডি',
  'cum', 'dickpic', 'boob', 'tits', 'penis', 'vagina', 'anal', 'rape', 'sex', 'sex chat', 'nudes dao', 'nangta chobi', 'mgi', 'kuttarbacha', 'shuorerbaccha', 'chdi', 'vuda', 'putki', 'hoga', 'magibaz', 'lompot', 'পুটকি', 'হোগা', 'দুধ দেখাও', 'লুচ্চা', 'লম্পট', 'মাগিবাজ', 'শুয়োরের বাচ্চা', 'ন্যাংটা ছবি', 'চুদে', 'luccha'
];

const SUFFIX_RE = /(?:রা|ের|দের|টা|কে)?$/u;

const normalize = (t) => t
  .normalize('NFKC')
  .toLowerCase()
  .replace(/[\u200B-\u200D\uFEFF]/g, '')
  .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
  .replace(/@/g, 'a').replace(/\$/g, 's')
  .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
  .replace(/\s+/g, ' ').trim();

// Repeated letters collapse (e.g., "fuuuck" -> "fuck") without heavy backtracking
const collapseRepeats = (s) => s.replace(/(\p{L}\p{M}*)\1+/gu, '$1');

const prepareTerms = (terms) => terms.map((term) => {
  const norm = normalize(term);
  const compact = collapseRepeats(norm.replace(/\s+/g, ''));
  return { norm, compact };
});

const PREPARED_ANYWHERE = prepareTerms(ANYWHERE_TERMS);
const PREPARED_WORD = prepareTerms(WORD_TERMS);


// Asterisk/symbol diye lukano gali (jemon: fu*k, f*ck, f**k, b*tch, sh*t)
const MASKED_PATTERNS = [
  /\bf[\s*_.\-#+!]*u[\s*_.\-#+!]*[c*_.\-#+!][\s*_.\-#+!]*k\b/i,
  /\bf[\s*_.\-#+!]+c[\s*_.\-#+!]*k\b/i,
  /\bf[\s*_.\-#+!]{1,3}k\b/i,
  /\bb[\s*_.\-#+!]*i?[\s*_.\-#+!]*t[\s*_.\-#+!]*c[\s*_.\-#+!]*h\b/i,
  /\bb[\s*_.\-#+!]+tch\b/i,
  /\bs[\s*_.\-#+!]*h[\s*_.\-#+!]*[i*_.\-#+!][\s*_.\-#+!]*t\b/i,
  /\bs[\s*_.\-#+!]+t\b/i,
  /\bc[\s*_.\-#+!]*u?[\s*_.\-#+!]*n[\s*_.\-#+!]*t\b/i,
  /\bd[\s*_.\-#+!]*[i*_.\-#+!][\s*_.\-#+!]*c[\s*_.\-#+!]*k\b/i,
  /\bp[\s*_.\-#+!]*u[\s*_.\-#+!]*s[\s*_.\-#+!]*s[\s*_.\-#+!]*y\b/i,
  /\bw[\s*_.\-#+!]*h[\s*_.\-#+!]*o[\s*_.\-#+!]*r[\s*_.\-#+!]*e\b/i,
  /\bs[\s*_.\-#+!]*l[\s*_.\-#+!]*u[\s*_.\-#+!]*t\b/i,
  /\ba[\s*_.\-#+!]+s+h[\s*_.\-#+!]*o[\s*_.\-#+!]*l[\s*_.\-#+!]*e\b/i,
  /\bs[\s*_.\-#+!]+x\b/i,
  /\bkh[\s*_.\-#+!]*a?[\s*_.\-#+!]*n[\s*_.\-#+!]*k[\s*_.\-#+!]*[iy]\b/i,
  /\bm[\s*_.\-#+!]*a[\s*_.\-#+!]*d[\s*_.\-#+!]*[ae][\s*_.\-#+!]*r[\s*_.\-#+!]*c[\s*_.\-#+!]*h[\s*_.\-#+!]*[ou][\s*_.\-#+!]*d\b/i,
  /\bc[\s*_.\-#+!]*h[\s*_.\-#+!]*[ou*_.\-#+!]+[\s*_.\-#+!]*d/i,
  /\bm[\s*_.\-#+!]+g[iy]\b/i
];

const hasProfanity = (text) => {
  if (typeof text !== 'string' || !text.trim()) return false;

  // Check masked/asterisked patterns on raw text (before stripping symbols)
  const rawLower = text.normalize('NFKC').toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '');
  const collapsedStars = rawLower.replace(/\*+/g, '*');
  if (/[*_.\-#+!]/.test(collapsedStars)) {
    for (const re of MASKED_PATTERNS) {
      if (re.test(collapsedStars)) return true;
    }
  }

  // Join spaced single letters like "f u c k" -> "fuck"
  const joined = normalize(text).replace(
    /(?<=^|\s)\p{L}\p{M}*(?: \p{L}\p{M}*){2,}(?=\s|$)/gu,
    (m) => m.replace(/ /g, '')
  );

  // Safe words that look similar
  const safe = joined.replace(/(?<=^|\s)(maggi|ball)(?=\s|$)/g, ' ');
  const compactSafe = collapseRepeats(safe.replace(/\s+/g, ''));

  for (const item of PREPARED_ANYWHERE) {
    if (item.compact && compactSafe.includes(item.compact)) {
      return true;
    }
  }

  const tokens = safe
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => collapseRepeats(tok.replace(SUFFIX_RE, '')));

  const tokenSet = new Set(tokens);
  const joinedTokens = tokens.join(' ');

  for (const item of PREPARED_WORD) {
    if (!item.compact) continue;
    if (item.norm.includes(' ')) {
      if (joinedTokens.includes(collapseRepeats(item.norm))) return true;
    } else if (tokenSet.has(item.compact)) {
      return true;
    }
  }

  return false;
};

module.exports = { hasProfanity };
