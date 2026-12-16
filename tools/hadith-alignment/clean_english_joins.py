"""Clean run-together English words in the Sunnah hadith corpus (KEY-692).

Splits joined English words in ``English_Matn`` and ``English_Hadith`` using
unigram and bigram frequencies derived from the corpus itself (no external
downloads or extra dependencies), plus conservative lowercase+Uppercase and
possessive-``'s`` boundary rules. Arabic columns are never modified.

By default this script runs in dry-run mode and refuses to write to the shipped
``tools/hadith-alignment/data/output/sunnah_merged_quranlab_v1.sqlite`` unless
``--allow-in-place`` is explicitly passed. Always test on a copy under
``.baglib-data/``.
"""

from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
import random
import re
import sqlite3
import sys
from typing import Iterable

DEFAULT_SHIPPED_DB = Path(__file__).resolve().parent / "data" / "output" / "sunnah_merged_quranlab_v1.sqlite"

# Matches either a possessive-'s glued to a following word (e.g. Allah'sApostle)
# or a plain ASCII alphabetic word token.
_TOKEN_RE = re.compile(r"[A-Za-z]+(?:['’]s[A-Za-z]+)?")
_ALPHA_RE = re.compile(r"[A-Za-z]+")
_POSSESSIVE_JOIN_RE = re.compile(r"^([A-Za-z]+)(['’]s)([A-Za-z]+)$")
_CAMEL_BOUNDARY_RE = re.compile(r"(?<=[a-z])(?=[A-Z])")
_SPACE_BETWEEN_WORDS_RE = re.compile(r"([A-Za-z]+)[ \t]+([A-Za-z]+)")

# Arabic transliteration prefixes (al-, Abd-, etc.) and European surname
# prefixes where lowercase+Uppercase is intentional and must NOT be split.
PROTECTED_CAMEL_PREFIXES: frozenset[str] = frozenset({
    "al", "ar", "as", "ash", "at", "ath", "az", "ad", "adh", "an",
    "abdul", "abdur", "abud", "abul", "abus", "abuz", "abdus", "abdut",
    "abdun", "abduz", "abdu", "abd",
    "rahmat", "radhi", "radi", "sall", "subhan", "alhamdu", "bism",
    "insha", "masha", "astaghfir", "laa",
    "mc", "mac", "de", "van", "von", "di", "du", "el",
    "ul", "ur", "ud", "us", "ut", "uz", "un",
})

# High-confidence English function words that commonly start a camelCase join
# (e.g. "theProphet", "ofAllah", "butEternity", "andI").
COMMON_FUNCTION_WORDS: frozenset[str] = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "did", "do",
    "for", "from", "had", "has", "have", "he", "her", "him", "his", "i",
    "if", "in", "into", "is", "it", "its", "may", "me", "my", "no", "nor",
    "not", "o", "of", "on", "or", "our", "out", "shall", "she", "so",
    "than", "that", "the", "their", "them", "then", "there", "these",
    "they", "this", "those", "to", "unto", "up", "upon", "us", "was",
    "we", "were", "what", "when", "where", "which", "while", "who",
    "whom", "whose", "why", "will", "with", "would", "you", "your",
})

