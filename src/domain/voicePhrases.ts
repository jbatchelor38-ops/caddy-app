/**
 * How golfers say things, spelled out as words, for the speech engine on the
 * phone. It isn't a list of commands: the engine learns which words follow
 * which from these, so new sentences made from the same words are heard too.
 * A word that appears nowhere here can't be heard, so when in doubt, add it.
 * What the words mean is worked out in spoken.ts and ask.ts, never here.
 */

const ONES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCORES = [...ONES, 'ten', 'eleven', 'twelve']
const NAMES = ['par', 'bogey', 'double bogey', 'triple bogey', 'birdie', 'eagle', 'double', 'triple', 'quad']
const PUTTS = ['no putts', 'one putt', 'two putts', 'three putts', 'four putts', 'a putt']
const PENALTIES = ['a penalty', 'one penalty', 'two penalties', 'three penalties', 'one penalty stroke', 'a penalty stroke', 'two penalty strokes']
const CLUBS = [
  'driver', 'putter', 'hybrid', 'rescue', 'wedge', 'iron', 'wood', 'mini driver',
  'two iron', 'three iron', 'four iron', 'five iron', 'six iron', 'seven iron', 'eight iron', 'nine iron',
  'three wood', 'four wood', 'five wood', 'seven wood', 'nine wood',
  'two hybrid', 'three hybrid', 'four hybrid', 'five hybrid', 'six hybrid', 'seven hybrid',
  'pitching wedge', 'gap wedge', 'approach wedge', 'sand wedge', 'lob wedge',
  'forty eight degree wedge', 'fifty degree wedge', 'fifty two degree wedge', 'fifty four degree wedge', 'fifty six degree wedge', 'fifty eight degree wedge', 'sixty degree wedge',
]
const HIT = ['hit', 'chunked', 'topped', 'pulled', 'pushed', 'sliced', 'hooked', 'shanked', 'thinned', 'bladed', 'skied', 'striped', 'crushed', 'smoked', 'flushed', 'chipped', 'pitched', 'punched', 'yanked', 'blocked', 'faded', 'drew', 'muffed', 'whiffed', 'missed', 'laid up with', 'used', 'putted with']
const HOLES = [...ONES, ...TEENS.slice(0, 9)]
const PLACES = ['on the green', 'in the fairway', 'in the rough', 'in the deep rough', 'in the light rough', 'in the first cut', 'in the bunker', 'in the sand', 'in the trap', 'in the greenside bunker', 'in the fairway bunker', 'in the water', 'in the creek', 'in the pond', 'in the lake', 'in the trees', 'in the woods', 'in the pine straw', 'out of bounds', 'on the fringe', 'on the tee', 'on the cart path', 'over the green', 'off the green', 'short of the green', 'left of the green', 'right of the green', 'past the pin', 'near the pin', 'close to the flag', 'behind a tree', 'behind the trees', 'under a tree']
const HOW = ['left', 'right', 'short', 'long', 'straight', 'way left', 'way right', 'a little left', 'a little right', 'just short', 'just long', 'to the left', 'to the right', 'on the left', 'on the right', 'fat', 'thin', 'heavy', 'high', 'low', 'off the toe', 'off the heel', 'pin high', 'too far', 'solid', 'pure', 'clean', 'perfect', 'good', 'great', 'well', 'bad', 'badly', 'terrible']
const SHOTS = ['drive', 'shot', 'swing', 'putt', 'chip', 'pitch', 'punch shot', 'lay up', 'tee shot', 'approach', 'approach shot', 'recovery shot', 'bunker shot', 'sand shot', 'flop shot', 'bump and run', 'knock down', 'slice', 'hook', 'fade', 'draw', 'stinger', 'worm burner', 'pop up', 'mishit', 'practice swing', 'provisional', 'layup', 'punch', 'punch out', 'mulligan']
const LIKE = ['good', 'great', 'nice', 'perfect', 'bad', 'terrible', 'awful', 'poor', 'decent', 'solid', 'low', 'high', 'thin', 'fat', 'big', 'little', 'pretty good', 'really good', 'really bad', 'horrible', 'beautiful', 'lucky', 'unlucky', 'clean']

