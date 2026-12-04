import Link from "next/link";
import localFont from "next/font/local";
import { DiwaliDecor, DiwaliGreeting } from "../components/hero/DiwaliDecor";
import { CourseFilterGrid } from "../components/course-filter-grid";
import { Faq } from "../components/faq";
import { ArrowUpRight, BookOpen, Clock, ShieldCheck } from "../components/icons";
import { EnrollButton } from "../components/enroll-button";
import { courses as sampleCourses, formatPrice, type Course } from "../content/courses";
import type { SiteDocument } from "../../shared/admin";
import "../styles/landing.css";
import "../styles/hero-fonts.css";
import "../styles/diwali.css";

const headlineFont = localFont({
  src: [
    { path: "../assets/fonts/newsreader-500-latin.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/newsreader-500-italic-latin.woff2", weight: "500", style: "italic" },
  ],
  variable: "--font-headline",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Newsreader Fallback"],
});

const ticker = ["NIFTY 50", "BANKNIFTY", "BTC/USD", "ETH/USD", "GOLD", "USD/INR"];

const CURRICULUM_PILLARS = [
  {
    index: "01",
    title: "Market Mechanics & Structure",
    description:
      "Decode how market participants, swing highs/lows, and trend structure shape every session.",
  },
  {
    index: "02",
    title: "Price Action & Liquidity Context",
    description:
      "Separate true breakouts from liquidity traps using order flow, supply-demand zones, and key levels.",
  },
  {
    index: "03",
    title: "Risk Sizing & Capital Protection",
    description:
      "Anchor every setup to predefined stop-loss placement, position sizing math, and strict drawdown rules.",
  },
  {
    index: "04",
    title: "Execution Discipline & Review",
    description:
      "Run daily pre-trade checklists and structured post-session reviews to build repeatable habits.",
  },
];