# Real English closed compounds / words whose two halves are also common words
# or valid English bigrams. These must NEVER be split by the lowercase splitter.
PROTECTED_COMPOUNDS: frozenset[str] = frozenset({
    "about", "above", "abroad", "across", "after", "afterward", "afterwards",
    "again", "against", "ahead", "alive", "almost", "alone", "along",
    "aloud", "already", "also", "although", "altogether", "always", "amid",
    "amiss", "among", "anew", "another", "anyhow", "anymore", "anyone",
    "anything", "anyway", "anywhere", "apart", "aright", "arise", "arose",
    "around", "ashore", "aside", "asleep", "astride", "atone", "atop",
    "awake", "aware", "away", "awhile",
    "backache", "backbone", "background", "backward", "backwards", "barefoot",
    "bareheaded", "became", "because", "become", "becomes", "becoming",
    "bedtime", "before", "beforehand", "behalf", "behave", "behind", "behold",
    "being", "belong", "belongs", "belonged", "beloved", "below", "beneath",
    "benefit", "beseech", "beside", "besides", "bestow", "betray", "between",
    "beware", "beyond", "birthright", "blacksmith", "bloodshed", "bondman",
    "bondmen", "breakfast", "breastfeed", "bridegroom", "brotherhood",
    "buttermilk", "bygone", "bypass", "bystander", "byway",
    "cannot", "carefree", "careless", "childbirth", "childhood", "childless",
    "clockwise", "commonplace", "commonwealth", "cornerstone", "countryman",
    "countrymen", "courtyard", "craftsman", "craftsmen", "crossroad",
    "crossroads", "cupboard", "cupful",
    "darkness", "daybreak", "daylight", "daytime", "deadlock", "deathbed",
    "doorkeeper", "doorman", "doorstep", "doorway", "downfall", "downhill",
    "downpour", "downright", "downstairs", "downstream", "downtown",
    "drawback", "earring", "earrings", "earthquake", "earthquakes",
    "eastward", "elsewhere", "everyday", "everyone", "everything",
    "everywhere", "eyeball", "eyebrow", "eyebrows", "eyelash", "eyelid",
    "eyesight", "eyewitness", "eyewitnesses",
    "falsehood", "faraway", "farewell", "farmland", "farmhouse", "fellowman",
    "fellowmen", "fellowship", "fingernail", "fingertip", "firebrand",
    "firelight", "fireplace", "fireside", "firewood", "firstborn",
    "firsthand", "fisherman", "fishermen", "fistful", "floodgate",
    "footprint", "footprints", "footstep", "footsteps", "footstool",
    "footwear", "forbade", "forbear", "forbid", "forbidden", "forbore",
    "forefathers", "forehead", "foremost", "forerunner", "foresight",
    "forestall", "foretell", "foretold", "forever", "forevermore", "forgave",
    "forget", "forgets", "forgive", "forgiven", "forgives", "forgiveness",
    "forgot", "forgotten", "fortnight", "forthright", "forward", "forwards",
    "fountainhead", "freeman", "freemen", "freewill", "fruitful", "fruitless",
    "fullness", "furthermore",
    "gainsay", "gatekeeper", "gateway", "gentleman", "gentlemen", "godfather",
    "godfearing", "godless", "godlike", "goldsmith", "goodwill", "grandchild",
    "grandchildren", "granddaughter", "grandfather", "grandmother",
    "grandparent", "grandson", "grandsons", "graveyard", "grindstone",
    "groundwork", "grownup", "guidebook", "gunpowder",
    "hailstone", "hailstones", "haircut", "hairline", "halfway", "hallmark",
    "hallway", "handbook", "handcuff", "handful", "handicraft", "handiwork",
    "handmade", "handmaid", "handmaiden", "handshake", "handsome",
    "handwriting", "handwritten", "hardship", "hardships", "harmless",
    "headache", "headband", "headgear", "headline", "headlong", "headscarf",
    "headstone", "headstrong", "headway", "hearsay", "heartbeat", "heartfelt",
    "heartless", "heavenward", "heirloom", "hellfire", "helpless", "herdsman",
    "hereafter", "hereabouts", "hereby", "herein", "hereinafter", "hereof",
    "hereto", "heretofore", "herewith", "herself", "highborn", "highland",
    "highlight", "highway", "highways", "hillside", "hilltop", "himself",
    "hindsight", "hitherto", "homeland", "homeless", "homemade", "homesick",
    "homestead", "hometown", "homeward", "honeybee", "honeycomb", "hopeless",
    "horseback", "horseman", "horsemen", "horseshoe", "household",
    "householder", "housekeeper", "housemaid", "housetop", "housewife",
    "housewives", "however", "howsoever", "humankind", "hundred",
    "illness", "inasmuch", "inborn", "income", "incoming", "indeed", "indoor",
    "indoors", "inflow", "inform", "injustice", "inland", "inmate", "inmost",
    "innate", "innkeeper", "input", "inquire", "inroad", "inscribe", "insert",
    "inset", "inside", "insider", "insight", "insist", "insofar", "insomuch",
    "inspect", "inspire", "install", "instead", "instill", "instruct",
    "insult", "insure", "intact", "intake", "intend", "intense", "intent",
    "interest", "into", "inward", "inwards", "ironclad", "island", "itself",
    "jawbone", "joyful", "joyless",
    "keepsake", "keyhole", "keynote", "keystone", "kidnap", "kindhearted",
    "kingdom", "kindred", "kinship", "kinsfolk", "kinsman", "kinsmen",
    "kinswoman", "kneecap", "knowledge",
    "landholder", "landlady", "landlord", "landmark", "landowner",
    "landscape", "latter", "lawbreaker", "lawful", "lawfully", "lawgiver",
    "lawless", "lawmaker", "lawman", "lawsuit", "lawyer", "layman", "laymen",
    "leftover", "leftovers", "lifeblood", "lifeless", "lifelike", "lifelong",
    "lifespan", "lifestyle", "lifetime", "lighthouse", "likewise",
    "limestone", "livelihood", "livestock", "locksmith", "loincloth",
    "lonesome", "longstanding", "longsuffering", "longtime", "lookout",
    "loophole", "lordship", "lowborn", "lowland", "lukewarm",
    "madhouse", "madman", "madmen", "madness", "madwoman", "maidservant",
    "mainland", "mainstay", "makeshift", "manhood", "manifest", "manifold",
    "mankind", "manlike", "manly", "manmade", "manservant", "manslaughter",
    "marketplace", "marksman", "masterpiece", "maybe", "mealtime",
    "meaningful", "meaningless", "meantime", "meanwhile", "midair", "midday",
    "middleman", "midland", "midnight", "midpoint", "midst", "midsummer",
    "midway", "midwife", "midwives", "midwinter", "milestone", "milkmaid",
    "milkman", "millstone", "millstones", "mindful", "mindless", "mishap",
    "mislead", "misled", "misplace", "misquote", "misread", "misrule",
    "mistake", "mistaken", "mistook", "mistreat", "mistrust", "misunderstand",
    "misunderstood", "misuse", "moneylender", "moonbeam", "moonlight",
    "moonlit", "moreover", "morning", "motherhood", "motherland",
    "motherless", "motherly", "mountain", "mountainside", "mountaintop",
    "mournful", "mouthful", "myself",
    "namesake", "nearby", "necklace", "needful", "needlework", "needless",
    "neighbor", "neighborhood", "neighbour", "neighbourhood", "network",
    "nevermore", "nevertheless", "newborn", "newcomer", "newlywed",
    "newspaper", "nickname", "nightfall", "nightgown", "nightmare",
    "nighttime", "nightwatch", "ninefold", "nineteen", "ninety", "nobleman",
    "noblemen", "noblewoman", "nobody", "noiseless", "nonetheless",
    "nonsense", "noonday", "noontide", "noontime", "northeast", "northward",
    "northwest", "notebook", "noteworthy", "nothing", "nothingness",
    "nowadays", "nowhere", "nutshell",
    "oarsman", "offhand", "offset", "offshoot", "offshore", "offspring",
    "oftentimes", "oncoming", "onefold", "oneself", "ongoing", "onlooker",
    "onrush", "onset", "onslaught", "onto", "onward", "onwards", "openhanded",
    "openhearted", "ourselves", "outbreak", "outburst", "outcast", "outcome",
    "outcry", "outdo", "outdid", "outdone", "outdoor", "outdoors",
    "outermost", "outfit", "outflow", "outgoing", "outgrow", "outgrew",
    "outgrown", "outlast", "outlaw", "outlay", "outlet", "outline", "outlive",
    "outlook", "outnumber", "outpost", "output", "outrage", "outran",
    "outright", "outrun", "outset", "outside", "outsider", "outskirts",
    "outspoken", "outspread", "outstanding", "outstretch", "outstretched",
    "outward", "outwards", "outweigh", "outwit", "overall", "overbear",
    "overboard", "overburden", "overcast", "overcharge", "overcoat",
    "overcome", "overcame", "overdo", "overdid", "overdone", "overdue",
    "overeat", "overflow", "overflowed", "overflowing", "overgrow",
    "overgrown", "overhang", "overhead", "overhear", "overheard", "overjoyed",
    "overland", "overlap", "overlay", "overload", "overlook", "overlord",
    "overmuch", "overnight", "overpass", "overpay", "overpower", "override",
    "overrule", "overrun", "overseas", "oversee", "oversaw", "overseen",
    "overseer", "overshadow", "overshoot", "oversight", "oversleep",
    "overslept", "overspread", "overstate", "overstep", "overtake",
    "overtook", "overtaken", "overthrow", "overthrew", "overthrown",
    "overtime", "overturn", "overview", "overweight", "overwhelm",
    "overwhelmed", "overwhelming", "overwork",
    "padlock", "painful", "painless", "painstaking", "partake", "partook",
    "passerby", "passersby", "passover", "passport", "password", "pastime",
    "pathway", "pathways", "payday", "payment", "peaceful", "peacemaker",
    "peacetime", "peacock", "penknife", "penniless", "perhaps", "pickpocket",
    "pilgrim", "pilgrimage", "pitfall", "pitfalls", "pitiful", "pitiless",
    "plainspoken", "plateful", "platform", "playground", "playmate",
    "plaything", "playtime", "plentiful", "plowman", "ploughman", "plowshare",
    "ploughshare", "pocketbook", "pocketful", "pocketknife", "pointless",
    "policeman", "policemen", "pomegranate", "pomegranates", "postpone",
    "powerful", "powerless", "praiseworthy", "prayerful", "priceless",
    "priesthood", "proofread",
    "quicksand", "quicksilver",
    "railroad", "railway", "rainbow", "raindrop", "raindrops", "rainfall",
    "rainstorm", "rainwater", "ransack", "rattlesnake", "readymade",
    "rearguard", "rebirth", "reborn", "rebound", "rebuild", "rebuilt",
    "recall", "recast", "reclaim", "recount", "redhead", "redress", "refill",
    "refit", "refresh", "refund", "regain", "rejoin", "rekindle", "relive",
    "reload", "remake", "remarry", "remind", "rename", "reopen", "repay",
    "repaid", "replace", "replay", "reprint", "rerun", "reset", "reshape",
    "restart", "restate", "retake", "retell", "rethink", "retold", "retrace",
    "return", "reunite", "reuse", "rewrite", "rewrote", "rewritten",
    "righteous", "righteousness", "rightful", "righthand", "riverbank",
    "riverbed", "riverside", "roadblock", "roadside", "roadway", "rooftop",
    "rooftops", "roomful", "roommate", "rosewater", "roundabout", "roundup",
    "runaway", "rundown", "runway",
    "safeguard", "safekeeping", "sailboat", "salesman", "saltwater",
    "sandstone", "scapegoat", "scarecrow", "schoolboy", "schoolmate",
    "seacoast", "seafarer", "seafood", "seaman", "seamen", "seaport",
    "seashore", "seasick", "seaside", "seaweed", "seaworthy", "secondhand",
    "seedling", "selfsame", "setback", "sevenfold", "seventeen", "seventy",
    "sheepskin", "shellfish", "shepherd", "shipmate", "shipwreck", "shipyard",
    "shoelace", "shoemaker", "shopkeeper", "shortage", "shortcoming",
    "shortcut", "shortfall", "shorthand", "shortsighted", "shoulder",
    "showcase", "showdown", "sidewalk", "sideways", "signpost", "silkworm",
    "silverware", "singlehanded", "sixfold", "sixteen", "sixty", "skylight",
    "slaughterhouse", "slaveholder", "sleepwalk", "slingshot", "smallpox",
    "snowball", "snowfall", "snowflake", "snowstorm", "sojourn", "somebody",
    "someday", "somehow", "someone", "someplace", "something", "sometime",
    "sometimes", "somewhat", "somewhere", "soothsayer", "southeast",
    "southward", "southwest", "spearhead", "speechless", "spendthrift",
    "spokesman", "spokesmen", "spoonful", "springtime", "staircase",
    "stairway", "standby", "standpoint", "standstill", "starlight",
    "statesman", "statesmen", "steadfast", "stepbrother", "stepchild",
    "stepdaughter", "stepfather", "stepmother", "stepsister", "stepson",
    "stillborn", "stillness", "stonewall", "storehouse", "storekeeper",
    "storeroom", "straightforward", "stronghold", "sunbeam", "sunburn",
    "sundial", "sundown", "sunlight", "sunlit", "sunrise", "sunset",
    "sunshine", "sunstroke", "sweetheart", "sweetmeat", "swordsman",
    "tablecloth", "tablespoon", "takeover", "taskmaster", "taxpayer",
    "teardrop", "tearful", "teaspoon", "tenfold", "tentmaker", "textbook",
    "thankful", "thankless", "thanksgiving", "themselves", "thenceforth",
    "thenceforward", "thereabout", "thereabouts", "thereafter", "thereat",
    "thereby", "therefor", "therefore", "therefrom", "therein", "thereof",
    "thereon", "thereto", "thereunder", "thereunto", "thereupon", "therewith",
    "thirteen", "thirty", "thoroughbred", "thoroughfare", "thousand",
    "thousandfold", "threefold", "threescore", "threshold", "throughout",
    "thunderbolt", "thunderclap", "thundercloud", "thunderstorm", "thyself",
    "tidings", "tightrope", "timekeeper", "timeless", "timely", "timepiece",
    "timetable", "tiptoe", "today", "together", "toilsome", "tombstone",
    "tomorrow", "tonight", "toothache", "toothbrush", "toothless",
    "toothpick", "torchbearer", "torchlight", "toward", "towards", "township",
    "townsman", "townspeople", "tradesman", "tradesmen", "tradespeople",
    "tribesman", "tribesmen", "troublemaker", "troublesome", "truelove",
    "trustworthy", "truthful", "turncoat", "twelfth", "twelve", "twelvefold",
    "twelvemonth", "twenty", "twilight", "twofold",
    "unable", "unaware", "unawares", "unbelief", "unbeliever", "unborn",
    "unbroken", "uncertain", "unclean", "uncover", "undergo", "underground",
    "underneath", "understand", "understanding", "understood", "undertake",
    "undertaking", "undertook", "underwater", "undo", "undone", "undoubtedly",
    "undress", "uneasy", "unfair", "unfaithful", "unfit", "unfold",
    "unfortunate", "unfriendly", "ungodly", "ungrateful", "unhappy",
    "unharmed", "unhealthy", "unheard", "unholy", "unhurt", "unjust",
    "unjustly", "unkind", "unknown", "unlawful", "unless", "unlike",
    "unlikely", "unload", "unlock", "unmarried", "unmerciful", "unmindful",
    "unnecessary", "unpaid", "unpleasant", "unprofitable", "unpunished",
    "unreasonable", "unrighteous", "unripe", "unruly", "unsafe", "unsaid",
    "unseen", "unsettled", "unshaken", "unsound", "unspoken", "unstable",
    "unsteady", "unsure", "untidy", "untie", "untied", "until", "untimely",
    "unto", "untold", "untouched", "untrue", "unused", "unusual", "unveil",
    "unveiled", "unwanted", "unwary", "unwashed", "unwell", "unwilling",
    "unwise", "unworthy", "unwritten", "upbringing", "upheld", "uphill",
    "uphold", "upkeep", "upland", "uplift", "upmost", "upon", "uppermost",
    "upright", "uprising", "uproar", "uproot", "upset", "upside", "upstairs",
    "upstart", "upstream", "uptake", "uptown", "upturn", "upward", "upwards",
    "vineyard",
    "waistband", "waistcoat", "walkway", "wallflower", "wanderlust",
    "warehouse", "warfare", "warlike", "warlord", "warmhearted", "warship",
    "wartime", "washbasin", "washcloth", "washhouse", "wasteland", "watchful",
    "watchmaker", "watchman", "watchmen", "watchtower", "watchword",
    "watercourse", "waterfall", "waterfowl", "waterfront", "waterline",
    "waterlogged", "watermark", "watermelon", "waterproof", "watershed",
    "waterside", "waterskin", "waterskins", "watertight", "waterway",
    "waterwheel", "waterworks", "wavelength", "wayfarer", "wayfaring",
    "waylay", "waylaid", "wayside", "wayward", "weakhearted", "weekday",
    "weekend", "weeknight", "weightless", "welcome", "welfare", "wellbeing",
    "wellborn", "wellbred", "wellhead", "wellspring", "westward", "whatever",
    "whatsoever", "wheelbarrow", "wheelchair", "whence", "whenever",
    "whensoever", "whereabout", "whereabouts", "whereas", "whereat",
    "whereby", "wherefore", "wherefrom", "wherein", "whereinto", "whereof",
    "whereon", "wheresoever", "whereto", "whereunder", "whereunto",
    "whereupon", "wherever", "wherewith", "wherewithal", "whichever",
    "whichsoever", "whirlpool", "whirlwind", "whitewash", "whoever",
    "wholehearted", "wholesale", "wholesome", "wholly", "whomever",
    "whomsoever", "whosoever", "widespread", "wildfire", "wildfowl",
    "wildlife", "willful", "wilful", "willpower", "windfall", "windmill",
    "windpipe", "windshield", "windstorm", "windswept", "windward",
    "winepress", "wingspan", "wingspread", "wintertime", "wireless",
    "wiretap", "wiseacre", "wisecrack", "wishbone", "wishful", "witchcraft",
    "withdraw", "withdrawal", "withdrawn", "withdrew", "wither", "withheld",
    "withhold", "within", "without", "withstand", "withstood", "witness",
    "womanhood", "womankind", "womb", "wonderful", "wonderland", "woodcarver",
    "woodchuck", "woodcock", "woodcraft", "woodcut", "woodcutter", "woodland",
    "woodpecker", "woodshed", "woodsman", "woodwork", "woodworm", "woolgather",
    "wordplay", "workbench", "workbook", "workday", "workforce", "workhorse",
    "workhouse", "workload", "workman", "workmanship", "workmen", "workout",
    "workplace", "workroom", "workshop", "worktable", "workweek", "worldwide",
    "wormwood", "wornout", "worship", "worshiper", "worshipful", "worshipper",
    "worthless", "worthwhile", "worthy", "would", "wound", "wrathful",
    "wreckage", "wristband", "wristwatch", "wrongdoer", "wrongdoing",
    "wrongful", "wrongheaded",
    "yardstick", "yearbook", "yearlong", "yearn", "yearly", "yellowish",
    "yesterday", "yesternight", "yonder", "youngster", "yourself",
    "yourselves", "youthful",
})


