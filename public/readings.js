/* Hand-written readings for this chart, in the traditional meanings. Everything that names a sign or house here
   follows from BIRTH in chart.js; if the birth time is corrected, reread this file along with it. */

export const PLANET_READINGS = {
  sun: "The Sun is the centre of a chart, and in Leo it is at home. Tradition gives it pride in good work, loyalty, generosity, and a dislike of being overlooked. In the 10th house that light falls on career: recognition matters, and it is meant to be earned in public.",
  moon: "The Moon describes what happens underneath. In Pisces it is porous, taking in the mood of a room without meaning to, and it needs quiet to let it go. In the 5th house, comfort comes from making things, play and romance more than from routine.",
  mercury: "Mercury is thinking and speech, and Virgo is one of the two signs it rules. The reading is a sorting, measuring mind that spots the error first and struggles to leave it alone. In the 11th house, those skills get used for friends, groups and shared plans.",
  venus: "Venus is love, taste and what feels worth having. Libra is its own sign: fairness, good manners, an eye for proportion, and real discomfort with a quarrel. The 12th house hides it. Affection is felt more than it is announced, and beauty is often enjoyed alone.",
  mars: "Mars is drive and temper. In Virgo it is precise rather than loud: effort goes into method, repair and getting details right, and anger shows up as criticism. It sits almost exactly on the midheaven, which is why astrologers would call this a chart known for its work.",
  jupiter: "Jupiter is growth and luck. Cancer is where it is said to be raised highest. Fortune comes through family, care and memory, and the 9th house adds travel, study and belief. Opposite three planets in Capricorn, its optimism is always being asked for a plan.",
  saturn: "Saturn is duty, limits and time. In Capricorn, its own sign, it is at its most serious: high standards, patience, and a habit of taking responsibility early. In the 3rd house that lands on speech and learning, so words are weighed before they are spent.",
  uranus: "Uranus is sudden change, and stays years in one sign, so everyone near the same age shares it. In Capricorn it wants to rebuild institutions rather than burn them. The 3rd house makes it personal: original ideas, and a mind that jumps ahead.",
  neptune: "Neptune is imagination, faith and fog, and marks a generation. In Capricorn its dreams come with a structure attached. Its near-exact tie to Mars is the personal part: vision that turns into effort.",
  pluto: "Pluto is power, endings and renewal. In Scorpio, its own sign, and in the 1st house, tradition reads intensity that people notice before a word is said, and a life lived in clearly separate chapters."
};

export const LINK_READINGS = {
  "venus-uranus": "Restless in love and taste: drawn to the unusual, and quick to feel hemmed in. Attractions start suddenly. What lasts tends to leave plenty of room.",
  "mars-neptune": "Drive and imagination pull the same way. Effort comes easily once there is a vision behind it, and work done for an ideal goes further than work done for a reward.",
  "mars-midheaven": "Known for the work itself, and for the energy that goes into it. Competitive in public life, and happier leading than waiting.",
  "sun-rising": "What people meet first is guarded. The warmth behind it takes longer to show, and first impressions often miss it.",
  "mars-saturn": "Stamina: steady, disciplined effort that lasts. A good tie for anything that takes years.",
  "jupiter-uranus": "Big chances arrive suddenly, often by leaving the safe route. Belief changes in jumps.",
  "saturn-neptune": "A knack for turning ideals into something that works, with spells of doubt on the way about whether it was worth it.",
  "moon-mercury": "Gut and logic argue. One feels the answer while the other checks the numbers, and decisions go best when both get a turn.",
  "jupiter-saturn": "A standing tug between growing and holding back. It tends to swing in cycles rather than settle.",
  "moon-pluto": "Strong instincts about people, and feelings that go deeper than they look from outside.",
  "venus-jupiter": "Generous to a fault, with a taste for a little too much of a good thing."
};

