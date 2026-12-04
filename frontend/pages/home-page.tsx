import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChartLineUp,
  CheckCircle,
  Compass,
  ShieldCheck,
  Translate,
  UsersThree,
} from "@phosphor-icons/react/dist/ssr";
import { DiwaliDecor, DiwaliGreeting } from "../components/hero/DiwaliDecor";
import { EnrollButton } from "../components/enroll-button";
import { Faq } from "../components/faq";
import { LandingCourseFilter, LandingSyllabusExplorer } from "../components/landing-interactive";
import { courses as sampleCourses, type Course } from "../content/courses";
import type { SiteDocument } from "../../shared/admin";
import "../styles/landing.css";
import "../styles/diwali.css";

const ticker = ["NIFTY 50", "BANKNIFTY", "BTC/USD", "ETH/USD", "GOLD", "USD/INR"];

function formatCoursePrice(course: Course): string {
  return `₹${course.price.toLocaleString("en-IN")}`;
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
  const featured = courses[0] ?? sampleCourses[0];
  const featuredLessons =
    featured?.lessons || featured?.modules?.reduce((sum, mod) => sum + mod.lessons.length, 0) || 8;
  const featuredAccess =
    featured?.accessPeriod && featured?.accessUnit
      ? `${featured.accessPeriod} ${featured.accessUnit}`
      : "full course period";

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

      {/* Split Institutional Hero */}
      <section
        className={
          diwaliThemeActive ? "hero-split hero-split--diwali container" : "hero-split container"
        }
        aria-labelledby="landing-title"
      >
        {diwaliThemeActive && <DiwaliDecor />}
        {diwaliThemeActive && <DiwaliGreeting />}
        {unavailable && (
          <p role="alert" className="auth-error hero-alert">
            Course information is temporarily unavailable. Please try again later.
          </p>
        )}

        <div className="hero-split-grid">
          <div className="hero-copy">
            <h1 id="landing-title">
              {content?.heroTitle ? (
                <>
                  {content.heroTitle} <span>{content.heroAccent}</span>
                </>
              ) : (
                <>
                  Master structured trading. <span>Respect the risk.</span>
                </>
              )}
            </h1>
            <p className="hero-lede">
              {content?.heroDescription ||
                "Structured trading courses in Hindi covering price action, market structure, position sizing, and disciplined execution."}
            </p>

            <div className="hero-actions">
              <EnrollButton initialLoggedIn={user} />
              <a href="#syllabus" className="button button-secondary">
                Preview curriculum
              </a>
            </div>

            <ul className="hero-trust-bar" aria-label="Program highlights">
              <li>
                <BookOpen size={16} weight="duotone" aria-hidden="true" />
                <span>Structured Modules</span>
              </li>
              <li>
                <Translate size={16} weight="duotone" aria-hidden="true" />
                <span>Hindi Audio &amp; Notes</span>
              </li>
              <li>
                <ShieldCheck size={16} weight="duotone" aria-hidden="true" />
                <span>Instant UPI Access</span>
              </li>
            </ul>
          </div>

          {featured && (
            <aside className="hero-program-card" aria-label="Flagship program">
              <div className="hero-program-top">
                <span className="hero-program-badge">{featured.level || "Flagship Track"}</span>
                <span className="hero-program-meta">
                  {featuredLessons} Lessons · {featured.duration || "Self-Paced"}
                </span>
              </div>

              <h2>{featured.title}</h2>
              <p>{featured.summary}</p>

              <ul className="hero-program-list">
                <li>
                  <CheckCircle size={16} weight="fill" aria-hidden="true" />
                  <span>Market structure, key levels &amp; chart execution</span>
                </li>
                <li>
                  <CheckCircle size={16} weight="fill" aria-hidden="true" />
                  <span>Fixed-risk position sizing &amp; trade review system</span>
                </li>
                <li>
                  <CheckCircle size={16} weight="fill" aria-hidden="true" />
                  <span>Full online access for {featuredAccess}</span>
                </li>
              </ul>

              <div className="hero-program-footer">
                <div className="hero-program-price">
                  <small>Program Fee</small>
                  <strong>{formatCoursePrice(featured)}</strong>
                </div>
                <Link href={`/courses/${featured.slug}`} className="button button-primary">
                  <span>View Syllabus</span>
                  <ArrowRight size={16} weight="bold" aria-hidden="true" />
                </Link>
              </div>
            </aside>
          )}
        </div>
      </section>

      {/* Course Collection with Level Filters */}
      <section className="landing-section landing-courses container" id="courses">
        <div className="section-heading">
          <h2>
            One clear path. <span>Choose your starting track.</span>
          </h2>
          <p>
            Every program includes structured video lessons in Hindi, practical chart breakdowns,
            and transparent access terms.
          </p>
        </div>

        <LandingCourseFilter courses={courses.slice(0, 3)} />

        <p className="catalogue-note">
          <ShieldCheck size={15} weight="duotone" aria-hidden="true" />{" "}
          {published
            ? "Published course details are shown. Trading involves risk."
            : "Preview collection. Course details and prices are illustrative."}
        </p>
      </section>

      {/* Interactive Tabbed Syllabus Explorer */}
      <section className="landing-section container" id="syllabus" aria-labelledby="syllabus-title">
        <div className="section-heading">
          <h2 id="syllabus-title">
            Inspect the curriculum <span>before you enroll.</span>
          </h2>
          <p>Explore the four core pillars taught across our foundational and advanced tracks.</p>
        </div>

        <LandingSyllabusExplorer />
      </section>

      {/* Asymmetric Bento Pillars */}
      <section className="about-section container" id="about" aria-labelledby="about-heading">
        <div className="section-heading">
          <h2 id="about-heading">
            {content?.teachingTitle || (
              <>
                Built for serious learners, <span>not signal chasers.</span>
              </>
            )}
          </h2>
          <p>
            {content?.teachingDescription ||
              "One lesson. One chart. One disciplined decision at a time—structured so you build repeatable market judgment."}
          </p>
        </div>

        <div className="bento-pillars">
          <article className="bento-card bento-lead">
            <div className="bento-lead-copy">
              <span className="bento-icon-badge" aria-hidden="true">
                <ChartLineUp size={20} weight="duotone" />
              </span>
              <h3>Context Before Patterns</h3>
              <p>
                Understand why price reacts at key liquidity and structure levels instead of
                memorizing isolated candlestick shapes out of context.
              </p>
            </div>
            <div className="bento-geometry" aria-hidden="true">
              <svg viewBox="0 0 220 110" fill="none">
                <path
                  d="M12 88 L56 62 L88 74 L138 34 L168 48 L208 18"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <line
                  x1="12"
                  y1="62"
                  x2="208"
                  y2="62"
                  stroke="currentColor"
                  strokeOpacity="0.22"
                  strokeDasharray="4 4"
                />
                <circle cx="56" cy="62" r="4" fill="currentColor" />
                <circle cx="138" cy="34" r="4" fill="currentColor" />
                <circle cx="208" cy="18" r="4.5" fill="currentColor" />
              </svg>
            </div>
          </article>

          <article className="bento-card">
            <span className="bento-icon-badge" aria-hidden="true">
              <ShieldCheck size={20} weight="duotone" />
            </span>
            <h3>Rule-Based Risk Sizing</h3>
            <p>
              Define your exact invalidation point and position size before entering any trade so a
              single loss never derails your account.
            </p>
          </article>

          <article className="bento-card">
            <span className="bento-icon-badge" aria-hidden="true">
              <Compass size={20} weight="duotone" />
            </span>
            <h3>Hindi Clarity, Zero Jargon</h3>
            <p>
              Complex market mechanics explained in clear everyday Hindi, paired with downloadable
              structured notes and checklists.
            </p>
          </article>

          <article className="bento-card bento-accent">
            <span className="bento-icon-badge bento-icon-inverse" aria-hidden="true">
              <UsersThree size={20} weight="duotone" />
            </span>
            <h3>Live Q&amp;A &amp; Trade Review</h3>
            <p>
              Bring real chart setups and execution questions to live Q&amp;A sessions and build the
              post-market review habit that compounds skill.
            </p>
          </article>
        </div>
      </section>

      {/* Who Should Enroll Track Comparison */}
      <section className="landing-section container" id="tracks" aria-labelledby="tracks-title">
        <div className="section-heading">
          <h2 id="tracks-title">
            Who should enroll <span>in each track?</span>
          </h2>
        </div>

        <div className="tracks-grid">
          <article className="track-card">
            <span className="track-tag">Beginner Track</span>
            <h3>Starting from Scratch</h3>
            <p>
              Designed for learners building their foundation in candlesticks, support &amp;
              resistance, trend structure, and basic risk rules.
            </p>
            <ul>
              <li>
                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                <span>Zero prior trading experience required</span>
              </li>
              <li>
                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                <span>Step-by-step chart reading in Hindi</span>
              </li>
            </ul>
          </article>

          <article className="track-card track-card-featured">
            <span className="track-tag track-tag-accent">Advanced + Live Q&amp;A</span>
            <h3>Refining Execution &amp; Consistency</h3>
            <p>
              Built for active traders who know basic charts and want multi-timeframe playbooks,
              strict risk sizing, and live Q&amp;A feedback.
            </p>
            <ul>
              <li>
                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                <span>Multi-timeframe liquidity &amp; setup playbooks</span>
              </li>
              <li>
                <CheckCircle size={16} weight="fill" aria-hidden="true" />
                <span>Weekly live Q&amp;A and structured trade review</span>
              </li>
            </ul>
          </article>
        </div>
      </section>

      {content?.genuineTestimonialsConfirmed && content.testimonials.length > 0 && (
        <section className="testimonials-modern container">
          <div className="section-heading">
            <h2>
              Learner perspectives <span>from our cohorts.</span>
            </h2>
          </div>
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

      {/* FAQ */}
      <section className="landing-faq container" id="faq">
        <div>
          <h2>
            Clarity from <span>the beginning.</span>
          </h2>
          <p>Language, access, refunds and everything you should know before choosing a course.</p>
          <Link href="/contact" className="text-link">
            Have another question? <ArrowUpRight size={18} weight="bold" aria-hidden="true" />
          </Link>
        </div>
        <Faq items={content?.faqs?.length ? content.faqs : undefined} />
      </section>

      {/* Closing CTA */}
      <section className="landing-close container">
        <h2>
          Build your knowledge. <span>Then build your process.</span>
        </h2>
        <p>
          No promised returns. No shortcuts. Just a disciplined place to learn structured trading.
        </p>
        <Link
          className="button button-primary"
          href={user ? "/dashboard?view=explore" : "#courses"}
        >
          <span>Find your starting point</span>
          <ArrowUpRight size={18} weight="bold" aria-hidden="true" />
        </Link>
      </section>

      <p className="risk-disclaimer container">
        Trading involves risk. Course content is for education only. No outcome is promised or
        implied.
      </p>
    </main>
  );
}