@dataclass
class WordStats:
    """Corpus-derived English unigram and bigram frequencies."""

    unigrams: Counter[str] = field(default_factory=Counter)
    bigrams: Counter[tuple[str, str]] = field(default_factory=Counter)
    exact_case: Counter[str] = field(default_factory=Counter)

    @classmethod
    def from_texts(cls, texts: Iterable[str]) -> "WordStats":
        unigrams: Counter[str] = Counter()
        bigrams: Counter[tuple[str, str]] = Counter()
        exact_case: Counter[str] = Counter()
        for text in texts:
            if not text:
                continue
            for m in _ALPHA_RE.finditer(text):
                w = m.group(0)
                unigrams[w.lower()] += 1
                if re.search(r"[a-z][A-Z]", w):
                    exact_case[w] += 1
            for m in _SPACE_BETWEEN_WORDS_RE.finditer(text):
                # Advance over overlapping pairs via manual token walk
                pass
            # Accurate adjacent space-separated word bigrams (never across punctuation)
            pos = 0
            prev_word: str | None = None
            prev_end = -1
            for m in _ALPHA_RE.finditer(text):
                w_low = m.group(0).lower()
                if prev_word is not None:
                    gap = text[prev_end : m.start()]
                    if gap and gap.isspace() and "\n" not in gap and "\r" not in gap:
                        bigrams[(prev_word, w_low)] += 1
                prev_word = w_low
                prev_end = m.end()
        return cls(unigrams=unigrams, bigrams=bigrams, exact_case=exact_case)