/* `points` are the parts of the chart whose coming transits speak to this area. */
export const AREAS = [
  { title: "Love", basis: "Venus in Libra, 12th house. Taurus on the 7th.", points: ["venus", "moon"], text: ["Venus is strong here but private. The chart reads as romantic and fair-minded, with feelings kept quiet until they are certain. The square to Uranus adds a need for space and a weakness for people who are out of the ordinary.", "The 7th house of partners falls in Taurus, which tradition reads as a pull toward someone calm, loyal and physical: a steady hand to balance Scorpio's intensity. The Moon in the 5th makes play and creativity the way in."] },
  { title: "Work", basis: "Leo Sun in the 10th. Mars on the midheaven in Virgo.", points: ["midheaven", "sun", "mars"], text: ["This is the loudest part of the chart. The Sun in the house of career wants visible, respected work, and Mars beside the midheaven supplies the push. Virgo makes it a specialist's path: skill, tools, systems and repair.", "Mars also has easy ties to Saturn and Neptune. Astrologers would call that rare: discipline and imagination both feeding the same engine. The weak spot is perfectionism, and measuring worth by output."] },
  { title: "Money", basis: "Sagittarius on the 2nd, ruled by Jupiter in Cancer.", points: ["jupiter", "saturn"], text: ["Jupiter, the planet of plenty, looks after the house of money and is as strong as it gets. Tradition reads good fortune through knowledge, travel, property or family.", "But Jupiter faces Saturn and Uranus, so the pattern is feast and caution: sudden openings, then a stretch of tight control. The chart favours slow building over quick wins."] },
  { title: "Home and family", basis: "Aquarius on the 4th, ruled by Saturn in Capricorn.", points: ["moon", "saturn"], text: ["Aquarius on the house of home suggests an unusual household, or one that ran on its own rules. Independence is learned early. Saturn as its ruler reads as responsibility picked up young.", "Jupiter in Cancer softens it. Family, chosen or given, is where luck and generosity gather with time."] },
  { title: "Friends and plans", basis: "Mercury and Mars in Virgo, 11th house.", points: ["mercury", "mars"], text: ["Friendship here is practical. Affection looks like fixing something, sharing a skill or turning up on time. The circle is likely to be small, capable and built around shared projects.", "Groups give Mars somewhere to go, though its high standards can read as criticism to people who only wanted company."] },
  { title: "Mind and speech", basis: "Mercury in Virgo. Saturn, Uranus and Neptune in the 3rd.", points: ["mercury", "uranus"], text: ["Three slow planets in the house of the mind is a heavy load of thinking: serious, inventive and dreamy by turns. Mercury in its own sign gives the precision to sort it.", "The Moon sits opposite Mercury, so feeling and analysis keep interrupting each other. The gift is noticing both what was said and what was meant."] },
  { title: "Body and energy", basis: "Aries on the 6th, ruled by Mars in Virgo.", points: ["mars", "sun"], text: ["Aries on the house of daily health reads as energy in bursts, best spent on something with a goal. Mars in Virgo likes a routine it can measure, which suits a page like this one.", "Old medicine gave the heart and back to Leo, digestion to Virgo and the feet to Pisces. That is folklore, and nothing here is drawn from the readings above."] },
  { title: "Direction", basis: "North node in Aquarius, opposite the Sun.", points: ["sun", "pluto"], text: ["The moon's nodes mark where its path crosses the Sun's. The south node, what comes naturally, sits right on the Leo Sun: personal shine, pride and going it alone.", "The north node, what is worth growing toward, is opposite in Aquarius: the group, the wider good, and letting the work matter more than the credit."] }
];

/* What each slow planet is expected to feel like when it joins, helps or strains part of a chart. */
export const EXPECT = {
  mars: ["Expect more push, less patience and quick starts.", "Good days for effort: things get done with little argument.", "Expect friction, haste and short tempers."],
  jupiter: ["Traditionally one of the luckier visits: doors open, confidence rises, and it is easy to take on too much.", "A generous stretch. Help and good timing turn up without much chasing.", "More of everything, including promises. Growth comes with overreach."],
  saturn: ["A serious chapter. What is solid gets confirmed and what is not falls away. Tiring, but it builds.", "Slow, reliable progress. Work done now tends to hold.", "A test of patience: delays, duties and a clear view of what is not working."],
  uranus: ["Sudden change, and often a wish for it. Life after this rarely looks like life before.", "Fresh air: new people, new methods, welcome surprises.", "Restlessness and disruption. Plans that were too tight are the first to break."],
  neptune: ["Edges soften. Imagination and compassion rise, and so does confusion about what is real.", "Inspiration comes easily, along with kindness and good dreams.", "Fog: doubt, drift and wishful thinking. Facts are harder to pin down than usual."],
  pluto: ["A deep overhaul. Something ends so that something truer can start.", "Quiet strength: the power to change what has long needed changing.", "Pressure and power struggles, with old habits dragged into the light."]
};