const an = (w: string) => `${/^(?:eight|eleven|eagle|a[a-z])/.test(w) ? 'an' : 'a'} ${w}`

function build(): Set<string> {
  const out = new Set<string>()
  const add = (...p: string[]) => p.forEach((x) => out.add(x))

  // Scores.
  for (const n of SCORES) {
    const a = an(n)
    add(n, a, `i got ${a}`, `i made ${a}`, `i had ${a}`, `i took ${a}`, `i shot ${a}`, `i scored ${a}`, `got ${a}`, `made ${a}`, `took ${a}`, `had ${a}`, `give me ${a}`, `put me down for ${a}`, `mark me down for ${a}`, `put down ${a}`, `score of ${n}`, `my score was ${a}`, `my score is ${n}`, `that was ${a}`, `it was ${a}`, `actually it was ${a}`, `no it was ${a}`, `no ${a}`, `actually ${a}`, `i actually got ${a}`, `${a} on that one`, `${a} on that hole`, `${a} on this hole`, `okay i took ${a} on that one`, `call it ${a}`, `make that ${a}`, `make that ${a} instead`, `make it ${a}`, `make it ${a} instead`, `change that to ${a}`, `change it to ${a}`, `change my score to ${a}`, `change my last hole to ${a}`, `change the last hole to ${a}`, `set the last hole to ${a}`, `set it to ${a}`, `should be ${a}`, `it should be ${a}`, `that should be ${a}`, `it should have been ${a}`, `last hole was ${a}`, `the last hole was ${a}`, `i meant ${a}`, `oh i meant ${a}`, `i meant to say ${a}`, `i meant to say ${n}`, `oh i meant to say ${a}`, `oh i meant to say ${n}`, `no i said ${a}`, `oh make that ${a}`, `sorry ${a}`, `oh sorry ${a}`, `${n} strokes`, `${n} shots`, `${a} not a`, `i shot ${a} on hole`)
    for (const p of PUTTS) add(`${n} with ${p}`, `${n} and ${p}`, `${n} ${p}`)
    for (const p of PENALTIES) add(`${n} with ${p}`, `${n} and ${p}`)
  }
  for (const r of NAMES) {
    const a = an(r)
    add(r, a, `i made ${r}`, `i made ${a}`, `i got ${a}`, `i got ${r}`, `i had ${a}`, `made ${r}`, `made ${a}`, `for ${r}`, `for ${a}`, `took ${a}`, `give me ${a}`, `that was ${a}`, `that was ${r}`, `easy ${r}`, `make that ${a}`, `make it ${a}`, `change it to ${a}`, `change that to ${a}`, `change my last hole to ${a}`, `change the last hole to ${r}`, `change my last hole to ${r}`, `set the last hole to ${a}`, `last hole was ${a}`, `the last hole was ${a}`, `actually it was ${a}`, `i meant ${a}`, `i meant to say ${a}`, `oh i meant to say ${a}`, `${r} on that hole`, `put me down for ${a}`, `tap in ${r}`)
    for (const p of PUTTS) add(`${r} with ${p}`, `${r} ${p}`, `${r} and ${p}`)
    for (const p of PENALTIES) add(`${r} with ${p}`, `${r} and ${p}`)
  }
  add('double bogey', 'a double', 'triple', 'snowman', 'a snowman', 'hole in one', 'an ace', 'i made an ace', 'i parred it', 'i bogeyed it', 'i birdied it', 'parred', 'bogeyed', 'birdied', 'bogeyed that hole', 'parred that hole', 'i doubled it', 'i tripled it', 'albatross')

  // Putts, penalties, fairways and greens, alone or in the middle of a sentence.
  for (const p of PUTTS) add(p, `with ${p}`, `and ${p}`, `i had ${p}`, `it was ${p}`, `${p} on that one`, `${p} on that hole`, `make that ${p}`, `change it to ${p}`, `actually ${p}`, `i meant ${p}`, `i meant to say ${p}`, `oh i meant to say ${p}`, `only ${p}`, `${p} and`, `${p} missed the fairway`, `${p} hit the fairway`, `${p} missed the green`, `change my putts to`)
  for (const w of ['one', 'two', 'three', 'four']) add(`${w} putted`, `i ${w} putted`, `and ${w} putted`, `${w} putted for par`, `${w} putted for bogey`, `green and ${w} putted`, `right and ${w} putted`, `left and ${w} putted`)
  for (const p of PENALTIES) add(p, `with ${p}`, `and ${p}`, `add ${p}`, `i had ${p}`, `i took ${p}`, `${p} on that hole`, `${p} on that one`, `there was ${p}`, `plus ${p}`, `take off ${p}`, `remove ${p}`)
  add('add a stroke', 'add one stroke', 'add two strokes', 'add one', 'take off a stroke', 'take away a stroke', 'remove a stroke', 'no penalties', 'lost ball', 'i lost a ball', 'i lost my ball', 'took a drop', 'i took a drop', 'i had to drop', 'unplayable')
  for (const v of ['hit', 'missed', 'i hit', 'i missed', 'and hit', 'and missed', 'but missed', 'but hit', 'found', 'i found', 'didn\'t hit']) {
    add(`${v} the fairway`, `${v} the green`, `${v} the green in regulation`)
    if (v.includes('miss')) for (const h of ['left', 'right', 'short', 'long', 'to the left', 'to the right', 'just left', 'just right', 'just short', 'way left', 'way right']) add(`${v} the fairway ${h}`, `${v} the green ${h}`, `${v} it ${h}`, `${v} ${h}`)
  }
  add('fairway hit', 'fairway left', 'fairway right', 'green in regulation', 'up and down', 'got up and down', 'i got up and down', 'didn\'t get up and down', 'chipped in', 'i chipped in', 'holed out', 'holed it', 'i holed it from the bunker', 'sank it', 'i made the putt', 'missed the putt', 'lipped out', 'left it short', 'left the putt short', 'i hit the fairway and missed the green short', 'hit the fairway and the green', 'fairway and green', 'missed both')
  for (const v of ['no chance', 'i had no chance', 'had no chance', 'and no chance', 'never had a chance', 'i didn\'t have a chance']) add(`${v} at the green`, `${v} to hit the green`, `${v} at the green in regulation`, `${v} to hit the green in regulation`)
  add('couldn\'t reach the green in regulation', 'i couldn\'t reach the green in regulation')
  for (const h of HOLES) add(`on hole ${h}`, `hole ${h}`, `on hole ${h} i got a`, `on hole ${h} i made a`, `for hole ${h}`, `change hole ${h} to a`, `make hole ${h} a`, `how do i play hole ${h}`, `hole ${h} was a`, `on number ${h}`)
  for (const h of ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth']) add(`on the ${h}`, `the ${h} hole`, `on the ${h} hole`)
  for (const n of ['three', 'five', 'six', 'ten', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty']) add(`${n} feet`, `${n} foot putt`, `from ${n} feet`, `first putt was ${n} feet`, `my first putt was ${n} feet`, `first putt from ${n} feet`, `about ${n} feet`, `inside ${n} feet`)

  // Shots.
  for (const c of CLUBS) {
    for (const v of HIT) add(`i ${v} my ${c}`, `i ${v} that ${c}`, `${v} my ${c}`)
    add(`my ${c}`, `the ${c}`, `that ${c}`, `use my ${c}`, `use the ${c}`, `use a ${c}`, `i'm hitting ${c}`, `i'm going to hit my ${c}`, `i'll hit ${c}`, `let me hit the ${c}`, `take the ${c}`, `switch to ${c}`, `switch to my ${c}`, `hit a good ${c}`, `hit a great ${c}`, `hit a bad ${c}`, `good ${c}`, `hit ${c}`, `hit the ${c}`, `with my ${c}`, `with the ${c}`, `my ${c} went left`, `my ${c} went right`, `my ${c} came up short`, `my ${c} came up short of the green`, `my ${c} was good`, `how far do i hit my ${c}`, `how far is my ${c}`, `should i hit ${c}`, `should i hit my ${c}`, `is it a ${c}`, `${c} into the`, `${c} to the green`, `${c} on the green`, `${c} left`, `${c} right`, `${c} short`, `${c} long`, `${c} from`, `it was a ${c}`, `that was a ${c}`, `that was my ${c}`, `great ${c} right at the flag`, `${c} and`, `${c} is on the green`)
  }
  for (const v of HIT) {
    add(`i ${v} it`, `${v} it`, `i ${v} that one`, `${v} that one`, `i ${v} that`)
    for (const h of ['left', 'right', 'short', 'long', 'fat', 'thin']) add(`${v} it ${h}`)
  }
  for (const h of HOW) add(h, `hit it ${h}`, `i hit it ${h}`, `it went ${h}`, `went ${h}`, `came up ${h}`, `missed ${h}`, `and ${h}`, `but ${h}`, `ended up ${h}`, `hit that ${h}`, `hit that one ${h}`, `that was ${h}`, `a bit ${h}`, `landed ${h}`)
  for (const l of LIKE) for (const s of SHOTS) add(`that was a ${l} ${s}`, `${l} ${s}`, `hit a ${l} ${s}`)
  for (const s of SHOTS) add(`that was a ${s}`, `that was my ${s}`, `it was a ${s}`, `i hit a ${s}`, `hit a ${s}`, `my ${s}`, `a ${s}`, `the ${s} went`, `my ${s} went`, `had to ${s}`, `${s} from the trees`, `that ${s} was good`, `that ${s} was bad`, `my ${s} was`)
  for (const p of PLACES) add(p, `i'm ${p}`, `it's ${p}`, `my ball is ${p}`, `the ball is ${p}`, `ended up ${p}`, `it ended up ${p}`, `but it ended up ${p}`, `but ended up ${p}`, `and it's ${p}`, `landed ${p}`, `went ${p}`, `it's sitting ${p}`, `finished ${p}`, `now i'm ${p}`, `what if i'm ${p}`, `i'm stuck ${p}`, `from ${p.replace(/^(?:in|on|under|behind) /, '')}`, `what if my ball is ${p}`)
  add('into the water', 'into the trees', 'into the trees on the left', 'into the trees on the right', 'into the bunker', 'into the bunker on the left', 'into the bunker on the right', 'into the woods', 'into the rough', 'hit a tree', 'hit the pin', 'off the tee', 'over the bunker', 'over the water', 'ran through the fairway', 'rolled off the green', 'rolled into', 'bounced', 'plugged', 'buried', 'fried egg', 'stuck it', 'stuck it close', 'kick in', 'tap in', 'gimme', 'good miss', 'bad miss', 'right at it', 'right at the flag', 'right at the pin', 'on line', 'on the front edge', 'back of the green', 'front of the green', 'middle of the green', 'middle of the fairway', 'left side of the fairway', 'right side of the fairway', 'middle of the bunker')
  add('ball above my feet', 'ball was above my feet', 'the ball is above my feet', 'ball below my feet', 'ball was below my feet', 'the ball is below my feet', 'uphill lie', 'downhill lie', 'side hill lie', 'uphill', 'downhill', 'flat lie', 'good lie', 'bad lie', 'nasty lie', 'thick rough', 'tall grass', 'deep grass', 'bare lie', 'hard pan', 'wet', 'muddy', 'divot', 'in a divot', 'leaves', 'on the pine needles')
  add('note', 'make a note', 'add a note', 'take a note', 'note that', 'note wind was swirling', 'note the wind was swirling', 'the wind was', 'wind took it', 'wind got it', 'into the wind', 'downwind', 'cross wind', 'gusty', 'windy', 'it was windy', 'remember that', 'remember this', 'aim more left', 'aim more right', 'next time', 'next time take more club', 'next time hit less club', 'too much club', 'not enough club', 'wrong club', 'pin was in the back', 'pin was in the front', 'the green is fast', 'the greens are slow', 'greens are fast', 'it was slower than i thought', 'faster than i thought', 'broke more than i thought', 'broke left', 'broke right', 'felt good', 'didn\'t feel good', 'felt off balance', 'tempo was quick', 'swung too hard', 'too fast', 'lost my balance', 'came over the top', 'didn\'t finish', 'looked up', 'lifted my head', 'stayed down', 'my back hurts', 'tired', 'nervous', 'i was tired')

  // How a shot felt or finished, told as a story.
  add('caught a gust', 'caught it clean', 'caught it thin', 'good contact', 'good contact but', 'bad contact', 'it drifted', 'drifted left', 'drifted right', 'it leaked right', 'leaked right', 'kicked left', 'kicked right', 'it kicked', 'killed it', 'i killed it', 'splashed it out', 'blasted it out', 'hacked it out', 'clipped a tree', 'clipped a branch', 'hit a root', 'hit a branch', 'the wind held it up', 'held the green', 'spin', 'no spin', 'soft', 'firm', 'greens are firm', 'my grip', 'my stance', 'my rhythm', 'my alignment', 'bad strike', 'good strike', 'everything', 'nothing', 'best drive of the day', 'i keep slicing', 'i keep hooking', 'was way off', 'was great off the tee', 'should have hit more club', 'should have used', 'need to take more club', 'hit the cart path', 'took a mulligan', 'a terrible lie', 'plan for this hole', 'i want to know how far')

  // More than one shot in a breath, named by which one it was.
  for (const n of ['tee shot', 'drive', 'first shot', 'second shot', 'third shot', 'fourth shot', 'fifth shot', 'first', 'second', 'third', 'approach', 'approach shot', 'next shot', 'next one', 'last shot', 'chip', 'pitch', 'second one', 'first one']) {
    for (const v of HIT) add(`${v} my ${n}`, `i ${v} my ${n}`)
    for (const h of ['fat', 'thin', 'good', 'great', 'short', 'long', 'chunked', 'topped', 'perfect']) add(`my ${n} was ${h}`)
    add(`my ${n}`, `the ${n}`, `and my ${n}`, `then my ${n}`, `but my ${n}`, `on my ${n}`, `on the ${n}`, `my ${n} went left`, `my ${n} went right`, `my ${n} was`, `my ${n} came up short`)
  }
  for (const v of HIT) add(`and then i ${v} it`, `and then ${v} my`, `then i ${v} my`, `and ${v} my`, `but i ${v} my`, `then ${v} it`)
  add('off the tee', 'after that', 'both of them', 'both shots', 'chunked both')

  // Questions.
  add('what club should i hit', 'what club should i use', 'which club', 'what club', 'what club here', 'what should i hit', 'what should i hit here', 'what do i hit', 'what do you think', 'what do you recommend', 'what\'s the play', 'what\'s my play', 'what\'s the play here', 'what\'s the smart play', 'what\'s the safe play', 'what\'s my safest option', 'safe play', 'should i lay up', 'should i lay up here', 'where should i lay up', 'should i go for it', 'should i go for the green', 'can i get there', 'can i reach the green', 'can i reach it', 'where should i aim', 'where do i aim', 'where\'s the trouble', 'where is the trouble', 'what\'s the trouble', 'what trouble is ahead', 'any trouble', 'where\'s the water', 'is there water', 'are there bunkers', 'how do i play this hole', 'how should i play this', 'how should i play this hole', 'how have i played this hole', 'how have i played this hole before', 'have i played this hole before', 'what did i do last time', 'what did i do here last time', 'how did i play it last time', 'what\'s the best miss', 'where should i miss', 'where do i miss', 'is it better to miss left or right')
  // Carrying on from the last answer.
  add('why', 'why is that', 'why not', 'but why', 'how come', 'tell me more', 'go on', 'keep going', 'what else', 'anything else', 'explain that', 'are you sure', 'say that again', 'say it again', 'repeat that', 'one more time', 'what was that', 'what did you say', 'what if i lay up', 'what if i lay up here', 'what if i lay up instead', 'if i lay up', 'what about laying up', 'how about laying up', 'lay up to a hundred', 'what if i lay up to a hundred', 'what if i lay up to eighty', 'what does that leave me', 'what does that leave', 'how much does that leave', 'what will i have left', 'how far is left', 'is that safe', 'is that risky', 'how risky is that', 'what\'s the risk', 'what could go wrong', 'what if i miss', 'what if i miss it', 'something safer', 'anything safer', 'that\'s too risky', 'too risky', 'safer', 'can i carry it', 'can i clear it', 'will i clear it', 'how far do i hit it', 'how far do i hit that', 'how far does it go', 'how far does that go', 'the next hole', 'what about the next hole', 'what about the next one', 'how have i played it', 'how do i play it', 'that\'s all', 'that\'s it thanks', 'that\'s everything', 'i\'m done', 'i\'m good', 'i\'m good thanks', 'nothing else', 'goodbye', 'bye', 'got it', 'got it thanks', 'okay thanks', 'okay thank you', 'stop listening')
  for (const t of ['the front', 'the middle', 'the back', 'the pin', 'the flag', 'the water', 'the bunker', 'the bunkers', 'the creek', 'the trees', 'my target', 'the wind', 'the light rough', 'the deep rough', 'from the rough', 'from the deep rough', 'from the bunker', 'from the trees']) add(`what about ${t}`, `how about ${t}`, `and ${t}`)
  for (const c of CLUBS) add(`what about my ${c}`, `what about the ${c}`, `what about a ${c}`, `how about the ${c}`, `how about my ${c}`, `what if i hit my ${c}`, `what if i hit the ${c}`, `what if i use my ${c}`, `why not the ${c}`, `why not my ${c}`, `can i hit my ${c}`, `can i get there with my ${c}`, `is ${c} enough`)
  for (const t of ['the green', 'the pin', 'the flag', 'the hole', 'the front', 'the middle', 'the back', 'the front of the green', 'the middle of the green', 'the back of the green', 'the center', 'the bunker', 'the water', 'the creek', 'the trees', 'the fairway', 'the target', 'carry the water', 'carry the bunker', 'clear the water', 'clear the trees', 'lay up']) add(`how far to ${t}`, `how far is it to ${t}`, `what's the yardage to ${t}`, `what's the distance to ${t}`, `yardage to ${t}`, `distance to ${t}`, `how many yards to ${t}`)
  add('how far', 'how far is it', 'how far am i', 'how far do i have', 'how far out am i', 'how many yards', 'what\'s the yardage', 'yardage', 'what do i have left', 'what does it play like', 'what\'s it playing', 'plays like', 'how\'s the wind', 'what\'s the wind', 'what\'s the wind doing', 'how much wind is there', 'which way is the wind', 'how much does the wind matter', 'is it uphill', 'is it downhill', 'what\'s the slope')
  add('what\'s my score', 'what is my score', 'how am i doing', 'how am i playing', 'what am i shooting', 'am i over par', 'where do i stand', 'how many over am i', 'how many putts do i have', 'what do i need to break eighty', 'how do i break ninety', 'how do i break a hundred', 'how do i break eighty', 'can i break ninety', 'what\'s my handicap', 'my handicap', 'what do i average', 'what\'s my average', 'my distances', 'what are my distances', 'what\'s my weakest area', 'what\'s my weakness', 'what should i practice', 'what should i work on', 'how was my last round', 'how did my last round go', 'how is my putting', 'how\'s my putting', 'how\'s my driving', 'how\'s my chipping', 'which club am i most consistent with', 'what\'s my best club', 'what\'s my worst club', 'what does my caddy log say', 'what does my log say', 'what are my notes', 'pre shot routine', 'my routine', 'help me calm down', 'i\'m nervous', 'i\'m frustrated', 'i had a bad hole', 'give me a tip', 'any tips', 'help', 'what can you do', 'warm up', 'how should i warm up', 'what games can i play', 'what par is this', 'what hole is this')
  for (const t of TENS) for (const o of ['', ...ONES]) {
    const n = `${t}${o && ` ${o}`}`
    add(n, `${n} yards`, `what about ${n}`, `what if it's ${n}`, `went ${n} yards`, `about ${n} yards`, `from ${n}`, `what club for ${n}`)
    if (/^(?:sixty|seventy|eighty|ninety)$/.test(t) && !o) add(`break ${n}`, `shoot ${n}`)
  }
  for (const h of ['one', 'two']) {
    for (const t of [...TENS, ...TEENS]) add(`${h} ${t}`, `what about ${h} ${t}`, `what if it's ${h} ${t}`, `${h} ${t} yards`, `${h} ${t} five`, `${h} ${t} out`, `from ${h} ${t}`, `what club for ${h} ${t}`, `what club from ${h} ${t}`, `it went ${h} ${t}`, `it's ${h} ${t}`, `i have ${h} ${t}`, `it's ${h} ${t} to the pin`, `${h} hundred ${t} yards`, `${h} hundred and ${t}`)
    for (const t of ONES) add(`${h} oh ${t}`)
    add(`${h} hundred`, `${h} hundred yards`)
  }
  add('a hundred', 'a hundred yards', 'a hundred and fifty', 'a hundred and twenty five', 'three hundred yards', 'half swing', 'three quarter swing', 'full swing', 'easy swing', 'a half', 'choke down', 'choked down')

  // Talking to the card on screen, and small words that open or close a sentence.
  add('yes', 'yeah', 'yep', 'yup', 'yes please', 'no', 'nope', 'no thanks', 'okay', 'ok', 'correct', 'right', 'that\'s right', 'that\'s correct', 'wrong', 'that\'s wrong', 'that\'s not right', 'save', 'save it', 'save that', 'confirm', 'looks good', 'sounds good', 'do it', 'cancel', 'cancel that', 'don\'t save', 'don\'t save it', 'never mind', 'forget it', 'stop', 'done', 'undo', 'undo that', 'undo it', 'undo the last one', 'take that back', 'take it back', 'scratch that', 'delete that', 'delete the last one', 'go back', 'that\'s it', 'thanks', 'thank you', 'thanks caddy')
  for (const w of ['oh', 'okay', 'so', 'well', 'actually', 'um', 'uh', 'alright', 'hey caddy', 'caddy', 'and', 'and then', 'then', 'i think', 'please', 'sorry', 'no wait', 'wait']) add(`${w} i got a`, `${w} i hit`, `${w} i made`, `${w} it was`, `${w} that was a`, `${w} i missed`, `${w} what`, `${w} how far`, `${w} change`, `${w} make that`, `${w} i had a`, `${w} my`, `${w} give me`)
  add('the', 'a', 'an', 'and', 'but', 'with', 'on', 'in', 'to', 'of', 'at', 'for', 'from', 'then', 'there', 'here', 'this', 'that', 'it', 'is', 'was', 'were', 'one more', 'another', 'again', 'also', 'plus', 'minus', 'total', 'after that', 'before that', 'next', 'last', 'first', 'second', 'third', 'instead', 'not', 'just', 'maybe', 'probably', 'about', 'almost', 'really', 'very', 'too', 'some', 'more', 'less', 'still', 'only', 'because', 'when', 'while', 'where', 'who', 'why', 'how', 'today', 'tournament', 'round', 'score', 'card', 'scorecard', 'hole', 'holes', 'front nine', 'back nine', 'nine holes', 'cart', 'golf', 'ball', 'balls', 'club', 'clubs', 'bag', 'stroke', 'strokes', 'yard', 'yards', 'foot', 'feet', 'i', 'my', 'me', 'we', 'he', 'she', 'they', 'them', 'you', 'your', 'our', 'his', 'her', 'its', 'can', 'could', 'would', 'will', 'did', 'does', 'do', 'don\'t', 'didn\'t', 'wasn\'t', 'can\'t', 'got', 'get', 'go', 'going', 'went', 'took', 'take', 'played', 'play', 'playing', 'hitting', 'aimed', 'aiming', 'tried', 'trying', 'wanted', 'thought', 'should', 'have', 'has', 'had', 'been', 'feels', 'felt')
  return out
}

/** Said most, so a close call goes their way. */
const COMMON = [
  ...SCORES.slice(1, 8).flatMap((n) => [`${n} with two putts`, `${n} one putt`, `${n} two putts`, `i got ${an(n)}`, `i made ${an(n)}`, `make that ${an(n)} instead`, `give me ${an(n)}`]),
  ...NAMES.slice(0, 5).flatMap((r) => [`change my last hole to ${an(r)}`, `change that to ${an(r)}`, `i made ${an(r)}`]),
  'hit the fairway', 'i hit the fairway', 'missed the fairway left', 'missed the fairway right', 'missed the green short', 'up and down', 'got up and down', 'add one penalty stroke', 'add a penalty', 'add one penalty',
  'what should i hit', 'what club should i hit', 'should i use', 'should i hit', 'should i lay up', 'what\'s my score', 'how far to the middle', 'can i carry the bunker', 'can i carry the water', 'from here', 'on this hole', 'where should i miss', 'should i miss',
  'i chunked it', 'chunked it', 'i chunked that', 'i topped my', 'i topped it', 'hit it thin', 'hit it fat', 'missed it right', 'missed it left', 'undo that', 'down the middle', 'out from the trees', 'i had to punch out', 'to the right', 'to the left', 'short of the green', 'yards short', 'the last score', 'undo that last score', 'right rough', 'left rough', 'into the right rough', 'into the left rough',
]
const COMMON_WEIGHT = 6

/** After a yes-or-no question, those are by far the likeliest words, and too short to tell from "yards" otherwise. */
export const YES_OR_NO: string[] = ['yes', 'yes', 'yeah', 'yep', 'no', 'no', 'nope', 'yes please', 'save it', 'don\'t save it', 'no thanks'].flatMap((w) => Array.from({ length: 300 }, () => w))

let made: string[] | undefined

/**
 * Everything the engine listens for: the phrases above, plus the names only
 * your own bag and courses have.
 */
export function voicePhrases(own: { clubs?: string[]; places?: string[] } = {}): string[] {
  made ??= [...build(), ...Array.from({ length: COMMON_WEIGHT }, () => COMMON).flat()]
  const words = (s: string) => s.toLowerCase().replace(/[\u2019]/g, '\'').replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim()
  const extra = new Set<string>()
  for (const c of own.clubs ?? []) {
    const w = words(c)
    if (w) [w, `my ${w}`, `use my ${w}`, `i hit my ${w}`].forEach((x) => extra.add(x))
  }
  for (const p of own.places ?? []) {
    const w = words(p)
    if (!w) continue
    extra.add(w)
    for (const n of ONES) extra.add(`how do i play ${w} ${n}`)
  }
  return [...made, ...extra].concat('[unk]')
}