def _should_split_camel(left: str, right: str, full_token: str, stats: WordStats) -> bool:
    """Return True if a lowercase+Uppercase boundary inside a token is a missing space."""
    left_low = left.lower()
    right_low = right.lower()

    if left_low in PROTECTED_CAMEL_PREFIXES:
        return False
    if len(right) < 2 and right != "I":
        return False

    pair_freq = stats.bigrams.get((left_low, right_low), 0)
    left_freq = stats.unigrams.get(left_low, 0)
    right_freq = stats.unigrams.get(right_low, 0)
    exact_freq = stats.exact_case.get(full_token, 0)

    # Strong positive evidence: the exact spaced pair occurs in the corpus and
    # isn't overwhelmed by an intentional mixed-case spelling.
    if pair_freq >= 1:
        if left_low in COMMON_FUNCTION_WORDS:
            return True
        if pair_freq >= exact_freq or exact_freq < 10:
            return True
        return False

    # Even if the exact pair hasn't appeared spaced (e.g. rare proper noun),
    # split when left is a common English function word or frequent word and
    # right is a known word / proper noun (or "I").
    if left_low in COMMON_FUNCTION_WORDS and (right == "I" or right_freq >= 1 or len(right) >= 3):
        return True
    if left_freq >= 20 and (right == "I" or right_freq >= 5) and exact_freq < 10:
        return True

    return False


