export type ChangelogEntry = {
  // Milliseconds since the Unix epoch (Date.now()). Day grouping and time labels
  // are derived at render time, so entries never carry display strings.
  timestamp: number;
  title: string;
  description: string;
};

export const changelogEntries: ChangelogEntry[] = [
  {
    timestamp: 1798848646962,
    title: "More attachments and larger videos",
    description:
      "Attach up to 10 photos and videos in total to a check-in, proof, or reply. Each video can be up to 10 GB. Photos still have a 100 MB limit.",
  },
  {
    timestamp: 1798578265245,
    title: "Share sleep from Apple Health",
    description:
      "Open Sleep under Squad on iPhone to share your full sleep history, including times, stages and naps. Choose each circle separately. New nights sync automatically, and everyone in that circle can explore them on mobile or web.",
  },
  {
    timestamp: 1798577119505,
    title: "Sleep tracking has ended",
    description:
      "You can no longer log nights or view your circle’s sleep history. You can still tag sleep in a mood check-in.",
  },
  {
    timestamp: 1798151173121,
    title: "Preview a timelapse before attaching it",
    description:
      "On iPhone and iPad, play or scrub through a recording and try different speeds and labels without waiting for an export. You can edit a clip right from a task, check-in or reply and return to your draft with the video attached.",
  },
  {
    timestamp: 1797844520519,
    title: "Fewer approvals each day for every post",
    description:
      "Check-ins, streak updates, and screen-time posts now need one fewer approval every 24 hours, just like task proof. Votes still count, and challenged posts stay challenged.",
  },
  {
    timestamp: 1797722283785,
    title: "Track sleep with your circle",
    description:
      "Choose Sleep from the plus menu and upload last night’s Apple Health or Garmin Connect screenshot. AI reads your time asleep. Your circle sees the duration and Pickle Balls never saves the image.",
  },
  {
    timestamp: 1796974385559,
    title: "Explore a demo circle",
    description:
      "Visit [the after-school crew](/demo) before signing up. Browse a month of posts from four fictional friends, open their proof, and try reviewing a task yourself.",
  },
  {
    timestamp: 1796793943831,
    title: "Post screen time from the plus button",
    description:
      "Share last week’s screen time the same way you post anything else: tap the plus button and choose Post screen time. Every post, from task proof to check-ins, streaks, and screen time, now has one discussion where approvals and challenges show up alongside comments.",
  },
  {
    timestamp: 1796708880229,
    title: "Video posts finish in the background",
    description:
      "Once your browser says the upload is complete, you can close the page. Pickle Balls finishes processing your video and posts your check-in, reply, or review automatically.",
  },
  {
    timestamp: 1796167479561,
    title: "Fewer approvals as proof gets older",
    description:
      "Pending task proof needs one fewer approval every 24 hours after submission. Your circle’s votes still count, so proof can pass while someone is away. If nobody votes, it passes when the requirement reaches zero.",
  },
  {
    timestamp: 1796019821197,
    title: "Pickle Balls is open source",
    description:
      "The code for the web app, iPhone app, and server is now public [on GitHub](https://github.com/ShrootBuck/PICKLEBALLS). Read how your data is handled, run your own copy, or suggest a fix. Links live on the homepage, in Settings, and on your profile in the iPhone app.",
  },
  {
    timestamp: 1795241566838,
    title: "Everyone signs off again",
    description:
      "New task proof, check-ins, screen-time posts, and streak updates need approval from everyone else in your circle, not just half. Until then they stay in the feed as pending, so nobody is blocked while a friend catches up. Anything already waiting keeps its old requirement.",
  },
  {
    timestamp: 1795106758590,
    title: "Pick your app icon on iPhone",
    description:
      "Pickle Balls has a new two-pickleball icon. On iPhone, pick a different look for it in Settings under Appearance: Pink, Classic, Ocean, Mint, Violet, Sunset, Midnight, or BitBuckets.",
  },
  {
    timestamp: 1795066339218,
    title: "Record timelapses on iPhone",
    description:
      "Film a work session at full camera quality and get a short timelapse with a stats card showing your time, focus, and session window. Restyle it any time, save it to Photos, or attach it as proof, to a check-in, or to a comment, where it shows a Recorded in app badge.",
  },
  {
    timestamp: 1795064254778,
    title: "Mark tasks done in a solo circle",
    description:
      "If you're the only member of a circle, you can check tasks off without posting a photo. Today also has a quick invite link, so friends can join and start reviewing each other's proof.",
  },
  {
    timestamp: 1794972481743,
    title: "Choose a task’s due date",
    description:
      "Plan one-time tasks ahead on web and mobile. Pick a date to make proof due at the end of that day in your circle’s timezone, or leave it blank for the usual 24 hours.",
  },
  {
    timestamp: 1794960979143,
    title: "Report content and block members",
    description:
      "Report a post, review, or reply from its conversation. Block a member to hide each other's content, and manage your blocked list in Settings.",
  },
  {
    timestamp: 1794641564265,
    title: "Back to the essentials",
    description:
      "Pickle Balls has a rebuilt app focused on tasks, proof, peer reviews, check-ins, and streaks. Messaging and the bucket list have been retired.",
  },
  {
    timestamp: 1794509001759,
    title: "Repeating tasks",
    description:
      "Pick the days a task repeats, like a workout every Monday, Wednesday, and Friday. It shows up on your list each of those days with proof due by the end of the day. Pause, edit, or stop a repeat from Your tasks.",
  },
  {
    timestamp: 1794279422382,
    title: "Review in the conversation",
    description:
      "See your circle's comments while approving or challenging a post, or choose to comment without a verdict. You can also attach photos and videos to post reviews.",
  },
  {
    timestamp: 1793743462848,
    title: "Meet Zed in group chat",
    description:
      "Mention @Zed to ask the group AI a question. Zed can look back through your group's chat history, follow the timeline, and use squad tasks and stats to answer. It only speaks when mentioned and cannot change your tasks.",
  },
  {
    timestamp: 1793594939621,
    title: "Sign in with Google",
    description:
      "Use Google or Discord to sign in. Connect both in account settings to keep the same circles and history, even when your emails differ.",
  },
  {
    timestamp: 1793566955308,
    title: "Focus timer removed",
    description:
      "The focus timer and browser-local focus session history are no longer available.",
  },
  {
    timestamp: 1793476053049,
    title: "In-app support removed",
    description:
      "The support chat and Help & feedback inbox are no longer available.",
  },
  {
    timestamp: 1793313156972,
    title: "Get someone's attention with @mentions",
    description:
      "Type @ and choose a person in messages, posts, comments, reviews, bucket-list details, and shared streak notes. Names link to their profile, and mentions notify people who can see the conversation. Chat mentions respect message notification settings.",
  },
  {
    timestamp: 1793250708893,
    title: "Support in chat",
    description:
      "Ask for help, report a problem, and read replies through the chat bubble anywhere in the app. Your conversations follow your signed-in account across devices. The old Help & feedback inbox has been retired.",
  },
  {
    timestamp: 1793238337922,
    title: "Share files in messages",
    description:
      "Send documents, archives, and other files in DMs and group chats. Attach up to 10 files per message, up to 1 GB each. Interrupted uploads resume from completed chunks, including after a reload when you reselect the originals.",
  },
  {
    timestamp: 1793204160143,
    title: "Challenge posts and clear old reviews",
    description:
      "Approve or challenge check-ins, screen-time posts, and streak updates with a reason. Unchallenged posts and task proof automatically approve after seven days and move to History. Challenged posts stay unapproved.",
  },
  {
    timestamp: 1793072481166,
    title: "Circle approval for every post",
    description:
      "Check-ins, screen-time posts, and streak updates now need the same half-circle approval as task proof. Existing check-ins, screen-time posts, and streak updates start with zero approvals. Find posts waiting on you in the review feed, and add a comment when you approve.",
  },
  {
    timestamp: 1792733187094,
    title: "Approvals adapt when your circle shrinks",
    description:
      "Unfinished tasks need fewer approvals when members leave or are removed. Pending proof verifies automatically if it already has enough approvals. Earned approvals stay valid, and new members never raise an existing task's requirement.",
  },
  {
    timestamp: 1792712149632,
    title: "A time zone for every circle",
    description:
      "Choose a time zone when creating a circle, or change it in circle settings. Shared days, streaks, weekly reports, and reminders follow your circle's calendar, wherever your group is.",
  },
  {
    timestamp: 1792710790768,
    title: "React with any emoji",
    description:
      "Choose any emoji for a message reaction. Use the quick reactions or open the full picker to search, browse, and choose a skin tone.",
  },
  {
    timestamp: 1792710084896,
    title: "Photos and videos in proof reviews",
    description:
      "Attach photos and videos when approving or challenging proof, just like a reply. Your attachments appear alongside your verdict in the discussion.",
  },
  {
    timestamp: 1792709536640,
    title: "Notes to self",
    description:
      "Save notes, links, photos, and videos in your own private conversation in Messages. The same notes are available across your circles, without unread badges or notifications from yourself.",
  },
  {
    timestamp: 1792707992351,
    title: "See who's caught up in group chat",
    description:
      "Avatars below messages show how far each person has read in your circle's chat. Tap them to see names, and watch them move as people catch up.",
  },
  {
    timestamp: 1792565224979,
    title: "See who's online",
    description:
      "Status dots in chats, profiles, your people list, and the feed show who's online, idle, or offline. Status updates automatically as people use the app, so you can see who's around before starting a conversation.",
  },
  {
    timestamp: 1792555723147,
    title: "Build TV and Server Monitor are gone",
    description:
      "The deployment viewer and server graphs have been removed, along with the Tools menu.",
  },
  {
    timestamp: 1792553624136,
    title: "Invite your whole group with one link",
    description:
      "Circle owners can share a reusable invite in their group chat, choose when it expires, copy it again, and revoke it anytime. Friends can join together with Discord.",
  },
  {
    timestamp: 1792552206963,
    title: "Timeblock and timers are gone",
    description:
      "Timeblock, weekly PDFs, and task timers have been removed. Post proof with an attachment and optional caption, without entering work times.",
  },
  {
    timestamp: 1792549379174,
    title: "Polls in circle chats",
    description:
      "Ask your circle a question with up to 10 options, allow one or multiple answers, and see live results and who voted. Change or remove your vote while the poll is open. The creator can close it when the group has decided.",
  },
  {
    timestamp: 1792537565187,
    title: "Add tasks in a batch",
    description:
      "Use Save and create another to keep the task form open with a fresh title field after each save. Add your whole list without reopening the form.",
  },
  {
    timestamp: 1792459616149,
    title: "Goals are gone",
    description:
      "The Goals page, milestones, and goal links on tasks have been removed. Tasks, streaks, screen time, and everything else work the same as before.",
  },
  {
    timestamp: 1792383238954,
    title: "A direct line to the team",
    description:
      "Report a problem, share feedback, or ask for help from anywhere in the app. Keep the conversation going with private replies and screenshots, get notified when the team responds, and reopen a conversation whenever you need to.",
  },
  {
    timestamp: 1792115675491,
    title: "Streaks without daily confirmations",
    description:
      "Quit streaks count each completed day automatically unless you log a slip. Positive streaks count only logged days. You can log yesterday to correct either kind of streak.",
  },
  {
    timestamp: 1792107311664,
    title: "Reply to messages and see who reacted",
    description:
      "Reply to a specific message in any chat, and tap the quote to jump back to the original. Open a message's menu to see who reacted and with what, or hover a reaction for names.",
  },
  {
    timestamp: 1792103580778,
    title: "Message notifications",
    description:
      "Get push alerts for new DMs and circle group messages, then tap an alert to open the chat. Enable device notifications from the bell or Settings, and choose DM and group alerts separately.",
  },
  {
    timestamp: 1792042512200,
    title: "Name your circle",
    description:
      "Circle owners can change their circle's name from Manage circles. The group chat uses the circle's name and follows along when it changes.",
  },
  {
    timestamp: 1792039702157,
    title: "Your whole circle, one chat",
    description:
      "Everyone in your current circle shares a group chat pinned at the top of Messages. Each member's DM is already listed below it, alphabetically, so you can jump straight into any conversation.",
  },
  {
    timestamp: 1792037352923,
    title: "See who's typing",
    description:
      "Direct messages now show when the other person is typing and when they've seen your latest message. Typing clears when they stop, send, or leave the conversation.",
  },
  {
    timestamp: 1792034200078,
    title: "A chat for just the two of you",
    description:
      "Message anyone in your circles one on one. Share photos and videos, react with an emoji, and find unread chats in Messages. Start a conversation from someone's profile, and pick it up again from any of your circles.",
  },
  {
    timestamp: 1792027202549,
    title: "Streaks that fit your schedule",
    description:
      "Keep a streak on weekdays or choose the days that count. Take a break for a day, the rest of the week, a week, or until you resume. Off days preserve your streak without adding to its count, and timed breaks end automatically.",
  },

  {
    timestamp: 1791519176343,
    title: "Find the words for your check-in",
    description:
      "Choose from hundreds of feelings, starting with a small set of suggestions. Tap a word to discover related ones, and keep your picks in view as you find what fits.",
  },
  {
    timestamp: 1791434877131,
    title: "Your account, your exit",
    description:
      "Delete your account, leave a circle, transfer ownership, or delete a circle you own. Remove your replies at any time, delete goals and posts, and permanently remove bucket-list plans you proposed or manage. Cancelling a task leaves a visible record, and removing proof keeps an already verified result.",
  },
  {
    timestamp: 1791433201771,
    title: "Approvals are back",
    description:
      "Proof needs approvals from half your circle, rounded down, before a task is verified, and one challenge still sends it back. Approving and challenging both need a comment. Proof posted while approvals were off stays verified, and earlier approvals and their comments are restored.",
  },
  {
    timestamp: 1791250263404,
    title: "Weekly wrapped is gone",
    description:
      "The Wrapped page, weekly wins, and downloadable recap cards have been removed. Goals, streaks, and screen time work the same as before.",
  },
  {
    timestamp: 1791248044720,
    title: "Plans for whoever can make it",
    description:
      "Share bucket-list ideas, pick a date, and collect separate RSVPs. Set a minimum attendance or explicitly require everyone. Only the people who participated confirm completion, and changing the date starts fresh RSVPs.",
  },
  {
    timestamp: 1791248044719,
    title: "Submit on time, review when you can",
    description:
      "Submit proof within 24 hours of creating a task. On-time proof stays reviewable indefinitely, including uploads still processing. Challenges still reopen the task and allow replacement proof. Each task keeps the half-circle approval count it started with, even when membership changes.",
  },
  {
    timestamp: 1791018339329,
    title: "Streaks drop the emoji",
    description:
      "Starting a streak now asks for one thing: a name. The emoji picker is gone from streaks everywhere, so cards, feed posts, and reminders show plain titles instead.",
  },
  {
    timestamp: 1791011995047,
    title: "Streaks for quitting or building anything",
    description:
      "Start a personal streak from the new Streaks page. Quit something like caffeine by confirming each day once it’s over, and log slips with a note whenever they happen, or build a habit by logging it any time, as often as you like. Track money saved or amounts done, watch your flame grow, and see every day on a six-month calendar. Circle streaks post milestones your friends can like and comment on, and friends can nudge you before a streak breaks. You can also keep a streak private, get daily reminders, and retire a finished streak as a trophy on your profile.",
  },
  {
    timestamp: 1790912644543,
    title: "Your week, wrapped",
    description:
      "Look back on your circle's completed weeks with verified proof, goal milestones, screen-time improvements, and a favorite comment. Add a win in your own words, browse earlier recaps, and download a card to keep.",
  },
  {
    timestamp: 1790912644542,
    title: "Give your daily work a bigger goal",
    description:
      "Set long-term goals with milestones and an optional target date. Link new or existing tasks to collect the proof behind your progress, follow your circle's goals, and keep completed or archived goals for later.",
  },
  {
    timestamp: 1790877525447,
    title: "Check-ins that follow your mood",
    description:
      "Slide from very unpleasant to very pleasant and watch the shape and color change with you. Then pick words that fit (choosing one suggests related words), tag what’s having the biggest impact, like school or sleep, and answer a prompt written for how you feel. Your circle sees each check-in in its mood color.",
  },
  {
    timestamp: 1790835379265,
    title: "A bucket list for your circle",
    description:
      "Propose big things you want to do someday, like skydiving, from the new Bucket list tab. An idea joins the list only when everyone in your circle is in, and it’s checked off only when everyone confirms you did it. Change your vote until it’s decided, and talk it through in the comments.",
  },
  {
    timestamp: 1790126601180,
    title: "Commit with just a title",
    description:
      "Creating or editing a task now takes just a title. The separate definition of done is gone, and friends review proof against the task itself.",
  },
  {
    timestamp: 1790044966895,
    title: "Verification closes after 24 hours",
    description:
      "Tasks must be verified within 24 hours of creation, including time for friends to review proof. Unverified tasks expire, with status reconciled hourly. Photos no longer receive AI descriptions, and weekly screen-time reminders stay in the app instead of your notifications.",
  },
  {
    timestamp: 1790042138979,
    title: "Half the circle can verify",
    description:
      "Proof now needs approvals from half your circle, rounded down: 4 or 5 members need 2 approvals, and 6 or 7 need 3. You still cannot approve your own proof.",
  },

  {
    timestamp: 1790031876245,
    title: "Like a comment",
    description:
      "Tap the heart on a comment or proof verdict to show some love without adding another reply. See how many people liked it, and tap again to undo.",
  },
  {
    timestamp: 1789623597805,
    title: "A full 24 hours for each task",
    description:
      "New tasks are due 24 hours after creation, so late-night work carries into tomorrow. Active tasks stay on your board across midnight, and submitted proof stays available until reviewed. Editing does not reset the clock.",
  },
  {
    timestamp: 1789604712976,
    title: "Photos and videos in check-ins",
    description:
      "Attach up to six photos or videos to a mood check-in, alongside your feelings and reflection. Your circle can view them directly in your post.",
  },
  {
    timestamp: 1789448031007,
    title: "One conversation per proof",
    description:
      "Verdict comments and replies now appear together in the post’s discussion, with approval or challenge labels for context. Approve with or without a comment. Challenges still need a reason.",
  },

  {
    timestamp: 1789441367956,
    title: "Everyone signs off",
    description:
      "Pending and new proofs need approval from every other member of your circle. Already verified proofs stay verified. Home separates proofs needing your approval from your Timeline, both newest first. Proofs move to your Timeline once you review them, and Home opens Timeline when nothing needs your approval.",
  },
  {
    timestamp: 1789439878969,
    title: "One timeline, and room for how you feel",
    description:
      "Stories are gone. Posts stay in one timeline, newest first, with older posts loading as you scroll. Share how you feel, choose words that fit your mood, and add an optional journal entry for your circle.",
  },

  {
    timestamp: 1789319994801,
    title: "Screen time posts automatically",
    description:
      "Upload your weekly screenshot and the reader posts valid results to the leaderboard and your story automatically. Once background reading starts, you can leave and return to see the result. Rejected screenshots include an explanation and leave your existing entry unchanged.",
  },
  {
    timestamp: 1789251460089,
    title: "Stay in the conversation",
    description:
      "Comment in a thread and you’ll be notified when someone replies, even when it isn’t your post. Post owners and reviewers still receive replies to their posts and reviews.",
  },
  {
    timestamp: 1789098266157,
    title: "Top apps in your screen time read",
    description:
      "The screenshot reader now picks up your most-used apps, up to five, with the time spent in each one. They appear with the numbers you check before posting, and on your leaderboard row for that week. Screenshots without a visible app list read the averages as before.",
  },
  {
    timestamp: 1788999382147,
    title: "Room for the whole video",
    description:
      "Attach videos up to 5 GB with no duration limit. Once your proof finishes uploading, you can leave while it processes. Your post appears when every attachment is ready, and you can check progress or retry from Home.",
  },
  {
    timestamp: 1788910757467,
    title: "Catch up through stories",
    description:
      "Your story comes first, followed by friends with unseen updates. Browse the last 24 hours of proof and check-ins, pick up where you left off across devices, and like or comment without leaving the viewer. Add to your story from Home, or browse someone’s posts in their profile grid. Posts stay in your history after their story expires.",
  },
  {
    timestamp: 1788905143377,
    title: "Your circle, in a feed",
    description:
      "See friends’ proof and check-ins on Home, like their progress, and open profiles for their posts and daily tasks. Each check-in now has its own comments. Review pending proof directly from a post.",
  },
  {
    timestamp: 1788821935108,
    title: "One quieter notification inbox",
    description:
      "Replies, proof photos, verdicts, and weekly reminders now share one inbox. Task changes, check-ins, and missed-task alerts are gone. Replies and verdicts are always included; photo push alerts and the weekly reminder are optional.",
  },
  {
    timestamp: 1788821388711,
    title: "Edit member names",
    description:
      "Owners can edit anyone’s name, including their own, in Owner tools. Use a full name to have it appear across the app.",
  },
  {
    timestamp: 1788820239820,
    title: "Simpler owner tools",
    description:
      "Owners can now delete members from their circle. Removed the invite history and AI usage panels.",
  },
  {
    timestamp: 1788819941675,
    title: "Simpler screen time uploads",
    description:
      "Choose Week in Screen Time, go back one week, and upload the average. Screenshots labeled Last Week’s Average work without calendar dates or a visible device selector. Check the numbers and confirm to post to the current leaderboard.",
  },
  {
    timestamp: 1788818744494,
    title: "Weekly screen time, with receipts",
    description:
      "Screen Time is back in the sidebar. Upload one iPhone screenshot for the completed Sunday–Saturday week, check the AI read, and confirm it to join your circle’s leaderboard. See daily averages, week-over-week changes, most improved, and your last 12 weeks. Sunday reminders and a persistent Today prompt keep missing submissions visible until you post.",
  },
  {
    timestamp: 1788817039581,
    title: "AI reads stick around",
    description:
      "Proof history now keeps the full AI read, including its one-liner, evidence, and caveats, after a proof is verified or challenged.",
  },
  {
    timestamp: 1788761000619,
    title: "Your color, your call",
    description:
      "Open Settings from the sidebar or your account menu to choose a primary color: neutral, pink, violet, blue, mint, or amber. Changes apply immediately and save to your account across devices.",
  },
  {
    timestamp: 1788735633031,
    title: "Every approval needs a comment",
    description:
      "Approving proof now requires a comment explaining why it counts, just as challenging proof requires a reason.",
  },
  {
    timestamp: 1788672025243,
    title: "Browse proof photos in the app",
    description:
      "Open photo attachments at full size and browse between them without leaving the app.",
  },
  {
    timestamp: 1788671166953,
    title: "Full-size phone photo uploads",
    description:
      "Upload full-resolution phone photos up to 100 MB without having to shrink them first.",
  },
  {
    timestamp: 1788650480818,
    title: "Photos and videos in replies and proof",
    description:
      "Attach up to six photos or videos to replies and task proof, preview them before posting, and reply with just an image. Squad members review video proof; AI does not watch videos.",
  },
  {
    timestamp: 1788634180194,
    title: "Proof closes at midnight",
    description:
      "Past days are closed to new or replacement proof. Unfinished tasks from earlier days no longer appear on Today.",
  },
  {
    timestamp: 1788583391053,
    title: "Late work stays reachable",
    description:
      "Unfinished tasks from earlier days now appear on Today with a late-proof button.",
  },
  {
    timestamp: 1788583391052,
    title: "Promises stay honest",
    description:
      "Once you submit proof, the task wording is locked so everyone reviews the same promise you made.",
  },

  {
    timestamp: 1788495235598,
    title: "Multiple circles are here",
    description:
      "Anyone can sign up with Discord and start their own private circle, join several circles with invite links, and switch between them from the sidebar. Every circle stays fully private.",
  },
];