function AboutSection({ content }: { content?: SiteDocument | null }) {
  return (
    <section className="about-section container" id="about" aria-labelledby="about-heading">
      <div className="eyebrow">CURRICULUM ARCHITECTURE</div>
      <div className="about-heading">
        <h2 id="about-heading">
          {content?.teachingTitle || (
            <>
              Structured market education.
              <br />
              <span>Built for discipline.</span>
            </>
          )}
        </h2>
        <p>
          {content?.teachingDescription ||
            "One lesson. One chart. One better decision. Build the skills your future self will thank you for."}
        </p>
      </div>

      <div className="about-subblock">
        <div className="about-subhead">
          <span className="card-label">WHO SHOULD ENROLL</span>
          <span className="about-subnote">Choose the track that matches your current stage</span>
        </div>
        <div className="enroll-tracks-grid">
          <article className="enroll-track-card enroll-track-cobalt">
            <div className="enroll-track-top">
              <span className="track-badge track-badge-cobalt">BEGINNER TRACK</span>
              <span className="track-code">TRACK 01</span>
            </div>
            <h3>New to price action &amp; market structure</h3>
            <p>
              Designed for learners starting from ground zero who want a clear, rule-based framework
              for reading charts, identifying key levels, and protecting capital.
            </p>
            <ul className="track-fit-list">
              <li>No prior market experience required</li>
              <li>Step-by-step candlestick and trend foundations</li>
              <li>Pre-trade checklist &amp; position sizing rules</li>
            </ul>
          </article>

          <article className="enroll-track-card enroll-track-gold">
            <div className="enroll-track-top">
              <span className="track-badge track-badge-gold">ADVANCED + LIVE Q&amp;A</span>
              <span className="track-code">TRACK 02</span>
            </div>
            <h3>Active traders refining execution</h3>
            <p>
              Built for traders familiar with basic chart reading who want to study institutional
              liquidity dynamics, multi-timeframe alignment, and live trade reviews.
            </p>
            <ul className="track-fit-list">
              <li>Order blocks, fair value gaps &amp; liquidity sweeps</li>
              <li>Multi-timeframe top-down directional bias</li>
              <li>Interactive live Q&amp;A &amp; doubt-clearing sessions</li>
            </ul>
          </article>
        </div>
      </div>

      <div className="about-subblock">
        <div className="about-subhead">
          <span className="card-label">4-PILLAR CURRICULUM BREAKDOWN</span>
          <span className="about-subnote">Core competencies across every program</span>
        </div>
        <div className="pillars-grid">
          {CURRICULUM_PILLARS.map((pillar) => (
            <article key={pillar.index} className="pillar-card">
              <span className="pillar-index">{pillar.index}</span>
              <h3>{pillar.title}</h3>
              <p>{pillar.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function HomePage({
  courses = sampleCourses,
  content = null,
  published = false,
  unavailable = false,
  user = false,
  diwaliThemeActive = true,
}: {
  courses?: Course[];
  content?: SiteDocument | null;
  telegramUrl?: string | null;
  instagramUrl?: string | null;
  published?: boolean;
  unavailable?: boolean;
  user?: boolean;
  diwaliThemeActive?: boolean;
}) {
  const featuredCourse = courses[0] ?? sampleCourses[0];
  const totalLessons = courses.reduce((sum, item) => sum + item.lessons, 0);
  const isAdvancedFeatured =
    featuredCourse.level.toLowerCase().includes("advanced") ||
    featuredCourse.title.toLowerCase().includes("live");

  return (
    <main id="main-content" className="landing-page">
      <div
        className="ticker-strip"
        aria-label="Illustrative market values for education only, not live prices"
      >
        <div className="ticker-label-badge" aria-hidden="true">
          <span>Illustrative · Not live feed</span>
        </div>
        <div className="ticker-track">
          {[...ticker, ...ticker].map((item, index) => (
            <span key={`${item}-${index}`} aria-hidden={index >= ticker.length}>
              <b>{item}</b>
              <em className={index % 3 === 0 ? "down" : "up"}>
                {index % 3 === 0 ? "−" : "+"}
                {(index % 3) + 1}.{index + 2}%
              </em>
            </span>
          ))}
        </div>
        <span className="sr-only">Illustrative values for education only. Not live prices.</span>
      </div>

      <section
        className={
          diwaliThemeActive ? "hero-modern hero-modern--diwali container" : "hero-modern container"
        }
        aria-labelledby="landing-title"
      >
        {diwaliThemeActive && <DiwaliDecor />}
        {diwaliThemeActive && <DiwaliGreeting />}
        {unavailable && (
          <p role="alert" className="auth-error">
            Course information is temporarily unavailable. Please try again later.
          </p>
        )}

        <div className="hero-theater">
          <div className="hero-theater-copy">
            <div className="eyebrow">INDIANXTRADE · PRECISION TRADING ACADEMY</div>
            <h1 id="landing-title" className={headlineFont.variable}>
              {content?.heroTitle ? (
                <>
                  {content.heroTitle} <em>{content.heroAccent}</em>
                </>
              ) : (
                <>
                  Take your first step.
                  <br />
                  <em>Learn to trade.</em>
                </>
              )}
            </h1>
            <p className="hero-lede">
              {content?.heroDescription ||
                "Structured trading courses on price action, risk management and market psychology."}
            </p>
            <div className="hero-actions">
              <EnrollButton initialLoggedIn={user} />
              <a href="#courses" className="button button-secondary">
                View syllabus
              </a>
            </div>
            <div className="hero-trust-bar" aria-label="Academy overview">
              <span>
                <strong>{courses.length}</strong> Programs
              </span>
              <i aria-hidden="true" />
              <span>
                <strong>{totalLessons}</strong> Structured Lessons
              </span>
              <i aria-hidden="true" />
              <span>Hindi Instruction</span>
              <i aria-hidden="true" />
              <span>Risk-First Curriculum</span>
            </div>
          </div>

          <aside className="hero-snapshot-card" aria-label="Featured program snapshot">
            <div className="snapshot-header">
              <span className="snapshot-kicker">FEATURED PROGRAM</span>
              <span
                className={`snapshot-badge ${
                  isAdvancedFeatured ? "snapshot-badge-gold" : "snapshot-badge-cobalt"
                }`}
              >
                {featuredCourse.level}
              </span>
            </div>
            <h2 className="snapshot-title">{featuredCourse.title}</h2>
            <p className="snapshot-summary">
              {featuredCourse.shortTitle || featuredCourse.summary}
            </p>
            <div className="snapshot-meta">
              <span>
                <BookOpen size={15} />
                {featuredCourse.lessons} lessons
              </span>
              <span>
                <Clock size={15} />
                {featuredCourse.duration}
              </span>
              <span>Hindi</span>
            </div>
            <div className="snapshot-footer">
              <div className="snapshot-price-block">
                <span className="snapshot-price-label">
                  {featuredCourse.provisional === false ? "Program fee" : "Illustrative fee"}
                </span>
                <strong className="snapshot-price">{formatPrice(featuredCourse.price)}</strong>
              </div>
              <Link href={`/courses/${featuredCourse.slug}`} className="snapshot-link">
                Inspect syllabus <ArrowUpRight size={16} />
              </Link>
            </div>
          </aside>
        </div>
      </section>

      <AboutSection content={content} />

      <section className="landing-section landing-courses container" id="courses">
        <div className="section-heading">
          <div>
            <div className="eyebrow">THE LEARNING COLLECTION</div>
            <h2>
              One clear path.
              <br />
              <span>Two ways to begin.</span>
            </h2>
          </div>
        </div>
        <CourseFilterGrid courses={courses.slice(0, 3)} />
        <p className="catalogue-note">
          <ShieldCheck size={15} />{" "}
          {published
            ? "Published course details are shown. Trading involves risk."
            : "Preview collection. Course details and prices are illustrative."}
        </p>
      </section>

      <section className="why-section container" id="why">
        <div className="eyebrow">WHY INDIANXTRADE</div>
        <h2>
          Build a process
          <br />
          <span>you can trust.</span>
        </h2>
        <div className="why-grid">
          {[
            {
              n: "01",
              t: "Learn in context",
              d: "Understand the story behind the chart, not just the pattern in front of you.",
            },
            {
              n: "02",
              t: "Practice with purpose",
              d: "Work through real examples and exercises designed to sharpen your decisions.",
            },
            {
              n: "03",
              t: "Respect the risk",
              d: "Put position sizing, psychology and review at the centre of your process.",
            },
          ].map((item) => (
            <article key={item.n}>
              <b>{item.n}</b>
              <h3>{item.t}</h3>
              <p>{item.d}</p>
              <ArrowUpRight size={18} />
            </article>
          ))}
        </div>
      </section>

      {content?.genuineTestimonialsConfirmed && content.testimonials.length > 0 && (
        <section className="testimonials-modern container">
          <div className="eyebrow">LEARNER PERSPECTIVES</div>
          <h2>
            Quiet confidence
            <br />
            <span>speaks loudest.</span>
          </h2>
          <div className="testimonial-cards">
            {content.testimonials.map((item) => (
              <blockquote key={`${item.name}-${item.quote}`}>
                “{item.quote}”
                <footer>
                  — {item.name} · {item.course}
                </footer>
              </blockquote>
            ))}
          </div>
        </section>
      )}

      <section className="landing-faq container" id="faq">
        <div>
          <div className="eyebrow">A FEW USEFUL ANSWERS</div>
          <h2>
            Clarity from
            <br />
            <span>the beginning.</span>
          </h2>
          <p>Language, access, refunds and everything you should know before choosing a course.</p>
          <Link href="/contact" className="text-link">
            Have another question? <ArrowUpRight size={18} />
          </Link>
        </div>
        <Faq items={content?.faqs?.length ? content.faqs : undefined} />
      </section>

      <section className="landing-close container">
        <div className="eyebrow">YOUR LEARNING JOURNEY STARTS HERE</div>
        <h2>
          Build your knowledge.
          <br />
          <span>Then build your process.</span>
        </h2>
        <p>
          No promised returns. No shortcuts.
          <br />
          Just a more considered place to start.
        </p>
        <Link
          className="button button-primary"
          href={user ? "/dashboard?view=explore" : "#courses"}
        >
          Find your starting point <ArrowUpRight size={19} />
        </Link>
      </section>

      <p className="risk-disclaimer container">
        Trading involves risk. Course content is for education only. No outcome is promised or
        implied.
      </p>
    </main>
  );
}