def _split_camel_token(token: str, stats: WordStats) -> str:
    """Split lowercase+Uppercase joins inside a single alphabetic token."""
    parts = _CAMEL_BOUNDARY_RE.split(token)
    if len(parts) <= 1:
        return token

    out: list[str] = [parts[0]]
    for part in parts[1:]:
        left = out[-1]
        if _should_split_camel(left, part, token, stats):
            out.append(part)
        else:
            out[-1] = left + part
    return " ".join(out)


def _best_lowercase_split(token: str, stats: WordStats) -> str:
    """Conservatively split an all-lowercase or Titlecase run-together token.

    Requires strong corpus bigram evidence so real English words and Arabic
    transliterations are left untouched.
    """
    if len(token) < 4:
        return token
    if not (token.islower() or token.istitle()):
        return token

    low = token.lower()
    if low in PROTECTED_COMPOUNDS:
        return token

    whole_freq = stats.unigrams.get(low, 0)
    # Never split frequent standalone words unless they are overwhelmingly
    # outperformed by a spaced bigram (e.g. "ofthe" ~110 vs "of the" ~45,000).
    if whole_freq > 250:
        return token

    best_idx: int | None = None
    best_score = 0.0

    # Allow 1-letter left split only for capital "I" (e.g. "Ihave") or "a" with strong evidence
    start_idx = 1 if (token[0] == "I" or low[0] == "a") else 2

    for i in range(start_idx, len(low) - 1):
        w1 = low[:i]
        w2 = low[i:]
        if i == 1:
            if token[0] == "I" and len(w2) >= 2:
                bg = stats.bigrams.get(("i", w2), 0)
                f2 = stats.unigrams.get(w2, 0)
                if whole_freq <= 5 and bg >= 15 and f2 >= 30 and bg >= 10 * max(1, whole_freq):
                    score = float(bg)
                    if score > best_score:
                        best_score = score
                        best_idx = i
            elif low[0] == "a" and len(w2) >= 4:
                bg = stats.bigrams.get(("a", w2), 0)
                f2 = stats.unigrams.get(w2, 0)
                if whole_freq <= 2 and bg >= 20 and f2 >= 50:
                    score = float(bg)
                    if score > best_score:
                        best_score = score
                        best_idx = i
            continue

        if len(w1) < 2 or len(w2) < 2:
            continue

        bg = stats.bigrams.get((w1, w2), 0)
        min_bg = 3 if whole_freq <= 2 else 15
        if bg < min_bg:
            continue

        f1 = stats.unigrams.get(w1, 0)
        f2 = stats.unigrams.get(w2, 0)
        if f1 < 25 or f2 < 15:
            continue

        # Require the spaced bigram to clearly outnumber the joined token:
        # - if whole_freq <= 2 (rare typo like "willenter", "hedisliked"), bg >= 3
        # - if whole_freq > 2 (repeated typo like "thepeople", "willbe", "ofthe"),
        #   require bg >= 15 * whole_freq so legitimate compounds never split.
        min_ratio = 3 if whole_freq <= 2 else 15
        if bg < min_ratio * max(1, whole_freq):
            continue

        score = float(bg)
        if score > best_score:
            best_score = score
            best_idx = i

    if best_idx is None:
        # Check for rare 3-word lowercase joins starting with a common function word
        # (e.g. "ofthepeople" -> "of" + "thepeople" -> "of the people").
        if whole_freq <= 2 and len(low) >= 7:
            for i in range(2, min(6, len(low) - 3)):
                w1 = low[:i]
                rest = token[i:]
                if w1 not in COMMON_FUNCTION_WORDS:
                    continue
                rest_split = _best_lowercase_split(rest, stats)
                if rest_split != rest:
                    first_of_rest = rest_split.split(" ", 1)[0].lower()
                    if stats.bigrams.get((w1, first_of_rest), 0) >= 15:
                        return f"{token[:i]} {rest_split}"
        return token

    left = token[:best_idx]
    right = token[best_idx:]
    # Preserve original capitalization on left; right is already lowercase.
    right_cleaned = _best_lowercase_split(right, stats)
    return f"{left} {right_cleaned}"