/* The big ages every chart passes through, by planet meeting its own birth place. */
export const CYCLES = {
  "jupiter-conjunct": ["Jupiter return", "Every twelve years Jupiter comes home and a new round of growth begins. In Cancer, tradition points it at family, home, travel and belief."],
  "saturn-square": ["Saturn squares itself", "A checkpoint between Saturn returns. Commitments made at the last one are tested, and the ones that no longer fit are felt as weight."],
  "saturn-opposite": ["Saturn opposition", "Halfway round from the Saturn return. What was built is now in full view, and others have opinions about it."],
  "saturn-conjunct": ["Saturn return", "Saturn comes home after 29 years. The classic coming-of-age, whichever age it is: responsibilities are chosen again on purpose."],
  "uranus-opposite": ["Uranus opposition", "The famous midlife turn. Whatever has been put off for the sake of stability asks loudly to be lived."],
  "neptune-square": ["Neptune squares itself", "A season of doubt about old dreams. Some ambitions dissolve, and what is left is usually closer to the heart."],
  "pluto-square": ["Pluto squares itself", "A hard look at power, control and what has been carried too long. Often read as the deepest of the midlife passages."]
};
/* A progressed Moon spends about two and a half years in each sign and sets the emotional weather. */
export const SEASONS = ["starting over, independence and impatience", "settling, comfort and slow pleasures", "curiosity, moving about and many conversations", "home, family and looking after people", "creativity, romance and wanting to be seen", "sorting out, health routines and useful work", "partnership, balance and other people", "depth, privacy and strong feeling", "travel, study and a wider view", "ambition, structure and carrying more", "friends, causes and breaking from habit", "rest, imagination and letting go"];

export const GUIDE = [
  ["Birth chart", "A map of the sky at the moment of birth. The wheel shows it with the rising sign at the left and the signs running counterclockwise."],
  ["Planets", "Each stands for a part of life. The Sun is identity, the Moon is feeling, Mercury is thought, Venus is love and taste, Mars is drive, Jupiter is growth, Saturn is limits, Uranus is change, Neptune is imagination and Pluto is deep renewal."],
  ["Signs", "Twelve equal slices of the Sun's path, thirty degrees each. A planet's sign describes the style in which it acts."],
  ["Elements", "Signs come in four kinds. Fire acts, earth builds, air thinks and water feels. Counting planets in each gives a chart its balance."],
  ["Houses", "Twelve areas of life, counted from the rising sign. A planet's house says where it acts. Houses depend on the time and place of birth, so they are the least certain part here."],
  ["Rising and midheaven", "Rising is the sign coming up in the east at birth, read as first impressions. The midheaven is the top of the sky, read as career and reputation."],
  ["Conjunct, 0°", "Two planets in the same place. Their meanings merge."],
  ["Sextile, 60°, and trine, 120°", "Easy angles. The two help each other, sometimes so smoothly it goes unnoticed."],
  ["Square, 90°, and opposite, 180°", "Hard angles. A square is friction that pushes for action, and an opposition is a tug-of-war that asks for balance."],
  ["Strong here", "Each planet has signs it rules and one where it is raised. There it is said to work at full strength."],
  ["Transits", "Where the planets are now, measured against the birth chart. This is what most forecasts are made of. Slow planets matter more because they stay longer."],
  ["Passes", "Slow planets often cross the same spot three times: forward, back and forward again. Tradition reads that as a question raised, reworked and settled."],
  ["Retrograde", "A planet that seems to move backward for a while as Earth overtakes it. Read as review and second thoughts. It is a trick of perspective, not a real change of course."],
  ["Eclipses", "New or full moons close enough to the Sun's path to cast a shadow. Read as turning points that play out over about six months."],
  ["Year lord", "An old technique called profection. Each birthday moves the focus on by one house, and the planet ruling that house has the say for the year."],
  ["Progressions", "A slow, symbolic clock in which each day after birth stands for a year of life. The progressed Moon changes sign about every two and a half years."],
  ["Does it work?", "Controlled tests have not found that birth charts predict character or events better than chance. The positions on this page are real; the meanings are a very old language for thinking about a life."]
];
