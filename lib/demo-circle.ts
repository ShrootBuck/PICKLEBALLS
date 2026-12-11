// A fixed month lets people share a post and come back to the same conversation.
export const crew = {
  sam: {
    name: "Sam Vega",
    bio: "Builds things out of balsa wood. Has the library's least official lab assistant.",
  },
  june: {
    name: "June Park",
    bio: "Rhythm guitar, occasional lead guitar, full-time borrower of other people's picks.",
  },
  eli: {
    name: "Eli Reyes",
    bio: "Runs the projector at film club. Will stay through the credits even at home.",
  },
  tess: {
    name: "Tess Bell",
    bio: "Sketchbook in one pocket, paperback in the other. Makes the posters around here.",
  },
};
export type CrewId = keyof typeof crew;
export const crewIds = Object.keys(crew) as CrewId[];
export const archiveWeeks = [
  { start: "2026-12-09", label: "Dec 9–11" },
  { start: "2026-12-02", label: "Dec 2–8" },
  { start: "2026-11-25", label: "Nov 25–Dec 1" },
  { start: "2026-11-18", label: "Nov 18–24" },
  { start: "2026-11-11", label: "Nov 11–17" },
];
export const pendingProof = "physics-problem-set";
type Reply = [author: CrewId, body: string];
type Kind = "Proof" | "Check-in" | "Streak" | "Screen time";
type Evidence = {
  note?: string;
  photo?: "bridge" | "guitar";
};
export const photos = {
  bridge:
    "Sam's balsa truss bridge between two stacks of books, with a yellow rubber duck on the deck.",
  guitar:
    "June's red electric guitar on a denim jacket beside a practice metronome.",
};
export type DemoPost = {
  slug: string;
  date: string;
  author: CrewId;
  kind: Kind;
  title: string;
  body: string;
  replies: Reply[];
  evidence?: Evidence;
};
function post(
  date: string,
  slug: string,
  author: CrewId,
  kind: Kind,
  title: string,
  body: string,
  replies: Reply[],
  evidence?: Evidence,
): DemoPost {
  return {
    date: `2026-${date}`,
    slug,
    author,
    kind,
    title,
    body,
    replies,
    evidence,
  };
}
export function prettyDate(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
export function weekFor(date: string) {
  return (
    archiveWeeks.find((week) => date >= week.start) ??
    archiveWeeks[archiveWeeks.length - 1]
  );
}
export function archiveHref(start: string) {
  return start === archiveWeeks[0].start ? "/demo" : `/demo?week=${start}`;
}
export const demoPosts: DemoPost[] = [
  post(
    "12-11",
    pendingProof,
    "sam",
    "Proof",
    "Physics problem set",
    "Last problem said “assume a massless bridge.” Inspector Waddles weighed 48 grams and declined to be ignored. My actual answer is in the notebook.",
    [
      ["june", "Hang on, why does the left stack take twice as much weight?"],
      [
        "sam",
        "The duck is closer to it. Take moments about the left stack and the left force drops out. Wrote out the numbers below.",
      ],
      [
        "eli",
        "The photo credit should say Tess. I only made the duck look thoughtful.",
      ],
    ],
    {
      photo: "bridge",
      note: "Problem 6 · A 60 cm bridge rests on two supports. A 0.48 N load sits 20 cm from the left. Ignore the bridge's own weight.\n\nMoments about the left support: R(right) × 0.60 m = 0.48 N × 0.20 m. So R(right) = 0.16 N.\n\nVertical forces: R(left) + 0.16 N = 0.48 N. R(left) = 0.32 N. Check: moving the duck to the middle gives 0.24 N on each side.",
    },
  ),
  post(
    "12-11",
    "chapter-six",
    "tess",
    "Streak",
    "A little reading, every day",
    "Seven nights in a row. Finally finished chapter six on the bus and missed my stop by one. Book gets four stars; transit experience gets two.",
    [
      ["eli", "Did the bookmark survive?"],
      ["tess", "Bus transfer number THREE is now on active duty."],
    ],
  ),
  post(
    "12-11",
    "chemistry-notes",
    "sam",
    "Proof",
    "Chemistry notes",
    "Redid the dilution page in ink. Here is the one example I want on my flash card before the quiz.",
    [["tess", "Saved. I always forget the final volume includes the water."]],
    {
      note: "To make 100 mL of 0.20 M solution from 1.0 M stock: V₁ = (0.20 × 100) / 1.0 = 20 mL. Measure 20 mL stock, then add water up to the 100 mL mark.",
    },
  ),
  post(
    "12-10",
    "quiet-intro",
    "june",
    "Proof",
    "Play the quiet intro without rushing",
    "Counted four whole bars before coming in. Eli listened from the hall and thought the amp was broken. That's growth.",
    [
      [
        "eli",
        "I was holding a spare cable. I believed in you and also in the cable.",
      ],
    ],
    {
      photo: "guitar",
      note: "Practice log · 72 BPM. Three clean takes of bars 1–8. Take two had the nicest slide into the last chord.",
    },
  ),
  post(
    "12-10",
    "poster-on-the-wall",
    "tess",
    "Check-in",
    "Somebody took a tear-off",
    "Walked past our screening poster and the first little paper tab for the encore was gone. Stood there pretending to tie my shoe so I could look at it another second.",
    [
      [
        "june",
        "The second tab was me. I already know the time. I just wanted one.",
      ],
    ],
  ),
  post(
    "12-09",
    "end-credits",
    "eli",
    "Proof",
    "Give everybody their credit",
    "Final export has sound, captions, and everyone's name spelled right. The duck got a credit because the actor release was one wet footprint.",
    [
      [
        "sam",
        "Could you send the caption file too? My grandpa watches with the sound off.",
      ],
      ["eli", "Yep. Captions are baked into the copy for him."],
    ],
    {
      note: "End card · Bridge by Sam Vega / Score by June Park / Titles and stills by Tess Bell / Picture edit by Eli Reyes / Inspection by Waddles.",
    },
  ),
  post(
    "12-09",
    "desk-reclaimed",
    "sam",
    "Check-in",
    "I can see my desk again",
    "Put the spare dowels in a pasta jar. My mom came in, looked at the desk, and asked if I'd quit engineering.",
    [
      [
        "tess",
        "Label the jar before somebody makes structurally sound spaghetti.",
      ],
    ],
  ),
  post(
    "12-08",
    "poster-proof",
    "tess",
    "Proof",
    "Print the two-color poster",
    "First good print for the encore screening is drying on top of the washing machine. If anyone starts a spin cycle before dinner my credit sequence will have motion blur.",
    [
      [
        "eli",
        "The little duck silhouette reads from across the room. Keep that one.",
      ],
    ],
    {
      note: "Print notes · Navy ink first, apricot second. Leave a 3 mm overlap under the sun. Registration marks outside the trim. Six usable copies out of eight.",
    },
  ),
  post(
    "12-08",
    "metronome-friend",
    "june",
    "Streak",
    "Ten minutes before plugging in",
    "Made it to ten days of unplugged warmups. I can hear my fingers squeak now. I preferred my earlier theory that a mouse lived in the amp.",
    [["sam", "Please inform the mouse its lease is up."]],
  ),
  post(
    "12-07",
    "phone-in-case",
    "june",
    "Screen time",
    "The guitar case experiment",
    "Last week's daily average was 2h 38m, down from 3h 12m. The phone lives in the guitar case during homework. Taking it out means facing the guitar I said I'd practice.",
    [["tess", "Mine would just be a very expensive phone case."]],
  ),
  post(
    "12-07",
    "caption-check",
    "eli",
    "Proof",
    "Watch the cut on mute",
    "Found two places where the joke only worked if you heard June. Added captions and left enough time to read them before cutting back to the bridge.",
    [["june", "Thank you for spelling it [one extremely lonely guitar note]."]],
    {
      note: "00:14 [wood creaks] · 00:16 [one extremely lonely guitar note] · 00:19 Sam: It held, actually.",
    },
  ),
  post(
    "12-06",
    "quiet-table",
    "sam",
    "Check-in",
    "No lab today",
    "Sat at our usual table with absolutely no bridge equipment. We played cards. It took Eli six hands to realize we weren't keeping score.",
    [
      ["eli", "Then why was Tess drawing all those little lines?"],
      ["tess", "Drawing your eyebrows. Sorry."],
    ],
  ),
  post(
    "12-06",
    "bookmark",
    "tess",
    "Check-in",
    "Found a bus transfer in my book",
    "Apparently November me thought December me would need an expired ticket and a reminder to buy eggs. November me was half right.",
    [
      ["sam", "Did you buy the eggs?"],
      ["tess", "I missed the bus."],
    ],
  ),
  post(
    "12-05",
    "opening-night",
    "june",
    "Proof",
    "Play the ninety-second score live",
    "One wrong chord in rehearsal. None in the actual screening. Mom filmed her own thumb for the first twelve seconds and honestly it fits the movie.",
    [
      [
        "eli",
        "The room laughed right on the cut to Waddles. Actual people, in a room.",
      ],
    ],
    {
      note: "Cue sheet · Start after the pencil hits the desk. Loop G–Em twice. Hold C under the slow push in. Cut on the duck.",
    },
  ),
  post(
    "12-05",
    "back-row",
    "eli",
    "Check-in",
    "Fourteen people came",
    "We put out twelve chairs and had to steal two from chess club. I have never been so happy to carry furniture.",
    [
      [
        "sam",
        "I sat behind my dad. He leaned over to his neighbor and whispered 'that's our kitchen scale'.",
      ],
    ],
  ),
  post(
    "12-04",
    "sound-check",
    "eli",
    "Proof",
    "Test sound from the back row",
    "Laptop sounded fine. On the projector the bass made a ceiling tile buzz in B flat. Moved the speaker off the radiator.",
    [["june", "That tile has better relative pitch than I do."]],
    {
      note: "Room check · Dialogue audible in all four corners. Speaker on folded towel. Projector volume 60%, laptop 75%. Marked both knobs with paper tape.",
    },
  ),
  post(
    "12-04",
    "first-pages",
    "tess",
    "Streak",
    "Start the ten-page bedtime habit",
    "Putting a book on the pillow before school so I physically have to pick it up tonight. Book is heavy enough to negotiate on my behalf.",
    [["eli", "The librarian suggested a bookmark. You escalated."]],
  ),
  post(
    "12-03",
    "full-load",
    "sam",
    "Proof",
    "Test the bridge with a full bottle",
    "Three hundred grams for sixty seconds. Nothing snapped. June did the entire countdown in a golf commentator voice.",
    [["june", "An exquisite performance from the glue this afternoon."]],
    {
      note: "Load trial · 100 g for 60 s, 200 g for 60 s, 300 g for 60 s. Center sag at 300 g: 3 mm. After unloading: under 1 mm.",
    },
  ),
  post(
    "12-03",
    "backwards-credit",
    "tess",
    "Check-in",
    "Today's spelling champion",
    "Lettered the word DIRECTOR backwards on the tracing paper. Held it up to the light and got about five seconds of feeling like a genius.",
    [["eli", "I'm updating my résumé to ROTCERID."]],
  ),
  post(
    "12-02",
    "second-cut",
    "eli",
    "Proof",
    "Get the film below two minutes",
    "Cut the thirty-second opening shot of a backpack. I liked the backpack. The backpack had no stake in the outcome.",
    [["tess", "Thank you for your service, backpack."]],
    {
      note: "Rough cut 2:18 → screening cut 1:31. Kept the dropped-pencil sound across the cut so the camera angle change feels intentional.",
    },
  ),
  post(
    "12-02",
    "spare-pick",
    "june",
    "Check-in",
    "Pick inventory",
    "Owned one pick at breakfast. Found three in the laundry. Lost two at rehearsal. Please do not make this a physics problem.",
    [["sam", "Assume a frictionless hoodie."]],
  ),
  post(
    "12-01",
    "title-cards",
    "tess",
    "Proof",
    "Letter the opening titles",
    "Made three versions. We picked the one I drew while waiting for the other two to dry. Extremely disrespectful of my planning.",
    [["eli", "It looks like the bridge itself is talking. Perfect."]],
    {
      note: "Opening card · LOAD BEARING / a very short film. Ink on index card, shot from above. Leave the dot of blue paint in the bottom left.",
    },
  ),
  post(
    "12-01",
    "wobble",
    "sam",
    "Check-in",
    "A two-millimeter problem",
    "Found the wobble. One foot sat on a book jacket and the other on bare cardboard. The bridge was innocent. The dust jacket has lawyered up.",
    [["tess", "Finally, a book cover you CAN judge."]],
  ),
  post(
    "11-30",
    "screen-time-baseline",
    "june",
    "Screen time",
    "A baseline before I try anything clever",
    "Daily average 3h 12m last week. Forty-three minutes of Wednesday was looking for a song I already owned. Trying the phone-in-guitar-case thing tomorrow.",
    [
      ["eli", "What was the song?"],
      ["june", "Voice Memo 47. Obviously."],
    ],
  ),
  post(
    "11-30",
    "shot-list",
    "eli",
    "Proof",
    "Get pickup shots before the light goes",
    "Missed sunset yesterday. Today I taped the bus timetable to the shot list. Made it with four minutes and exactly one tripod leg that locks.",
    [
      [
        "sam",
        "The shaky take looks like the duck is breathing. Keep a backup.",
      ],
    ],
    {
      note: "Pickups · Glue squeeze at table height; duck entering frame from right; wide shot of both supports. Recorded 20 seconds of room tone before packing up.",
    },
  ),
  post(
    "11-29",
    "first-warmup",
    "june",
    "Streak",
    "Ten minutes, unplugged",
    "Starting with the guitar unplugged so I can't spend all ten minutes choosing reverb. Set a kitchen timer. It smells like garlic.",
    [["sam", "Italian seasoning is a valid tone setting."]],
  ),
  post(
    "11-29",
    "book-drop",
    "tess",
    "Check-in",
    "Library book rescue",
    "Found the overdue paperback under a stack of bridge diagrams. The librarian waived the fine after I returned it. I did not mention what we'd been using the dictionaries for.",
    [["sam", "Structural reference material."]],
  ),
  post(
    "11-28",
    "first-take",
    "eli",
    "Check-in",
    "Shot the whole test sideways",
    "It looked cinematic until I played it on the projector and everyone tilted their heads. I have labeled the top of my tripod TOP.",
    [["june", "I liked audience participation cinema."]],
  ),
  post(
    "11-28",
    "poster-ink",
    "tess",
    "Proof",
    "Mix an orange we can print twice",
    "Wrote the ratio down this time. Last week's mixing notes just said 'more orange' and then, in bigger letters, 'NO'.",
    [["june", "It's the exact color of the good cafeteria peaches."]],
    {
      note: "Ink recipe · 4 parts yellow, 1 part magenta, a dab of white. Swatch on uncoated paper. Dry sample reads darker than wet mix.",
    },
  ),
  post(
    "11-27",
    "string-change",
    "june",
    "Proof",
    "Change the high E",
    "Did it over a towel this time so the little wire ends didn't disappear into the carpet. My socks thank me.",
    [["eli", "The tuner on your phone is still named Emotional Support Fork."]],
    {
      note: "Practice note · Stretch gently, retune, repeat. First G chord stayed in tune after the third pass.",
    },
  ),
  post(
    "11-27",
    "holiday-shift",
    "sam",
    "Check-in",
    "Lab moved to the kitchen",
    "The bridge spent Thanksgiving in a cake tin because my aunt needed the table. Every cousin opened it expecting pie.",
    [["tess", "Disappointment is a load case you hadn't considered."]],
  ),
  post(
    "11-26",
    "family-screening",
    "eli",
    "Check-in",
    "Thanksgiving test audience",
    "Showed Grandma the first cut. She asked why the duck wanted to cross. Nobody else has given me a note that good.",
    [["sam", "I don't know either and I live with him."]],
  ),
  post(
    "11-26",
    "biscuit-notes",
    "june",
    "Proof",
    "Write down Nana's biscuit recipe",
    "She said 'a handful' and I quietly weighed the flour bowl before and after. She caught me and made me wash everything.",
    [["tess", "Honestly a reasonable licensing agreement."]],
    {
      note: "Margin notes · Freeze butter before grating. Fold the dough like a letter twice. Nana's 'hot oven' was set to 425°F. Pull when the edges go gold.",
    },
  ),
  post(
    "11-25",
    "bridge-jig",
    "sam",
    "Proof",
    "Make two sides that match",
    "Built the second truss directly on top of the first with wax paper between them. Peeling them apart felt like separating a very nervous grilled cheese.",
    [["eli", "I got the peel on camera. May use it for the opening."]],
    {
      note: "Assembly note · Pin first side to corkboard, cover with wax paper, then line up second-side joints over the first. Let both dry flat overnight.",
    },
  ),
  post(
    "11-25",
    "bad-drawings",
    "tess",
    "Streak",
    "Seven bad drawings",
    "One drawing a day for a week. Today's is my left shoe. Yesterday's was supposed to be my dad and looks more like today's shoe.",
    [["june", "I recognized him from the laces."]],
  ),
  post(
    "11-24",
    "library-take",
    "eli",
    "Proof",
    "Record a minute of library sound",
    "Tried to record silence. Got a zipper, two page turns and someone whispering 'are you recording silence?' That's the take we're using.",
    [["tess", "Please credit me as Whisper, uncredited."]],
    {
      note: "Room tone · North table, 4:12 pm. Keep the first 18 seconds under the opening titles. Fade before the chair squeak.",
    },
  ),
  post(
    "11-24",
    "rain-on-the-bus",
    "june",
    "Check-in",
    "A rhythm from the bus",
    "Windshield wipers were slightly out of time with the turn signal. Recorded them and tapped a melody on my lunchbox. It's in the movie now, apparently.",
    [["eli", "Please send the raw memo. The lunchbox has excellent attack."]],
  ),
  post(
    "11-23",
    "sag-table",
    "sam",
    "Proof",
    "Measure sag without touching the deck",
    "Taped graph paper to a cereal box behind the bridge. Now we can read the center height from the side without poking it with a ruler. A major advance in the field of not poking things.",
    [
      [
        "tess",
        "Leave my cereal box untrimmed. The maze on the back is unfinished.",
      ],
    ],
    {
      note: "Trial 1 · No load: 42 mm above table. With 100 g: 41 mm. Removed load: 42 mm. Read at eye level to avoid parallax.",
    },
  ),
  post(
    "11-23",
    "snack-budget",
    "tess",
    "Check-in",
    "Art department budget report",
    "Two dollars for index cards, three for pretzels. I am counting the pretzels as charcoal because I drew them first.",
    [["eli", "Finance approved this because Finance ate five."]],
  ),
  post(
    "11-22",
    "bus-stop-studies",
    "tess",
    "Proof",
    "Sketch the same stop from three seats",
    "Same bench looked completely different through the scratched window. The woman next to me asked if I was drawing the timetable. Fair.",
    [
      [
        "sam",
        "The third one looks like a movie still. Can we use it on a poster?",
      ],
    ],
    {
      note: "Sketchbook · Seat one: frame the bench between poles. Seat two: crop the sign. Seat three: reflections over the bench. Keep the empty space at the top for type.",
    },
  ),
  post(
    "11-22",
    "sunday-off",
    "june",
    "Check-in",
    "Skipped the metronome today",
    "Tried to practice annoyed and managed to get more annoyed in perfect time. Put it away and took the dog around the block.",
    [["tess", "Glad you went. That walk counts as a Sunday."]],
  ),
  post(
    "11-21",
    "three-chords",
    "june",
    "Proof",
    "Keep the chord change in time",
    "Played G to Em to C without stopping to look down. Celebrated so hard I missed the next G.",
    [["eli", "The little pause actually works for a cut. Send it?"]],
    {
      note: "Tempo ladder · 60 BPM clean, 66 clean, 72 one buzz on C. Next session starts at 66. Leave the fingers down until the last eighth note.",
    },
  ),
  post(
    "11-21",
    "casting-call",
    "eli",
    "Check-in",
    "Our lead actor has arrived",
    "The yellow duck Sam found under the sink is camera-ready, available every Saturday, and hasn't asked to see the script. Strongest audition so far.",
    [
      [
        "sam",
        "His name is Inspector Waddles and he takes payment in dry towels.",
      ],
    ],
  ),
  post(
    "11-20",
    "first-load",
    "sam",
    "Proof",
    "Test the first glued joint",
    "Hung a pencil case from the test triangle. Joint held. String slipped. Pencil case opened. We have gathered excellent data on the floor.",
    [["june", "I found your eraser in the bell of my guitar case."]],
    {
      note: "Joint sample A · Failure was at the knot, not the glue line. Retest with a loop and a sealed load bag. Mark the joint before loading.",
    },
  ),
  post(
    "11-20",
    "opening-sound",
    "eli",
    "Check-in",
    "The pencil hit the floor in tune",
    "Listened back to yesterday's audio. That one dropped pencil makes a much better opening than the stock drum hit I was going to use.",
    [["june", "Please do not tune the rest of the stationery."]],
  ),
  post(
    "11-19",
    "sketch-start",
    "tess",
    "Streak",
    "Draw one thing badly on purpose",
    "Day one. Drew the stapler. It looks like a small whale with a desk job. Tomorrow I'll give it coworkers.",
    [["eli", "Can we get the whale on payroll?"]],
  ),
  post(
    "11-19",
    "battery-check",
    "eli",
    "Proof",
    "Pack a camera bag that actually works",
    "Numbered the batteries with tape. Battery 2 lasted nine minutes, so its new job is holding down the list of batteries.",
    [["sam", "We love a lateral career move."]],
    {
      note: "Bag list · Tested battery 1, charger, clean SD card, headphones, tripod plate. Clip the plate to the camera before leaving home.",
    },
  ),
  post(
    "11-18",
    "triangle-template",
    "sam",
    "Proof",
    "Cut the cardboard truss template",
    "First pattern fit the page beautifully and was exactly two centimeters too short. Taped another strip on. World's least glamorous extension project.",
    [["tess", "Keep the patched corner. Now everyone knows which side is up."]],
    {
      note: "Template · 60 cm span. Six equal bays at 10 cm. Mark all seven lower nodes before drawing diagonals so rounding doesn't accumulate.",
    },
  ),
  post(
    "11-18",
    "song-title",
    "june",
    "Check-in",
    "Named our score",
    "Working title is Glue Drying in E Minor. Sam asked whether the glue dries faster in major. I regret encouraging questions.",
    [["sam", "Submitting a grant proposal as we speak."]],
  ),
  post(
    "11-17",
    "film-pitch",
    "eli",
    "Proof",
    "Pitch a film we can finish",
    "Teacher asked what happens in our movie. 'A bridge either holds or it doesn't.' She said that's the clearest pitch we've given her.",
    [["june", "Very rude to my abstract lunchbox opera."]],
    {
      note: "Pitch card · One table, one test, four friends. Follow the build from first sketch to first load. Ninety seconds. Borrow the projector for the last Friday screening.",
    },
  ),
  post(
    "11-16",
    "library-seat",
    "tess",
    "Check-in",
    "Claimed the good table",
    "There is exactly one library seat where the afternoon sun doesn't hit the laptop screen. We have agreed to rotate it. Nobody mentioned the wobbly chair until after I sat down.",
    [["sam", "Saving this as our first engineering brief."]],
  ),
  post(
    "11-15",
    "practice-bench",
    "june",
    "Proof",
    "Find a practice time that sticks",
    "Ten minutes between the bus and dinner. Wrote it on the back of my amp with masking tape because calendars have been too polite about this.",
    [
      ["tess", "You're allowed to have dinner even if you miss a day, right?"],
      ["june", "Yes. Dinner is the one streak I never break."],
    ],
    {
      note: "First session · G, Em, C. One minute each, then play through twice. Stop before dinner gets cold.",
    },
  ),
  post(
    "11-14",
    "paper-bridge",
    "sam",
    "Proof",
    "Bridge the gap with one sheet of paper",
    "Flat sheet folded immediately. Accordion folds held eleven pennies. We ran out of pennies before we ran out of curiosity.",
    [["eli", "Borrow my coins. I want to see the sequel."]],
    {
      note: "Trial notes · Same sheet, same 12 cm gap. Flat: 1 penny. Eight accordion folds: 11 pennies. Keep the folds running in the direction of the span.",
    },
  ),
  post(
    "11-13",
    "film-club-key",
    "eli",
    "Check-in",
    "We got the projector key",
    "It's attached to a wooden spoon so nobody forgets to give it back. Carried it through lunch and got asked to stir three things.",
    [
      ["june", "Were any of them soup?"],
      ["eli", "Disturbingly, no."],
    ],
  ),
  post(
    "11-12",
    "chem-card",
    "sam",
    "Proof",
    "Make one flash card I actually understand",
    "I used to memorize where the decimal went. Tess made me say the units out loud. Horrible experience. It worked.",
    [
      [
        "tess",
        "I made you say them at a normal volume. You chose the announcer voice.",
      ],
    ],
    {
      note: "Front · Where did the units go? Back · 0.25 mol / 0.50 L = 0.50 mol/L. Write the denominator before reaching for the calculator.",
    },
  ),
  post(
    "11-11",
    "crew-roll-call",
    "tess",
    "Check-in",
    "Table by the outlets, after school",
    "Made us a circle because our group chat is 80% asking who has the charger. Put one thing in here you want to finish before winter break. Small things count.",
    [
      [
        "sam",
        "A bridge that can hold something heavier than a strongly worded email.",
      ],
      ["june", "One song all the way through."],
      [
        "eli",
        "One very short movie. Sam, how do you feel about being filmed making that bridge?",
      ],
    ],
  ),
];