def split_token(token: str, stats: WordStats) -> str:
    """Clean a single English token (possessive join, camelCase join, or lowercase join)."""
    # 1. Possessive-'s join: e.g. "Allah'sApostle" or "theProphet'swife"
    m = _POSSESSIVE_JOIN_RE.match(token)
    if m:
        stem, apo, tail = m.group(1), m.group(2), m.group(3)
        cleaned_stem = split_token(stem, stats)
        last_stem_word = cleaned_stem.split(" ")[-1].lower()
        tail_low = tail.lower()
        if stats.unigrams.get(last_stem_word, 0) >= 5 and (
            tail[0].isupper()
            or (len(tail) >= 2 and stats.unigrams.get(tail_low, 0) >= 15)
        ):
            cleaned_tail = split_token(tail, stats)
            return f"{cleaned_stem}{apo} {cleaned_tail}"
        return token

    # 2. Lowercase+Uppercase join: e.g. "butEternity", "theProphet", "AbuBakr"
    camel_split = _split_camel_token(token, stats)
    if camel_split != token:
        # Recursively clean each resulting piece for lowercase joins too
        return " ".join(_best_lowercase_split(p, stats) for p in camel_split.split(" "))

    # 3. All-lowercase / Titlecase join: e.g. "willenter", "thepeople", "ofthe"
    return _best_lowercase_split(token, stats)


