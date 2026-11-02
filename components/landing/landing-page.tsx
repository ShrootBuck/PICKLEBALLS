import {
  ArrowDown,
  ArrowRight,
  Check,
  CheckCheck,
  Flame,
  ListTodo,
  LockKeyhole,
  MessageCircle,
  Mountain,
  Paperclip,
  Plus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const features = [
  {
    icon: ListTodo,
    title: "A plan for today.",
    description:
      "Get your tasks out of your head. Set deadlines, share proof of what you finish, and let your circle hold you to it.",
    detail: "Daily tasks · Proof of progress · Circle reviews",
  },
  {
    icon: Flame,
    title: "Habits that add up.",
    description:
      "Keep a streak going and check in on your week. Compare screen time with your circle when you need a little perspective.",
    detail: "Streaks · Check-ins · Weekly screen time",
  },
  {
    icon: Users,
    title: "Your people, in on it.",
    description:
      "Share progress, cheer on a friend, and keep the conversation going. Turn your shared bucket list into actual plans.",
    detail: "Circle feed · Group chat · Bucket list",
  },
];
const questions = [
  [
    "Wait, is this a pickleball app?",
    "Only if playing pickleball is on your to-do list. Pickle Balls is a productivity app for student groups: tasks, habits, and time with your friends.",
  ],
  [
    "Is it free?",
    "Yes. Creating an account, starting a circle, and joining your friends are free.",
  ],
  [
    "What do I need to get started?",
    "A Google or Discord account. Sign in, create a circle, and send your friends an invite. If someone already invited you, open their link to join their circle directly.",
  ],
  [
    "Who can join my circle?",
    "People with an invite. Circles aren't a public feed. Share your invitation with the classmates and friends you want in your group.",
  ],
  [
    "Can I use it on my phone?",
    "Yes. Pickle Balls works in your phone's browser and on desktop. You can also add it to your home screen for quick access.",
  ],
];

function StartLink() {
  return (
    <Button
      size="lg"
      nativeButton={false}
      role="link"
      render={<Link href="/sign-up" />}
    >
      Start your circle
      <ArrowRight data-icon="inline-end" />
    </Button>
  );
}

function DayPreview() {
  return (
    <figure className="landing-preview">
      <figcaption className="landing-preview-caption">
        <span>A LITTLE LOOK INSIDE</span>
        <span>Example day</span>
      </figcaption>
      <div className="landing-app-preview">
        <div className="landing-preview-topbar">
          <span className="flex items-center gap-2 font-semibold">
            <span className="brand-symbol" aria-hidden="true">
              p.
            </span>
            The after-school crew
          </span>
          <LockKeyhole
            className="size-4 text-muted-foreground"
            aria-label="Private circle"
          />
        </div>
        <div className="landing-preview-body">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="landing-eyebrow">YOUR DAY, AT A GLANCE</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">
                Good afternoon.
              </h2>
            </div>
            <span className="landing-preview-date">
              TUE
              <br />
              <strong>20</strong>
            </span>
          </div>
          <div className="landing-proof">
            <div className="flex items-center gap-2 text-xs font-medium">
              <Paperclip className="size-4" aria-hidden="true" /> PROOF OF
              PROGRESS
              <span className="ml-auto flex items-center gap-1.5">
                <span className="landing-status-dot" /> Shared
              </span>
            </div>
            <div className="mt-5 flex items-end justify-between gap-3">
              <div>
                <p className="text-sm">Physics problem set</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Finished the last problem. Here's the work.
                </p>
              </div>
              <CheckCheck
                className="size-7 shrink-0 text-primary"
                aria-hidden="true"
              />
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between text-sm">
            <span className="font-semibold">Today's tasks</span>
            <span className="text-xs text-muted-foreground">1 of 3 done</span>
          </div>
          <ul className="landing-tasks">
            <li>
              <span className="landing-task-check">
                <Check className="size-3" />
              </span>
              <span className="text-muted-foreground line-through">
                Read chapter 6
              </span>
              <span className="ml-auto text-xs text-muted-foreground">
                Done
              </span>
            </li>
            <li>
              <span className="landing-task-check landing-task-active">
                <span />
              </span>
              <span>Physics problem set</span>
              <span className="ml-auto text-xs text-muted-foreground">
                In review
              </span>
            </li>
            <li>
              <span className="landing-task-check landing-task-empty" />
              <span>Practice guitar</span>
              <span className="ml-auto text-xs text-muted-foreground">
                Up next
              </span>
            </li>
          </ul>
          <div className="landing-preview-streak">
            <Flame className="size-5 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">
                A little reading, every day.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">7-day streak</p>
            </div>
            <div
              className="ml-auto flex gap-1"
              role="img"
              aria-label="Seven days completed"
            >
              {[0, 1, 2, 3, 4, 5, 6].map((day) => (
                <span key={day} className="landing-streak-day" />
              ))}
            </div>
          </div>
        </div>
        <div className="landing-preview-footer">
          <Users className="size-4" aria-hidden="true" />
          <span>Your day. A little better with friends.</span>
        </div>
      </div>
      <div className="landing-friend-note">
        <span className="landing-friend-initial" aria-hidden="true">
          S
        </span>
        <div>
          <p className="text-sm">
            <strong>Sam</strong> finished a task
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Chemistry notes</p>
        </div>
        <CheckCheck
          className="ml-auto size-5 text-primary"
          aria-hidden="true"
        />
      </div>
    </figure>
  );
}

export function LandingPage() {
  return (
    <div className="public-brand landing-page">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="landing-header landing-container">
        <Link
          href="/"
          className="social-wordmark"
          aria-label="Pickle Balls home"
        >
          <span className="brand-symbol" aria-hidden="true">
            p.
          </span>{" "}
          Pickle Balls
        </Link>
        <nav className="landing-nav" aria-label="Main navigation">
          <a href="#how-it-works" className="landing-nav-section">
            How it works
          </a>
          <a href="#questions" className="landing-nav-section">
            Questions
          </a>
          <Button
            variant="ghost"
            nativeButton={false}
            role="link"
            render={<Link href="/sign-in" />}
          >
            Sign in
            <ArrowRight data-icon="inline-end" />
          </Button>
        </nav>
      </header>
      <main id="main">
        <section
          className="landing-hero landing-container"
          aria-labelledby="landing-title"
        >
          <div className="landing-hero-copy">
            <p className="landing-eyebrow flex items-center gap-2">
              <span className="landing-status-dot" /> PRODUCTIVITY FOR STUDENT
              GROUPS
            </p>
            <h1 id="landing-title">
              Make
              <br />
              progress.
              <br />
              <span>Together.</span>
            </h1>
            <p className="landing-hero-description">
              Your tasks. Your habits. Your people.
            </p>
            <p className="landing-hero-explanation">
              Plan your day and follow through with a private circle of friends.
              Then make time for the good stuff.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <StartLink />
              <Button
                variant="ghost"
                size="lg"
                nativeButton={false}
                role="link"
                render={<Link href="#how-it-works" />}
              >
                Take a look
                <ArrowDown data-icon="inline-end" />
              </Button>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              Free to use. Sign in with Google or Discord.
            </p>
          </div>
          <DayPreview />
        </section>
        <section
          id="how-it-works"
          className="landing-features landing-container"
          aria-labelledby="features-title"
        >
          <div className="landing-section-heading">
            <div>
              <p className="landing-eyebrow">A PLACE TO GET GOING</p>
              <h2 id="features-title">
                Less "I'll do it later."
                <br />
                More done.
              </h2>
            </div>
            <p>
              Schoolwork, side projects, everyday life.
              <br />
              Keep it moving in one place.
            </p>
          </div>
          <div className="landing-feature-grid">
            {features.map(
              ({ icon: Icon, title, description, detail }, index) => (
                <article key={title} className="landing-feature">
                  <div className="flex items-center justify-between">
                    <Icon className="size-6 text-primary" aria-hidden="true" />
                    <span className="landing-eyebrow">0{index + 1}</span>
                  </div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <span className="landing-feature-detail">{detail}</span>
                </article>
              ),
            )}
          </div>
        </section>
        <section
          className="landing-circle-section landing-container"
          aria-labelledby="circle-title"
        >
          <div className="landing-circle-art" aria-hidden="true">
            <div className="landing-orbit landing-orbit-outer" />
            <div className="landing-orbit landing-orbit-inner" />
            <span className="landing-orbit-person landing-person-one">You</span>
            <span className="landing-orbit-person landing-person-two">S</span>
            <span className="landing-orbit-person landing-person-three">J</span>
            <span className="landing-orbit-person landing-person-four">E</span>
            <span className="landing-circle-center">p.</span>
            <span className="landing-orbit-label">
              <Mountain className="size-4" /> Weekend hike?
            </span>
            <span className="landing-orbit-label landing-orbit-label-bottom">
              <MessageCircle className="size-4" /> See you after class.
            </span>
          </div>
          <div className="landing-circle-copy">
            <Badge variant="outline">
              <LockKeyhole data-icon="inline-start" /> Invite-only circles
            </Badge>
            <h2 id="circle-title">
              Your circle.
              <br />
              Your kind of company.
            </h2>
            <p>
              A study group, your closest friends, the people building something
              with you. Bring them into a space for shared progress and
              everything after.
            </p>
            <ul className="mt-6 flex flex-col gap-4 text-sm">
              <li className="flex items-center gap-3">
                <CheckCheck
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />{" "}
                Share the work you actually finished.
              </li>
              <li className="flex items-center gap-3">
                <MessageCircle
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />{" "}
                Catch up in your feed and group chat.
              </li>
              <li className="flex items-center gap-3">
                <Mountain
                  className="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />{" "}
                Make plans worth closing your laptop for.
              </li>
            </ul>
          </div>
        </section>
        <section
          className="landing-start landing-container"
          aria-labelledby="start-title"
        >
          <div className="landing-section-heading">
            <div>
              <p className="landing-eyebrow">BRING YOUR FRIENDS</p>
              <h2 id="start-title">Start small. Start together.</h2>
            </div>
            <StartLink />
          </div>
          <ol className="landing-steps">
            {[
              [
                "01",
                "Make it yours.",
                "Sign in with Google or Discord and create your circle.",
              ],
              [
                "02",
                "Send the invite.",
                "Share your circle's link with your friends.",
              ],
              [
                "03",
                "Pick one thing.",
                "Add a task, start a habit, or make a plan together.",
              ],
            ].map(([number, title, body]) => (
              <li key={number}>
                <span>{number}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section
          id="questions"
          className="landing-faq landing-container"
          aria-labelledby="faq-title"
        >
          <div>
            <p className="landing-eyebrow">BEFORE YOU JUMP IN</p>
            <h2 id="faq-title">
              A few good
              <br />
              questions.
            </h2>
          </div>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question} className="landing-question">
                <summary>
                  {question}
                  <Plus className="size-4 shrink-0" aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section
          className="landing-final landing-container"
          aria-labelledby="final-title"
        >
          <div className="landing-final-inner">
            <p className="landing-eyebrow">YOUR NEXT GOOD DAY STARTS HERE</p>
            <h2 id="final-title">
              Got things to do?
              <br />
              <span>Bring your people.</span>
            </h2>
            <StartLink />
            <p className="mt-4 text-xs text-muted-foreground">
              Already invited? Open your friend's link to join.
            </p>
          </div>
        </section>
      </main>
      <footer className="landing-footer landing-container">
        <Link href="/" className="social-wordmark">
          <span className="brand-symbol" aria-hidden="true">
            p.
          </span>{" "}
          Pickle Balls
        </Link>
        <p>Made for the things you want to do.</p>
        <nav aria-label="Footer navigation">
          <Link href="/privacy">Privacy</Link>
          <Link href="/sign-in">Sign in</Link>
        </nav>
      </footer>
    </div>
  );
}