def clean_english_text(text: str, stats: WordStats) -> tuple[str, list[tuple[str, str]]]:
    """Return ``(cleaned_text, changes)`` without altering Arabic or punctuation."""
    if not text:
        return text, []

    changes: list[tuple[str, str]] = []

    def _replace(match: re.Match[str]) -> str:
        tok = match.group(0)
        fixed = split_token(tok, stats)
        if fixed != tok:
            changes.append((tok, fixed))
        return fixed

    cleaned = _TOKEN_RE.sub(_replace, text)
    return cleaned, changes


def build_stats_from_db(con: sqlite3.Connection) -> WordStats:
    """Build corpus unigram/bigram frequencies from English columns in ``hadiths``."""
    rows = con.execute(
        """
        SELECT English_Matn, English_Hadith, English_Isnad
        FROM hadiths
        WHERE (English_Matn IS NOT NULL AND English_Matn != '')
           OR (English_Hadith IS NOT NULL AND English_Hadith != '')
           OR (English_Isnad IS NOT NULL AND English_Isnad != '')
        """
    )

    def _iter_unique_texts():
        for matn, hadith, isnad in rows:
            seen: set[str] = set()
            for t in (hadith, matn, isnad):
                if t and t not in seen:
                    seen.add(t)
                    yield t

    return WordStats.from_texts(_iter_unique_texts())


def _is_shipped_db(db_path: Path) -> bool:
    try:
        return db_path.resolve() == DEFAULT_SHIPPED_DB.resolve()
    except OSError:
        return False


def _format_samples_markdown(samples: list[dict], summary: dict) -> str:
    lines = [
        "# KEY-692 — Random Before/After Cleaning Samples (40 Hadiths)",
        "",
        f"- **Corpus copy tested:** `{summary['db_path']}`",
        f"- **Total hadiths with English text:** {summary['rows_with_english']:,}",
        f"- **Affected hadiths before cleaning:** {summary['affected_rows_before']:,} ({summary['total_token_splits']:,} token splits across `English_Matn` / `English_Hadith`)",
        f"- **Affected hadiths after cleaning (re-scan pass):** {summary['affected_rows_after']:,}",
        f"- **Sample selection:** {len(samples)} deterministic random affected hadiths (`seed={summary['seed']}`)",
        "",
        "## Top 30 Split Patterns",
        "",
        "| Joined token | Split result | Count |",
        "|---|---|---:|",
    ]
    for (before, after), count in summary["top_splits"][:30]:
        lines.append(f"| `{before}` | `{after}` | {count:,} |")

    lines.extend(["", "## 40 Random Before/After Samples", ""])
    for idx, s in enumerate(samples, 1):
        splits_str = ", ".join(f"`{b}` → `{a}`" for b, a in s["splits"])
        before_clean = re.sub(r"[\r\n]+", " ", s["before"]).strip()
        after_clean = re.sub(r"[\r\n]+", " ", s["after"]).strip()
        lines.append(f"### {idx}. {s['book_key']} #{s['hadith_number']} (id={s['id']}, column=`{s['column']}`)")
        lines.append(f"- **Splits:** {splits_str}")
        lines.append(f"- **Before:** {before_clean}")
        lines.append(f"- **After:** {after_clean}")
        lines.append("")

    return "\n".join(lines)


def clean_database(
    db_path: Path,
    *,
    apply: bool = False,
    allow_in_place: bool = False,
    sample_count: int = 40,
    seed: int = 692,
    samples_out: Path | None = None,
) -> dict:
    """Scan (and optionally clean) ``English_Matn`` and ``English_Hadith`` in ``db_path``."""
    if not db_path.exists():
        raise FileNotFoundError(f"Database file not found: {db_path}")
    if apply and _is_shipped_db(db_path) and not allow_in_place:
        raise ValueError(
            "Refusing to modify the shipped corpus in place. Run on a copy under .baglib-data/ "
            "or pass --allow-in-place explicitly."
        )

    uri_mode = "rw" if apply else "ro"
    con = sqlite3.connect(f"file:{db_path.resolve()}?mode={uri_mode}", uri=True)
    try:
        stats = build_stats_from_db(con)
        rows = con.execute(
            """
            SELECT id, book_key, Hadith_number, English_Matn, English_Hadith
            FROM hadiths
            WHERE (English_Matn IS NOT NULL AND English_Matn != '')
               OR (English_Hadith IS NOT NULL AND English_Hadith != '')
            ORDER BY id
            """
        ).fetchall()

        updates: list[tuple[str | None, str | None, int]] = []
        affected_records: list[dict] = []
        split_counts: Counter[tuple[str, str]] = Counter()
        affected_by_book: Counter[str] = Counter()
        total_splits = 0

        for rid, book_key, hadith_no, matn, hadith in rows:
            new_matn, matn_changes = clean_english_text(matn, stats) if matn else (matn, [])
            new_hadith, hadith_changes = clean_english_text(hadith, stats) if hadith else (hadith, [])

            if matn_changes or hadith_changes:
                affected_by_book[book_key] += 1
                # Count unique splits per row (prefer English_Hadith for deduplicated stats when both changed)
                primary_col = "English_Matn" if matn_changes else "English_Hadith"
                primary_before = matn if matn_changes else hadith
                primary_after = new_matn if matn_changes else new_hadith
                primary_changes = matn_changes if matn_changes else hadith_changes

                for pair in primary_changes:
                    split_counts[pair] += 1
                total_splits += len(matn_changes) + len(hadith_changes)

                updates.append((new_matn, new_hadith, rid))
                affected_records.append({
                    "id": rid,
                    "book_key": book_key,
                    "hadith_number": hadith_no or "",
                    "column": primary_col,
                    "before": primary_before,
                    "after": primary_after,
                    "splits": primary_changes,
                })

        if apply and updates:
            with con:
                con.executemany(
                    "UPDATE hadiths SET English_Matn = ?, English_Hadith = ? WHERE id = ?",
                    updates,
                )

        # Re-scan pass to measure remaining affected rows after cleaning
        remaining_affected = 0
        if apply:
            post_rows = con.execute(
                """
                SELECT English_Matn, English_Hadith
                FROM hadiths
                WHERE (English_Matn IS NOT NULL AND English_Matn != '')
                   OR (English_Hadith IS NOT NULL AND English_Hadith != '')
                """
            ).fetchall()
            for matn, hadith in post_rows:
                _, mc = clean_english_text(matn, stats) if matn else (matn, [])
                _, hc = clean_english_text(hadith, stats) if hadith else (hadith, [])
                if mc or hc:
                    remaining_affected += 1
        else:
            for new_matn, new_hadith, _ in updates:
                _, mc = clean_english_text(new_matn, stats) if new_matn else (new_matn, [])
                _, hc = clean_english_text(new_hadith, stats) if new_hadith else (new_hadith, [])
                if mc or hc:
                    remaining_affected += 1

        rng = random.Random(seed)
        chosen = (
            rng.sample(affected_records, min(sample_count, len(affected_records)))
            if affected_records
            else []
        )

        summary = {
            "db_path": str(db_path),
            "applied": apply,
            "rows_with_english": len(rows),
            "affected_rows_before": len(affected_records),
            "affected_rows_after": remaining_affected,
            "total_token_splits": total_splits,
            "unique_split_patterns": len(split_counts),
            "affected_by_book": dict(affected_by_book.most_common()),
            "top_splits": split_counts.most_common(50),
            "seed": seed,
        }

        if samples_out is not None:
            samples_out.parent.mkdir(parents=True, exist_ok=True)
            samples_out.write_text(_format_samples_markdown(chosen, summary), encoding="utf-8")

        return summary
    finally:
        con.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True, help="Path to SQLite copy to inspect/clean")
    parser.add_argument("--apply", action="store_true", help="Write cleaned English_Matn and English_Hadith to --db")
    parser.add_argument(
        "--allow-in-place",
        action="store_true",
        help="Explicitly allow modifying the default shipped corpus path",
    )
    parser.add_argument("--samples-out", type=Path, default=None, help="Write Markdown report of random before/after samples")
    parser.add_argument("--sample-count", type=int, default=40, help="Number of random before/after samples (default: 40)")
    parser.add_argument("--seed", type=int, default=692, help="Random seed for sample selection (default: 692)")
    args = parser.parse_args(argv)

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    summary = clean_database(
        args.db,
        apply=args.apply,
        allow_in_place=args.allow_in_place,
        sample_count=args.sample_count,
        seed=args.seed,
        samples_out=args.samples_out,
    )
    print(f"DB: {summary['db_path']} (applied={summary['applied']})")
    print(f"Rows with English: {summary['rows_with_english']:,}")
    print(f"Affected hadiths before: {summary['affected_rows_before']:,}")
    print(f"Affected hadiths after:  {summary['affected_rows_after']:,}")
    print(f"Total token splits:      {summary['total_token_splits']:,} ({summary['unique_split_patterns']:,} unique patterns)")
    print(f"Affected by book:        {summary['affected_by_book']}")
    print("Top 25 splits:")
    for (before, after), count in summary["top_splits"][:25]:
        print(f"  {before} -> {after} ({count})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
